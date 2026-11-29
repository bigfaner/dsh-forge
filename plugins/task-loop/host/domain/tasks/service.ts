// 任务域服务装配壳（core forge/tasks/service.ts 直迁——plugin-task-loop 1.7 内联）。
// 职责 = 装配面稳定：动词与读面实现落位同域独立文件，方法面完整。deps = 共享单库连接 +
// 事件发射器 + 工作区根解析（详情 git 查找）。
import {
  addTask,
  batchAddTasks,
  validateBatchAddTasks,
  type AddTaskInput,
  type AddTaskResult,
  type BatchAddTasksInput,
  type BatchAddTasksResult,
  type BatchItemError,
} from "./add.js";
import type {
  BugRecurrenceCandidate,
  DiagEventPayload,
  ExpertPersonaProfile,
  SessionTaskLinkCard,
  TaskCard,
  TaskSnapshot,
  TasksVerbDeps,
} from "./types.js";
import { claimTask, type ClaimTaskInput, type ClaimTaskResult } from "./claim.js";
import { taskDetail, type TaskDetail, type TaskDetailQuery, type TasksDetailDeps } from "./detail.js";
import type { GitExecFile } from "./git-lookup.js";
import {
  listTasks,
  taskGraph,
  taskSettlements,
  taskStats,
  type ListTasksQuery,
  type TaskGraph,
  type TaskGraphQuery,
  type TaskSettlementRow,
  type TaskSettlementsQuery,
  type TaskStats,
  type TaskStatsQuery,
} from "./list.js";
import { createSettlementRepo, parseAcResults, type LatestSettlementRow } from "../../db/repositories/settlement-repo.js";
import {
  aggregateAcSettlements,
  alignAcResultsToDefinition,
  normalizeCriterion,
  parseAcCriteriaJson,
  type AcPrefixHit,
  type AcSettlementsAggregate,
} from "./ac-match.js";
import { emitDiagOrFallback } from "./errors.js";
import { markE2eAttribution, type MarkE2eAttributionInput } from "./mark-e2e-attribution.js";
import { queryTask, resolveTaskRef } from "./query.js";
import { readUnsettledChain, type ReadUnsettledChainInput, type ReadUnsettledChainResult } from "./read-unsettled-chain.js";
import { reconcileInterrupted, type ReconcileInterruptedInput, type ReconcileInterruptedResult } from "./reconcile.js";
import { sessionLinks, type SessionLinksQuery, type SessionLinksDeps } from "./session-links.js";
import { recordSpawn, type RecordSpawnInput } from "./spawn.js";
import { submitTask, type SubmitTaskInput, type SubmitTaskResult } from "./submit.js";
import { transitionTask, type TransitionTaskInput } from "./transition.js";
import { unblockTask, type UnblockTaskInput, type UnblockTaskResult } from "./unblock.js";
import { updateTask, type UpdateTaskInput } from "./update.js";
import { validateFeatureTasks, type ValidateContainerTasksInput, type ValidateReport } from "./validate.js";

export interface TasksServiceDeps {
  /** task-loop.db 连接（openDomainDb().db——共享单库，project_key 归属谓词内建） */
  readonly db: TasksVerbDeps["db"];
  /** 写后事件发射器（装配单例——写动词闭包尾部 emitTasksChanged） */
  readonly events: TasksVerbDeps["events"];
  /** projectKey → 项目检出根（taskDetail actualFiles git 只读查找 cwd） */
  readonly resolveWsPath: (projectKey: string) => string;
  /** git 只读执行注入（缺席 = 生产 execFile） */
  readonly gitExec?: GitExecFile;
  /** 续跑指针探测 + 效度比对（缺席 = 简报零 `<resume>` 段） */
  readonly resolveEvidencePointer?: TasksVerbDeps["resolveEvidencePointer"];
  /** worker 任务目录锚点节渲染（缺席/空串 = persona 零追加） */
  readonly resolveWorkerContext?: TasksVerbDeps["resolveWorkerContext"];
  /** 专家档案取用面（缺席 = persona 仅程序段；专家键只取任务 expert 列） */
  readonly resolveExpertProfile?: (expertKey?: string) => Promise<ExpertPersonaProfile | undefined>;
  /** bug 台账 recurrence 候选只读检索（缺席 = 交叉校验降级跳过不阻载） */
  readonly findRecurrenceCandidates?: (
    projectKey: string,
    scope: { readonly slug: string; readonly localId: string; readonly files: readonly string[] },
  ) => Promise<readonly BugRecurrenceCandidate[]> | readonly BugRecurrenceCandidate[];
  /** 诊断发射缝（降级径留痕透传动词面；缺席 = 装配方按级兜底） */
  readonly onDiag?: (payload: Omit<DiagEventPayload, "process">) => void;
}

/** 复核动词单条结论（判据/met/evidence 必填——spec §2.3） */
export interface ReviewTaskAcItem {
  readonly criterion: string;
  readonly met: boolean;
  readonly evidence: string;
}

/** 复核动词入参（纯任务域——判据只对任务定义与历史结算校验，不读 spec） */
export interface ReviewTaskAcInput {
  readonly projectKey: string;
  readonly taskRef: { readonly slug: string; readonly localId: string };
  readonly results: readonly ReviewTaskAcItem[];
  readonly note?: string;
}

/** 复核动词单项判定：归一化命中面（任务定义判据优先，历史结算项次之） */
export interface ReviewTaskAcVerdict {
  readonly criterion: string;
  readonly matched: "definition" | "settlement";
  readonly met: boolean;
  readonly evidence: string;
}

/** 复核动词出参（本阶段仅校验受理——落库/sources 覆盖闸/回执预演归后续卡） */
export interface ReviewTaskAcResult {
  readonly taskId: string;
  readonly accepted: true;
  readonly results: readonly ReviewTaskAcVerdict[];
  readonly note?: string;
}

/**
 * 前缀命中诊断发射缝（aligned-by-prefix——spec §2.1：非相等的前缀对齐发一条 info 事件，
 * 投影照常；经装配期注入 onDiag，禁直落 console，缝缺席静默降级）。
 */
function prefixDiagHook(
  deps: TasksServiceDeps,
  ref: { readonly slug?: string; readonly localId?: string } | undefined,
): ((hit: AcPrefixHit) => void) | undefined {
  const onDiag = deps.onDiag;
  if (onDiag === undefined) return undefined;
  return (hit) =>
    emitDiagOrFallback(onDiag, {
      level: "info",
      event: "aligned-by-prefix",
      message: "AC 前缀对齐命中（非相等）：结算项按前缀对齐任务定义判据——投影照常",
      ...(ref?.slug !== undefined ? { slug: ref.slug } : {}),
      ...(ref?.localId !== undefined ? { localId: ref.localId } : {}),
      criterion: hit.criterion,
      settledCriterion: hit.settledCriterion,
    });
}

/** 任务域服务面（动词/读面全接线——域内装配壳，宿主工具面经此消费） */
export function createTasksService(deps: TasksServiceDeps) {
  const verbDeps: TasksVerbDeps = {
    db: deps.db,
    events: deps.events,
    ...(deps.resolveEvidencePointer !== undefined ? { resolveEvidencePointer: deps.resolveEvidencePointer } : {}),
    ...(deps.resolveWorkerContext !== undefined ? { resolveWorkerContext: deps.resolveWorkerContext } : {}),
    ...(deps.resolveExpertProfile !== undefined ? { resolveExpertProfile: deps.resolveExpertProfile } : {}),
    ...(deps.findRecurrenceCandidates !== undefined ? { findRecurrenceCandidates: deps.findRecurrenceCandidates } : {}),
    ...(deps.onDiag !== undefined ? { onDiag: deps.onDiag } : {}),
  };
  const detailDeps: TasksDetailDeps = {
    db: deps.db,
    resolveWsPath: deps.resolveWsPath,
    ...(deps.gitExec !== undefined ? { git: { execFile: deps.gitExec } } : {}),
  };
  const linksDeps: SessionLinksDeps = { db: deps.db };
  // 结算仓装配单例（无状态闭包——批量最新结算读面与动词面共用单库连接）
  const settlements = createSettlementRepo(deps.db);
  return {
    async addTask(input: AddTaskInput): Promise<AddTaskResult> {
      return addTask(verbDeps, input);
    },
    async batchAddTasks(input: BatchAddTasksInput): Promise<BatchAddTasksResult> {
      return batchAddTasks(verbDeps, input);
    },
    async validateBatchAddTasks(input: Pick<BatchAddTasksInput, "projectKey" | "slug" | "tasks">): Promise<BatchItemError[]> {
      return validateBatchAddTasks(verbDeps, input);
    },
    async claimTask(input: ClaimTaskInput): Promise<ClaimTaskResult> {
      return claimTask(verbDeps, input);
    },
    async submitTask(input: SubmitTaskInput): Promise<SubmitTaskResult> {
      return submitTask(verbDeps, input);
    },
    /**
     * review_task_ac 域动词（spec §2.3 t9——仅校验受理，零落库）：每条结论的判据归一化后
     * 须等于该任务定义判据之一或该任务任一历史结算项判据（ac-match normalizeCriterion 同源
     * 单点），否则拒收并列出可用定义判据；met/evidence 必填由域层再断言（工具面已先收窄）。
     */
    async reviewTaskAc(input: ReviewTaskAcInput): Promise<ReviewTaskAcResult> {
      const row = resolveTaskRef(deps.db, input.projectKey, input.taskRef);
      const definition: readonly string[] = row.ac_json !== null ? (JSON.parse(row.ac_json) as string[]) : [];
      const sourceByKey = new Map<string, "definition" | "settlement">();
      definition.forEach((c) => {
        const k = normalizeCriterion(c);
        if (k !== "") sourceByKey.set(k, "definition");
      });
      for (const sr of settlements.listByTask(row.id)) {
        for (const ar of parseAcResults(sr.ac_results_json)) {
          const k = normalizeCriterion(typeof ar.criterion === "string" ? ar.criterion : "");
          if (k !== "" && !sourceByKey.has(k)) sourceByKey.set(k, "settlement");
        }
      }
      const results = input.results.map((r) => {
        if (typeof r.met !== "boolean") {
          throw new Error(`met must be a boolean, got ${String(r.met)} — met and evidence are both required per result item`);
        }
        if (typeof r.evidence !== "string" || r.evidence === "") {
          throw new Error("evidence must be a non-empty string — met and evidence are both required per result item");
        }
        const k = normalizeCriterion(r.criterion);
        const matched = k === "" ? undefined : sourceByKey.get(k);
        if (matched === undefined) {
          const available = definition.map((c, i) => `[${i + 1}] ${c}`).join(" | ");
          throw new Error(
            `criterion not recognized: '${r.criterion}' matches neither a task definition criterion ` +
              `nor any historical settlement item of this task; available definition criteria: ${available || "(none)"}`,
          );
        }
        return { criterion: r.criterion, matched, met: r.met, evidence: r.evidence };
      });
      return { taskId: row.id, accepted: true, results, ...(input.note !== undefined ? { note: input.note } : {}) };
    },
    async unblockTask(input: UnblockTaskInput): Promise<UnblockTaskResult> {
      return unblockTask(verbDeps, input);
    },
    async recordSpawn(input: RecordSpawnInput): Promise<void> {
      return recordSpawn(verbDeps, input);
    },
    async markE2eAttribution(input: MarkE2eAttributionInput): Promise<void> {
      return markE2eAttribution(verbDeps, input);
    },
    async readUnsettledChain(input: ReadUnsettledChainInput): Promise<ReadUnsettledChainResult> {
      return readUnsettledChain(verbDeps, input);
    },
    async reconcileInterrupted(input: ReconcileInterruptedInput): Promise<ReconcileInterruptedResult> {
      return reconcileInterrupted(verbDeps, input);
    },
    async transitionTask(input: TransitionTaskInput): Promise<TaskSnapshot> {
      return transitionTask(verbDeps, input);
    },
    async updateTask(input: UpdateTaskInput): Promise<TaskSnapshot> {
      return updateTask(verbDeps, input);
    },
    async queryTask(input: {
      projectKey: string;
      taskRef: { slug: string; localId: string };
      include?: { prerequisites?: boolean; waitingOnMe?: boolean; records?: boolean; sessions?: boolean };
    }) {
      return queryTask(verbDeps, input);
    },
    async validateFeatureTasks(input: ValidateContainerTasksInput): Promise<ValidateReport> {
      return validateFeatureTasks({ db: deps.db }, input);
    },
    async listTasks(q: ListTasksQuery): Promise<TaskCard[]> {
      return listTasks(verbDeps, q);
    },
    async taskStats(q: TaskStatsQuery): Promise<TaskStats> {
      return taskStats(verbDeps, q);
    },
    async taskSettlements(q: TaskSettlementsQuery): Promise<TaskSettlementRow[]> {
      return taskSettlements(verbDeps, q);
    },
    async taskGraph(q: TaskGraphQuery): Promise<TaskGraph> {
      return taskGraph(verbDeps, q);
    },
    async taskDetail(q: TaskDetailQuery): Promise<TaskDetail> {
      return taskDetail(detailDeps, q);
    },
    async sessionLinks(q: SessionLinksQuery): Promise<SessionTaskLinkCard[]> {
      return sessionLinks(linksDeps, q);
    },
    /**
   * AC 结算聚合投影（聚合动词 matchAcSettlements——判据文本清单进、聚合 DTO 出，
   * 零跨域 id：判据文本是唯一对齐键）。每任务取最新结算行，对齐目标 = 任务定义判据
   * （task_tasks.ac_json——spec 投影与进度读面同一 ac-match 对齐函数，无平行实现）；
   * 前缀命中发 aligned-by-prefix 诊断事件（onDiag 注入缝），投影照常。未达成判据并入
   * unmatched。
   */
  async matchAcSettlements(projectKey: string, criteria: readonly string[]): Promise<AcSettlementsAggregate> {
    const rows = deps.db
      .prepare<unknown[], { id: string; slug: string; local_id: string; ac_json: string | null }>(
        `SELECT id, slug, local_id, ac_json FROM task_tasks WHERE project_key = ? ORDER BY slug, local_id`,
      )
      .all(projectKey);
    const slugs = [...new Set(rows.map((r) => r.slug))];
    const latest = settlements.latestSettlementsByTask(projectKey, slugs);
    const acByTask = new Map(latest.map((r) => [r.task_id, parseAcResults(r.ac_results_json)]));
    return aggregateAcSettlements(
      criteria,
      rows.map((r) => ({
        taskRef: { slug: r.slug, localId: r.local_id },
        // 对齐目标 = 任务定义判据（ac_json）；NULL 定义回退聚合入参判据清单（ac-match 单点兜底）
        ...(r.ac_json !== null ? { definitionCriteria: parseAcCriteriaJson(r.ac_json) } : {}),
        acResults: acByTask.get(r.id) ?? [],
      })),
      { onPrefixAlign: (hit) => prefixDiagHook(deps, hit.taskRef)?.(hit) },
    );
  },
  /**
   * 批量最新结算行读（typert forgeTasks DTO 聚合 AC 进度数据源——settlement-repo 单条 SQL
   * 透传）：acResults 输出 = 结算项对任务定义判据（ac_json）的对齐投影（与 spec 投影同一
   * ac-match 对齐函数——acProgressOf 计数即对齐后进度）；前缀命中同样发 aligned-by-prefix。
   */
    async latestSettlementsByTask(projectKey: string, slugs: readonly string[]): Promise<LatestSettlementRow[]> {
      const defsById = new Map(
        deps.db
          .prepare<unknown[], { id: string; slug: string; local_id: string; ac_json: string | null }>(
            `SELECT id, slug, local_id, ac_json FROM task_tasks WHERE project_key = ?`,
          )
          .all(projectKey)
          .map((r) => [r.id, r] as const),
      );
      return settlements.latestSettlementsByTask(projectKey, slugs).map((row) => {
        const task = defsById.get(row.task_id);
        const definition = task !== undefined ? parseAcCriteriaJson(task.ac_json) : [];
        return {
          taskId: row.task_id,
          result: row.result,
          acResults: alignAcResultsToDefinition(
            definition,
            parseAcResults(row.ac_results_json),
            task !== undefined ? prefixDiagHook(deps, { slug: task.slug, localId: task.local_id }) : undefined,
          ),
          commitHash: row.commit_hash,
        };
      });
    },
  };
}

export type TasksService = ReturnType<typeof createTasksService>;
