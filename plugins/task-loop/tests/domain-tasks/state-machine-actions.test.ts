// 状态写入登记表与双键校验（定向正本：
// .forge/adr/2026-12-06-task-status-edge-metadata-agent-matrix.md）——
// agent 面逐边 pin（校验性 / 标注性登记）、tool 面动作、动作目标集、双键拒绝面
// （并入新边不放宽任何写入点的来源态）、operationsFor、登记完整性。
import { describe, expect, it } from 'vitest'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import {
  actionTargets,
  assertActionAllowed,
  edgeActions,
  operationsFor,
  transitionTargets,
  type TaskAction,
} from '../../host/domain/tasks/state-machine.js'
import { InvalidTransitionError } from '../../host/domain/tasks/errors.js'

const STATUSES: readonly TaskStatus[] = [
  'pending',
  'in_progress',
  'blocked',
  'suspended',
  'interrupted',
  'completed',
  'skipped',
  'rejected',
]

/** ADR 决策 4 逐边表（单源 pin：键序即 targets 序，动作按声明序） */
const AGENT_EDGES: Readonly<
  Record<TaskStatus, Readonly<Record<string, readonly TaskAction[]>>>
> = {
  pending: { in_progress: ['claimTask'], blocked: ['auto-block'] },
  in_progress: {
    completed: ['submitTask'],
    blocked: ['submitTask'],
    interrupted: ['reconcileInterrupted', 'interruptedize'],
    pending: ['releaseClaimedTask', 'reviseAndRequeue'],
    suspended: ['driver.pause', 'onRecurrenceEscalation'],
  },
  blocked: {
    completed: ['submitTask'],
    in_progress: ['claimTask'],
    pending: ['unblockTask', 'auto-restore'],
  },
  interrupted: {
    in_progress: ['claimTask'],
    pending: ['reviseAndRequeue'],
    blocked: ['auto-block'],
  },
  suspended: { pending: ['restorePausedCards'], blocked: ['auto-block'] },
  completed: { interrupted: ['rejectLanding', 'reviewTaskAc'] },
  skipped: { interrupted: ['reviewTaskAc'] },
  rejected: { interrupted: ['reviewTaskAc'] },
}

/** 校验性登记的八个写入点（写入前经 assertActionAllowed） */
const VALIDATED_ACTIONS: readonly TaskAction[] = [
  'claimTask',
  'submitTask',
  'reconcileInterrupted',
  'unblockTask',
  'releaseClaimedTask',
  'reviseAndRequeue',
  'auto-block',
  'auto-restore',
]

function expectRejected(
  current: TaskStatus,
  to: TaskStatus,
  action: TaskAction,
): void {
  try {
    assertActionAllowed(current, to, action)
    expect.unreachable(`${current} → ${to}（${action}）应被拒`)
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidTransitionError)
    const err = e as InvalidTransitionError
    expect(err.code).toBe('ERR_INVALID_TRANSITION')
    expect(err.data).toMatchObject({ current, to, face: 'agent', action })
    expect(err.message).toContain(`动作 ${action}`)
  }
}

describe('agent 面：全部程序写入登记', () => {
  it('逐边与 ADR 逐边表一致（目标集 + 每条边的动作）', () => {
    for (const s of STATUSES) {
      expect(transitionTargets(s, 'agent'), `targets from ${s}`).toEqual(
        Object.keys(AGENT_EDGES[s]),
      )
      for (const [to, actions] of Object.entries(AGENT_EDGES[s])) {
        expect(
          [...edgeActions('agent', s, to as TaskStatus)],
          `${s} → ${to}`,
        ).toEqual(actions)
      }
    }
  })

  it('没有零出边的状态：终态各有一条转回 interrupted 的出边', () => {
    for (const s of STATUSES)
      expect(transitionTargets(s, 'agent').length, s).toBeGreaterThan(0)
    for (const s of ['completed', 'skipped', 'rejected'] as const) {
      expect(transitionTargets(s, 'agent')).toEqual(['interrupted'])
    }
  })

  it('八态减自身的 human 面不变；tool 面边集不变', () => {
    for (const s of STATUSES) {
      expect([...transitionTargets(s, 'human')].sort()).toEqual(
        STATUSES.filter((x) => x !== s).sort(),
      )
    }
  })
})

describe('tool 面：动作恒 transition_task', () => {
  it('每条 tool 面边的动作都是 transition_task；completed 无出边', () => {
    for (const s of STATUSES) {
      for (const to of transitionTargets(s, 'tool')) {
        expect([...edgeActions('tool', s, to)], `${s} → ${to}`).toEqual([
          'transition_task',
        ])
      }
    }
    expect(transitionTargets('completed', 'tool')).toEqual([])
  })
})

describe('actionTargets：动作挂在边上', () => {
  it('按动作取目标集（全新数组）', () => {
    expect(actionTargets('in_progress', 'submitTask')).toEqual([
      'completed',
      'blocked',
    ])
    expect(actionTargets('blocked', 'submitTask')).toEqual(['completed'])
    expect(actionTargets('blocked', 'claimTask')).toEqual(['in_progress'])
    expect(actionTargets('in_progress', 'claimTask')).toEqual([])
    expect(actionTargets('completed', 'unblockTask')).toEqual([])
  })
})

describe('双键校验拒绝面——并入新边不放宽写入点', () => {
  it('unblockTask：仅 blocked → pending 放行', () => {
    expect(() =>
      assertActionAllowed('blocked', 'pending', 'unblockTask'),
    ).not.toThrow()
    expectRejected('in_progress', 'pending', 'unblockTask')
    expectRejected('interrupted', 'pending', 'unblockTask')
  })

  it('submitTask：in_progress → completed/blocked 与 blocked → completed 放行；其余来源拒', () => {
    expect(() =>
      assertActionAllowed('in_progress', 'completed', 'submitTask'),
    ).not.toThrow()
    expect(() =>
      assertActionAllowed('in_progress', 'blocked', 'submitTask'),
    ).not.toThrow()
    expect(() =>
      assertActionAllowed('blocked', 'completed', 'submitTask'),
    ).not.toThrow()
    for (const s of [
      'pending',
      'suspended',
      'interrupted',
      'blocked',
    ] as const) {
      expectRejected(s, 'blocked', 'submitTask')
    }
  })

  it('claimTask：pending / blocked / interrupted → in_progress 放行；其余来源拒', () => {
    for (const s of ['pending', 'blocked', 'interrupted'] as const) {
      expect(() =>
        assertActionAllowed(s, 'in_progress', 'claimTask'),
      ).not.toThrow()
    }
    for (const s of ['in_progress', 'suspended', 'completed'] as const) {
      expectRejected(s, 'in_progress', 'claimTask')
    }
  })

  it('reconcileInterrupted：仅 in_progress → interrupted 放行', () => {
    expect(() =>
      assertActionAllowed('in_progress', 'interrupted', 'reconcileInterrupted'),
    ).not.toThrow()
    expectRejected('pending', 'interrupted', 'reconcileInterrupted')
  })

  it('releaseClaimedTask：仅 in_progress → pending；reviseAndRequeue：in_progress / interrupted → pending', () => {
    expect(() =>
      assertActionAllowed('in_progress', 'pending', 'releaseClaimedTask'),
    ).not.toThrow()
    expectRejected('interrupted', 'pending', 'releaseClaimedTask')
    for (const s of ['in_progress', 'interrupted'] as const) {
      expect(() =>
        assertActionAllowed(s, 'pending', 'reviseAndRequeue'),
      ).not.toThrow()
    }
    expectRejected('blocked', 'pending', 'reviseAndRequeue')
  })

  it('auto-block：pending / suspended / interrupted → blocked 放行；in_progress 与自环拒', () => {
    for (const s of ['pending', 'suspended', 'interrupted'] as const) {
      expect(() =>
        assertActionAllowed(s, 'blocked', 'auto-block'),
      ).not.toThrow()
    }
    expectRejected('in_progress', 'blocked', 'auto-block')
    expectRejected('blocked', 'blocked', 'auto-block')
  })

  it('auto-restore：仅 blocked → pending 放行', () => {
    expect(() =>
      assertActionAllowed('blocked', 'pending', 'auto-restore'),
    ).not.toThrow()
    expectRejected('interrupted', 'pending', 'auto-restore')
  })

  it('边存在但动作不符同样被拒（每条边只对声明了它的动作生效）', () => {
    expectRejected('in_progress', 'pending', 'unblockTask')
    expectRejected('interrupted', 'blocked', 'submitTask')
  })
})

describe('operationsFor：某态可执行动作 = 出边动作并集', () => {
  it('逐态结果（agent、tool 两面合并去重，保持声明序）', () => {
    expect(operationsFor('pending')).toEqual([
      'claimTask',
      'auto-block',
      'transition_task',
    ])
    expect(operationsFor('in_progress')).toEqual([
      'submitTask',
      'reconcileInterrupted',
      'interruptedize',
      'releaseClaimedTask',
      'reviseAndRequeue',
      'driver.pause',
      'onRecurrenceEscalation',
      'transition_task',
    ])
    expect(operationsFor('blocked')).toEqual([
      'submitTask',
      'claimTask',
      'unblockTask',
      'auto-restore',
      'transition_task',
    ])
    expect(operationsFor('interrupted')).toEqual([
      'claimTask',
      'reviseAndRequeue',
      'auto-block',
      'transition_task',
    ])
    expect(operationsFor('suspended')).toEqual([
      'restorePausedCards',
      'auto-block',
      'transition_task',
    ])
    expect(operationsFor('completed')).toEqual([
      'rejectLanding',
      'reviewTaskAc',
    ])
    // skipped / rejected 在 tool 面有出边（→ pending / rejected），故含 transition_task；completed 两面合并后只剩 agent 面动作
    expect(operationsFor('skipped')).toEqual([
      'reviewTaskAc',
      'transition_task',
    ])
    expect(operationsFor('rejected')).toEqual([
      'reviewTaskAc',
      'transition_task',
    ])
  })
})

describe('登记完整性', () => {
  it('每个动作标识至少登记在一条边上', () => {
    const registered = new Set<TaskAction>()
    for (const s of STATUSES) {
      for (const to of transitionTargets(s, 'agent'))
        for (const a of edgeActions('agent', s, to)) registered.add(a)
      for (const to of transitionTargets(s, 'tool'))
        for (const a of edgeActions('tool', s, to)) registered.add(a)
    }
    expect(registered).toEqual(
      new Set<TaskAction>([
        ...VALIDATED_ACTIONS,
        'driver.pause',
        'onRecurrenceEscalation',
        'restorePausedCards',
        'interruptedize',
        'rejectLanding',
        'reviewTaskAc',
        'transition_task',
      ]),
    )
  })

  it('transition_task 只出现在 tool 面；校验性八动作只出现在 agent 面', () => {
    for (const s of STATUSES) {
      for (const to of transitionTargets(s, 'agent')) {
        expect(edgeActions('agent', s, to)).not.toContain('transition_task')
      }
      for (const to of transitionTargets(s, 'tool')) {
        expect(edgeActions('tool', s, to), `${s} → ${to}`).toEqual([
          'transition_task',
        ])
      }
    }
  })
})
