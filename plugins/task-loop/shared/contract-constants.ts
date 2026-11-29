// 包内两半共享契约常量（不出包——exports 基线双键按需扩键，shared 不对外）。
// 服务键沿用（圆桌 C1：键稳定性为登记制前提；域名对齐改名移 M5 组合器收口统一裁决）。
// 跨插件契约常量（与 spec 双包互检、experts 侧常量）后续落 @dsh-forge/lib-api 单源
// （proposal §二 shared/ 去留判据——有外部消费者的载荷不入本目录）。

/** 任务域服务键（既有宿主服务键名沿用——登记制键稳定前提）。 */
export const FORGE_TASKS_SERVICE_KEY = "forgeTasks";

/** checkpoints 域服务键（既有宿主服务键名沿用）。 */
export const FORGE_CHECKPOINTS_SERVICE_KEY = "forgeCheckpoints";

/** 自持库缺省落点约定（单装形态缺省装配义务①：{DSH_HOME}/forge/db/task-loop/task-loop.db）。 */
export const TASK_LOOP_DB_DEFAULT_DIR = "forge/db/task-loop";
export const TASK_LOOP_DB_FILENAME = "task-loop.db";

/** AC 核销快照键（submit_task 入参 `ac_results`——契约冻结：ac_results_json 单列同位）。 */
export const AC_RESULTS_KEY = "ac_results";

/**
 * 运行期装配面声明键（evidence_json fields 键同位冻结——历史结算载荷兼容；
 * submit_task 顶层入参 facets 已退役，强制域改读任务定义 task_tasks.facets 列）。
 */
export const FACETS_KEY = "facets";

/**
 * 任务定义 facets 封闭词表（task-tools-card-query——强制域判定建卡约束）：add_tasks /
 * update_task 工具层必填、非空与词表校验单源；词表外取值拒绝，新增领域先扩词表。
 * 豁免域 = library / sdk / pure-logic / docs（success 结算不设运行取证门）。
 */
export const TASK_FACET_ENUM: readonly string[] = [
  "ui",
  "api",
  "cli",
  "tui",
  "desktop",
  "web-server",
  "mq",
  "browser-extension",
  "mobile-app",
  "cron",
  "db-migration",
  "library",
  "sdk",
  "pure-logic",
  "docs",
];

/**
 * evidence_json 来源标记键（ac-projection-alignment-and-review §2.3——零表结构改动，
 * 复核追加行的来源落 evidence_json 字段，字段名进 shared 契约常量单源）。
 */
export const EVIDENCE_SOURCE_KEY = "source";

/** evidence_json source 取值：review = 主会话 review_task_ac 复核追加的结算行。 */
export const EVIDENCE_SOURCE_REVIEW = "review";

/** 判据文本对齐规则（spec 投影唯一对齐面——台账 12：判据原文逐字一致，转述即断链）。 */
export interface CriterionAlignmentRule {
  /** settlements.ac_results_json 内嵌 criterion 文本 = 对齐键 */
  readonly joinKey: "ac_results_json[].criterion";
  /** spec 侧 AC 判据必须与拆解时下发的 acceptance_criteria 逐字一致（to-tasks skill 保证） */
  readonly invariant: "verbatim";
}

/** fix density 口径 pin（entities.md §3.2④ 终态——公式漂移即契约快照 RED）。 */
export const FIX_DENSITY_FORMULA = "fix_root_chain_dedup × latest_success_commit_hash_dedup / settled_tasks";
