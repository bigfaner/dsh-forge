// workspace-stream-diag 单测——官方 workspace 域全量事件诊断留痕（排查「选中会话后左栏
// 少组」）：既有 workspace-follow 只跟 table!=='' 行级事件，本面把 table='' 全局态一并留痕，
// 且每条事件附事件时点注册表全量摘要（标题=会话数，按显示序）——回放宿主侧注册表在
// 事件序列中的完整度。判据：非 workspace 域零发射 / 全局态与行级事件各留痕并带摘要与
// 序号 / 挂载即记基线 / registry 缺席不静默 / 订阅登记失败 warn 并返回 undefined。
import { describe, expect, it, vi } from 'vitest'
import type { DomainChangedEvent } from './workspace-follow.js'
import {
  attachWorkspaceStreamDiag,
  describeWorkspaceEvent,
  registrySummaryOf,
  type WorkspaceStreamDiagDeps,
  type WorkspaceStreamDiagRegistry,
} from './workspace-stream-diag.js'

const ROWS: readonly {
  workspaceId: string
  title: string
  sessionIds: readonly string[]
}[] = [
  {
    workspaceId: 'w-plugins',
    title: 'plugins',
    sessionIds: ['s1', 's2', 's3'],
  },
  { workspaceId: 'w-harness', title: 'harness', sessionIds: [] },
]

function registryOf(rows = ROWS): WorkspaceStreamDiagRegistry {
  return { list: async () => rows }
}

function ctxOf(): {
  ctx: {
    on: (
      event: string,
      handler: (change: DomainChangedEvent) => void,
    ) => () => void
  }
  handlers: ((change: DomainChangedEvent) => void)[]
} {
  const handlers: ((change: DomainChangedEvent) => void)[] = []
  const ctx = {
    on: (_event: string, handler: (change: DomainChangedEvent) => void) => {
      handlers.push(handler)
      return () => {}
    },
  }
  return { ctx, handlers }
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

type MutableDiagDeps = {
  -readonly [K in keyof WorkspaceStreamDiagDeps]: WorkspaceStreamDiagDeps[K]
}

async function emitAndCollect(
  handlers: ((change: DomainChangedEvent) => void)[],
  change: DomainChangedEvent,
  deps: MutableDiagDeps,
) {
  await flush() // 先让挂载基线落定，再装 mock——只收集本次事件
  const diag = vi.fn()
  deps.onDiag = diag // 同一 deps 对象：挂载时捕获的闭包读到的就是这个 onDiag
  for (const handler of handlers) handler(change)
  await flush()
  return diag.mock.calls.map(
    ([payload]) => payload as { level: string; event: string; message: string },
  )
}

describe('registrySummaryOf', () => {
  it('按显示序输出 标题(会话数)，registry 行无 sessionIds 时计数为 0', async () => {
    expect(await registrySummaryOf(registryOf())).toBe(
      'plugins(3) > harness(0)',
    )
  })

  it('空注册表 → 空集标记（区别于读取失败）', async () => {
    expect(await registrySummaryOf(registryOf([]))).toBe('<empty>')
  })
})

describe('describeWorkspaceEvent', () => {
  it("table='' 全局态记为 <global>，key 取前 8 位，put 载荷 sessionIds 计入", () => {
    expect(
      describeWorkspaceEvent({
        domain: 'workspace',
        table: '',
        key: '',
        operation: 'put',
        value: {
          workspaceIds: ['w-plugins', 'w-harness'],
          archivedSessionIds: [],
          pinnedSessionIds: [],
        },
      }),
    ).toBe('table=<global> op=put key= order=2')
    expect(
      describeWorkspaceEvent({
        domain: 'workspace',
        table: 'workspaces',
        key: 'bf4f790d-de63-49fa-b05a-214428986f94',
        operation: 'put',
        value: { title: 'dsh-forge', sessionIds: ['a', 'b'] },
      }),
    ).toBe('table=workspaces op=put key=bf4f790d sessions=2')
  })

  it('deleted 无 value → sessions=n/a', () => {
    expect(
      describeWorkspaceEvent({
        domain: 'workspace',
        table: 'workspaces',
        key: 'bf4f790d-x',
        operation: 'deleted',
      }),
    ).toBe('table=workspaces op=deleted key=bf4f790d sessions=n/a')
  })
})

describe('attachWorkspaceStreamDiag', () => {
  it('挂载即记基线（info，附注册表摘要），此后 workspace 域事件按序号留痕', async () => {
    const { ctx, handlers } = ctxOf()
    const diag = vi.fn()
    const deps: MutableDiagDeps = {
      onDiag: diag,
      registry: () => registryOf(),
    }
    const dispose = attachWorkspaceStreamDiag(ctx, deps)
    expect(typeof dispose).toBe('function')
    await flush()
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]![0]).toMatchObject({
      level: 'info',
      event: 'workspace-stream-diag-attached',
    })
    expect(diag.mock.calls[0]![0].message).toContain('plugins(3) > harness(0)')

    const events = await emitAndCollect(
      handlers,
      {
        domain: 'workspace',
        table: 'workspaces',
        key: 'w-harness',
        operation: 'put',
        value: { title: 'harness', sessionIds: ['s9'] },
      },
      deps,
    )
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      level: 'info',
      event: 'workspace-domain-event',
    })
    expect(events[0]!.message).toBe(
      '#1 table=workspaces op=put key=w-harnes sessions=1 registry=plugins(3) > harness(0)',
    )
  })

  it("table='' 全局态事件照留痕（既有 follow 过滤面之外的本面存在理由）", async () => {
    const { ctx, handlers } = ctxOf()
    const deps: MutableDiagDeps = { registry: () => registryOf() }
    attachWorkspaceStreamDiag(ctx, deps)
    const events = await emitAndCollect(
      handlers,
      {
        domain: 'workspace',
        table: '',
        key: '',
        operation: 'put',
        value: { workspaceIds: ['w-plugins'] },
      },
      deps,
    )
    expect(events).toHaveLength(1)
    expect(events[0]!.message).toContain('table=<global>')
  })

  it('非 workspace 域事件零发射', async () => {
    const { ctx, handlers } = ctxOf()
    const deps: MutableDiagDeps = { registry: () => registryOf() }
    attachWorkspaceStreamDiag(ctx, deps)
    const events = await emitAndCollect(
      handlers,
      { domain: 'session', table: 'sessions', key: 's1', operation: 'put' },
      deps,
    )
    expect(events).toHaveLength(0)
  })

  it('registry 缺席/读失败不静默——摘要位写明原因', async () => {
    const { ctx, handlers } = ctxOf()
    const deps: MutableDiagDeps = { registry: () => undefined }
    attachWorkspaceStreamDiag(ctx, deps)
    const events = await emitAndCollect(
      handlers,
      {
        domain: 'workspace',
        table: 'workspaces',
        key: 'w-harness',
        operation: 'deleted',
      },
      deps,
    )
    expect(events[0]!.message).toContain('registry=<absent>')

    const { ctx: ctx2, handlers: handlers2 } = ctxOf()
    const deps2: MutableDiagDeps = {
      registry: () => ({
        list: async () => {
          throw new Error('boom')
        },
      }),
    }
    attachWorkspaceStreamDiag(ctx2, deps2)
    const events2 = await emitAndCollect(
      handlers2,
      {
        domain: 'workspace',
        table: 'workspaces',
        key: 'w-harness',
        operation: 'deleted',
      },
      deps2,
    )
    expect(events2[0]!.message).toContain('registry=<failed: Error: boom>')
  })

  it('订阅登记失败 → warn 留痕并返回 undefined（fail-soft 不阻载）', () => {
    const diag = vi.fn()
    const dispose = attachWorkspaceStreamDiag(
      {
        on: () => {
          throw new Error('no bus')
        },
      },
      { onDiag: diag },
    )
    expect(dispose).toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]![0]).toMatchObject({
      level: 'warn',
      event: 'workspace-stream-diag-attach-failed',
    })
  })
})
