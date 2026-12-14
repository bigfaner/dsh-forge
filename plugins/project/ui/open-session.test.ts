// 1.45 随 dock tab 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// openSessionWithPreset 组合子测试（定位：装配测试——M3 4.1 AC4/AC6）：编排序断言（mock 平台
// API：创建 → select → 预填 → autosend 三步）+ 分支面（预填不自动发送 Hard Rule / 阶段化失败 /
// 跳转姊妹出口）+ 适配层胶水（binding 等待 + conversation.input.for 会话寻址）。
import { describe, expect, it, vi } from 'vitest'
import { tailSpanOf } from '@dsh-forge/lib-ui/composer-span'
import type { ComposerSpanOccurrence } from '@dsh-forge/lib-ui/composer-span'
import type {
  SessionBinding,
  SessionTarget,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  WorkspaceSnapshot,
  WorkspaceView,
} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import {
  createOpenSessionOrchestrator,
  insertReferenceAtTail,
  openSessionPlatformFrom,
  type OpenSessionPlatform,
  type OpenSessionServices,
  type PresetSelectResult,
  type ReferenceInsertServices,
  type ScopedEventBail,
} from './open-session.js'

/** mock 平台：记录调用序（步骤名 + 实参），可编程各步行为 */
function mockPlatform(overrides?: {
  select?: (sessionId: string, presetId: string) => PresetSelectResult
  setDraft?: boolean
  submitDraft?: boolean
  openWorkspace?: (
    workspaceId: string,
    beforeOpen?: (sessionId: string) => void,
  ) => Promise<void>
}) {
  const calls: string[] = []
  const platform: OpenSessionPlatform = {
    openWorkspace:
      overrides?.openWorkspace ??
      ((workspaceId, beforeOpen) => {
        calls.push(`openWorkspace:${workspaceId}`)
        beforeOpen?.('sess-new-1')
        return Promise.resolve()
      }),
    openSession: (sessionId) => {
      calls.push(`openSession:${sessionId}`)
    },
    selectPreset: (sessionId, presetId) => {
      calls.push(`select:${presetId}@${sessionId}`)
      return Promise.resolve(
        overrides?.select?.(sessionId, presetId) ?? {
          ok: true,
          value: presetId,
        },
      )
    },
    setDraft: async (sessionId, text) => {
      calls.push(`setDraft:${text.slice(0, 12)}…@${sessionId}`)
      return overrides?.setDraft ?? true
    },
    submitDraft: (sessionId) => {
      calls.push(`submit@${sessionId}`)
      return overrides?.submitDraft ?? true
    },
    focusComposer: (sessionId) => {
      calls.push(`focus@${sessionId}`)
    },
  }
  return { platform, calls }
}

describe('openSessionWithPreset 编排序（AC4——mock 平台 API 三步）', () => {
  it('全参：创建 blank 会话 → agentPreset.select → composer 预填 → autosend 提交（序即此）', async () => {
    const { platform, calls } = mockPlatform()
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-1',
      mode: 'expedition',
      prefill: '现状上下文预填文本',
      autosend: true,
    })
    expect(outcome).toEqual({
      ok: true,
      sessionId: 'sess-new-1',
      presetApplied: true,
      sent: true,
    })
    expect(calls).toEqual([
      'openWorkspace:ws-1',
      'select:expedition@sess-new-1',
      'setDraft:现状上下文预填文本…@sess-new-1',
      'submit@sess-new-1',
    ])
  })

  it('mode 缺席 = 不切换（提案渠道无溯源沿 registry 默认——零 select 调用）', async () => {
    const { platform, calls } = mockPlatform()
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-1',
      prefill: 'p',
    })
    expect(outcome).toEqual({
      ok: true,
      sessionId: 'sess-new-1',
      presetApplied: false,
      sent: false,
    })
    expect(calls.filter((c) => c.startsWith('select:'))).toEqual([])
  })

  it('autosend 缺省恒关 = 预填不自动发送（Hard Rule——零 submit 调用）', async () => {
    const { platform, calls } = mockPlatform()
    await createOpenSessionOrchestrator(platform).openSessionWithPreset({
      workspaceId: 'ws-1',
      mode: 'blitz',
      prefill: 'p',
    })
    expect(calls.filter((c) => c.startsWith('submit'))).toEqual([])
  })

  it('预设选择被拒 = 阶段化失败（stage=preset + 原因文本），不预填不发送', async () => {
    const { platform, calls } = mockPlatform({
      select: () => ({
        ok: false,
        error: new RemoteError('workspace/session-active', '会话已过首回合', {
          sessionId: 'sess-new-1' as SessionId,
          activity: [],
        }),
      }),
    })
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-1',
      mode: 'expedition',
      prefill: 'p',
      autosend: true,
    })
    expect(outcome).toEqual({
      ok: false,
      stage: 'preset',
      message: '预设切换被拒（expedition）：会话已过首回合',
    })
    expect(calls.filter((c) => c.startsWith('setDraft'))).toEqual([])
    expect(calls.filter((c) => c.startsWith('submit'))).toEqual([])
  })

  it('会话编排失败 = 阶段化失败（stage=create——官方 workspace 通知已呈现，错误文本随附）', async () => {
    const { platform } = mockPlatform({
      openWorkspace: () => Promise.reject(new Error('host refused')),
    })
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-x',
      prefill: 'p',
    })
    expect(outcome).toEqual({
      ok: false,
      stage: 'create',
      message: 'host refused',
    })
  })

  it('导航被取代（beforeOpen 未回传）= stage=create 口径', async () => {
    const { platform } = mockPlatform({
      openWorkspace: (workspaceId, beforeOpen) => {
        void beforeOpen // 被取代：上游跳过 beforeOpen
        return Promise.resolve()
      },
    })
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({ workspaceId: 'ws-1', prefill: 'p' })
    expect(outcome).toEqual({
      ok: false,
      stage: 'create',
      message: '会话编排被后续导航取代（beforeOpen 未回传）',
    })
  })

  it('draft 缝未就绪 = 聚焦兜底 + stage=draft（OQ#1 兜底形态——韧性回退）', async () => {
    const { platform, calls } = mockPlatform({ setDraft: false })
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-1',
      prefill: 'p',
      autosend: true,
    })
    expect(outcome).toEqual({
      ok: false,
      stage: 'draft',
      message: 'composer 预填失败（会话输入缝未就绪）',
    })
    expect(calls).toContain('focus@sess-new-1')
    expect(calls.filter((c) => c.startsWith('submit'))).toEqual([])
  })

  it('提交面拒绝 = stage=send（预填已落保持）', async () => {
    const { platform } = mockPlatform({ submitDraft: false })
    const outcome = await createOpenSessionOrchestrator(
      platform,
    ).openSessionWithPreset({
      workspaceId: 'ws-1',
      prefill: 'p',
      autosend: true,
    })
    expect(outcome).toEqual({
      ok: false,
      stage: 'send',
      message: '自动发送失败（提交面拒绝）',
    })
  })
})

describe('跳转姊妹出口（「按会话 id 打开既有会话」缝——4.4 派发跳转消费）', () => {
  it('openExistingSession = 平台 openSession 直达（不新建不重发不切模式）', () => {
    const { platform, calls } = mockPlatform()
    createOpenSessionOrchestrator(platform).openExistingSession(
      'sess-existing-7',
    )
    expect(calls).toEqual(['openSession:sess-existing-7'])
  })
})

describe('平台适配层 openSessionPlatformFrom（真实服务切片 → 窄面）', () => {
  function fakeServices(delayBindingBy = 0) {
    let bindingReady = delayBindingBy === 0
    if (delayBindingBy > 0)
      setTimeout(() => (bindingReady = true), delayBindingBy)
    const draftWrites: string[] = []
    const submitted: boolean[] = []
    const focused: boolean[] = []
    const face = {
      setDraft: (text: string) => {
        draftWrites.push(text)
      },
      submit: () => {
        submitted.push(true)
      },
      focus: () => {
        focused.push(true)
      },
    }
    const openSessionCalls: string[] = []
    const services: OpenSessionServices = {
      uiWorkspace: {
        openWorkspace: (
          workspaceId: WorkspaceId,
          beforeOpen?: (sessionId: SessionId) => void,
        ) => {
          beforeOpen?.('s-1' as SessionId)
          return Promise.resolve()
        },
        openSession: (target: SessionTarget) => {
          openSessionCalls.push(String(target))
        },
      },
      agentPresets: {
        select: vi.fn(() =>
          Promise.resolve({
            ok: true,
            value: 'expedition',
          } as PresetSelectResult),
        ),
      },
      sessions: {
        binding: (id: string) =>
          bindingReady && id === 's-1'
            ? Object.assign({} as SessionBinding, { ctx: { tag: 'actx-s-1' } })
            : undefined,
      },
      conversation: {
        input: {
          for: (actx) => {
            if ((actx as { tag?: string }).tag !== 'actx-s-1')
              throw new Error(
                'conversation.input.for requires a retained Session scope',
              )
            return Object.assign({} as SessionInput, face)
          },
        },
      },
    }
    return { services, draftWrites, submitted, focused, openSessionCalls }
  }

  it('setDraft：binding 即时在场 → conversation.input.for(binding.ctx).setDraft 路由', async () => {
    const f = fakeServices()
    const platform = openSessionPlatformFrom(f.services)
    await expect(platform.setDraft('s-1', '预填文本')).resolves.toBe(true)
    expect(f.draftWrites).toEqual(['预填文本'])
  })

  it('setDraft：binding 延迟物化 → 轮询等待内命中（异步会话作用域 fiber 容错）', async () => {
    const f = fakeServices(8)
    const platform = openSessionPlatformFrom(f.services, {
      pollMs: 2,
      timeoutMs: 1000,
    })
    await expect(platform.setDraft('s-1', '迟到绑定')).resolves.toBe(true)
    expect(f.draftWrites).toEqual(['迟到绑定'])
  })

  it('setDraft：超时无 binding → false（不抛——阶段化错误由编排器承载）', async () => {
    const f = fakeServices(50)
    const platform = openSessionPlatformFrom(f.services, {
      pollMs: 1,
      timeoutMs: 5,
    })
    await expect(platform.setDraft('s-1', 'x')).resolves.toBe(false)
  })

  it('submitDraft/focusComposer：会话寻址同径；binding 缺席 = false / 静默', async () => {
    const f = fakeServices()
    const platform = openSessionPlatformFrom(f.services)
    expect(platform.submitDraft('s-1')).toBe(true)
    expect(f.submitted).toEqual([true])
    expect(platform.submitDraft('unknown')).toBe(false)
    platform.focusComposer('s-1')
    expect(f.focused).toEqual([true])
    platform.focusComposer('unknown') // 静默 best effort
    expect(f.focused).toEqual([true])
  })

  it('编排器 × 适配层全链（真实胶水下序不变）', async () => {
    const f = fakeServices()
    const orchestrator = createOpenSessionOrchestrator(
      openSessionPlatformFrom(f.services),
    )
    const outcome = await orchestrator.openSessionWithPreset({
      workspaceId: 'ws-1',
      mode: 'expedition',
      prefill: '全文',
      autosend: true,
    })
    expect(outcome).toEqual({
      ok: true,
      sessionId: 's-1',
      presetApplied: true,
      sent: true,
    })
    expect(f.draftWrites).toEqual(['全文'])
    expect(f.submitted).toEqual([true])
    orchestrator.openExistingSession('s-9')
    expect(f.openSessionCalls).toEqual(['s-9'])
  })
})

// ─────────────────── Bug 快速路径（composer-bug-reference 1.4） ───────────────────

describe('tailSpanOf（span-CAS 构造——lib/ui composer-span 单源：草稿末尾 + draftRev）', () => {
  it('span = 草稿末尾（start=end=length）+ 当前 draftRev', () => {
    expect(tailSpanOf({ draft: 'hello', draftRev: 7 })).toEqual({
      start: 5,
      end: 5,
      draftRev: 7,
    })
    expect(tailSpanOf({ draft: '', draftRev: 0 })).toEqual({
      start: 0,
      end: 0,
      draftRev: 0,
    })
  })
  it('occurrences chip 长度剔除（单源语义——chip 内字符不占草稿位）', () => {
    expect(
      tailSpanOf({
        draft: 'abcdef',
        draftRev: 3,
        occurrences: [{ length: 4 }, { length: 3 }],
      }),
    ).toEqual({ start: 1, end: 1, draftRev: 3 })
    expect(
      tailSpanOf({ draft: 'abc', draftRev: 1, occurrences: [{}] }),
    ).toEqual({ start: 3, end: 3, draftRev: 1 })
  })
})

describe('insertReferenceAtTail（官方 scoped 事件径——span-CAS 插入 + 还焦）', () => {
  const REFERENCE = {
    source: 'dswf-bug',
    ref: 'bug:b-1',
    label: '摘要',
    clipboardText: '@[摘要](bug:b-1)',
  }

  function fixture(options?: {
    currentBinding?: boolean
    faceState?: { draft: string; draftRev: number }
    /** bail 后快照序列（症状级防御复核面——首帧 = bail 前基线） */
    faceStates?: {
      draft: string
      draftRev: number
      occurrences?: readonly ComposerSpanOccurrence[]
    }[]
    bailResult?: true | undefined
    bailThrows?: boolean
    forThrows?: boolean
  }) {
    let seq =
      options?.faceStates !== undefined ? [...options.faceStates] : undefined
    const face = {
      focus: vi.fn(),
      ...(options?.faceState !== undefined
        ? { state: { getSnapshot: () => options.faceState! } }
        : {}),
      ...(seq !== undefined
        ? {
            state: {
              getSnapshot: () => (seq!.length > 1 ? seq!.shift()! : seq![0]!),
            },
          }
        : {}),
    }
    const bail = vi.fn((..._args: Parameters<ScopedEventBail>) => {
      if (options?.bailThrows === true) throw new Error('bail boom')
      return options !== undefined && 'bailResult' in options
        ? options.bailResult
        : true
    })
    const actx = { tag: 'actx', bail }
    const services: ReferenceInsertServices = {
      sessions: {
        binding: (sessionId) =>
          sessionId === 's-1' && options?.currentBinding !== false
            ? Object.assign({} as SessionBinding, { ctx: actx })
            : undefined,
      },
      conversation: {
        input: {
          for: () => {
            if (options?.forThrows === true) throw new Error('for boom')
            return Object.assign({} as SessionInput, face)
          },
        },
      },
      bail: (subject, name, payload) => bail(subject, name, payload),
    }
    return { services, face, bail, actx }
  }

  it('应用成功：bail 收 reference + 末尾 span-CAS；true → 聚焦归还 composer；返回 true', () => {
    const f = fixture({ faceState: { draft: '/fix-bug ', draftRev: 3 } })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(true)
    expect(f.bail).toHaveBeenCalledTimes(1)
    expect(f.bail).toHaveBeenCalledWith(
      f.actx,
      'slash/input-insert-reference',
      {
        reference: REFERENCE,
        span: { start: 9, end: 9, draftRev: 3 },
      },
    )
    expect(f.face.focus).toHaveBeenCalledTimes(1)
  })

  it('binding 缺席 = false（零 bail 零聚焦）', () => {
    const f = fixture({ currentBinding: false })
    expect(insertReferenceAtTail(f.services, 's-other', REFERENCE)).toBe(false)
    expect(f.bail).not.toHaveBeenCalled()
    expect(f.face.focus).not.toHaveBeenCalled()
  })

  it('state 窄面缺席（上游面漂移）= false', () => {
    const f = fixture()
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(false)
    expect(f.bail).not.toHaveBeenCalled()
  })

  it('bail 未获 true（相位守卫拒/span-CAS 失）= false 且不聚焦', () => {
    const f = fixture({
      faceState: { draft: 'x', draftRev: 1 },
      bailResult: undefined,
    })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(false)
    expect(f.face.focus).not.toHaveBeenCalled()
  })

  it('症状级防御（bug 2d5434d1）：bail 未回 true 但快照复核证实已应用（occurrences 增长）→ 判 true 且聚焦', () => {
    const f = fixture({
      bailResult: undefined,
      faceStates: [
        { draft: 'x', draftRev: 1, occurrences: [{}] },
        {
          draft: 'x' + REFERENCE.clipboardText,
          draftRev: 2,
          occurrences: [{}, {}],
        },
      ],
    })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(true)
    expect(f.face.focus).toHaveBeenCalledTimes(1)
  })

  it('症状级防御——occurrences 形状漂移时草稿尾接投影兜底：bail 未回 true 但 draft 尾 = clipboardText → 判 true', () => {
    const f = fixture({
      bailResult: undefined,
      faceStates: [
        { draft: '/fix-bug ', draftRev: 5 },
        { draft: '/fix-bug ' + REFERENCE.clipboardText, draftRev: 6 },
      ],
    })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(true)
  })

  it('症状级防御不放大：bail 未回 true 且复核无变化（occurrences 未增、尾不接投影）= false 走兜底', () => {
    const f = fixture({
      bailResult: undefined,
      faceStates: [
        { draft: 'x', draftRev: 1, occurrences: [{}] },
        { draft: 'x', draftRev: 1, occurrences: [{}] },
      ],
    })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(false)
    expect(f.face.focus).not.toHaveBeenCalled()
  })

  it('面抛错（for/bail 异常）= false fail-soft 不外溢', () => {
    const forThrows = fixture({ forThrows: true })
    expect(insertReferenceAtTail(forThrows.services, 's-1', REFERENCE)).toBe(
      false,
    )
    const bailThrows = fixture({
      faceState: { draft: 'x', draftRev: 1 },
      bailThrows: true,
    })
    expect(insertReferenceAtTail(bailThrows.services, 's-1', REFERENCE)).toBe(
      false,
    )
  })

  it('聚焦抛错不回滚（插入已落——best effort）', () => {
    const f = fixture({ faceState: { draft: 'x', draftRev: 1 } })
    f.face.focus.mockImplementation(() => {
      throw new Error('focus boom')
    })
    expect(insertReferenceAtTail(f.services, 's-1', REFERENCE)).toBe(true)
  })
})

// ───────────── bug d353536f 同因面：openWorkspace 官方基线在场门 ─────────────
describe('waitForWorkspacePresent + 平台 openWorkspace 在场门（官方基线未就位不盲委派）', () => {
  /** fake 快照店：items 可编程、可中途换装（基线模拟） */
  function fakeList(initial?: readonly string[]) {
    let ids = initial ?? []
    const viewOf = (workspaceId: string): WorkspaceView => ({
      workspaceId: workspaceId as WorkspaceId,
      path: `C:/ws/${workspaceId}`,
      title: workspaceId,
      sessionIds: [],
      createdAt: '2026-10-14T00:00:00.000Z',
      updatedAt: '2026-10-14T00:00:00.000Z',
    })
    return {
      set(next: readonly string[]) {
        ids = next
      },
      store: {
        getSnapshot: (): WorkspaceSnapshot => ({
          items: ids.map(viewOf),
          archivedSessionIds: [],
          pinnedSessionIds: [],
          state: 'idle',
          phase: 'ready',
          error: null,
        }),
        subscribe: () => () => {},
      },
    }
  }

  it('bug: 目标已入快照 → 立即委派（在场判定零等待惩罚）', async () => {
    const list = fakeList(['ws-1']).store
    const open = vi.fn(() => Promise.resolve())
    const platform = openSessionPlatformFrom({
      uiWorkspace: { openWorkspace: open, openSession: () => {} },
      agentPresets: { select: async () => ({ ok: true as const, value: 'x' }) },
      sessions: { binding: () => undefined },
      conversation: {
        input: {
          for: (): SessionInput => {
            throw new Error('conversation.input.for 不可达（binding 恒缺席）')
          },
        },
      },
      workspaces: { list },
    })
    await platform.openWorkspace('ws-1')
    expect(open).toHaveBeenCalledWith('ws-1', undefined)
  })

  it('bug: 快照缺席、基线中途到达 → 等到在场后才委派（盲委派 = connectWorkspace 必抛 unknown workspace）', async () => {
    const list = fakeList([])
    const callsAt: string[] = []
    const open = vi.fn(() => {
      callsAt.push(
        list.store.getSnapshot().items.length === 0 ? 'early' : 'late',
      )
      return Promise.resolve()
    })
    setTimeout(() => list.set(['ws-late']), 40)
    const platform = openSessionPlatformFrom(
      {
        uiWorkspace: { openWorkspace: open, openSession: () => {} },
        agentPresets: {
          select: async () => ({ ok: true as const, value: 'x' }),
        },
        sessions: { binding: () => undefined },
        conversation: {
          input: {
            for: (): SessionInput => {
              throw new Error('conversation.input.for 不可达（binding 恒缺席）')
            },
          },
        },
        workspaces: { list: list.store },
      },
      { pollMs: 10, timeoutMs: 2000 },
    )
    await platform.openWorkspace('ws-late')
    expect(callsAt).toEqual(['late']) // 官方链只在基线就位后到达——提前委派即 red
  })

  it('超时仍委派（官方错误面保真——真不在场由官方 createFailed 口径呈现）', async () => {
    const list = fakeList([])
    const open = vi.fn(() => Promise.resolve())
    const platform = openSessionPlatformFrom(
      {
        uiWorkspace: { openWorkspace: open, openSession: () => {} },
        agentPresets: {
          select: async () => ({ ok: true as const, value: 'x' }),
        },
        sessions: { binding: () => undefined },
        conversation: {
          input: {
            for: (): SessionInput => {
              throw new Error('conversation.input.for 不可达（binding 恒缺席）')
            },
          },
        },
        workspaces: { list: list.store },
      },
      { pollMs: 10, timeoutMs: 60 },
    )
    await platform.openWorkspace('ws-never')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('快照面缺席（形状漂移/旧环境）→ 不可核验即放行（fail-open 官方原流，零新等待）', async () => {
    const open = vi.fn(() => Promise.resolve())
    const platform = openSessionPlatformFrom({
      uiWorkspace: { openWorkspace: open, openSession: () => {} },
      agentPresets: { select: async () => ({ ok: true as const, value: 'x' }) },
      sessions: { binding: () => undefined },
      conversation: {
        input: {
          for: (): SessionInput => {
            throw new Error('conversation.input.for 不可达（binding 恒缺席）')
          },
        },
      },
      // @ts-expect-error 劣形 list 注入（断言：官方 WorkspaceSource 拒收——fail-open 防御面靶数据）
      workspaces: { list: { tag: 'no-getSnapshot' } },
    })
    await platform.openWorkspace('ws-1')
    expect(open).toHaveBeenCalledTimes(1)
  })
})
