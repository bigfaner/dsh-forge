// fix-bug Bug 域 DTO（三既有子 tab 同构——proposals 面仿写）：
// 归并锚（plugin-project 1.7）：自旧 contracts 包同位文件 git mv 迁入（零语义改动，
// 增 BUG_CARD_SUCCESS_SCHEMA 单源收口——原 plugin-forge 手写镜像退役）。
// BugStatus 词汇 / BugCard 列表卡 / ListBugsQuery 查询参 + BUGS_CHANNELS 负载映射。
// 载荷映射键 = channels.ts BUGS_CHANNELS 键——三处一体的 DTO 侧落点。
// recordBug/resolveBug 写动词不上 RPC（agent tool 专属——channels.ts 面分治纪律）。
// 定位铁律：纯类型与纯常量，零逻辑零依赖。
import { BUG_STATUSES, type BugStatus } from '../labels.js'

// 词汇面重导出（BugStatus 单源 labels.ts——DTO 侧统一出口）
export { BUG_STATUSES }
export type { BugStatus }

// T4 覆盖声明协议行前缀（fix_approach 行式协议——单源常量：core bugs.ts presence 门与
// plugin-forge resolve-bug 锚预检共享；值面常量随 Bug 域 DTO 落 contracts，「纯类型与纯
// 常量，零逻辑零依赖」定位铁律内；core 侧 re-export 保持既有导出面）
/** 覆盖声明段行前缀（大小写不敏感） */
export const BUG_COVERAGE_DECLARATION_PREFIX = 'coverage:'

/** 报告锚行前缀（大小写不敏感） */
export const BUG_COVERAGE_ANCHOR_PREFIX = 'anchor:'

/**
 * Bug 列表卡（概览 Bug 子 tab 行 + BugDialog 详情弹框共载体——单表行全量投影：
 * 列表主行 = summary/bugStatus/errorType/createdAt，弹框 kv 区 = 五字段 + 证据 + 人员 +
 * 会话 pill + 来源任务标识；缺省键 = 对应列 NULL）。
 */
export interface BugCard {
  /** uuid 代理主键（回填引用锚——resolveBug 的 bug_id） */
  bugId: string
  /** 一句话摘要（≤50 字，登记时生成——列表主行 + search 命中面） */
  summary: string
  /** Bug：完整描述 */
  bugDesc: string
  /** Trigger：复现步骤/输入 */
  triggerDesc: string
  /** Expected：正确行为 */
  expected: string
  /** Actual：观察到的行为 */
  actual: string
  /** Suspected location（file:line——open 态续修线索，可空） */
  suspected?: string
  /** 错误类型（自由标注——统计维度备料，可空） */
  errorType?: string
  bugStatus: BugStatus
  /** fixed 证据三件（回填时写） */
  commitHash?: string
  worktree?: string
  branch?: string
  /** unresolved 原因（回填时写） */
  unresolvedReason?: string
  /** 修复方案总结（fixed 回填时写——采用了什么修法、为何此修法；一段话，台账审查面） */
  fixApproach?: string
  /** coding-fix 委托来源任务（uuid；standalone 路径缺席） */
  sourceTaskId?: string
  /** 发现会话（登记时写） */
  reportSessionId?: string
  /** 修复会话（fixed 回填时写） */
  fixSessionId?: string
  /** 发现者（git user.name，缺席回退 user.email） */
  reporter: string
  /** 修复者（fixed 回填时写） */
  fixer?: string
  /** 登记时刻（ISO-8601） */
  createdAt: string
  /** 回填时刻（未回填 = createdAt；ISO-8601） */
  updatedAt: string
  /**
   * 复发链前驱指针：本条登记时链上时间最近一条的 bug_id（链表式——读作「本条是 X 的复发」）。
   * 登记时写入、终态后不可改；链根缺省；指向的 bug_id 必须存在（悬空引用拒写）。
   */
  recurrenceOf?: string
  /** closed 关闭类型（close 时写——not-a-bug｜duplicate｜wont-fix；非 closed 行缺席） */
  closeKind?: BugCloseKind
  /** closed 关闭理由（close 时必填——服务层校验；非 closed 行缺席） */
  closeReason?: string
  /** close_kind=duplicate 指向的目标 bug_id（close 时一次写入、终态冻结；其余缺席） */
  duplicateOf?: string
}

/** closed 关闭类型三值（bugs.ck 列 CHECK 同源；not-a-bug 非代码问题 / duplicate 重复 / wont-fix 判定不修） */
export type BugCloseKind = 'not-a-bug' | 'duplicate' | 'wont-fix'

export const BUG_CLOSE_KINDS = ['not-a-bug', 'duplicate', 'wont-fix'] as const

/**
 * 链上下文投影（getBug 链区 + 列表链折叠共载体）：沿 recurrenceOf 前驱指针反向展开后的
 * 链快照——时间正序（链根在前），当前条位置由索引定位；孤条（无前驱无后继）不入投影。
 */
export interface BugChainContext {
  /** 链上全部条目（时间正序，链根 = [0]） */
  entries: BugCard[]
  /** 本条在链上序位（0-based；entries[currentIndex] = 本条） */
  currentIndex: number
  /** 链上条数 = entries.length（复发次数 = 链上条数 − 1，派生值不落字段） */
  length: number
  /** 链根 bug_id（= entries[0].bugId） */
  rootBugId: string
}

/**
 * listBugs 查询（主 agent 专属查询工具——服务端承载；sort 三既有子 tab 同构：
 * active = 活跃优先 / created = 最新创建）。
 */
export interface ListBugsQuery {
  projectId: string
  /**
   * 搜索词：关键词命中九字段任一（summary / bugDesc / triggerDesc / expected / actual /
   * errorType / suspected / closeReason / duplicateOf）即返回该行；缺省 = 不过滤。
   */
  search?: string
  /** 状态过滤 chips（空/缺省 = 全部四态） */
  status?: BugStatus[]
  /** 活跃优先 / 最新创建 */
  sort?: 'active' | 'created'
  /** 分页偏移（服务端排序后切片；缺省 = 0） */
  offset?: number
  /** 分页页大小（缺省 = 全量返回） */
  limit?: number
}

/** getBug 查询（主 + worker 面——按 bug_id 取单条全卡与链上下文） */
export interface GetBugQuery {
  projectId: string
  bugId: string
}

/** getBug 响应（全卡 + 链上下文 + 修正留痕；孤条 chain 缺席——单条 bug 弹框语言不变） */
export interface GetBugResponse {
  card: BugCard
  chain?: BugChainContext
  /** bug_revisions 全量留痕（修正序号升序；无修正 = 空集） */
  revisions?: BugRevision[]
}

/** commit 变更文件行（git show --name-status 解析——fixed 证据的变更内容呈现） */
export interface BugCommitFile {
  path: string
  /** git name-status 字母（A/M/D/R…；R 取新路径） */
  status: string
}

/** commitFiles 查询（变更文件清单——只读 git show，主仓 cwd 跨 worktree 同对象库） */
export interface BugCommitFilesQuery {
  projectId: string
  commitHash: string
}

/** fileDiff 查询（单文件 unified diff） */
export interface BugFileDiffQuery {
  projectId: string
  commitHash: string
  path: string
}

/** forge:bugs/* 请求负载（键 = BUGS_CHANNELS 键；recordBug/resolveBug 写动词不上 RPC；
 *  getBug = worker forge 面 agent tool 读径，不走 RPC——channels.ts 面分治纪律） */
export interface BugsChannelRequests {
  list: ListBugsQuery
  commitFiles: BugCommitFilesQuery
  fileDiff: BugFileDiffQuery
}

/** forge:bugs/* 响应负载（键 = BUGS_CHANNELS 键） */
export interface BugsChannelResponses {
  list: BugCard[]
  commitFiles: BugCommitFile[]
  fileDiff: { diff: string }
}

// ── bugs 域服务缝输入/应答类型（plugin-project 1.11 归拢——host/bugs BugsServicePort 单源；
// 形状与 core small-domains/bugs.ts 既有面逐字段同形，tool 薄封装与域服务共用）──

/** registerBug 入参（agent/tool 提交语义字段；身份/会话/归属键由服务端解析注入） */
export interface RegisterBugInput {
  readonly projectId: string
  readonly summary: string
  readonly bugDesc: string
  readonly triggerDesc: string
  readonly expected: string
  readonly actual: string
  readonly suspected?: string
  readonly errorType?: string
  readonly sourceTaskId?: string
  readonly reportSessionId?: string
  /** 复发链前驱指针：本条登记时链上时间最近一条 bug_id（链根缺省；悬空引用拒写；登记时一次写入） */
  readonly recurrenceOf?: string
}

/** resolveBug 入参（outcome 三终态择一；fixed 必带 commit_hash / unresolved 必带因 /
 * closed 必带 closeKind + closeReason，duplicate 另必带 duplicate_of） */
export interface ResolveBugInput {
  readonly projectId: string
  readonly bugId: string
  readonly outcome: 'fixed' | 'unresolved' | 'closed'
  /** fixed：agent 原子提交后 `git rev-parse HEAD` 捕获（并发安全） */
  readonly commitHash?: string
  /** unresolved：HARD-GATE 停机原因 */
  readonly unresolvedReason?: string
  /** fixed：修复方案总结（采用了什么修法、为何此修法——一段话，台账审查面） */
  readonly fixApproach?: string
  readonly fixSessionId?: string
  /** closed：关闭类型三值择一（not-a-bug｜duplicate｜wont-fix） */
  readonly closeKind?: BugCloseKind
  /** closed：关闭理由（必填——服务层校验） */
  readonly closeReason?: string
  /** closed：close_kind=duplicate 必带的目标 bug_id（存在、非 closed、非自指） */
  readonly duplicateOf?: string
}

/**
 * updateBug 入参（登记后认知更新——仅主会话；open 态可改，终态即冻结）：
 * actual / suspected 追加一段（带时间戳分隔），其余字段整段替换；recurrenceOf 可改向可置空
 * （null = 摘链）；note 必填——为什么改；bug_status 走 resolve，不入本面。
 */
export interface UpdateBugInput {
  readonly projectId: string
  readonly bugId: string
  /** 修正理由（必填——留痕面） */
  readonly note: string
  readonly summary?: string
  readonly bugDesc?: string
  readonly triggerDesc?: string
  readonly expected?: string
  readonly actual?: string
  readonly suspected?: string
  readonly errorType?: string
  /** 复发链前驱改向 / 置空（null = 摘链；环检测与悬空拒写归服务层） */
  readonly recurrenceOf?: string | null
}

/** bug_revisions 修正留痕行（主行存最新值——本表全量留痕「登记时怎么想、后来怎么改」） */
export interface BugRevision {
  readonly bugId: string
  /** 修正时刻（ISO-8601） */
  readonly revisedAt: string
  /** 同一 bug 内递增序号（PK 组成部分） */
  readonly revisionSeq: number
  /** 变更字段清单 JSON（追加字段记 before → after，替换字段记全量 diff） */
  readonly fieldsChangedJson: string
  /** 修正理由（必填） */
  readonly note: string
  /** 执行修正的会话（服务端解析，不手填；可空） */
  readonly sessionId?: string
}

/** registerBug 应答（工具面包装）：card = 登记投影；errorTypeSuggestions = 台账 distinct
 * errorType 集合（高频优先限量）——词表只作参考，归类始终是语义判断。 */
export interface RegisterBugResult {
  readonly card: BugCard
  readonly errorTypeSuggestions: readonly string[]
}

/** 台账 recurrence 候选检索 scope（project.db 口径——两表制无 tasks 表，container_slug 列
 * 直比承载归属，source_task_id 反查径随 1.11 归拢退役）。 */
export interface BugRecurrenceScope {
  readonly slug: string
  readonly localId: string
  readonly files: readonly string[]
}

/**
 * BugCard 成功支 schema（recordBug/resolveBug 共用——全字段镜像 BugCard 本体，单源常量随
 * Bug 域 DTO 落位；值 = core 返回的全卡；顶层 additionalProperties:false 白名单必须覆盖
 * 全部 25 键）。
 * 归并锚（plugin-project 1.7）：自 plugin-forge record-bug.ts 手写镜像收口迁入——
 * 根因判例 bug-recurrence-chain：BugCard 新增 recurrenceOf 后未回写工具侧白名单，
 * 挂链登记的返回卡被 oneOf 输出校验整体拒绝；单源化后 DTO 键与 schema 键同文件对账。
 */
export const BUG_CARD_SUCCESS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    bugId: {
      type: 'string',
      description: 'uuid proxy key (resolveBug 回填引用锚).',
    },
    summary: {
      type: 'string',
      description: 'One-line summary (max 50 chars).',
    },
    bugDesc: {
      type: 'string',
      description: 'Bug: full description of the defect.',
    },
    triggerDesc: {
      type: 'string',
      description: 'Trigger: reproduction steps / input.',
    },
    expected: { type: 'string', description: 'Expected: correct behavior.' },
    actual: { type: 'string', description: 'Actual: observed behavior.' },
    suspected: {
      type: 'string',
      description:
        'Suspected location (file:line) — repair lead for open records.',
    },
    errorType: {
      type: 'string',
      description: 'Free-form error type label (stats dimension).',
    },
    bugStatus: {
      type: 'string',
      description: "'open' (recordBug) | 'fixed' | 'unresolved' (resolveBug).",
    },
    commitHash: {
      type: 'string',
      description: 'fixed evidence (atomic commit hash anchor).',
    },
    worktree: {
      type: 'string',
      description: 'fixed evidence (hash-anchored reverse lookup).',
    },
    branch: {
      type: 'string',
      description: 'fixed evidence (hash-anchored reverse lookup).',
    },
    unresolvedReason: {
      type: 'string',
      description: 'unresolved backfill cause (HARD-GATE stop).',
    },
    fixApproach: {
      type: 'string',
      description:
        'Adopted fix approach summary (fixed backfill — ledger review surface).',
    },
    sourceTaskId: {
      type: 'string',
      description:
        'coding-fix delegating source task (absent on standalone paths).',
    },
    reportSessionId: {
      type: 'string',
      description: 'Registering (executing) session.',
    },
    fixSessionId: {
      type: 'string',
      description: 'Fixing session (written on fixed backfill).',
    },
    reporter: {
      type: 'string',
      description:
        'Server-resolved git identity (user.name, fallback user.email).',
    },
    recurrenceOf: {
      type: 'string',
      description:
        'Recurrence-chain predecessor bug_id (absent on chain roots).',
    },
    closeKind: {
      type: 'string',
      description:
        "closed close kind: 'not-a-bug' | 'duplicate' | 'wont-fix' (absent on non-closed rows).",
    },
    closeReason: {
      type: 'string',
      description:
        'closed close reason (required at close; absent on non-closed rows).',
    },
    duplicateOf: {
      type: 'string',
      description:
        'duplicate-close target bug_id (closed(duplicate) only; absent otherwise).',
    },
    fixer: {
      type: 'string',
      description: 'Server-resolved fixer git identity (fixed backfill).',
    },
    createdAt: { type: 'string', description: 'Registration time (ISO-8601).' },
    updatedAt: {
      type: 'string',
      description:
        'Backfill time (ISO-8601; equals createdAt until backfilled).',
    },
  },
  required: [
    'bugId',
    'summary',
    'bugDesc',
    'triggerDesc',
    'expected',
    'actual',
    'bugStatus',
    'reporter',
    'createdAt',
    'updatedAt',
  ],
}
