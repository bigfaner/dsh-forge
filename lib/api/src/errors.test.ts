// 1.3 AC1 —— 六错误码 typed 定义 pin（tech-design §Error Handling「Error Types & Codes」表逐行对照）。
// fix-34：ERROR_NAMES/ErrorCodeNameMap 零生产消费已删——Name 列降格为 errors.ts 行尾文档性映射，
// 本文件只 pin code 面（行序/语义），名映射不再有运行期形状可断言。
// 1.1（M2）增补：扩池 15 新码（M2 Error Handling 表逐行）+ 三码 data 载荷形状 pin。
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  type BlockSourceInProgressData,
  type BlockSourceTerminalData,
  type CycleDetectedData,
  type DependenciesUnmetData,
  ERROR_CODES,
  type PhaseGateUnsettledData,
  type RpcErrorPayload,
  type SuspectedMoveData,
  type TestEvidenceRequiredData,
  type UnmetDependency,
} from './errors.js'

// Error Handling 表本体（code ｜ Name 两列；行序 = 表行序——Name 列为文档性对照）
const ERROR_TABLE = [
  ['ERR_WORKSPACE_CREATE', 'WorkspaceCreateError'],
  ['ERR_PROJECT_WRITE', 'ProjectWriteError'],
  ['ERR_COMPENSATION', 'CompensationError'],
  ['ERR_ENTRY_NOT_FOUND', 'EntryNotFoundError'],
  ['ERR_INDEX_STALE', 'IndexStaleError'],
  ['ERR_INVALID_KNOWLEDGE_DIR', 'InvalidKnowledgeDirError'],
] as const

// M2 Error Handling 表（15 新码；行序 = 表行序）
const M2_ERROR_TABLE = [
  ['ERR_TASK_NOT_FOUND', 'TaskNotFoundError'],
  ['ERR_INVALID_TRANSITION', 'InvalidTransitionError'],
  ['ERR_DEPENDENCIES_UNMET', 'DependenciesUnmetError'],
  ['ERR_CYCLE_DETECTED', 'CycleDetectedError'],
  ['ERR_CHAIN_DEPTH_EXCEEDED', 'ChainDepthExceededError'],
  ['ERR_REASON_REQUIRED', 'ReasonRequiredError'],
  ['ERR_SUMMARY_REQUIRED', 'SummaryRequiredError'],
  ['ERR_TASK_EXISTS', 'TaskExistsError'],
  ['ERR_FEATURE_NOT_FOUND', 'FeatureNotFoundError'],
  ['ERR_FEATURE_EXISTS', 'FeatureExistsError'],
  ['ERR_PROPOSAL_NOT_FOUND', 'ProposalNotFoundError'],
  ['ERR_WORKSPACE_NOT_REGISTERED', 'WorkspaceNotRegisteredError'],
  ['ERR_WORKSPACE_DB_UNAVAILABLE', 'WorkspaceDbUnavailableError'],
  ['ERR_SUSPECTED_MOVE', 'SuspectedMoveError'],
  ['ERR_DOC_PATH_INVALID', 'DocPathInvalidError'],
] as const

// M3 Interface 6 表（2 新码；行序 = 表行序）
const M3_ERROR_TABLE = [
  ['ERR_TEST_EVIDENCE_REQUIRED', 'TestEvidenceRequiredError'],
  ['ERR_SPAWN_FAILED', 'SpawnFailedError'],
] as const

// worker-lean-execution S3 表（3 新码；行序 = 表行序——结构化提交机械门）
const S3_ERROR_TABLE = [
  ['ERR_AC_NOT_MET', 'AcNotMetError'],
  ['ERR_AC_CRITERIA_MISMATCH', 'AcCriteriaMismatchError'],
  ['ERR_FILES_UNION_MISMATCH', 'FilesUnionMismatchError'],
] as const

// main-agent-task-tools 表（2 新码；行序 = 表行序——updateTask 锁定面）
const TASK_TOOLS_ERROR_TABLE = [
  ['ERR_TASK_LOCKED', 'TaskLockedError'],
  ['ERR_TASK_EDGE_ORIGIN_LOCKED', 'EdgeOriginLockedError'],
] as const

describe('AC1 六错误码与 Error Handling 表一致（P1 面不动）', () => {
  it('ERROR_CODES 前六码齐备且行序与表一致', () => {
    expect([...ERROR_CODES].slice(0, 6)).toEqual(
      ERROR_TABLE.map(([code]) => code),
    )
  })
})

describe('AC3 errors.ts 扩池 15 新码（M2 表逐条一致）', () => {
  it('M2 段十五码：P1 六码前缀不动 + 行序一致（M3 三码随 AC5 段续后）', () => {
    expect([...ERROR_CODES].slice(6, 21)).toEqual(
      M2_ERROR_TABLE.map(([code]) => code),
    )
    expect([...ERROR_CODES].slice(0, 6)).toEqual(
      ERROR_TABLE.map(([code]) => code),
    )
  })

  it('新码命名一律 ERR_ 前缀（与 P1 面同构）', () => {
    for (const code of ERROR_CODES.slice(6)) {
      expect(code.startsWith('ERR_')).toBe(true)
    }
  })
})

describe('AC5 errors.ts 扩池 3 新码（M3 Interface 6 表逐条一致）', () => {
  it('ERROR_CODES = 83 码：… + bug 0880892f 三码（updateBug/close 写径回锚） + loop-phase-gate 三码 + plugin-spec 1.4 十二码/tool 入参码 + plugin-spec-roadmaps 1.5–1.8 十五码（goal 终审/复核 + 生命周期 + roadmap/milestone 服务域 + include 封闭枚举）+ knowledge-worktree-multi-checkout 一码（ERR_KNOWLEDGE_DIRTY_WORKTREE）', () => {
    expect([...ERROR_CODES]).toHaveLength(83)
    expect([...ERROR_CODES].slice(21, 23)).toEqual(
      M3_ERROR_TABLE.map(([code]) => code),
    )
    expect([...ERROR_CODES].slice(23, 26)).toEqual(
      S3_ERROR_TABLE.map(([code]) => code),
    )
    expect([...ERROR_CODES].slice(26, 28)).toEqual(
      TASK_TOOLS_ERROR_TABLE.map(([code]) => code),
    )
    expect([...ERROR_CODES].slice(28, 32)).toEqual([
      'ERR_BUG_NOT_FOUND',
      'ERR_BUG_SUMMARY_TOO_LONG',
      'ERR_BUG_ALREADY_RESOLVED',
      'ERR_COMMIT_HASH_REQUIRED',
    ])
    expect([...ERROR_CODES].slice(32, 35)).toEqual([
      'ERR_BUG_RECURRENCE_INVALID', // plugin-project 1.11 归拢（host/bugs 弱引用格式校验）
      'ERR_BUG_PROJECT_KEY_REQUIRED', // plugin-project 1.11 归拢（I5 行级归属键闸门）
      'ERR_BUG_RECURRENCE_DANGLING',
    ])
    expect([...ERROR_CODES].slice(35, 38)).toEqual([
      'ERR_BUG_RECURRENCE_CYCLE', // bug 0880892f：updateBug recurrence_of 改向成环拒绝
      'ERR_BUG_CLOSE_KIND_REQUIRED', // bug 0880892f：resolveBug(closed) 缺/词表外 close_kind 拒写
      'ERR_BUG_DUPLICATE_OF_INVALID', // bug 0880892f：duplicate_of 约束拒写
    ])
    expect([...ERROR_CODES].slice(38, 41)).toEqual([
      'ERR_WORKER_ADDTASK_DENIED',
      'ERR_WORKTREE_CAPABILITY_ABSENT',
      'ERR_WORKTREE_TARGET_ABSENT',
    ])
    expect([...ERROR_CODES].slice(41, 43)).toEqual([
      'ERR_RUNTIME_EVIDENCE_REQUIRED',
      'ERR_RUNTIME_EVIDENCE_CONFLICT',
    ])
    expect([...ERROR_CODES].slice(43, 45)).toEqual([
      'ERR_BEFORE_SUCCESSOR_INVALID',
      'ERR_PROJECT_SORT_INVALID',
    ])
    expect([...ERROR_CODES].slice(45, 50)).toEqual([
      'ERR_BLOCK_SOURCE_REQUIRED',
      'ERR_BLOCK_CLASSIFICATION_REQUIRED',
      'ERR_RECURRENCE_ESCALATION_REQUIRED',
      'ERR_BUG_COVERAGE_DECLARATION_REQUIRED',
      'ERR_BUG_COVERAGE_ANCHOR_INVALID',
    ])
    expect([...ERROR_CODES].slice(50, 51)).toEqual(['ERR_DIR_PATH_INVALID'])
    expect([...ERROR_CODES].slice(51, 54)).toEqual([
      'ERR_PHASE_GATE_UNSETTLED',
      'ERR_BLOCK_SOURCE_IN_PROGRESS',
      'ERR_BLOCK_SOURCE_TERMINAL',
    ])
    expect([...ERROR_CODES].slice(54, 66)).toEqual([
      'ERR_SPEC_GOALS_EMPTY',
      'ERR_SPEC_CRITERION_EMPTY',
      'ERR_SPEC_TIERS_INVALID',
      'ERR_SPEC_DUPLICATE_SLUG',
      'ERR_SPEC_DUPLICATE_DOC_PATH',
      'ERR_PROJECT_KEY_DERIVATION',
      'ERR_SPEC_NOT_FOUND',
      'ERR_SPEC_ARCHIVED_FROZEN',
      'ERR_SPEC_ILLEGAL_TRANSITION',
      'ERR_SPEC_REJECT_NOTE_REQUIRED',
      'ERR_SPEC_ACTOR_INVALID',
      'ERR_SPEC_DOC_WRITE',
    ])
    expect([...ERROR_CODES].slice(66, 67)).toEqual(['ERR_TOOL_ARGS_INVALID'])
    expect([...ERROR_CODES].slice(67)).toEqual([
      'ERR_SPEC_GOAL_ILLEGAL_TRANSITION',
      'ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED',
      'ERR_SPEC_GOAL_NOT_FOUND',
      'ERR_SPEC_REVIEW_GAP_NOTE_REQUIRED',
      'ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING',
      'ERR_SPEC_REVIEW_KIND_INVALID',
      'ERR_SPEC_ROADMAP_UNKNOWN',
      'ERR_SPEC_ROADMAP_TERMINAL',
      'ERR_SPEC_MILESTONE_UNKNOWN',
      'ERR_SPEC_MILESTONE_PROJECT_MISMATCH',
      'ERR_SPEC_MOVE_ANCHOR_INVALID',
      'ERR_SPEC_AC_INVALID',
      'ERR_SPEC_AC_ADDRESS_UNKNOWN',
      'ERR_SPEC_CONFIRM_NOT_ACHIEVED',
      'ERR_SPEC_INCLUDE_UNKNOWN',
      'ERR_KNOWLEDGE_DIRTY_WORKTREE', // knowledge-worktree-multi-checkout：主检出脏拒绝覆写
    ])
    expect(new Set(ERROR_CODES).size).toBe(83)
  })

  it('M3/S3/工具面/fix-bug/复发链新码命名一律 ERR_ 前缀（与 P1/M2 面同构）', () => {
    for (const code of ERROR_CODES.slice(21)) {
      expect(code.startsWith('ERR_')).toBe(true)
    }
  })

  it('ERR_TEST_EVIDENCE_REQUIRED data = AC 清单（submitTask 证据门判据原样带回）', () => {
    const sample: TestEvidenceRequiredData = {
      acceptanceCriteria: ['[AC-1] 通道常量齐备', '[AC-2] allowlist 一致'],
    }
    expect(sample.acceptanceCriteria).toHaveLength(2)
    expectTypeOf<
      TestEvidenceRequiredData['acceptanceCriteria']
    >().toMatchTypeOf<readonly string[]>()
  })
})

describe('loop-phase-gate B1 三码 data 载荷形状（T12——阶段门 + block_source 状态守卫）', () => {
  it('ERR_PHASE_GATE_UNSETTLED data = taskRef + containerSlug + unsettled 未终态 I 卡清单', () => {
    const sample: PhaseGateUnsettledData = {
      projectId: 'p1',
      taskRef: { slug: 'f1', localId: '1.10' },
      containerSlug: 'f1',
      unsettled: [{ slug: 'f1', localId: '1.3', taskStatus: 'in_progress' }],
    }
    expect(sample.unsettled).toHaveLength(1)
    expectTypeOf<PhaseGateUnsettledData['unsettled']>().toMatchTypeOf<
      readonly UnmetDependency[]
    >()
  })

  it('ERR_BLOCK_SOURCE_IN_PROGRESS data = taskRef + taskStatus 恒 in_progress', () => {
    const sample: BlockSourceInProgressData = {
      projectId: 'p1',
      taskRef: { slug: 'f1', localId: '1.2' },
      taskStatus: 'in_progress',
    }
    expectTypeOf<
      BlockSourceInProgressData['taskStatus']
    >().toEqualTypeOf<'in_progress'>()
    expect(sample.taskStatus).toBe('in_progress')
  })

  it('ERR_BLOCK_SOURCE_TERMINAL data = taskRef + 终态 taskStatus', () => {
    const sample: BlockSourceTerminalData = {
      projectId: 'p1',
      taskRef: { slug: 'f1', localId: '1.2' },
      taskStatus: 'completed',
    }
    expect(sample.taskStatus).toBe('completed')
  })
})

describe('AC3 三码 data 载荷形状（Implementation Notes：未满足清单 / 环路径 / 手工指引）', () => {
  it('ERR_DEPENDENCIES_UNMET data = 未满足清单（自然键 + 当前状态）', () => {
    const sample: DependenciesUnmetData = {
      unmet: [
        {
          slug: 'dsh-forge-m2-pipeline',
          localId: '1.1',
          taskStatus: 'pending',
        },
        {
          slug: 'dsh-forge-m2-pipeline',
          localId: '1.2',
          taskStatus: 'blocked',
        },
      ],
    }
    expect(sample.unmet).toHaveLength(2)
    expectTypeOf<UnmetDependency>().toHaveProperty('taskStatus')
    expectTypeOf<UnmetDependency>().toHaveProperty('slug')
    expectTypeOf<UnmetDependency>().toHaveProperty('localId')
  })

  it('ERR_CYCLE_DETECTED data = 完整环路径（有序节点列，首尾相接）', () => {
    const sample: CycleDetectedData = {
      cycle: ['m2/2.2', 'm2/T', 'm2/2.4', 'm2/2.2'],
    }
    expect(sample.cycle.at(0)).toBe(sample.cycle.at(-1))
    expectTypeOf<CycleDetectedData['cycle']>().toMatchTypeOf<
      readonly string[]
    >()
  })

  it('ERR_SUSPECTED_MOVE data = 手工指引 + 同主体异 hash8 目录对', () => {
    const sample: SuspectedMoveData = {
      existingDir: 'Z:/forge-workspaces/ws@a1b2c3d4',
      derivedDir: 'Z:/forge-workspaces/ws@e5f6a7b8',
      guidance: '删孤儿目录或改回原名（认领对话框 = M3）',
    }
    expect(sample.guidance.length).toBeGreaterThan(0)
    expectTypeOf<SuspectedMoveData>().toHaveProperty('guidance')
    expectTypeOf<SuspectedMoveData>().toHaveProperty('existingDir')
    expectTypeOf<SuspectedMoveData>().toHaveProperty('derivedDir')
  })
})

describe('RpcErrorPayload.causeStack（app-observability fix-1 dev 生境字段）', () => {
  it('causeStack 可选 string 字段：dev 生境附载（序列化形状保真）', () => {
    const payload: RpcErrorPayload = {
      code: 'ERR_PROJECT_WRITE',
      message: '应用库 projects 行写入失败',
      causeStack: 'Error: boom\n    at Object.<anonymous> (app.ts:1:1)',
    }
    expect(payload.causeStack).toContain('app.ts:1:1')
    expectTypeOf<RpcErrorPayload['causeStack']>().toEqualTypeOf<
      string | undefined
    >()
  })

  it('causeStack 缺席 = 生产零税形态（JSON 序列化恒省略）', () => {
    const payload: RpcErrorPayload = {
      code: 'ERR_COMPENSATION',
      message: 'm',
      data: { a: 1 },
    }
    expect('causeStack' in payload).toBe(false)
    expect(JSON.parse(JSON.stringify(payload))).toEqual({
      code: 'ERR_COMPENSATION',
      message: 'm',
      data: { a: 1 },
    })
  })
})
