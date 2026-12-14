// spawnClaimed spawn 失败两面单测（bug 479e3ec9——可用桩复现的一半）：
// ① 指向性报错：spawn 抛 tools.restrict() unknown 错误（子会话作用域缺官方工具）时，
//    失败 DTO message 必须含 allow 里不在子会话可限制集内的工具名清单 + 一句可行动提示。
// ② 认领退回：spawn 失败（未真正启动 worker）→ deps.tasks.releaseClaim 被调用（任务退回
//    可重领）；对照面：worker 已启动后异常退出（结算失败径）零 releaseClaim——既有
//    interrupted/幂等重入处理径不受影响。
import { describe, expect, it } from 'vitest'
import { agentStubOf } from '../support/assembly-ctx.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { TasksService } from '../../host/domain/tasks/service.js'

import { spawnClaimed, settleClaimed } from '../../host/dispatch-core/core.js'
import type {
  ClaimedDispatch,
  DispatchChainScope,
  DispatchCoreDeps,
  DispatchCoreExec,
  SpawnWorkerHandle,
  SpawnWorkerRequest,
} from '../../host/dispatch-core/index.js'

const RESTRICT_ERROR_MESSAGE =
  'tools.restrict() names unknown global tools "read", "write", "pwsh"; known global tools: record_bug, resolve_bug'

function snapshot(): TaskSnapshot {
  return {
    taskId: 't-rel-1',
    slug: 'feat-x',
    localId: '2.5',
    title: 'Implement the thing',
    taskType: 'coding-fix',
    taskStatus: 'in_progress',
    breaking: false,
    complexity: 'high',
    createdAt: '2026-10-11T00:00:00.000Z',
    updatedAt: '2026-10-11T00:00:00.000Z',
  }
}

interface ReleaseCall {
  projectKey: string
  sessionId: string
  taskRef: { slug: string; localId: string }
  reason: string
}

/** spawnClaimed 专用桩 harness：releaseClaim 调用捕获 + spawn 注入缝 */
function harness(
  spawnImpl: (req: SpawnWorkerRequest) => Promise<SpawnWorkerHandle>,
): {
  deps: DispatchCoreDeps
  exec: DispatchCoreExec
  scope: DispatchChainScope
  claimed: ClaimedDispatch
  releaseCalls: ReleaseCall[]
} {
  const events: ForgePluginEvent[] = []
  const releaseCalls: ReleaseCall[] = []
  const tasks = Object.assign(Object.create(null) as TasksService, {
    recordSpawn: async () => {},
    releaseClaim: async (input: ReleaseCall) => {
      releaseCalls.push(input)
    },
  })
  const deps: DispatchCoreDeps = {
    tasks,
    events: {
      emit: (e) => events.push(e),
      prepare: async () => {},
      dirOf: () => undefined,
      remember: () => {},
    },
    spawn: spawnImpl,
  }
  const exec: DispatchCoreExec = {
    attribution: {},
    parent: agentStubOf({ id: 'parent-session' }),
    signal: undefined,
    verb: 'dispatchTask',
  }
  const scope: DispatchChainScope = {
    sessionId: 'owner-1',
    projectId: 'p-1',
    guardKey: 'loop-1',
    source: { slug: 'feat-x' },
  }
  const claimed: ClaimedDispatch = {
    kind: 'claimed',
    task: snapshot(),
    digest: 'digestabc123',
    dispatchPrompt: '派发简报全文',
    persona: 'PERSONA-MATRIX',
    reclaimed: false,
    expertKey: 'bug-hunter',
  }
  return { deps, exec, scope, claimed, releaseCalls }
}

describe('spawnClaimed spawn 失败两面（bug 479e3ec9）', () => {
  it('① 指向性报错：spawn 抛 restrict unknown → DTO message 含缺失工具名清单（restrict 报文解析）+ 子会话作用域不可用说明 + 可行动提示', async () => {
    const h = harness(async () => {
      throw new Error(RESTRICT_ERROR_MESSAGE)
    })
    const stage = await spawnClaimed(h.deps, h.exec, h.claimed, {
      scope: h.scope,
    })
    expect(stage.ok).toBe(false)
    if (stage.ok) return expect.fail('expected failure')
    const failure = stage.failure as { code?: string; message?: string }
    expect(failure.code).toBe('ERR_SPAWN_FAILED')
    expect(failure.message).toContain('read')
    expect(failure.message).toContain('pwsh')
    expect(failure.message).toContain('subagent tool scope')
    expect(failure.message).toContain('not available') // 这些工具在当前会话的子会话作用域不可用
    expect(failure.message).toMatch(/re-dispatch|main session|narrow/i) // 可行动提示
  })

  it('② 认领退回：spawn 失败（未启动 worker）→ releaseClaim 以任务 ref + 原因被调用一次', async () => {
    const h = harness(async () => {
      throw new Error(RESTRICT_ERROR_MESSAGE)
    })
    const stage = await spawnClaimed(h.deps, h.exec, h.claimed, {
      scope: h.scope,
    })
    expect(stage.ok).toBe(false)
    expect(h.releaseCalls).toHaveLength(1)
    expect(h.releaseCalls[0]).toMatchObject({
      projectKey: 'p-1',
      sessionId: 'owner-1',
      taskRef: { slug: 'feat-x', localId: '2.5' },
    })
    expect(h.releaseCalls[0]!.reason).toContain('spawn failed')
  })

  it('② 对照面：worker 已启动后结算异常（既有 interrupted/幂等重入径）——零 releaseClaim', async () => {
    const h = harness(async () => ({
      workerSessionId: 'worker-1',
      result: Promise.reject(new Error('worker crashed mid-run')),
      dispose: async () => {},
    }))
    const stage = await spawnClaimed(h.deps, h.exec, h.claimed, {
      scope: h.scope,
    })
    expect(stage.ok).toBe(true)
    if (!stage.ok) return
    const settled = await settleClaimed(h.deps, h.exec, {
      scope: { ...h.scope, guardKey: 'settle-crash-1' },
      claimed: h.claimed,
      handle: stage.handle,
      spawnStartedAt: Date.now(),
    })
    expect(settled).toMatchObject({ ok: false, code: 'ERR_SPAWN_FAILED' })
    expect(h.releaseCalls).toHaveLength(0)
  })
})
