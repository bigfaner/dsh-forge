// 2.4 AC5——错误码 → UI 状态映射：全码穷举 + 三态口径（空态/错误条/横幅）。
// 3.1（M2）按码精化（tech-design Propagation Strategy）：读未命中 → 空态 /
// 疑似移动 → 错误条+指引留场 / 库不可用 → 工作区隔离态（横幅）；未映射码 → 通用
// 错误条兜底（永无裸 code 泄漏——运行期版本错配面）。
import { describe, expect, it } from 'vitest'
import { ERROR_CODES, type ErrorCode } from '@dsh-forge/lib-api/errors'
import { RPC_UI_STATE_BY_CODE, rpcUiState, type RpcUiStateKind } from './ui-state.js'

const EXPECTED: Record<(typeof ERROR_CODES)[number], RpcUiStateKind> = {
  ERR_WORKSPACE_CREATE: 'error-bar',
  ERR_PROJECT_WRITE: 'error-bar',
  ERR_COMPENSATION: 'banner',
  ERR_ENTRY_NOT_FOUND: 'empty-state',
  ERR_INDEX_STALE: 'empty-state',
  ERR_INVALID_KNOWLEDGE_DIR: 'empty-state',
  // M2 15 新码（3.1 按码精化）
  ERR_TASK_NOT_FOUND: 'empty-state',
  ERR_INVALID_TRANSITION: 'error-bar',
  ERR_DEPENDENCIES_UNMET: 'error-bar',
  ERR_CYCLE_DETECTED: 'error-bar',
  ERR_CHAIN_DEPTH_EXCEEDED: 'error-bar',
  ERR_REASON_REQUIRED: 'error-bar',
  ERR_SUMMARY_REQUIRED: 'error-bar',
  ERR_TASK_EXISTS: 'error-bar',
  ERR_FEATURE_NOT_FOUND: 'empty-state',
  ERR_FEATURE_EXISTS: 'error-bar',
  ERR_PROPOSAL_NOT_FOUND: 'empty-state',
  ERR_WORKSPACE_NOT_REGISTERED: 'error-bar',
  ERR_WORKSPACE_DB_UNAVAILABLE: 'banner',
  ERR_SUSPECTED_MOVE: 'error-bar',
  ERR_DOC_PATH_INVALID: 'error-bar',
  // M3 3 新码（1.1 扩池承接；按码精化归 4.x）
  ERR_TEST_EVIDENCE_REQUIRED: 'error-bar',
  ERR_GATE_SUMMARY_REQUIRED: 'error-bar',
  ERR_SPAWN_FAILED: 'error-bar',
  // worker-lean-execution S3（结构化提交机械门）
  ERR_AC_NOT_MET: 'error-bar',
  ERR_AC_CRITERIA_MISMATCH: 'error-bar',
  ERR_FILES_UNION_MISMATCH: 'error-bar',
  // forge-verification-hardening 机械⑤（强制域取证声明校验兜底）
  ERR_RUNTIME_EVIDENCE_REQUIRED: 'error-bar',
  ERR_RUNTIME_EVIDENCE_CONFLICT: 'error-bar',
  // main-agent-task-tools（updateTask 锁定面）
  ERR_TASK_LOCKED: 'error-bar',
  ERR_TASK_EDGE_ORIGIN_LOCKED: 'error-bar',
  // fix-bug（bug 域两写径）
  ERR_BUG_NOT_FOUND: 'empty-state',
  ERR_BUG_SUMMARY_TOO_LONG: 'error-bar',
  ERR_BUG_ALREADY_RESOLVED: 'error-bar',
  ERR_COMMIT_HASH_REQUIRED: 'error-bar',
  // bug-recurrence-chain（复发链挂链写径）——悬空引用/弱引用格式非法错误条
  ERR_BUG_RECURRENCE_DANGLING: 'error-bar',
  ERR_BUG_RECURRENCE_INVALID: 'error-bar',
  // bug 0880892f（bug 台账登记后修订写径三码）→ 错误条（原地反馈改参重提交）
  ERR_BUG_CLOSE_KIND_REQUIRED: 'error-bar',
  ERR_BUG_DUPLICATE_OF_INVALID: 'error-bar',
  ERR_BUG_RECURRENCE_CYCLE: 'error-bar',
  // plugin-project 1.11 归拢（host/bugs 行级归属键闸门）——派生失败错误条
  ERR_BUG_PROJECT_KEY_REQUIRED: 'error-bar',
  // dispatch-loop-hardening 改进 5（addTask caller 身份分流）——worker 拒收错误条
  ERR_WORKER_ADDTASK_DENIED: 'error-bar',
  // session-binding-guarantee W2 / bug 4a30b193——创建入口显式拒绝错误条
  ERR_WORKTREE_CAPABILITY_ABSENT: 'error-bar',
  ERR_WORKTREE_TARGET_ABSENT: 'error-bar',
  // task-pause-primitive §2.1——before 后继不可挂边状态错误条
  ERR_BEFORE_SUCCESSOR_INVALID: 'error-bar',
  // project-manual-order——sortOrders 批量排序写面校验拒绝错误条（序回弹，改序重试）
  ERR_PROJECT_SORT_INVALID: 'error-bar',
  // bug 0a25720c 方案 A——blocked 源缺省 block_source 建链守卫错误条（指引补 block_source=true）
  ERR_BLOCK_SOURCE_REQUIRED: 'error-bar',
  // loop-recurrence-hardening T2——blocked 结算缺根因归类错误条（指引归类字段形状重提交）
  ERR_BLOCK_CLASSIFICATION_REQUIRED: 'error-bar',
  // loop-recurrence-hardening T3——同缝 ≥2 盲试 fix 派发软拒绝错误条（指引升级排查 + 报告落卷放行）
  ERR_RECURRENCE_ESCALATION_REQUIRED: 'error-bar',
  // loop-recurrence-hardening T4——覆盖声明段/报告锚缺席 + 锚失效错误条（指引补证重回填）
  ERR_BUG_COVERAGE_DECLARATION_REQUIRED: 'error-bar',
  ERR_BUG_COVERAGE_ANCHOR_INVALID: 'error-bar',
  ERR_DIR_PATH_INVALID: 'error-bar',
  // loop-phase-gate——阶段门未收口 + block_source 源状态守卫错误条（文案带未终态清单/处置指引）
  ERR_PHASE_GATE_UNSETTLED: 'error-bar',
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
}

describe('rpcUiState（UI 按 code 映射状态的最简消费约定）', () => {
  it('contracts 全码逐码映射符合约定表', () => {
    for (const code of ERROR_CODES) {
      expect(rpcUiState(code)).toBe(EXPECTED[code])
    }
  })

  it('全码穷举：每个 ERROR_CODES 成员都在约定表中（增码即红）', () => {
    expect(Object.keys(RPC_UI_STATE_BY_CODE).sort()).toEqual([...ERROR_CODES].sort())
  })

  it('三态口径封闭：映射值 ∈ { error-bar, banner, empty-state }', () => {
    for (const kind of Object.values(RPC_UI_STATE_BY_CODE)) {
      expect(['error-bar', 'banner', 'empty-state']).toContain(kind)
    }
  })

  it('未映射码 → 通用错误条兜底（运行期版本错配面：主进程新码 × 旧映射表——永无裸 code/undefined 泄漏）', () => {
    expect(rpcUiState('ERR_FUTURE_CODE' as ErrorCode)).toBe('error-bar')
    expect(rpcUiState('' as ErrorCode)).toBe('error-bar')
  })
})
