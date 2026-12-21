// checkpoints 钩子编排判定测试：
// - service 通报一行：retro-done 落行后 onCheckpointAppended 携行通报（其它标记零通报；
// ensureCheckpoint 新落行通报、幂等 no-op 零通报；钩子抛错不外溢——检查点写入语义不变）。
// - 判定本体（createRetroDoneJudge）矩阵：判据「本容器在链内且不在 done 里」即写
// node-done 事件（不看是否链头——节点先于链头收口合法）；done∪本行覆盖 slugs 时
// 补写 stopped（reason=chain-completed）；链 open 为假 链外容器零动作；写失败后续
// 照写；读缝缺席 warn 一次后静默。
// - 同步性：落库返回后不排微任务即断言写事件已发生（行为判据）+ 源码结构 pin
// （钩子函数体无 await / async / .then，测试策略 §3a）。
// 替身只落测试目录：投影句柄/会话锚/诊断面为桩，检查点一律真实 :memory：域库。
import { beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createCheckpointsService,
  type CheckpointMark,
  type CheckpointRow,
} from '../../host/domain/checkpoints/service.js'
import {
  createChainNoticeSender,
  createRetroDoneJudge,
  type ChainNoticeSink,
  type ForgeScheduleNoticeMessage,
  type RetroDoneJudgeDeps,
} from '../../host/schedule/chain.js'
import {
  applyForgeScheduleEvent,
  initForgeScheduleState,
} from '../../host/schedule/projection.js'
import type { ForgeScheduleState } from '../../host/schedule/projection.js'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ForgeScheduleEventPayload } from '@dsh-forge/lib-api/dto/forge'
import { assembleTaskLoopServices } from '../../host/assembly/default-assembly.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import type { ForgeDiagBase, AgentLookupFace } from '../../host/faces.js'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { MessageId } from '@deepseek-ai/dsh-llm'
import {
  FORGE_RETRO_DONE,
  emitForgeRetroDone,
  type PluginEventEmit,
  type RetroDonePayload,
} from '@dsh-forge/lib-api/plugin-events'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

const SNAP = {
  tasksTotal: 0,
  commitsTotal: 0,
  fixesTotal: 0,
  evidenceDebtsTotal: 0,
}

function makeService(
  opts: { onCheckpointAppended?: (row: CheckpointRow) => void } = {},
) {
  return createCheckpointsService({
    db: h.db,
    events: h.events,
    ...(opts.onCheckpointAppended !== undefined
      ? { onCheckpointAppended: opts.onCheckpointAppended }
      : {}),
  })
}

const append = (
  svc: ReturnType<typeof makeService>,
  slug: string,
  mark: CheckpointMark,
) =>
  svc.appendCheckpoint({
    projectKey: h.projectKey,
    containerSlug: slug,
    mark,
    baseCommitHash: 'base-1',
    snapshots: SNAP,
  })

// ─────────────────────────── service 通报一行 ───────────────────────────

describe('appendCheckpoint · retro-done 写点通报', () => {
  it('retro-done 落行后通报携行（row 完整）；其它标记零通报', async () => {
    const seen: CheckpointRow[] = []
    const svc = makeService({ onCheckpointAppended: (row) => seen.push(row) })
    await append(svc, 'alpha', 'stabilized')
    expect(seen).toEqual([])
    await append(svc, 'alpha', 'retro-done')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.slug).toBe('alpha')
    expect(seen[0]!.mark).toBe('retro-done')
    expect(seen[0]!.projectKey).toBe(h.projectKey)

    // AC 1.9 扩展：其它标记经 host 缺省 onRetroDone 组合闭包（判定 + emit）对 forge/retro-done
    // 零发射——发射门 = service 的 mark === 'retro-done' 通报单行；独立容器避开首段行集。
    const emittedEvents: string[] = []
    const payloads: RetroDonePayload[] = []
    const emitFace: PluginEventEmit = (event, payload) => {
      if (
        event !== FORGE_RETRO_DONE ||
        typeof payload !== 'object' ||
        payload === null
      ) {
        return
      }
      const candidate = payload as RetroDonePayload
      if (
        candidate.projectKey !== undefined &&
        candidate.containerSlug !== undefined
      ) {
        emittedEvents.push(event)
        payloads.push(candidate)
      }
    }
    const judge = createRetroDoneJudge({
      chainOf: () => ({ stateOf: () => stateOf(['beta']) }),
      sessionAnchorOf: () => undefined, // 会话锚缺席 → 判定零动作（本段只看发射门）
    })
    const svc2 = makeService({
      onCheckpointAppended: (row) => {
        judge({ slug: row.slug, projectKey: row.projectKey })
        emitForgeRetroDone(emitFace, {
          projectKey: row.projectKey,
          containerSlug: row.slug,
        })
      },
    })
    await append(svc2, 'beta', 'stabilized')
    expect(emittedEvents).toEqual([])
    // 反例对照：同一闭包下 retro-done 标记恰发射一枚 forge/retro-done（零发射断言可红性锚）
    await append(svc2, 'beta', 'retro-done')
    expect(emittedEvents).toEqual([FORGE_RETRO_DONE])
    expect(payloads).toEqual([
      { projectKey: h.projectKey, containerSlug: 'beta' },
    ])
  })

  it('钩子抛错不外溢：判定钩子全包——检查点写入正常落行返回（检查点写入语义不受影响）', async () => {
    // 判定钩子内部读缝抛错也不外溢（createRetroDoneJudge fail-soft 全包）
    const judge = createRetroDoneJudge({
      chainOf: () => {
        throw new Error('seam boom')
      },
      sessionAnchorOf: () => ({ id: 'sess-anchor' }),
    })
    const svc = makeService({
      onCheckpointAppended: (row) =>
        judge({ slug: row.slug, projectKey: row.projectKey }),
    })
    const row = await append(svc, 'alpha', 'retro-done')
    expect(row.mark).toBe('retro-done')
  })

  it('ensureCheckpoint：新落行通报、幂等 no-op 零通报', async () => {
    const seen: CheckpointRow[] = []
    const svc = makeService({ onCheckpointAppended: (row) => seen.push(row) })
    const first = await svc.ensureCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'retro-done',
      baseCommitHash: 'base-1',
      snapshots: SNAP,
    })
    expect(first.appended).toBe(true)
    expect(seen).toHaveLength(1)
    const second = await svc.ensureCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'retro-done',
      baseCommitHash: 'base-2',
      snapshots: SNAP,
    })
    expect(second.appended).toBe(false)
    expect(seen).toHaveLength(1)
  })
})

// ─────────────────────────── 判定本体（createRetroDoneJudge） ───────────────────────────

/** created 事件折叠出的链状态（投影纯折叠——事件侧真实语义） */
function stateOf(
  slugs: readonly string[],
  chainId = 'chain-9',
): ForgeScheduleState {
  return applyForgeScheduleEvent(initForgeScheduleState(), {
    type: 'forge/schedule',
    data: { action: 'created', chainId, slugs },
  })
}

/** node-done 折叠出的链状态（done 记录已收口节点） */
function stateWithDone(
  slugs: readonly string[],
  done: readonly string[],
  chainId = 'chain-9',
): ForgeScheduleState {
  let state = stateOf(slugs, chainId)
  for (const slug of done) {
    state = applyForgeScheduleEvent(state, {
      type: 'forge/schedule',
      data: { action: 'node-done', chainId, slug },
    })
  }
  return state
}

interface JudgeHarness {
  judge: (row: { slug: string; projectKey: string }) => void
  diag: ForgeDiagBase[]
  setHandle: (state: ForgeScheduleState | undefined) => void
  /** 会话 append 记录（type + data——编排事件写入面，data 判别联合按 action 断言） */
  appends: { type: string; data: ForgeScheduleEventPayload }[]
  /** 节点收口通知记录（通知缝缺省接记录器；opts.notify === null = 缝缺席） */
  notices: ForgeScheduleNoticeMessage[]
}

function makeJudge(
  opts: {
    slugs?: readonly string[]
    done?: readonly string[]
    notify?: ChainNoticeSink | null
  } = {},
): JudgeHarness {
  const diag: ForgeDiagBase[] = []
  let state: ForgeScheduleState | undefined =
    opts.done !== undefined
      ? stateWithDone(opts.slugs ?? ['a', 'b', 'c'], opts.done)
      : opts.slugs !== undefined
        ? stateOf(opts.slugs)
        : stateOf(['a', 'b', 'c'])
  const appends: JudgeHarness['appends'] = []
  const notices: ForgeScheduleNoticeMessage[] = []
  const deps: RetroDoneJudgeDeps = {
    chainOf: () =>
      state === undefined
        ? undefined
        : { stateOf: () => state as ForgeScheduleState },
    sessionAnchorOf: () => ({
      id: 'sess-anchor',
      append: (type: string, data: SessionEvent['data']) => {
        appends.push({ type, data: data as ForgeScheduleEventPayload })
      },
    }),
    diag: (p) => diag.push(p),
    ...(opts.notify === null
      ? {}
      : { notify: opts.notify ?? ((m) => void notices.push(m)) }),
  }
  return {
    judge: createRetroDoneJudge(deps),
    diag,
    setHandle: (s) => void (state = s),
    appends,
    notices,
  }
}

/** 钩子径时序：真实落行触发钩子，返回后不排微任务——同步续体断言即终态（测试策略 §5） */
async function judgeNow(hh: JudgeHarness, slug: string): Promise<void> {
  await append(makeService(), slug, 'retro-done')
  hh.judge({ slug, projectKey: h.projectKey })
}

describe('createRetroDoneJudge · 链内即写 node-done（不看是否链头）', () => {
  it('链头收口：写 node-done 载荷（chainId + slug）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    await judgeNow(hh, 'a')
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'a' },
      },
    ])
  })

  it('判定只读投影不查检查点表：检查点桩全程零调用（AC 三.20 分句）', async () => {
    // 调用即计次桩经宽断言塞进 deps——RetroDoneJudgeDeps 形状已无检查点读缝，
    // 判定本体从读投影到写事件全程不触达检查点表
    let checkpointCalls = 0
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    const depsWithProbe: RetroDoneJudgeDeps & {
      readonly checkpointsOf: () => {
        listCheckpoints: () => Promise<CheckpointRow[]>
      }
    } = {
      chainOf: () => ({ stateOf: () => stateOf(['a', 'b', 'c']) }),
      sessionAnchorOf: () => ({
        id: 'sess-anchor',
        append: (type: string, data: SessionEvent['data']) =>
          hh.appends.push({ type, data: data as ForgeScheduleEventPayload }),
      }),
      checkpointsOf: () => ({
        listCheckpoints: async () => {
          checkpointCalls += 1
          return []
        },
      }),
    }
    const judge = createRetroDoneJudge(depsWithProbe)
    judge({ slug: 'a', projectKey: h.projectKey })
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'a' },
      },
    ])
    expect(checkpointCalls).toBe(0)
  })

  it('乱序收口（先于链头）：照写 node-done（链头收口合法，bug 教训——不得以链头为判据）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    await judgeNow(hh, 'b')
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'b' },
      },
    ])
  })

  it('乱序收口完整链：移除链头后继后新后继先跑完，链头随后收口链正常结束（三.16）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    // 移除链头 a 的后继 b：updated 折叠（done 保留、slugs 收敛为 [a, c]）
    hh.setHandle(
      applyForgeScheduleEvent(stateOf(['a', 'b', 'c']), {
        type: 'forge/schedule',
        data: { action: 'updated', chainId: 'chain-9', slugs: ['a', 'c'] },
      }),
    )
    // 新后继 c 先跑完（乱序，先于链头收口）：照写 node-done，链未结束不补 stopped
    await judgeNow(hh, 'c')
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'c' },
      },
    ])
    // 链头 a 随后收口：done∪{a}={a,c} 覆盖 slugs → 补写 stopped，链正常结束
    hh.setHandle(stateWithDone(['a', 'c'], ['c']))
    await judgeNow(hh, 'a')
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'c' },
      },
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'a' },
      },
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-9',
          slugs: ['a', 'c'],
          reason: 'chain-completed',
        },
      },
    ])
  })

  it('链内最后一个未收口节点收口：node-done 之后补写 stopped（reason=chain-completed，载荷带完整 slugs）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: ['a', 'b'] })
    await judgeNow(hh, 'c')
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'c' },
      },
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-9',
          slugs: ['a', 'b', 'c'],
          reason: 'chain-completed',
        },
      },
    ])
  })

  it('重复 node-done（slug 已在 done 里）：判据不命中，零事件（幂等由判据承担）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: ['a'] })
    await judgeNow(hh, 'a')
    expect(hh.appends).toEqual([])
  })

  it('node-done 写失败（append 抛错）：不外溢；后续节点照写 node-done（宽松判据补齐）', async () => {
    const diag: ForgeDiagBase[] = []
    const appends: JudgeHarness['appends'] = []
    let failFirst = true
    const deps: RetroDoneJudgeDeps = {
      chainOf: () => ({ stateOf: () => stateWithDone(['a', 'b', 'c'], []) }),
      sessionAnchorOf: () => ({
        id: 'sess-anchor',
        append: (type: string, data: SessionEvent['data']) => {
          if (failFirst) {
            failFirst = false
            throw new Error('append boom')
          }
          appends.push({ type, data: data as ForgeScheduleEventPayload })
        },
      }),
      diag: (p) => diag.push(p),
    }
    const judge = createRetroDoneJudge(deps)
    // a 收口：node-done 写失败——warn 留痕不外抛
    expect(() => judge({ slug: 'a', projectKey: h.projectKey })).not.toThrow()
    expect(appends).toEqual([])
    expect(diag.some((p) => p.level === 'warn')).toBe(true)
    // b 收口：照写成功（宽松判据——done 缺项不阻后续写入）
    judge({ slug: 'b', projectKey: h.projectKey })
    expect(appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'b' },
      },
    ])
  })

  it('node-done 写成功、紧随 stopped 写失败：warn 留痕不外溢（stopped 缺席，残态由建链门自愈）', async () => {
    const diag: ForgeDiagBase[] = []
    const appends: JudgeHarness['appends'] = []
    const deps: RetroDoneJudgeDeps = {
      chainOf: () => ({
        stateOf: () => stateWithDone(['a', 'b', 'c'], ['a', 'b']),
      }),
      sessionAnchorOf: () => ({
        id: 'sess-anchor',
        append: (type: string, data: SessionEvent['data']) => {
          if ('action' in data && data.action === 'stopped')
            throw new Error('append stopped failed')
          appends.push({ type, data: data as ForgeScheduleEventPayload })
        },
      }),
      diag: (p) => diag.push(p),
    }
    const judge = createRetroDoneJudge(deps)
    expect(() => judge({ slug: 'c', projectKey: h.projectKey })).not.toThrow()
    expect(appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'c' },
      },
    ])
    expect(diag.some((p) => p.level === 'warn')).toBe(true)
  })
})

describe('createRetroDoneJudge · 零动作径', () => {
  it('链 open 为假（无编排/已停止）：零动作零事件', async () => {
    const hh = makeJudge()
    hh.setHandle(
      applyForgeScheduleEvent(stateOf(['a', 'b', 'c']), {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-9',
          slugs: ['a', 'b', 'c'],
          reason: 'timeout',
        },
      }),
    )
    await judgeNow(hh, 'a')
    expect(hh.appends).toEqual([])
    expect(hh.diag).toEqual([])
  })

  it('链外容器的 retro-done：零动作零事件', async () => {
    const hh = makeJudge()
    await judgeNow(hh, 'outside')
    expect(hh.appends).toEqual([])
    expect(hh.diag).toEqual([])
  })

  it('读缝缺席（句柄未就绪）：warn 一次后静默（不刷屏）', async () => {
    const hh = makeJudge()
    hh.setHandle(undefined)
    await judgeNow(hh, 'a')
    hh.judge({ slug: 'a', projectKey: h.projectKey })
    expect(hh.appends).toEqual([])
    expect(hh.diag).toHaveLength(1)
    expect(hh.diag[0]!.level).toBe('warn')
  })

  it('会话锚缺席：warn 一次后静默', () => {
    const diag: ForgeDiagBase[] = []
    const deps: RetroDoneJudgeDeps = {
      chainOf: () => ({ stateOf: () => stateOf(['a']) }),
      sessionAnchorOf: () => undefined,
      diag: (p) => diag.push(p),
    }
    createRetroDoneJudge(deps)({ slug: 'a', projectKey: 'p' })
    expect(diag).toHaveLength(1)
    expect(diag[0]!.level).toBe('warn')
  })
})

// ─────────────────────────── 同步性（AC 三.2） ───────────────────────────

describe('createRetroDoneJudge · 同步性', () => {
  it('行为判据：真实落库返回后不排微任务，node-done 已写入（异步化即红）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b'], done: [] })
    await judgeNow(hh, 'a')
    // judgeNow 返回处零微任务排空——此刻断言即终态
    expect(hh.appends).toEqual([
      {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'a' },
      },
    ])
  })

  it('结构 pin：createRetroDoneJudge 函数体内无 await / async / .then（源码文本判定）', () => {
    const file = fileURLToPath(
      new URL('../../host/schedule/chain.ts', import.meta.url),
    )
    const source = readFileSync(file, 'utf-8')
    const start = source.indexOf('export function createRetroDoneJudge')
    expect(start).toBeGreaterThanOrEqual(0)
    // 截取从函数声明到文件末（createRetroDoneJudge 是文件最后一个导出——截取段即其函数体全域）
    const body = source.slice(start).split('\n// ─')[0] ?? source.slice(start)
    const stripped = body
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '') // 剥注释防误报
    expect(stripped).not.toMatch(/\bawait\b/)
    expect(stripped).not.toMatch(/\basync\b/)
    expect(stripped).not.toMatch(/\.then\(/)
  })
})

// ─────────────────────────── 节点收口通知（接力指令改在可执行时点送达） ───────────────────────────

describe('createRetroDoneJudge · 节点收口通知（写事件的同一写点发消息）', () => {
  it('链头收口且链未结束：通知恰一条，指名下一节点与派发口径；事件照写', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    await judgeNow(hh, 'a')
    expect(hh.notices).toHaveLength(1)
    const notice = hh.notices[0]!
    expect(notice.role).toBe('user')
    expect(notice.source).toEqual({
      kind: 'forge-schedule',
      chainId: 'chain-9',
      form: 'notice',
      summary: '编排链节点已收口：a → 下一节点 b',
    })
    const text = notice.content.map((c) => c.text).join('\n')
    expect(text).toContain('节点 a 已收口')
    expect(text).toContain('立即对下一节点 b 执行 dispatch_task')
    expect(text).toContain('未拆解先拆解再派发')
    expect(hh.appends.map((a) => a.data.action)).toEqual(['node-done'])
  })

  it('链内最后一个未收口节点收口：通知为链完成通知（带 chainId 与全部节点），事件含 stopped', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: ['a', 'b'] })
    await judgeNow(hh, 'c')
    expect(hh.notices).toHaveLength(1)
    const notice = hh.notices[0]!
    expect(notice.source.summary).toBe('编排链已全部完成：a → b → c')
    const text = notice.content.map((c) => c.text).join('\n')
    expect(text).toContain('编排链已全部完成')
    expect(text).toContain('chain-9')
    expect(text).toContain('a → b → c')
    expect(text).toContain('整链收尾')
    expect(hh.appends.map((a) => a.data.action)).toEqual([
      'node-done',
      'stopped',
    ])
  })

  it('乱序收口（后继先于链头）：下一节点取链头（首个未收口），不是「本容器之后」', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    await judgeNow(hh, 'b')
    expect(hh.notices).toHaveLength(1)
    expect(hh.notices[0]!.source.summary).toBe(
      '编排链节点已收口：b → 下一节点 a',
    )
  })

  it('下一节点通知文案整句逐字等于 chain.ts 既有文案（回归锚——措辞漂移即红）', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: [] })
    await judgeNow(hh, 'a')
    expect(hh.notices).toHaveLength(1)
    expect(hh.notices[0]!.content.map((c) => c.text).join('')).toBe(
      '编排链节点 a 已收口。立即对下一节点 b 执行 dispatch_task 启动任务循环（未拆解先拆解再派发，已拆解直接派发；该节点的循环已在跑则无需重复派发）。',
    )
  })

  it('重复 node-done（slug 已在 done 里）：零事件零通知', async () => {
    const hh = makeJudge({ slugs: ['a', 'b', 'c'], done: ['a'] })
    await judgeNow(hh, 'a')
    expect(hh.appends).toEqual([])
    expect(hh.notices).toEqual([])
  })

  it('通知缝抛错：事件已写入不受影响，warn 留痕不外溢', async () => {
    const hh = makeJudge({
      slugs: ['a', 'b', 'c'],
      done: [],
      notify: () => {
        throw new Error('followup down')
      },
    })
    await judgeNow(hh, 'a')
    expect(hh.appends.map((a) => a.data.action)).toEqual(['node-done'])
    expect(
      hh.diag.some(
        (d) =>
          d.level === 'warn' &&
          String(d.message).includes('节点收口通知发送失败') &&
          String(d.message).includes('followup down'),
      ),
    ).toBe(true)
  })

  it('通知缝缺席：事件照写，warn 一次后静默（两次收口只留一条告警）', async () => {
    const hh = makeJudge({
      slugs: ['a', 'b', 'c'],
      done: [],
      notify: null,
    })
    await judgeNow(hh, 'b')
    await judgeNow(hh, 'c')
    expect(hh.appends.map((a) => a.data.action)).toEqual([
      'node-done',
      'node-done',
    ])
    expect(
      hh.diag.filter((d) => String(d.message).includes('通知缝缺席')),
    ).toHaveLength(1)
  })
})

describe('createChainNoticeSender · 经 agents 注册表向链 owner 会话发消息', () => {
  interface FollowupCall {
    readonly sessionId: string
    readonly message: UserMessage
  }

  function message(text: string): ForgeScheduleNoticeMessage {
    return {
      id: MessageId('m-1'),
      role: 'user',
      content: [{ type: 'text', text }],
      source: {
        kind: 'forge-schedule',
        chainId: 'chain-9',
        form: 'notice',
        summary: text,
      },
    }
  }

  it('注册表在场：按 owner 会话 id 现取 agent 并以接收者绑定调用 followup（不走 steer）', () => {
    const calls: FollowupCall[] = []
    const sender = createChainNoticeSender({
      agentsOf: () => ({
        get: (id: string) =>
          ({
            followup(m: UserMessage): void {
              calls.push({ sessionId: id, message: m })
            },
          }) as Agent,
      }),
    })
    sender({ id: 'owner-1' }, message('下一节点'))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.sessionId).toBe('owner-1')
    expect(calls[0]!.message.content[0]).toMatchObject({ text: '下一节点' })
  })

  it('注册表每次调用现查不缓存（AGENTS 1.6）：换注册表后下一次发往新注册表', () => {
    const seen: string[] = []
    let registry: AgentLookupFace | undefined = {
      get: () =>
        ({
          followup(_m: UserMessage): void {
            seen.push('old')
          },
        }) as Agent,
    }
    const sender = createChainNoticeSender({
      agentsOf: () => (registry === undefined ? undefined : registry),
    })
    sender({ id: 'owner-1' }, message('一'))
    registry = {
      get: () =>
        ({
          followup(_m: UserMessage): void {
            seen.push('new')
          },
        }) as Agent,
    }
    sender({ id: 'owner-1' }, message('二'))
    expect(seen).toEqual(['old', 'new'])
  })

  it('agent 只有 steer 面无 followup 面：不 steer 当前回合，warn 留痕', () => {
    const diag: ForgeDiagBase[] = []
    let steered = 0
    const sender = createChainNoticeSender({
      agentsOf: () => ({
        get: () =>
          ({
            steer(_m: UserMessage): void {
              steered += 1
            },
          }) as Agent,
      }),
      diag: (p) => diag.push(p),
    })
    sender({ id: 'owner-1' }, message('下一节点'))
    expect(steered).toBe(0)
    expect(diag).toHaveLength(1)
    expect(diag[0]!.level).toBe('warn')
    expect(String(diag[0]!.message)).toContain('无 followup 面')
  })

  it('降级三态均 warn 不抛：会话无 id / 注册表不在场 / agent 无 followup 面', () => {
    const diag: ForgeDiagBase[] = []
    let registry: AgentLookupFace | undefined = undefined
    const sender = createChainNoticeSender({
      agentsOf: () => registry,
      diag: (p) => diag.push(p),
    })
    const msg = message('x')
    expect(() => sender(undefined, msg)).not.toThrow()
    expect(() => sender({ id: '' }, msg)).not.toThrow()
    registry = { get: () => ({}) as Agent }
    expect(() => sender({ id: 'owner-1' }, msg)).not.toThrow()
    expect(diag).toHaveLength(3)
    for (const d of diag) expect(d.level).toBe('warn')
  })
})

// ─────────────────────────── 装配注穿（default-assembly onRetroDone） ───────────────────────────

describe('assembleTaskLoopServices · onRetroDone 注穿', () => {
  it('config.onRetroDone 传入后 retro-done 落行触发钩子', async () => {
    const seen: CheckpointRow[] = []
    const services = assembleTaskLoopServices({
      home: mkdtempSync(join(tmpdir(), 'task-loop-hook-home-')),
      dbFile: ':memory:',
      onRetroDone: (row) => seen.push(row),
    })
    expect(services).toBeInstanceOf(Object)
    await append(services!.checkpoints, 'alpha', 'retro-done')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.slug).toBe('alpha')
    services!.dispose()
  })
})
