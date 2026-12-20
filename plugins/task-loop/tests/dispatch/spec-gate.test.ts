// 跨容器/跨 spec 硬前置机械拦截（任务循环机械缺口六则·其三）：任务 context 声明
// `spec_gate`（值 = `;` 分隔的 `slug=status` 对），claim 前机械核验 spec 状态——
// 未达简报要求的状态时任务不被领取并留诊断。真实 :memory：域库 + 真实 claimTask。
import { describe, expect, it } from 'vitest'
import {
  claimTask,
  type ClaimTaskInput,
} from '../../host/domain/tasks/claim.js'
import {
  assertSpecGatesMet,
  parseSpecGateDeclarations,
  SPEC_GATE_CONTEXT_KEY,
} from '../../host/domain/tasks/spec-gate.js'
import { SpecGateUnmetError } from '../../host/domain/tasks/errors.js'
import { createTasksHarness, seedTask, type TasksHarness } from '../domain-tasks/harness.js'

function seededGateTask(
  h: TasksHarness,
  gateValue: string,
): string {
  return seedTask(h, 'feat-x', '1.15', {
    contextJson: JSON.stringify({ [SPEC_GATE_CONTEXT_KEY]: gateValue }),
  })
}

function claimInputWithStatus(
  statusOf: (specSlug: string) => string | undefined,
): (projectKey: string) => ClaimTaskInput {
  return (projectKey: string) => ({
    projectKey,
    sessionId: 's-1',
    specGate: async (target) => {
      await assertSpecGatesMet(target.context, (specSlug) =>
        Promise.resolve(statusOf(specSlug)),
      )
    },
  })
}

describe('spec_gate 声明解析（context KEY=VALUE 单键载体）', () => {
  it('`;` 分隔的 `slug=status` 对逐对解析', () => {
    const declarations = parseSpecGateDeclarations({
      [SPEC_GATE_CONTEXT_KEY]: 'host-and-packages=completed;other-spec=approved',
    })
    expect(declarations).toEqual([
      { specSlug: 'host-and-packages', requiredStatus: 'completed' },
      { specSlug: 'other-spec', requiredStatus: 'approved' },
    ])
  })

  it('键缺席 = 零声明（无门任务零拦截）', () => {
    expect(parseSpecGateDeclarations({ other: 'v' })).toEqual([])
    expect(parseSpecGateDeclarations({})).toEqual([])
  })
})

describe('claim 前置 spec 门（未达要求状态 = 不领取 + 留诊断）', () => {
  it('spec 状态未达声明要求：claimTask 抛 SpecGateUnmetError，任务保持 pending 零领取痕迹', async () => {
    const h = createTasksHarness()
    try {
      const id = seededGateTask(h, 'host-and-packages-retirement=completed')
      await expect(
        claimTask(h.verbDeps, {
          projectKey: h.projectKey,
          sessionId: 's-1',
          taskRef: { slug: 'feat-x', localId: '1.15' },
          specGate: async (target) => {
            await assertSpecGatesMet(target.context, () =>
              Promise.resolve('awaiting_acceptance'),
            )
          },
        }),
      ).rejects.toBeInstanceOf(SpecGateUnmetError)
      expect(
        h.db
          .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
          .get(id),
      ).toMatchObject({ task_status: 'pending' })
      expect(
        h.db
          .prepare(`SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'claim'`)
          .get(id),
      ).toMatchObject({ n: 0 })
    } finally {
      h.dispose()
    }
  })

  it('spec 状态已达声明要求：claim 正常放行（in_progress）', async () => {
    const h = createTasksHarness()
    try {
      const id = seededGateTask(h, 'host-and-packages-retirement=completed')
      const claimed = await claimTask(h.verbDeps, {
        projectKey: h.projectKey,
        sessionId: 's-1',
        taskRef: { slug: 'feat-x', localId: '1.15' },
        specGate: async (target) => {
          await assertSpecGatesMet(target.context, () =>
            Promise.resolve('completed'),
          )
        },
      })
      expect(claimed.task?.localId).toBe('1.15')
      expect(
        h.db
          .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
          .get(id),
      ).toMatchObject({ task_status: 'in_progress' })
    } finally {
      h.dispose()
    }
  })

  it('spec 状态查询不可得（undefined）：fail-soft 放行 + warn 诊断留痕', async () => {
    const h = createTasksHarness()
    const diag: { level: string; event: string }[] = []
    try {
      seededGateTask(h, 'host-and-packages-retirement=completed')
      const claimed = await claimTask(
        { ...h.verbDeps, onDiag: (p) => diag.push({ level: p.level, event: p.event }) },
        {
          projectKey: h.projectKey,
          sessionId: 's-1',
          taskRef: { slug: 'feat-x', localId: '1.15' },
          specGate: async (target) => {
            await assertSpecGatesMet(
              target.context,
              () => Promise.resolve(undefined),
              (p) => diag.push({ level: p.level, event: p.event }),
            )
          },
        },
      )
      expect(claimed.task).toBeInstanceOf(Object)
      expect(
        diag.some((d) => d.level === 'warn' && d.event === 'spec-gate-unresolvable'),
      ).toBe(true)
    } finally {
      h.dispose()
    }
  })

  it('无 spec_gate 声明的任务：门零调用零行为变化', async () => {
    const h = createTasksHarness()
    try {
      seedTask(h, 'feat-x', '1.1')
      const claimed = await claimTask(h.verbDeps, claimInputWithStatus(() => undefined)(h.projectKey))
      expect(claimed.task?.localId).toBe('1.1')
    } finally {
      h.dispose()
    }
  })
})
