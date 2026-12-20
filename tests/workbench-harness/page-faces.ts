// 页面装配场景夹具读面（仅测试目录——替身不进 plugins/forge 产物）：
// 最小三域数据 + 项目跟随面，让 'page' 场景呈现真实块装配与四态降级路径。
// follow 流 = 单帧基线后收束（帧只作失效信号——快照重取共用请求序号守卫）。
// 竞态夹具（任务 28）：双项目 + 按项目延迟响应——项目 B 读面延迟 600ms、项目 A 60ms，
// 供 Playwright 验「切换期间既有展示面冻结不闪空 + 迟到的过时响应被请求序号作废」。
// 键集对账（wire-captures.test.ts）：本文件读面响应键集须与 wire-captures/*.json
// 采集形态逐字段对账——改形态先重采集，不为绿手写漂移形态。
import type { WorkbenchHandles } from '../../plugins/forge/ui/workbench/page/data/faces.js'
import type { SessionHeroPort } from '../../plugins/forge/ui/workbench/ports/session-hero.js'
import type { WorkbenchSpecCardDto } from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'
import type {
  SessionTaskLinkCard,
  TaskCard,
  TaskDetail,
  TaskRecordEntry,
} from '@dsh-forge/lib-api/dto/forge'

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

// ── follow 帧风暴与 RPC 计数夹具（性能取证——替身只落测试目录）────────────────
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
  setBugsFailure(fail: boolean): void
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
// ?bugs-fail=1：夹具 bugs 读面自挂载起持续失败（请求风暴取证；开关语义登记见本目录 README）
const BUGS_FAIL_QUERY =
  typeof globalThis.location === 'object' && globalThis.location !== null
    ? new URLSearchParams(globalThis.location.search).get('bugs-fail') === '1'
    : false
let bugsFailureOn = BUGS_FAIL_QUERY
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
    setBugsFailure: (fail) => {
      bugsFailureOn = fail
    },
    rpcLog: () => [...rpcRows],
    resetRpcLog: () => {
      rpcRows.length = 0
    },
    framesConsumed: () => framesConsumed,
  }
}

// ── 真实 wire 形态夹具：宿主 forgeTasks.detail 的 records 不带 acceptanceCriteria，
// 判据在 detail 出参顶层（lib-api dto/forge 契约类型同形，satisfies 不手写镜像）。
// ?wire-shape=real 开启；?delayed=1 时读面延迟 400ms 到达，复现「挂载时无数据、随后到达」时序。
// 键集对账形态（wire-captures.test.ts）：expert/priority/sourceTask 等宿主恒出键不可删——
// 删除即对账红（capture 恒在键必须呈现）。
const harnessParams =
  typeof globalThis.location === 'object' && globalThis.location !== null
    ? new URLSearchParams(globalThis.location.search)
    : new URLSearchParams()
const WIRE_REAL_SHAPE = harnessParams.get('wire-shape') === 'real'
const WIRE_ARRIVAL_DELAY_MS = 400

const WIRE_TASK: TaskCard = {
  taskId: 'wire-t1',
  slug: 'forge-workbench-panorama',
  localId: '3.1',
  title: '页面装配（真实 wire 形态夹具）',
  taskType: 'feature',
  expert: 'main',
  taskStatus: 'in_progress',
  prerequisites: [],
  sessionCount: 1,
  // list 读面加性扩面（与 TaskDetail 同源同形——装配零 detail 后连线视图取数源）
  acceptanceCriteria: ['四块区位排布（夹具）'],
  sessionIds: ['s-wire-fx'],
  containerSlug: 'forge-workbench-panorama',
}

// 宿主 submit 记录行同形（TaskRecordEntry 列面无 acceptanceCriteria/summary 判据键——
// 判据不在 records 列面，逐项核验归定义侧镜像面；loopSourced 恒出——S3 循环领取标记）
const WIRE_RECORD: TaskRecordEntry = {
  verb: 'submit',
  loopSourced: false,
  actor: 'plugin-tool',
  createdAt: '2026-12-19T09:00:00+08:00',
}

const WIRE_SESSION: SessionTaskLinkCard = {
  taskId: 'wire-t1',
  slug: 'forge-workbench-panorama',
  localId: '3.1',
  title: '页面装配（真实 wire 形态夹具）',
  taskStatus: 'in_progress',
  sessionId: 's-wire-fx',
  source: 'record',
}

function wireTaskDetail(): TaskDetail {
  return {
    ...WIRE_TASK,
    // 宿主 detail 出方 container 仅 {slug}（kind/title 不水化——lib-api 镜像同形）
    container: { slug: 'forge-workbench-panorama' },
    brief: '页面装配（真实 wire 形态夹具——宿主 detail 恒出 brief/scope）',
    scope: { modified: [] },
    breaking: false,
    complexity: 'medium',
    createdAt: '2026-12-18T09:00:00+08:00',
    updatedAt: '2026-12-19T09:00:00+08:00',
    records: [WIRE_RECORD],
    waitingOnMe: [],
    sessions: [WIRE_SESSION],
    actualFiles: [],
    allowedTransitions: [],
    refs: [],
    acceptanceCriteria: ['四块区位排布（夹具）'],
    priority: 'P1',
    sourceTask: { slug: 'forge-workbench-panorama', localId: '3.1' },
  }
}

async function wireArrivalDelay(): Promise<void> {
  if (harnessParams.get('delayed') !== '1') return
  await sleep(WIRE_ARRIVAL_DELAY_MS)
}

function markWireRealLoaded(): void {
  if (typeof document === 'undefined') return
  const anchor = document.createElement('div')
  anchor.setAttribute('data-dswf-wire-real-loaded', '')
  document.body.append(anchor)
}

export function fixtureSessionHero(bound: boolean): SessionHeroPort {
  const snapshot = { sessionId: bound ? 'fixture-session' : null, bound }
  return {
    subscribe: () => () => undefined,
    snapshotOf: () => snapshot,
    startForProject: () => Promise.resolve(),
    startWithPicker: () => Promise.resolve(),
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
        {
          dirKey: 'forgeDir',
          label: '文档位置',
          path: 'Z:\\fixture\\.forge',
          reachable: true,
        },
        {
          dirKey: 'worktrees',
          label: 'Worktree根目录',
          path: 'Z:\\fixture\\wt',
          reachable: true,
        },
        {
          dirKey: 'workspaceRoot',
          label: 'forge 根',
          path: 'Z:\\fixture\\forge',
          reachable: true,
        },
        {
          dirKey: 'knowledge.root',
          label: '知识库根',
          path: 'Z:\\missing\\kb',
          reachable: false,
        },
      ],
    },
    specs: {
      list: async ({ projectId }) =>
        countRpc('forgeSpecs', 'list', async () => {
          await sleep(readDelay('forgeSpecs.list', projectId))
          return cardsOf(projectId)
        }),
      roadmaps: async () =>
        countRpc('forgeSpecs', 'roadmaps', async () => {
          // ?roadmap-storm=1：真实规模样本（≥ 20 行）——调用计数断言用（N+1 拦截）；
          // 默认单行保持既有视觉/几何夹具不变。
          if (harnessParams.get('roadmap-storm') === '1') {
            return Array.from({ length: 24 }, (_unused, index) => ({
              slug: `storm-rm-${index + 1}`,
              title: `风暴 Roadmap ${index + 1}（夹具）`,
              brief: `简介 ${index + 1}`,
              acJson: [
                { id: `AC-${index + 1}`, criterion: `判据 ${index + 1}` },
              ],
              roadmapStatus: index % 2 === 0 ? 'in_progress' : 'completed',
              milestones: [
                {
                  id: `storm-ms-${index + 1}`,
                  seq: 1,
                  title: `里程碑 ${index + 1}`,
                  milestoneStatus: 'in_progress',
                },
              ],
            }))
          }
          return [
            {
              slug: 'forge-workbench',
              title: 'Forge 工作台（夹具）',
              brief: '整页工作台：骨架、布局与 M2 全景（夹具）',
              acJson: [
                { id: 'AC-1', criterion: '整页承载骨架（夹具）' },
                { id: 'AC-2', criterion: '四块区位排布（夹具）' },
              ],
              roadmapStatus: 'in_progress',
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
            },
          ]
        }),
      roadmapDetail: async (q) =>
        countRpc('forgeSpecs', 'roadmapDetail', async () => ({
          roadmap: {
            slug: q.slug,
            title: 'Forge 工作台（夹具）',
            brief: '整页工作台：骨架、布局与 M2 全景（夹具）',
            acJson: [
              { id: 'AC-1', criterion: '整页承载骨架（夹具）' },
              { id: 'AC-2', criterion: '四块区位排布（夹具）' },
            ],
            roadmapStatus: 'in_progress',
          },
          milestones: [
            {
              id: 'fm-1',
              seq: 1,
              title: 'M1 骨架与布局',
              acJson: [],
              milestoneStatus: 'completed',
            },
            {
              id: 'fm-2',
              seq: 2,
              title: 'M2 概览与 Spec 详情',
              acJson: [],
              milestoneStatus: 'in_progress',
            },
          ],
        })),
      // 真实形态回归锚：真实登记册副本 M2 实测 DTO 形态——UUID 里程碑、判据文本直出
      //（无 address）、对齐判定全 uncovered、所挂 Spec 带 Goals/AC 全文。
      milestoneDetail: async () => ({
        milestoneId: '192a1bc6-f729-40f0-b8e0-b85f7ca47a67',
        roadmapSlug: 'forge-workbench',
        milestone: {
          seq: 2,
          title: 'M2 全景与下钻',
          milestoneStatus: 'in_progress',
        },
        specs: [
          {
            slug: 'forge-workbench-panorama',
            title: 'Forge 工作台 M2：全景与下钻',
            specStatus: 'awaiting_acceptance',
            goals: [
              {
                acs: [
                  { criterion: '顶栏为面包屑 Forge › 项目名称 › Spec slug' },
                  { criterion: '点「Forge」或项目名称回到项目概览' },
                ],
              },
              {
                acs: [
                  {
                    criterion:
                      '主区自上而下为三行：Roadmap 全景、Spec 列表与需关注、缺陷',
                  },
                ],
              },
            ],
          },
        ],
        acAlignment: [
          {
            criterion:
              '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
            status: 'uncovered' as const,
          },
          {
            criterion:
              '工作台跟随项目列表当前绑定的项目，项目概览展示 Roadmap 与里程碑的简介状态和 AC、Spec 列表、需关注与缺陷列表。',
            status: 'uncovered' as const,
          },
          {
            criterion:
              '可深入查看任一 Spec 的基本信息与关联文档、Goal、任务执行态与 Spec 级复盘，全程不触发页面级切换。',
            status: 'uncovered' as const,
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
        root: [
          {
            name: 'spec.md',
            kind: 'file' as const,
            dangling: false,
            absPath: 'Z:/fixture/.forge/specs/forge-workbench-panorama/spec.md',
          },
        ],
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
          goals: [
            {
              title: '页面装配',
              brief: '页面装配读面装配（夹具）',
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
      list: async () => {
        if (!WIRE_REAL_SHAPE) return []
        return countRpc('forgeTasks', 'list', async () => {
          await wireArrivalDelay()
          markWireRealLoaded()
          return [WIRE_TASK]
        })
      },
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
      detail: async (_q) => {
        if (!WIRE_REAL_SHAPE) throw new Error('not used')
        return countRpc('forgeTasks', 'detail', async () => {
          await wireArrivalDelay()
          return wireTaskDetail()
        })
      },
      follow: followFrames,
    },
    bugs: {
      workbenchPage: (_query) =>
        countRpc('forgeBugs', 'workbenchPage', async () => {
          if (bugsFailureOn) throw new Error('fixture bugs read failure')
          return {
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
          }
        }),
      list: async () => [],
      get: async (_q) => {
        throw new Error('fixture bugs get not used')
      },
    },
    sessionSummary: {
      summaryOf: (sessionId) => ({ title: sessionId, ended: false }),
    },
    openDocument: {
      openDocument: (request) => {
        if (typeof document !== 'undefined') {
          let anchor = document.querySelector('[data-dswf-fixture-open-doc]')
          if (anchor === null) {
            anchor = document.createElement('div')
            anchor.setAttribute('data-dswf-fixture-open-doc', '')
            document.body.append(anchor)
          }
          anchor.setAttribute(
            'data-dswf-fixture-open-doc-request',
            JSON.stringify(request),
          )
        }
        if (request.sessionId === '')
          throw new Error('在屏会话缺席——文档不打开')
        if (
          !/^[a-zA-Z]:[\\/]/.test(request.path) &&
          !/^[/\\]/.test(request.path)
        )
          throw new Error('文档路径未解析为绝对路径——文档不打开')
      },
    },
  }
}
