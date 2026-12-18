// 页面装配场景夹具读面（仅测试目录——替身不进 plugins/forge 产物）：
// 最小三域数据 + 项目跟随面，让 'page' 场景呈现真实块装配与四态降级路径。
// follow 流 = 单帧基线后收束（帧只作失效信号——快照重取共用请求序号守卫）。
// 竞态夹具（任务 28）：双项目 + 按项目延迟响应——项目 B 读面延迟 600ms、项目 A 60ms，
// 供 Playwright 验「切换期间既有展示面冻结不闪空 + 迟到的过时响应被请求序号作废」。
import type { WorkbenchHandles } from '../../plugins/forge/ui/workbench/page/data/faces.js'
import type { WorkbenchSpecCardDto } from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'

const SPEC_CARDS: readonly WorkbenchSpecCardDto[] = [
  {
    slug: 'forge-workbench-panorama',
    title: '工作台 M2：概览与 Spec 详情',
    specStatus: 'in_progress',
    goalCount: 11,
    acCount: 61,
    updatedAt: '2026-12-16T21:28:35+08:00',
    milestone: {
      title: 'M2 概览与 Spec 详情',
      seq: 2,
      roadmapTitle: 'forge-workbench',
    },
  },
  {
    slug: 'forge-workbench-milestone-ops',
    title: '里程碑操作（夹具）',
    specStatus: 'awaiting_acceptance',
    goalCount: 6,
    acCount: 18,
    updatedAt: '2026-12-15T18:00:00+08:00',
    milestone: {
      title: 'M2 概览与 Spec 详情',
      seq: 2,
      roadmapTitle: 'forge-workbench',
    },
  },
  {
    slug: 'forge-workbench-detached',
    title: '未挂里程碑 Spec（夹具）',
    specStatus: 'draft',
    goalCount: 2,
    acCount: 5,
    updatedAt: '2026-12-14T09:00:00+08:00',
  },
  {
    slug: 'forge-workbench-orphan-rm',
    title: '孤儿 Roadmap Spec（夹具）',
    specStatus: 'completed',
    goalCount: 3,
    acCount: 9,
    updatedAt: '2026-12-13T09:00:00+08:00',
    milestone: {
      title: '发布流水线',
      seq: 1,
      roadmapTitle: 'forge-npm-publish',
    },
  },
  {
    slug: 'forge-workbench-page-shell',
    title: 'Forge 整页承载骨架',
    specStatus: 'completed',
    goalCount: 4,
    acCount: 12,
    updatedAt: '2026-12-15T10:00:00+08:00',
    milestone: {
      title: 'M1 骨架与布局',
      seq: 1,
      roadmapTitle: 'forge-workbench',
    },
  },
]

const RACE_PROJECT_B = 'fixture-project-b'

const SPEC_CARDS_B: readonly WorkbenchSpecCardDto[] = [
  {
    slug: 'race-b-spec-1',
    title: '竞态项目 B Spec（夹具）',
    specStatus: 'in_progress',
    goalCount: 1,
    acCount: 2,
    updatedAt: '2026-12-16T08:00:00+08:00',
    milestone: {
      title: 'B 里程碑（夹具）',
      seq: 1,
      roadmapTitle: 'forge-workbench',
    },
  },
]

// 竞态时序：项目 B 读面显著慢于项目 A——「A→B→快速回 A」后 B 的迟到响应必然晚于 A 结算。
const LIST_DELAY_MS: Readonly<Record<string, number>> = {
  'fixture-project': 60,
  [RACE_PROJECT_B]: 600,
}

const PROJECT_A = 'fixture-project'

let currentProjectId = PROJECT_A
const projectListeners = new Set<() => void>()

export function setFixtureProject(projectId: string): void {
  if (currentProjectId === projectId) return
  currentProjectId = projectId
  for (const listener of projectListeners) listener()
}

function cardsOf(projectId: string): readonly WorkbenchSpecCardDto[] {
  return projectId === RACE_PROJECT_B ? SPEC_CARDS_B : SPEC_CARDS
}

function delayOf(projectId: string): number {
  return LIST_DELAY_MS[projectId] ?? 0
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms)
  })
}

// ── follow 帧风暴与 RPC 计数夹具（disc-22 性能取证——替身只落测试目录）────────────────
// 帧推送：pendingFrames 计数 + 单 waiter——pushFixtureFrames(n) 把 n 帧排入两个 follow 流
//（specs/tasks 同队列）；RPC 计数：包一层计时读面；延迟覆盖：setFixtureReadDelay 供测试
// 制造「帧在在途读未返回时到达」的密集场景。
interface FixtureRpcRow {
  readonly ns: string
  readonly method: string
  readonly ms: number
}

interface FixturePerfHooks {
  pushFrames(count: number): void
  setReadDelay(ns: string, ms: number): void
  rpcLog(): readonly FixtureRpcRow[]
  resetRpcLog(): void
  framesConsumed(): number
}

declare global {
  interface Window {
    __fixturePerf?: FixturePerfHooks
  }
}

const rpcRows: FixtureRpcRow[] = []
const readDelayOverride = new Map<string, number>()
let framesConsumed = 0
const frameWaiters = new Set<(frames: number) => void>()

export function pushFixtureFrames(count: number): void {
  for (const waiter of frameWaiters) waiter(count)
}

function readDelay(ns: string, projectId: string): number {
  return readDelayOverride.get(ns) ?? delayOf(projectId)
}

async function countRpc<T>(
  ns: string,
  method: string,
  run: () => Promise<T>,
): Promise<T> {
  const t0 = Date.now()
  try {
    return await run()
  } finally {
    rpcRows.push({ ns, method, ms: Date.now() - t0 })
  }
}

function followFrames(): AsyncGenerator<{ seq?: number }> {
  return (async function* (): AsyncGenerator<{ seq?: number }> {
    let seq = 0
    let localPending = 0
    yield { seq: seq++ }
    for (;;) {
      if (localPending === 0) {
        await new Promise<void>((resolve) => {
          frameWaiters.add((frames) => {
            localPending += frames
            resolve()
          })
        })
      } else {
        localPending -= 1
        framesConsumed += 1
        yield { seq: seq++ }
      }
    }
  })()
}

if (typeof window !== 'undefined') {
  window.__fixturePerf = {
    pushFrames: (count) => pushFixtureFrames(count),
    setReadDelay: (ns, ms) => {
      readDelayOverride.set(ns, ms)
    },
    rpcLog: () => [...rpcRows],
    resetRpcLog: () => {
      rpcRows.length = 0
    },
    framesConsumed: () => framesConsumed,
  }
}

export function fixtureHandles(): WorkbenchHandles {
  return {
    diag: (payload) => {
      // 夹具诊断面：经 data-dswf-fixture-diag 锚暴露最近一条（所见即所得）
      if (typeof document !== 'undefined') {
        document
          .querySelectorAll('[data-dswf-fixture-diag]')
          .forEach((el) => el.remove())
        const anchor = document.createElement('div')
        anchor.setAttribute('data-dswf-fixture-diag', payload.event)
        anchor.textContent = `${payload.level}:${payload.event}:${payload.message}`
        document.body.append(anchor)
      }
    },
    projectFollow: {
      current: () => ({ projectId: currentProjectId }),
      subscribe: (listener) => {
        projectListeners.add(listener)
        return () => {
          projectListeners.delete(listener)
        }
      },
    },
    projects: {
      list: async () => [
        { id: PROJECT_A, name: 'dsh-forge（夹具）' },
        { id: RACE_PROJECT_B, name: '竞态项目 B（夹具）' },
      ],
    },
    dirs: {
      facts: async () => [
        { label: '文档位置', path: 'Z:\\fixture\\.forge', reachable: true },
        { label: 'Worktree根目录', path: 'Z:\\fixture\\wt', reachable: true },
        { label: 'forge 根', path: 'Z:\\fixture\\forge', reachable: true },
        { label: '知识库根', path: 'Z:\\missing\\kb', reachable: false },
      ],
    },
    specs: {
      list: async ({ projectId }) =>
        countRpc('forgeSpecs', 'list', async () => {
          await sleep(readDelay('forgeSpecs.list', projectId))
          return cardsOf(projectId)
        }),
      roadmaps: async () =>
        countRpc('forgeSpecs', 'roadmaps', async () => [
          {
            slug: 'forge-workbench',
            title: 'Forge 工作台（夹具）',
            roadmapStatus: 'in_progress',
          },
        ]),
      roadmapDetail: async (q) => ({
        roadmap: {
          slug: q.slug,
          title: 'Forge 工作台（夹具）',
          brief: '整页工作台：骨架、布局与 M2 全景（夹具）',
          acJson: [
            { id: 'AC-1', criterion: '整页承载骨架（夹具）' },
            { id: 'AC-2', criterion: '四块区位排布（夹具）', address: 'M1' },
          ],
          roadmapStatus: 'in_progress',
        },
        milestones: [
          {
            id: 'fm-1',
            seq: 1,
            title: 'M1 骨架与布局',
            milestoneStatus: 'completed',
          },
          {
            id: 'fm-2',
            seq: 2,
            title: 'M2 概览与 Spec 详情',
            milestoneStatus: 'in_progress',
          },
        ],
      }),
      milestoneDetail: async () => ({
        milestoneId: 'fm-2',
        roadmapSlug: 'forge-workbench',
        milestone: {
          seq: 2,
          title: 'M2 概览与 Spec 详情',
          milestoneStatus: 'in_progress',
        },
        specs: [],
        acAlignment: [
          {
            criterion: '整页承载骨架（夹具）',
            status: 'covered' as const,
            specSlug: 'forge-workbench-panorama',
          },
        ],
      }),
      pendingDecisions: async () => [
        {
          kind: 'roadmap' as const,
          roadmapSlug: 'forge-workbench',
          roadmapTitle: 'Forge 工作台（夹具）',
        },
        {
          kind: 'spec' as const,
          specSlug: 'forge-workbench-milestone-ops',
          specTitle: '里程碑操作（夹具）',
        },
      ],
      docTree: async () => ({
        root: [{ name: 'spec.md', kind: 'file' as const, dangling: false }],
        registered: 1,
        dangling: 0,
        countLabel: '1 篇在册 · 0 篇悬空',
      }),
      detail: async (q) => {
        const card = [...SPEC_CARDS, ...SPEC_CARDS_B].find(
          (spec) => spec.slug === q.slug,
        )
        if (card === undefined) throw new Error(`spec 不存在：${q.slug}`)
        return {
          ...card,
          tiers: [] as string[],
          createdAt: '2026-12-14T09:00:00+08:00',
          goals: [
            {
              title: '页面装配',
              acs: [
                { criterion: '四块区位排布（夹具）' },
                { criterion: '服务缺席降级（夹具）' },
              ],
            },
          ],
        }
      },
      follow: followFrames,
    },
    tasks: {
      list: async () => [],
      graph: async () => [],
      reviewTimeline: async () => ({ entries: [] }),
      checkpointRead: async () => ({
        marks: [],
        metrics: {
          firstPassRate: 0,
          reworkRatio: 0,
          reviewWaves: 0,
          fixDensity: 0,
        },
        counts: { tasks: 0, settled: 0, blocked: 0, bugs: 0 },
      }),
      detail: async () => {
        throw new Error('not used')
      },
      follow: followFrames,
    },
    bugs: {
      workbenchPage: async () => ({
        total: 0,
        unfilteredTotal: 0,
        rows: [],
        sourceOptions: [],
        stats: {
          recurrenceChains: [],
          pending: {
            unclosed: 0,
            open: 0,
            unresolved: 0,
            recurrenceUnclosed: 0,
          },
          errorTypes: [],
        },
      }),
      list: async () => [],
    },
    sessionSummary: {
      summaryOf: (sessionId) => ({ title: sessionId, ended: false }),
    },
    openDocument: {
      openDocument: () => undefined,
    },
  }
}
