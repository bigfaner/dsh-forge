// spec 状态机两写单源（service 拆分）：actor 守卫 + 边表守卫 + 现值 UPDATE + 台账 append 同事务。
import { withTransaction } from '@dsh-forge/lib-db'
import type {
  SpecRow,
  SpecStatus,
  TransitionActor,
} from '../../db/row-types.js'
import { specMachine } from '../status-machines.js'
import { SpecError } from './errors.js'
import {
  goalsAllCompleted,
  writeSpecHop,
  type SpecHopContext,
} from './goal-advance.js'
import type { SpecTransitionGuard } from './guards.js'
import { locate } from './spec-hydrate.js'
import type { SpecVerbDeps } from './service.js'

/** 两写域依赖切片（SpecVerbDeps 的流转触达面） */
export interface SpecTransitionDeps {
  db: SpecVerbDeps['db']
  repos: SpecVerbDeps['repos']
  generateId: () => string
  now: () => string
  transitionGuards: readonly SpecTransitionGuard[]
}

export function transitionSpecByKey(
  deps: SpecTransitionDeps,
  projectKey: string,
  slug: string,
  input: { to: SpecStatus; note?: string; actor: TransitionActor },
): SpecRow {
  const { repos, generateId, now, transitionGuards } = deps
  if (input.actor !== 'plugin-tool' && input.actor !== 'ui') {
    throw new SpecError(
      'ERR_SPEC_ACTOR_INVALID',
      `非法动作者通道：${input.actor}`,
      {
        actor: input.actor,
      },
    )
  }
  const spec = locate(repos, projectKey, slug)
  try {
    specMachine.assertTransition(spec.specStatus, input.to)
  } catch {
    throw new SpecError(
      'ERR_SPEC_ILLEGAL_TRANSITION',
      `非法状态流转：${spec.specStatus} → ${input.to}`,
      { fromStatus: spec.specStatus, toStatus: input.to },
    )
  }
  if (
    specMachine.edgeMeta(spec.specStatus, input.to)?.noteRequired === true &&
    (!input.note || !input.note.trim())
  ) {
    throw new SpecError(
      'ERR_SPEC_REJECT_NOTE_REQUIRED',
      '驳回/退回/废弃/恢复必须附理由（note 必填）',
      {
        slug,
      },
    )
  }
  for (const guard of transitionGuards) {
    guard({
      fromStatus: spec.specStatus,
      toStatus: input.to,
      actor: input.actor,
      note: input.note,
    })
  }
  const ts = now()
  const unlinking = input.to === 'discarded' && spec.milestoneId != null
  return withTransaction(deps.db, () => {
    repos.specs.updateStatus(spec.id, input.to, ts)
    repos.transitions.append({
      id: generateId(),
      specId: spec.id,
      fromStatus: spec.specStatus,
      toStatus: input.to,
      note: input.note ?? null,
      actor: input.actor,
      createdAt: ts,
    })
    // 废弃摘链（INV-8）：挂链 spec 流转到 discarded 时同事务第三写置空 milestone_id；未挂链零额外写（INV-9）。
    if (unlinking) {
      repos.specs.updateFields(spec.id, { milestoneId: null }, ts)
    }
    // 批准边沿链式收口（spec-discard-and-delete §11.A / INV-19、INV-20）：Goals 全 completed 的
    // spec 被批准时同事务机械两跳 approved → in_progress → awaiting_acceptance（判定单源 goalsAllCompleted）。
    if (input.to === 'approved') {
      const statuses = repos.specs
        .listGoalsBySpec(spec.id)
        .map((g) => g.goalStatus)
      if (goalsAllCompleted(statuses)) {
        const hopCtx: SpecHopContext = {
          repos,
          generateId,
          ts,
          actor: input.actor,
        }
        writeSpecHop(hopCtx, spec.id, 'approved', 'in_progress', null)
        writeSpecHop(
          hopCtx,
          spec.id,
          'in_progress',
          'awaiting_acceptance',
          null,
        )
      }
    }
    return locate(repos, projectKey, slug)
  })
}
