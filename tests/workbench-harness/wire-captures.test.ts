// wire-captures 键集对账（家族拦截）：夹具读面响应键集 ↔ wire-captures/*.json 真机采集
// 逐字段对账（只比键不比值，嵌套递归）——拦「独立壳夹具全绿、真实链路红」家族
// （wire 缺 source / 夹具漂移 / records 字段错位 / milestoneDetail 旧形态）。
//
// 判定规则（capture = 事实源，键集以宿主出方为准）：
// · Rule A 夹具键 ⊆ capture 键——夹具写出宿主从不发的键即红（宽可选 DTO 手写漂移面）；
// · Rule B capture 携带键夹具该位非空集时必须呈现——夹具缺宿主出过的键即红；
// · capture 数组 = 元素对象键并集（键集投影跨全元素合并，每键一次）——单元素投影的
//   Rule B 假阳性（首元素可选键呈恒出假象）与监测盲区（集合内恒出但首元素不带）由此消除；
//   并集剥除行级计数，恒出判据以「集合内出现」为准；夹具该位为空集时 Rule B 跳过
//   （无形态可对账，边界如实声明）；
// · 豁免键逐条带理由（见 RULE_A_EXTRA_EXEMPT / RULE_B_CONSTANT_EXEMPT），且每条豁免
//   带机械反向自证（exemptionSelfCheckViolations）：无豁免跑出的原始违例必须引用该键
//   路径——豁免在当前 capture/夹具下不再命中（僵尸豁免）即红，豁免表膨胀有机械复核。
// capture 自身经 WireLoose 投影 satisfies 契约类型（lib/api 宿主契约 / 客户端窄面 DTO）
// 防 capture 自身漂移——capture 为键集投影形态（标量 = 类型名占位），标量种别/词表校验
// 随值剥除不经编译面复核，结构面（必填键缺失/嵌套形态漂移）仍编译红。
// capture 为键集投影形态（对象留键、数组跨元素键并集、标量记类型名），采集经
// node scripts/capture-wire-faces.mjs（隔离宿主端点直调）；DTO 演进时重采集。
import { describe, expect, it } from 'vitest'
import type { BugCard, BugWorkbenchPage } from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ReviewTimelineDto,
  TaskCard,
  TaskDetail,
  TaskGraph,
} from '@dsh-forge/lib-api/dto/forge'
import type { DirFactRow, ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import type { WorktreeResolveResult } from '@dsh-forge/lib-api/dto/worktree'
import type {
  WorkbenchDocTreeDto,
  WorkbenchMilestoneDetailDto,
  WorkbenchPendingDecisionDto,
  WorkbenchRoadmapDetailDto,
  WorkbenchRoadmapRowDto,
  WorkbenchSpecCardDto,
  WorkbenchSpecDetailDto,
} from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'
import type { TaskDetailDto } from '../../plugins/task-loop/host/assembly/typert-remotes.js'
import {
  DIRS_CLIENT_DERIVED_KEYS,
  DIRS_WIRE_KEY_RENAME as DIRS_WIRE_KEY_RENAME_TABLE,
} from '../../plugins/forge/ui/workbench/ports/remote-faces.js'
import type {} from '../../plugins/forge/ui/typert-remote-contracts.js' // remote-faces 依赖的 forge wire 契约增广——测试程序须同入 program，否则 invokeRemote 返回值按基签名推导漂移
import bugsList from './wire-captures/bugs.list.json'
import bugsWorkbenchPage from './wire-captures/bugs.workbenchPage.json'
import dirsFacts from './wire-captures/dirs.facts.json'
import meta from './wire-captures/meta.json'
import projectsList from './wire-captures/projects.list.json'
import specsDetail from './wire-captures/specs.detail.json'
import specsDocTree from './wire-captures/specs.docTree.json'
import specsList from './wire-captures/specs.list.json'
import specsMilestoneDetail from './wire-captures/specs.milestoneDetail.json'
import specsPendingDecisions from './wire-captures/specs.pendingDecisions.json'
import specsRoadmapDetail from './wire-captures/specs.roadmapDetail.json'
import specsRoadmaps from './wire-captures/specs.roadmaps.json'
import tasksCheckpointRead from './wire-captures/tasks.checkpointRead.json'
import tasksDetail from './wire-captures/tasks.detail.json'
import tasksGraph from './wire-captures/tasks.graph.json'
import tasksList from './wire-captures/tasks.list.json'
import tasksReviewTimeline from './wire-captures/tasks.reviewTimeline.json'
import worktreeResolve from './wire-captures/worktree.resolve.json'

// ── capture satisfies 契约类型（防 capture 自身漂移；编译期钉住，引用保活）──────────

/**
 * 契约类型键面投影：标量 → 占位标量并集（capture 为键集投影形态——标量已是类型名占位，
 * 标量种别/词表校验随值剥除，结构面【必填键在场、对象/数组嵌套形态】保持编译期检查）
 */
type WireScalar = string | number | boolean
type WireLoose<T> = T extends boolean
  ? WireScalar
  : T extends number
    ? WireScalar
    : T extends string
      ? WireScalar
      : T extends readonly (infer Element)[]
        ? readonly WireLoose<Element>[]
        : T extends object
          ? { readonly [K in keyof T]: WireLoose<T[K]> }
          : T

const satisfiesPins = {
  specsList: specsList satisfies WireLoose<readonly WorkbenchSpecCardDto[]>,
  specsRoadmaps: specsRoadmaps satisfies WireLoose<
    readonly WorkbenchRoadmapRowDto[]
  >,
  specsRoadmapDetail:
    specsRoadmapDetail satisfies WireLoose<WorkbenchRoadmapDetailDto>,
  specsMilestoneDetail:
    specsMilestoneDetail satisfies WireLoose<WorkbenchMilestoneDetailDto>,
  specsPendingDecisions: specsPendingDecisions satisfies WireLoose<
    readonly WorkbenchPendingDecisionDto[]
  >,
  specsDocTree: specsDocTree satisfies WireLoose<WorkbenchDocTreeDto>,
  specsDetail: specsDetail satisfies WireLoose<WorkbenchSpecDetailDto>,
  tasksList: tasksList satisfies WireLoose<TaskCard[]>,
  tasksGraph: tasksGraph satisfies WireLoose<TaskGraph>,
  tasksReviewTimeline:
    tasksReviewTimeline satisfies WireLoose<ReviewTimelineDto>,
  tasksCheckpointRead:
    tasksCheckpointRead satisfies WireLoose<CheckpointReadDto>,
  // 宿主出方类型（task-loop @Remote detail 返回 TaskDetailDto）——capture 与宿主出方同形
  tasksDetailHost: tasksDetail satisfies WireLoose<TaskDetailDto>,
  bugsList: bugsList satisfies WireLoose<BugCard[]>,
  bugsWorkbenchPage: bugsWorkbenchPage satisfies WireLoose<BugWorkbenchPage>,
  projectsList: projectsList satisfies WireLoose<ProjectSummary[]>,
  dirsFacts: dirsFacts satisfies WireLoose<DirFactRow[]>,
  worktreeResolve: worktreeResolve satisfies WireLoose<WorktreeResolveResult>,
}
void satisfiesPins

// 已知镜像漂移负样例：lib-api TaskDetail.container 必填 kind/title，而宿主出方（与采集）
// container 仅 {slug}——本指令钉住该漂移在编译面可见；lib-api 镜像与宿主出方对齐后
// 此指令失效（tsc 报 unused directive）应随对齐一并移除。
// @ts-expect-error 已知镜像漂移：lib-api TaskDetail.container 必填 kind/title 而宿主出方（采集）仅 {slug}——对齐后本指令失效应移除
const _mirrorDriftPin = tasksDetail satisfies WireLoose<TaskDetail>
void _mirrorDriftPin

// ── 键集对账引擎 ─────────────────────────────────────────────────────────────────

/** 递归封闭 JSON 值（对账比较域——mapped type 形态，同 task-loop TaskRecordJsonValue 先例） */
type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [K in string]: JsonValue }

interface KeyBucket {
  readonly total: number
  readonly keys: ReadonlyMap<string, number>
}

interface ReconcileReport {
  readonly violations: readonly string[]
  /** 产生违例的键路径集合——豁免表机械反向自证的对账域 */
  readonly violationKeyPaths: ReadonlySet<string>
}

const keyBuckets = new Map<
  string,
  { total: number; keys: Map<string, number> }
>()

function collectBuckets(value: JsonValue, path: string): void {
  if (Array.isArray(value)) {
    for (const element of value) collectBuckets(element, path)
    return
  }
  if (value === null || typeof value !== 'object') return
  const bucket = keyBuckets.get(path) ?? {
    total: 0,
    keys: new Map<string, number>(),
  }
  bucket.total += 1
  for (const [key, sub] of Object.entries(value)) {
    bucket.keys.set(key, (bucket.keys.get(key) ?? 0) + 1)
    collectBuckets(sub, `${path}/${key}`)
  }
  keyBuckets.set(path, bucket)
}

function bucketsOf(value: JsonValue): Map<string, KeyBucket> {
  keyBuckets.clear()
  collectBuckets(value, '')
  return new Map(keyBuckets)
}

function normalize<T>(value: readonly T[] | T): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

/**
 * 逐字段键集对账：返回违例描述与涉事键路径（violationKeyPaths 空集语义 = 对账通过）。
 * extraExempt = Rule A 豁免键路径（`${path}/${key}`）；constantExempt = Rule B 豁免键路径。
 */
function reconcileKeys(
  fixture: JsonValue,
  capture: JsonValue,
  extraExempt: ReadonlySet<string>,
  constantExempt: ReadonlySet<string>,
): ReconcileReport {
  const fixtureBuckets = bucketsOf(fixture)
  const captureBuckets = bucketsOf(capture)
  const violations: string[] = []
  const violationKeyPaths = new Set<string>()
  // Rule A：夹具键 ⊆ capture 键
  for (const [path, fixtureBucket] of fixtureBuckets) {
    const captureBucket = captureBuckets.get(path)
    for (const [key] of fixtureBucket.keys) {
      const keyPath = `${path}/${key}`
      if (captureBucket === undefined) {
        if (!extraExempt.has(keyPath) && !extraExempt.has(path)) {
          violations.push(`夹具多余键 ${keyPath}（capture 该位无对象）`)
          violationKeyPaths.add(keyPath)
        }
        continue
      }
      if (!captureBucket.keys.has(key) && !extraExempt.has(keyPath)) {
        violations.push(`夹具多余键 ${keyPath}（capture 未携带）`)
        violationKeyPaths.add(keyPath)
      }
    }
  }
  // Rule B：capture 携带键（键并集投影后集合内出现过的键）夹具该位非空集时必须呈现
  // （夹具该位空集/缺席 = 跳过，无形态可对账，边界如实）
  for (const [path, captureBucket] of captureBuckets) {
    const fixtureBucket = fixtureBuckets.get(path)
    if (fixtureBucket === undefined) continue
    for (const [key] of captureBucket.keys) {
      const keyPath = `${path}/${key}`
      if (constantExempt.has(keyPath)) continue
      if (!fixtureBucket.keys.has(key)) {
        violations.push(`capture 携带键 ${keyPath} 夹具该位缺失`)
        violationKeyPaths.add(keyPath)
      }
    }
  }
  return { violations, violationKeyPaths }
}

// ── 豁免表机械反向自证 ──────────────────────────────────────────────────────────

/**
 * 豁免表反向自证：无豁免跑出的原始违例涉事键路径必须覆盖每条已声明豁免——
 * 豁免在当前 capture/夹具下不再命中（僵尸豁免）即红，防豁免表无复核膨胀。
 */
function exemptionSelfCheckViolations(
  face: string,
  fixture: JsonValue,
  capture: JsonValue,
): readonly string[] {
  const raw = reconcileKeys(fixture, capture, new Set(), new Set())
  const declared = [
    ...(RULE_A_EXTRA_EXEMPT[face] ?? []),
    ...(RULE_B_CONSTANT_EXEMPT[face] ?? []),
  ]
  return (
    declared
      // 路径级豁免（如 /acAlignment）覆盖子树键路径——前缀授信
      // 路径级豁免（如 /acAlignment）覆盖子树键路径——前缀授信
      .filter(
        (entry) =>
          ![...raw.violationKeyPaths].some(
            (keyPath) => keyPath === entry || keyPath.startsWith(`${entry}/`),
          ),
      )
      .map(
        (entry) =>
          `豁免未命中（僵尸豁免）：${face} ${entry}——当前 capture/夹具下无对应原始违例`,
      )
  )
}

// ── dirs.facts 改名契约（原始出方键 ↔ 客户端 face 键）────────────────────────────
//
// 改名映射单源消费：映射表由 remote-faces dirFacts 改名现场导出（DIRS_WIRE_KEY_RENAME /
// DIRS_CLIENT_DERIVED_KEYS），本文件不手写映射——wire 出方键漂移与现场改名同源同改。
// reachable 为客户端派生键（dir !== null），capture 无对应 wire 键，现场如实声明。

const DIRS_WIRE_KEY_RENAME = new Map(Object.entries(DIRS_WIRE_KEY_RENAME_TABLE))

/** dirs.facts 改名契约对账：返回违例描述清单（空 = 对账通过） */
function reconcileDirsKeys(
  fixture: JsonValue,
  capture: JsonValue,
): readonly string[] {
  const fixtureBucket = bucketsOf(fixture).get('')
  const captureBucket = bucketsOf(capture).get('')
  const violations: string[] = []
  if (fixtureBucket === undefined)
    return ['夹具 dirs.facts 行集为空——无形态可对账']
  if (captureBucket === undefined)
    return ['capture dirs.facts 行集为空——采集面无形态可对账']
  const renameTargets = new Set<string>(DIRS_WIRE_KEY_RENAME.values())
  const derived = new Set<string>(DIRS_CLIENT_DERIVED_KEYS)
  // capture 原始出方键必须全部被改名契约声明（未声明 = wire 出方键漂移——新增/改名）
  for (const key of captureBucket.keys.keys()) {
    const target = DIRS_WIRE_KEY_RENAME.get(key)
    if (target === undefined) {
      violations.push(
        `capture 原始键 /${key} 未在改名契约声明（wire 出方键漂移）`,
      )
      continue
    }
    // 契约声明的 wire 键其映射目标必须真实出现在夹具（capture 携带 → 夹具呈现）
    if (!fixtureBucket.keys.has(target))
      violations.push(`capture 键 /${key} 的映射目标 /${target} 夹具缺失`)
  }
  // 改名契约声明的 wire 源键必须全部在 capture 出现（capture 键删除 = 键漂移）
  for (const source of DIRS_WIRE_KEY_RENAME.keys()) {
    if (!captureBucket.keys.has(source))
      violations.push(`capture 缺改名契约声明的 wire 键 /${source}（键漂移）`)
  }
  // 夹具键必须要么是契约映射目标、要么是声明的客户端派生键
  for (const [key] of fixtureBucket.keys) {
    if (renameTargets.has(key) || derived.has(key)) continue
    violations.push(`夹具键 /${key} 既非改名契约目标也非声明的派生键`)
  }
  return violations
}

// ── 豁免登记（逐条带理由 + 机械反向自证；capture 重采集后应复核）────────────────

/** Rule A 豁免（夹具键 capture 未携带——判别联合变体 / 客户端窄面镜像 / 镜像漂移已登记） */
const RULE_A_EXTRA_EXEMPT: Readonly<Record<string, readonly string[]>> = {
  // capture 样本当日全为 spec 变体——roadmap 变体键为合法 DTO 变体（WorkbenchPendingDecisionDto）
  'specs.pendingDecisions': ['/roadmapSlug', '/roadmapTitle'],
  // capture 单样本（首 slug spec）未挂里程碑——milestone 为 WorkbenchSpecDetailDto 合法可选键
  'specs.detail': [
    '/milestone',
    '/milestone/title',
    '/milestone/seq',
    '/milestone/roadmapTitle',
  ],
  // capture 样本当日 acAlignment 空集（对齐行随登记态变化）——夹具保留真实形态回归锚（三条未覆盖；路径级豁免覆盖子树键）
  'specs.milestoneDetail': ['/acAlignment'],
  // 宿主出方 container 仅 {slug}；lib-api TaskDetail 镜像必填 kind/title（漂移已登记，镜像对齐后收窄）
  'tasks.detail': ['/container/kind', '/container/title'],
}

/** Rule B 豁免（capture 携带键夹具不呈现——客户端窄面 DTO 不消费 / lib-api 镜像缺键） */
const RULE_B_CONSTANT_EXEMPT: Readonly<Record<string, readonly string[]>> = {
  // WorkbenchSpecCardDto 窄面不含 tiers
  'specs.list': ['/tiers'],
  // WorkbenchRoadmapRowDto 窄面不含 id/projectKey/createdAt/updatedAt
  'specs.roadmaps': ['/id', '/projectKey', '/createdAt', '/updatedAt'],
  // 客户端窄面 DTO 不消费宿主审计/水化键与读时派生面（achievement）
  'specs.roadmapDetail': [
    '/roadmap/id',
    '/roadmap/projectKey',
    '/roadmap/createdAt',
    '/roadmap/updatedAt',
    '/milestones/roadmapId',
    '/milestones/brief',
    '/milestones/createdAt',
    '/milestones/updatedAt',
    '/achievement',
  ],
  // WorkbenchMilestoneDetailDto.milestone 仅 {seq,title,milestoneStatus}；goals 行仅 {acs}
  'specs.milestoneDetail': [
    '/milestone/id',
    '/milestone/roadmapId',
    '/milestone/brief',
    '/milestone/acJson',
    '/milestone/createdAt',
    '/milestone/updatedAt',
    '/specs/goals/title',
  ],
  // WorkbenchDocTreeDto root 行不含 specSlug
  'specs.docTree': ['/root/specSlug'],
  // WorkbenchSpecDetailDto 窄面不含 doc/transitions（宿主读面恒出——窄面外）
  'specs.detail': ['/doc', '/transitions'],
  // lib-api TaskCard 镜像缺 containerSlug（宿主 TaskCard 恒出——漂移同 tasks.detail 族）；
  // 键并集投影——集合内部分行携带的可选键（priority 972/1062、sourceTask 137/1062、
  // acProgress/actualDurationMs completed 行携带），夹具窄行（WIRE_TASK 单行形态回归锚）不消费
  'tasks.list': [
    '/containerSlug',
    '/priority',
    '/sourceTask',
    '/acProgress',
    '/actualDurationMs',
  ],
  // lib-api TaskDetail/TaskRecordEntry 镜像缺 containerSlug/brief/scope/records 过程键（同族漂移）
  'tasks.detail': [
    '/containerSlug',
    '/brief',
    '/scope',
    '/records/fromStatus',
    '/records/toStatus',
    '/records/digest',
    '/records/sessionId',
    '/records/note',
    '/records/loopSourced',
  ],
  // 客户端 face 类型仅 {id,name}——宿主 ProjectSummary 工作区/归档键窄面外
  'projects.list': ['/workspaceId', '/wsPath', '/archived'],
}

const exemptSetOf = (
  table: Readonly<Record<string, readonly string[]>>,
  face: string,
): ReadonlySet<string> => new Set(table[face] ?? [])

// ── 夹具读面（wire 真实形态——?wire-shape=real 开启 WIRE 夹具）────────────────────

window.history.replaceState(null, '', '/?wire-shape=real')
const { fixtureHandles } = await import('./page-faces.js')

const PROJECT = 'fixture-project'
const SPEC_SLUG = 'forge-workbench-panorama'
const ROADMAP_SLUG = 'forge-workbench'

const handles = fixtureHandles()

interface FaceCase {
  readonly face: string
  readonly fixture: () => Promise<JsonValue>
  readonly capture: JsonValue
  /** 非默认键集对账引擎的对账（如 dirs.facts 改名契约）——缺省走 reconcileKeys */
  readonly reconcile?: (
    fixture: JsonValue,
    capture: JsonValue,
  ) => readonly string[]
}

const FACE_CASES: readonly FaceCase[] = [
  {
    face: 'specs.list',
    fixture: async () =>
      normalize(await handles.specs.list({ projectId: PROJECT })),
    capture: normalize(specsList),
  },
  {
    face: 'specs.roadmaps',
    fixture: async () =>
      normalize(await handles.specs.roadmaps({ projectId: PROJECT })),
    capture: normalize(specsRoadmaps),
  },
  {
    face: 'specs.roadmapDetail',
    fixture: async () =>
      normalize(
        await handles.specs.roadmapDetail({
          projectId: PROJECT,
          slug: ROADMAP_SLUG,
        }),
      ),
    capture: normalize(specsRoadmapDetail),
  },
  {
    face: 'specs.milestoneDetail',
    fixture: async () =>
      normalize(
        await handles.specs.milestoneDetail({
          projectId: PROJECT,
          roadmapSlug: ROADMAP_SLUG,
          milestoneId: 'fm-2',
        }),
      ),
    capture: normalize(specsMilestoneDetail),
  },
  {
    face: 'specs.pendingDecisions',
    fixture: async () =>
      normalize(await handles.specs.pendingDecisions({ projectId: PROJECT })),
    capture: normalize(specsPendingDecisions),
  },
  {
    face: 'specs.docTree',
    fixture: async () =>
      normalize(await handles.specs.docTree({ projectId: PROJECT })),
    capture: normalize(specsDocTree),
  },
  {
    face: 'specs.detail',
    fixture: async () =>
      normalize(
        await handles.specs.detail({ projectId: PROJECT, slug: SPEC_SLUG }),
      ),
    capture: normalize(specsDetail),
  },
  {
    face: 'tasks.list',
    fixture: async () =>
      normalize(await handles.tasks.list({ projectId: PROJECT })),
    capture: normalize(tasksList),
  },
  {
    // 夹具 graph 读面返回边集（remote-faces 同映射 graph.edges）——capture 取边集对账
    face: 'tasks.graph',
    fixture: async () =>
      normalize(
        await handles.tasks.graph({ projectId: PROJECT, slug: SPEC_SLUG }),
      ),
    capture: normalize(tasksGraph.edges),
  },
  {
    face: 'tasks.reviewTimeline',
    fixture: async () =>
      normalize(
        await handles.tasks.reviewTimeline({
          projectId: PROJECT,
          slug: SPEC_SLUG,
        }),
      ),
    capture: normalize(tasksReviewTimeline),
  },
  {
    face: 'tasks.checkpointRead',
    fixture: async () =>
      normalize(
        await handles.tasks.checkpointRead({
          projectId: PROJECT,
          slug: SPEC_SLUG,
        }),
      ),
    capture: normalize(tasksCheckpointRead),
  },
  {
    face: 'tasks.detail',
    fixture: async () =>
      normalize(
        await handles.tasks.detail({
          projectId: PROJECT,
          slug: SPEC_SLUG,
          taskId: 'wire-t1',
        }),
      ),
    capture: normalize(tasksDetail),
  },
  {
    face: 'bugs.workbenchPage',
    fixture: async () =>
      normalize(await handles.bugs.workbenchPage({ projectId: PROJECT })),
    capture: normalize(bugsWorkbenchPage),
  },
  {
    face: 'bugs.list',
    fixture: async () =>
      normalize(await handles.bugs.list({ projectId: PROJECT })),
    capture: normalize(bugsList),
  },
  {
    face: 'projects.list',
    fixture: async () => normalize(await handles.projects.list()),
    capture: normalize(projectsList),
  },
  {
    // dirs 读面经 remote-faces dirFacts 键改名投影——capture 消费原始出方，改名面契约对账
    face: 'dirs.facts',
    fixture: async () => normalize(await handles.dirs.facts(PROJECT)),
    capture: normalize(dirsFacts),
    reconcile: reconcileDirsKeys,
  },
]

describe('wire-captures 键集对账（夹具读面 ↔ 真机采集）', () => {
  it('采集注记在场（版本 + 采集时间锚）', () => {
    expect(meta.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(meta.dshForgeVersion).toBeTypeOf('string')
    expect(meta.projectId).toBeTypeOf('string')
  })

  for (const faceCase of FACE_CASES) {
    it(`键集对账：${faceCase.face}`, async () => {
      const fixture = await faceCase.fixture()
      // 自定义对账面（dirs.facts 改名契约）不带豁免表——反向自证仅覆盖默认引擎面
      const report =
        faceCase.reconcile !== undefined
          ? {
              violations: faceCase.reconcile(fixture, faceCase.capture),
              violationKeyPaths: new Set<string>(),
            }
          : reconcileKeys(
              fixture,
              faceCase.capture,
              exemptSetOf(RULE_A_EXTRA_EXEMPT, faceCase.face),
              exemptSetOf(RULE_B_CONSTANT_EXEMPT, faceCase.face),
            )
      const selfCheck =
        faceCase.reconcile === undefined
          ? exemptionSelfCheckViolations(
              faceCase.face,
              fixture,
              faceCase.capture,
            )
          : []
      expect(
        [...report.violations, ...selfCheck],
        `${faceCase.face} 键集对账违例`,
      ).toEqual([])
    })
  }

  it('wire 真实形态夹具在场（tasks.list 非空集——空集面无形态可对账须显式声明）', async () => {
    const rows = await handles.tasks.list({ projectId: PROJECT })
    expect(rows.length, 'wire 真实形态夹具 tasks.list 应有行').toBeGreaterThan(
      0,
    )
  })
})
