// 工具面（tool face）边矩阵用例（task-tools-transition Goal #1）——spec 状态机图 pin +
// 既有 human/agent 面边集零漂移 pin + in_progress 错误信息注记。
import { describe, expect, it } from 'vitest'
import {
  AGENT_TRANSITION_MATRIX,
  TOOL_TRANSITION_MATRIX,
  assertTransitionAllowed,
  transitionTargets,
} from '../../host/domain/tasks/state-machine.js'
import { InvalidTransitionError } from '../../host/domain/tasks/errors.js'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'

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

/** spec 状态机图（task-tools-transition spec.md「合法目标态」）的工具面边集 pin 单源 */
const SPEC_TOOL_EDGES: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  pending: ['suspended', 'blocked', 'skipped', 'rejected'],
  in_progress: ['suspended', 'interrupted'],
  blocked: ['pending', 'skipped', 'rejected'],
  suspended: ['pending', 'skipped', 'rejected'],
  interrupted: ['pending', 'suspended', 'skipped', 'rejected'],
  completed: [],
  skipped: ['pending', 'rejected'],
  rejected: ['pending'],
}

describe('tool 面转移矩阵（task-tools-transition Goal #1）', () => {
  it('TOOL_TRANSITION_MATRIX 与 spec 状态机图逐态零漂移（含刻意收窄的缺失边）', () => {
    for (const s of STATUSES) {
      expect([...TOOL_TRANSITION_MATRIX[s]].sort(), `from ${s}`).toEqual(
        [...SPEC_TOOL_EDGES[s]].sort(),
      )
    }
  })

  it('completed 无出边且不是合法目标；in_progress 不是合法目标', () => {
    expect(TOOL_TRANSITION_MATRIX.completed).toEqual([])
    expect(transitionTargets('pending', 'tool')).not.toContain('completed')
    expect(transitionTargets('pending', 'tool')).not.toContain('in_progress')
  })

  it('in_progress 仅列 suspended、interrupted 两个目标', () => {
    expect(transitionTargets('in_progress', 'tool')).toEqual([
      'suspended',
      'interrupted',
    ])
  })

  it('human 面边集零漂移（八态减自身）', () => {
    expect([...transitionTargets('blocked', 'human')].sort()).toEqual(
      STATUSES.filter((s) => s !== 'blocked').sort(),
    )
  })

  it('agent 面边集逐态 pin（全部程序写入登记后的目标集；逐边动作见 state-machine-actions.test.ts）', () => {
    expect(AGENT_TRANSITION_MATRIX.in_progress).toEqual([
      'completed',
      'blocked',
      'interrupted',
      'pending',
      'suspended',
    ])
    expect(AGENT_TRANSITION_MATRIX.pending).toEqual(['in_progress', 'blocked'])
    expect(AGENT_TRANSITION_MATRIX.suspended).toEqual(['pending', 'blocked'])
    expect(AGENT_TRANSITION_MATRIX.completed).toEqual(['interrupted'])
  })

  it('assertTransitionAllowed(tool 面)：合法边放行，非法边拒绝并列出全部合法目标', () => {
    expect(() =>
      assertTransitionAllowed('pending', 'blocked', 'tool'),
    ).not.toThrow()
    try {
      assertTransitionAllowed('pending', 'pending', 'tool')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidTransitionError)
      const err = e as InvalidTransitionError
      expect(err.data.face).toBe('tool')
      expect([...err.data.allowed].sort()).toEqual([
        'blocked',
        'rejected',
        'skipped',
        'suspended',
      ])
    }
  })

  it('completed 任务 tool 面转移一律被拒（allowed = []）', () => {
    for (const to of STATUSES.filter((s) => s !== 'completed')) {
      expect(() => assertTransitionAllowed('completed', to, 'tool')).toThrow(
        InvalidTransitionError,
      )
    }
  })

  it('in_progress 非法目标错误信息列出 suspended、interrupted 并注明 interrupted 仅经循环面', () => {
    try {
      assertTransitionAllowed('in_progress', 'pending', 'tool')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidTransitionError)
      expect((e as Error).message).toContain('suspended')
      expect((e as Error).message).toContain('interrupted')
      expect((e as Error).message).toContain('仅经循环面')
    }
  })
})
