// 包内两半共享契约常量（不出包——exports 基线双键按需扩键，shared 不对外）。
// 跨插件服务键（forgeSpecs / forgeTasks）原收进 @dsh-forge/lib-api/plugin-contracts 单源
// （plugin-interaction-contract M1）；M2 起该键随 bail 问询事件退役、lib 导出已删除——
// provide 退役归任务 8，过渡期在本包保留同值本地常量（不改行为），任务 8 清除。
// checkpoints 域服务键仍为本包自有（圆桌 C1：键稳定性为登记制前提）。
export const FORGE_TASKS_SERVICE_KEY = 'forgeTasks'

/** checkpoints 域服务键（既有宿主服务键名沿用）。 */
export const FORGE_CHECKPOINTS_SERVICE_KEY = 'forgeCheckpoints'

/** 自持库缺省落点约定（单装形态缺省装配义务①：{DSH_HOME}/forge/db/task-loop/task-loop.db）。 */
export const TASK_LOOP_DB_DEFAULT_DIR = 'forge/db/task-loop'
export const TASK_LOOP_DB_FILENAME = 'task-loop.db'

/** AC 核销快照键（submit_task 入参 `ac_results`——契约冻结：ac_results_json 单列同位）。 */
export const AC_RESULTS_KEY = 'ac_results'

/**
 * 历史 evidence_json 来源标记键（读面容忍——delivery-tiers-unification「术语」节：
 * 历史 evidence_json 里的 facets 键不改写，读面原样容忍）。本键只承担历史结算载荷
 * 读面（submit 快照基准输入的历史透传落库键），不再作为任何入参或列名。
 */
export const FACETS_KEY = 'facets'

/**
 * evidence_json 来源标记键（ac-projection-alignment-and-review §2.3——零表结构改动，
 * 复核追加行的来源落 evidence_json 字段，字段名进 shared 契约常量单源）。
 */
export const EVIDENCE_SOURCE_KEY = 'source'

/** evidence_json source 取值：review = 主会话 review_task_ac 复核追加的结算行。 */
export const EVIDENCE_SOURCE_REVIEW = 'review'

/**
 * 判据文本对齐规则（spec 投影与 ac-criteria-drift 告警唯一对齐面——ac-projection-alignment-and-review §2.1）：
 * 文本为主、位置仲裁；对齐函数只在此定位，语义以函数实现为正本，本登记不承载语义。
 */
export interface CriterionAlignmentRule {
  /** settlements.ac_results_json 内嵌 criterion 文本 = 对齐键 */
  readonly joinKey: 'ac_results_json[].criterion'
  /** 第 1 步：归一化（trim + 全半角折叠）后相等 → 对齐 */
  readonly normalizedEqual: true
  /** 第 2 步前缀对齐下限：结算项归一化长度 ≥ 判据归一化长度的 60% */
  readonly prefixMinLengthRatio: 0.6
  /** 多条判据同时满足前缀时：取前缀最长者，并列时按 ac_results 下标仲裁 */
  readonly prefixPick: 'longest-prefix, index-arbitrated'
  /** 归一化后为空的结算项不可对齐 */
  readonly emptyItem: 'never-align'
  /** 判据集内存在互为前缀的两条时，该任务整体禁用前缀对齐（只走归一化相等） */
  readonly mutualPrefixPair: 'disable-prefix-step'
  /** 对齐函数定位锚（文件与导出名，只作定位不承载语义） */
  readonly alignmentFn: {
    readonly file: 'host/domain/tasks/ac-match.ts'
    readonly exportName: 'alignAcResultsToDefinition'
  }
}

/** fix density 口径 pin（entities.md §3.2④ 终态——公式漂移即契约快照 RED）。 */
export const FIX_DENSITY_FORMULA =
  'fix_root_chain_dedup × latest_success_commit_hash_dedup / settled_tasks'
