// knowledge 域 RPC 错误/状态 face（knowledge-typert-data-path 瘦身后余量）：
// 传输 client 单源 = ui/rpc.ts（Typert forgeKnowledge 遥控器——knowledge 七法 + 命名空间
// 两族）；preload 与 connection 运输面随 Typert 迁移退役（防回流断言 = rpc-channels-surface.test.ts）。
// 本件只承载消费面错误归一链：RpcClientError（单源 = ui/rpc.ts，client 抛出类）+ ui-state
// 全码表（镜像面 = errors.ts + ui-state.ts，映射表逐字不动）。
import { type ErrorCode } from '@dsh-forge/lib-api/errors'
import type { KnowledgeRpcClient } from './rpc.js'

export { RpcClientError } from './rpc.js'

// ───────────────── ui-state.ts 镜像 ─────────────────

/** UI 状态三态（组件选型：EmptyState / 表单/面板错误条 / 应用级横幅） */
export type RpcUiStateKind = 'error-bar' | 'banner' | 'empty-state'

/** code → 状态（约定本体；理由逐行见壳侧 src/rpc/README.md 消费约定表） */
export const RPC_UI_STATE_BY_CODE: Readonly<Record<ErrorCode, RpcUiStateKind>> =
  {
    // 注册流程内失败（create 中止 / ③ 写失败，含补偿已执行口径）——表单错误条，用户原地重试
    ERR_WORKSPACE_CREATE: 'error-bar',
    ERR_PROJECT_WRITE: 'error-bar',
    // 补偿失败留孤儿（已 app_key_logs 记账 + 启动对账提示）——应用级横幅，超出单表单语境
    ERR_COMPENSATION: 'banner',
    // 条目漂移 / 索引静默重建中——详情与浏览面退空态
    ERR_ENTRY_NOT_FOUND: 'empty-state',
    ERR_INDEX_STALE: 'empty-state',
    // 知识目录不可达——浏览面空态 + 提示（无内容可列）
    ERR_INVALID_KNOWLEDGE_DIR: 'empty-state',
    // ── M2 15 新码（1.1 扩池承接；3.1 按码精化——tech-design Propagation Strategy）──
    // 读未命中 → 空态（详情/列表面目标缺席 = 无内容可列，与知识域三码同口径）
    ERR_TASK_NOT_FOUND: 'empty-state',
    ERR_FEATURE_NOT_FOUND: 'empty-state',
    ERR_PROPOSAL_NOT_FOUND: 'empty-state',
    // 动词校验失败 → 错误条（表单/动作原地反馈，用户改参重试）
    ERR_INVALID_TRANSITION: 'error-bar',
    ERR_DEPENDENCIES_UNMET: 'error-bar',
    ERR_CYCLE_DETECTED: 'error-bar',
    ERR_CHAIN_DEPTH_EXCEEDED: 'error-bar',
    ERR_REASON_REQUIRED: 'error-bar',
    ERR_SUMMARY_REQUIRED: 'error-bar',
    ERR_TASK_EXISTS: 'error-bar',
    ERR_FEATURE_EXISTS: 'error-bar',
    ERR_WORKSPACE_NOT_REGISTERED: 'error-bar',
    ERR_DOC_PATH_INVALID: 'error-bar',
    // 疑似移动 → 错误条 + 手工指引留场（表单语境，data.guidance 喂点——注册表单单点重试）
    ERR_SUSPECTED_MOVE: 'error-bar',
    // 库不可用 → 工作区隔离态（概览域级横幅——单库腐化不瘫痪全局，其余工作区照常）
    ERR_WORKSPACE_DB_UNAVAILABLE: 'banner',
    // ── M3 3 新码（1.1 扩池承接；按码精化归 4.x）──
    // 提交证据/摘要缺席 → 错误条（结算语境原地反馈；ERR_TEST_EVIDENCE_REQUIRED data 含 AC 清单）
    ERR_TEST_EVIDENCE_REQUIRED: 'error-bar',
    // spawn 失败 → 错误条（派发语境——任务留 in_progress 幂等重入，指引重试）
    ERR_SPAWN_FAILED: 'error-bar',
    // ── worker-lean-execution S3（结构化提交机械门）──
    // AC 逐项未达 / 交叉校验失配 / files 分组失配 → 错误条（结算语境原地反馈，改参重试）
    ERR_AC_NOT_MET: 'error-bar',
    ERR_AC_CRITERIA_MISMATCH: 'error-bar',
    ERR_FILES_UNION_MISMATCH: 'error-bar',
    // ── forge-verification-hardening 机械⑤（强制域取证声明校验兜底）──
    // 强制域缺取证声明 / 证据与债务并存 → 错误条（结算语境原地反馈，二选一改参重试）
    ERR_RUNTIME_EVIDENCE_REQUIRED: 'error-bar',
    ERR_RUNTIME_EVIDENCE_CONFLICT: 'error-bar',
    // ── main-agent-task-tools（updateTask 锁定面）──
    // 锁定态改写 / 派生边改写 → 错误条（修改语境原地反馈，改参重试）
    ERR_TASK_LOCKED: 'error-bar',
    ERR_TASK_EDGE_ORIGIN_LOCKED: 'error-bar',
    // ── fix-bug（bug 域两写径）──
    // bug 未命中 → 空态（详情引用锚缺席）；其余写径校验 → 错误条（表单/回填语境原地反馈）
    ERR_BUG_NOT_FOUND: 'empty-state',
    ERR_BUG_SUMMARY_TOO_LONG: 'error-bar',
    ERR_BUG_ALREADY_RESOLVED: 'error-bar',
    ERR_COMMIT_HASH_REQUIRED: 'error-bar',
    // ── bug-recurrence-chain（复发链挂链写径）──
    // 挂链引用悬空/弱引用格式非法 → 错误条（recordBug 语境原地反馈——前驱 bug_id 不存在或形制非法改参重试）
    ERR_BUG_RECURRENCE_DANGLING: 'error-bar',
    ERR_BUG_RECURRENCE_INVALID: 'error-bar',
    // ── bug 0880892f（bug 台账登记后修订写径三码）──
    // closed 结算缺 close_kind / duplicate_of 约束违约 / recurrence_of 改向成环 → 错误条
    // （resolveBug/updateBug 语境原地反馈——data 带原值与违约类，改参重提交）
    ERR_BUG_CLOSE_KIND_REQUIRED: 'error-bar',
    ERR_BUG_DUPLICATE_OF_INVALID: 'error-bar',
    ERR_BUG_RECURRENCE_CYCLE: 'error-bar',
    // ── plugin-project 1.11 归拢（host/bugs 行级归属键闸门）──
    // project_key 派生失败 → 错误条（登记语境原地反馈——项目归属未解析，重试同因）
    ERR_BUG_PROJECT_KEY_REQUIRED: 'error-bar',
    // ── dispatch-loop-hardening 改进 5（addTask caller 身份分流）──
    // worker 会话 addTask 拒收 → 错误条（自解释文案带正确动作——submitTask result=blocked 如实结算）
    ERR_WORKER_ADDTASK_DENIED: 'error-bar',
    // ── session-binding-guarantee W2 / bug 4a30b193（host 能力/目标树缺席显式拒绝）──
    // 会话创建入口 fail-closed 拒绝 → 错误条（创建语境原地反馈）
    ERR_WORKTREE_CAPABILITY_ABSENT: 'error-bar',
    ERR_WORKTREE_TARGET_ABSENT: 'error-bar',
    // ── task-pause-primitive §2.1（addTask before 后继状态守卫）──
    // before 后继处不可挂边状态 → 错误条（插入语境原地反馈——指路 pauseTask / human 通道 / 改选后继）
    ERR_BEFORE_SUCCESSOR_INVALID: 'error-bar',
    // ── project-manual-order（patch.sortOrders 批量排序写面校验）──
    // sortOrders 校验拒绝 → 错误条（拖拽写回语境原地反馈——序回弹拖拽前渲染，改序重试）
    ERR_PROJECT_SORT_INVALID: 'error-bar',
    // ── bug 0a25720c 方案 A（addTask 建链守卫）──
    // blocked 源缺省 block_source → 错误条（建链语境原地反馈——文案带指引补 block_source=true）
    ERR_BLOCK_SOURCE_REQUIRED: 'error-bar',
    // ── loop-recurrence-hardening T2（blocked 归类闸门）──
    // blocked 结算缺根因归类 → 错误条（结算语境原地反馈——文案带归类字段形状指引重提交）
    ERR_BLOCK_CLASSIFICATION_REQUIRED: 'error-bar',
    // ── loop-recurrence-hardening T3（同缝拦截 + 待建模软拒绝）──
    // 同缝 ≥2 盲试 fix 派发软拒绝 → 错误条（派发语境原地反馈——文案带升级排查与报告落卷放行指引）
    ERR_RECURRENCE_ESCALATION_REQUIRED: 'error-bar',
    // ── loop-recurrence-hardening T4（覆盖声明闸门）──
    // 覆盖声明段/报告锚行缺席 / 锚指向卷宗不在场 → 错误条（fixed 回填语境原地反馈——文案带协议补证指引）
    ERR_BUG_COVERAGE_DECLARATION_REQUIRED: 'error-bar',
    ERR_BUG_COVERAGE_ANCHOR_INVALID: 'error-bar',
    // ── forge-dirs-query-tool（双查询工具受控面拒绝）──
    // 未知 dirKey/dest / requires 缺参 → 错误条（查询语境原地反馈——文案带法集改参重试）
    ERR_DIR_PATH_INVALID: 'error-bar',
    // loop-phase-gate B1 三码（main 并入）：阶段门未收口 = 应用级横幅；block_source 状态守卫 = 动作反馈错误条
    ERR_PHASE_GATE_UNSETTLED: 'banner',
    ERR_BLOCK_SOURCE_IN_PROGRESS: 'error-bar',
    ERR_BLOCK_SOURCE_TERMINAL: 'error-bar',
    // ── plugin-spec 1.4（spec 域 typed 码池 + tool 入参收窄）──
    ERR_SPEC_NOT_FOUND: 'empty-state',
    ERR_SPEC_GOALS_EMPTY: 'error-bar',
    ERR_SPEC_CRITERION_EMPTY: 'error-bar',
    ERR_SPEC_TIERS_INVALID: 'error-bar',
    ERR_SPEC_DUPLICATE_SLUG: 'error-bar',
    ERR_SPEC_DUPLICATE_DOC_PATH: 'error-bar',
    ERR_PROJECT_KEY_DERIVATION: 'error-bar',
    ERR_SPEC_ARCHIVED_FROZEN: 'error-bar',
    ERR_SPEC_ILLEGAL_TRANSITION: 'error-bar',
    ERR_SPEC_REJECT_NOTE_REQUIRED: 'error-bar',
    ERR_SPEC_ACTOR_INVALID: 'error-bar',
    ERR_SPEC_DOC_WRITE: 'error-bar',
    ERR_TOOL_ARGS_INVALID: 'error-bar',
    // ── plugin-spec-roadmaps 1.5–1.8（goal 终审/复核 + 生命周期 + roadmap/milestone 服务域）──
    ERR_SPEC_GOAL_ILLEGAL_TRANSITION: 'error-bar',
    ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED: 'error-bar',
    ERR_SPEC_GOAL_NOT_FOUND: 'empty-state',
    ERR_SPEC_REVIEW_GAP_NOTE_REQUIRED: 'error-bar',
    ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING: 'error-bar',
    ERR_SPEC_REVIEW_KIND_INVALID: 'error-bar',
    ERR_SPEC_ROADMAP_UNKNOWN: 'empty-state',
    ERR_SPEC_ROADMAP_TERMINAL: 'error-bar',
    ERR_SPEC_MILESTONE_UNKNOWN: 'empty-state',
    ERR_SPEC_MILESTONE_PROJECT_MISMATCH: 'error-bar',
    ERR_SPEC_MOVE_ANCHOR_INVALID: 'error-bar',
    ERR_SPEC_AC_INVALID: 'error-bar',
    ERR_SPEC_AC_ADDRESS_UNKNOWN: 'error-bar',
    ERR_SPEC_CONFIRM_NOT_ACHIEVED: 'error-bar',
    ERR_SPEC_INCLUDE_UNKNOWN: 'error-bar',
    ERR_KNOWLEDGE_DIRTY_WORKTREE: 'error-bar',
  }

/**
 * UI 消费入口：catch RpcClientError → rpcUiState(error.code) → 选状态组件。
 * 未映射码 → 通用错误条兜底（永无裸 code 泄漏——Record 编译期穷举之外，运行期
 * 版本错配面（主进程新版码 × 旧 renderer 映射表）亦收敛为 error-bar，不 undefined 外溢）。
 */
export function rpcUiState(code: ErrorCode): RpcUiStateKind {
  return RPC_UI_STATE_BY_CODE[code] ?? 'error-bar'
}

/** RPC client 构造器（client 单源 = ui/rpc.ts createKnowledgeRpcClient——注入 = 显式 props） */
export type RpcClientFactory = () => KnowledgeRpcClient
