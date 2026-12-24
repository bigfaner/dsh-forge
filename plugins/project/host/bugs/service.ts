// bugs 域服务：registerBug/resolveBug/updateBug/listBugs/getBug/findRecurrenceCandidates/
// aggregateByErrorType/commitFiles/fileDiff。存储 = project.db BugsRepo（行级读写门唯一持
// SQL——域内禁直持 SQL）；行级归属键 project_key NOT NULL（I5：派生失败拒写）；契约类型
// 单源 = lib/api dto/bugs；服务缝契约 = lib/api ports BugsServicePort（tool = 薄封装消费）。
// 状态机：open→fixed｜unresolved 单向（终态再迁移 ERR_BUG_ALREADY_RESOLVED 拒绝——并发
// 窗口由 repo.resolveIfOpen 单语句守卫收口）；summary ≤50 字超长拒写；fixed 必带
// commit_hash（agent 原子提交后捕获，工具不自取 HEAD）；unresolved 必带因。
// 写动词闭包尾部 notify（装配注入——子 tab 刷新依赖；缺席 = 零通知降级）。
// 动词本体步骤拆分归 service-verbs.ts；git 解析径叶子件归 git-lookup.ts；
// recurrence 纯算法归 recurrence.ts；resolve 三径步骤归 resolve-verbs.ts。
import type {
  BugCard,
  BugCommitFile,
  BugCommitFilesQuery,
  BugFileDiffQuery,
  BugRecurrenceScope,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
  RegisterBugInput,
  RegisterBugResult,
  ResolveBugInput,
  UpdateBugInput,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  BugErrorTypeAggregate,
  BugRecurrenceCandidate,
} from '@dsh-forge/lib-api/dto/forge'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { BugsRepo } from '../db/repositories/bugs.js'
import type { BugRow } from '../db/row-types.js'
import { BugNotFoundError, BugProjectKeyRequiredError } from './errors.js'
import {
  resolveClosedOutcome,
  resolveFixedOutcome,
  resolveUnresolvedOutcome,
  type BugVerbCtx,
} from './resolve-verbs.js'
import { defaultExecFile, type GitExecFile } from './git-lookup.js'
import {
  aggregateByErrorTypeStep,
  commitFilesStep,
  fileDiffStep,
  errorTypeSuggestionsOf,
  findRecurrenceCandidatesStep,
  getBugStep,
  listBugsStep,
  registerBugStep,
  updateBugStep,
  type BugServiceCtx,
} from './service-verbs.js'
import {
  bugWorkbenchPageStep,
  type BugWorkbenchReadCtx,
} from './workbench-page.js'
// ── git 解析径（叶子件单源——导出签名不变，本体归 git-lookup.ts）──

export {
  GIT_BUG_TIMEOUT_MS,
  GIT_IDENTITY_FALLBACK,
  resolveFixEvidence,
  resolveGitIdentity,
} from './git-lookup.js'
export type { FixEvidence, GitExecFile } from './git-lookup.js'
export {
  appendRevisionSection,
  BUG_SUMMARY_MAX_CHARS,
} from './revision-section.js'
export { bugSearchKeys } from './service-verbs.js'
export { BUG_DIFF_MAX_CHARS } from './service-verbs.js'
export { ERROR_TYPE_SUGGESTIONS_LIMIT } from './service-verbs.js'

export interface BugsServiceDeps {
  /** project.db bugs 行级读写门（域内唯一持 SQL——repositories 单点） */
  readonly bugs: BugsRepo
  /** 行级归属键派生缝（I5）：projectId → project_key；null/空 = 派生失败拒写。
   *  起支持异步派生（core 代 projectId 走 registry 官方锚兜底链——project-key.ts） */
  readonly resolveProjectKey: (
    projectId: string,
  ) => string | null | Promise<string | null>
  /** git 解析径 cwd（fixed 证据反查/身份解析——归属解析链供 main 行路径） */
  readonly resolveMainPath: (projectId: string) => string
  /** execFile 注入（测试桩受控成败——生产缺省 node:child_process） */
  readonly execFile?: GitExecFile
  /** 写动词闭包尾部通知缝（子 tab 刷新依赖——装配注入；缺席 = 零通知降级） */
  readonly notify?: (projectId: string) => void
  /** 失败路径诊断缝（clean-code-review P1-3——bugs 域零诊断站点收口；缺席 = 零 emit 纯增量）。
   *  装配注入 diag 单源（projects/errors.ts diag）；测试注入收集闭包。 */
  readonly onDiag?:
    | ((payload: Omit<DiagEventPayload, 'process'>) => void)
    | undefined
}

export function createBugsService(deps: BugsServiceDeps) {
  const execFile = deps.execFile ?? defaultExecFile
  /** 失败路径 warn 留痕（P1-3——git 解析径 fail-soft 吞错面统一诊断出口；fire-and-forget）。
   *  发射面 = lib-diag emitDiagOrFallback 单源（缝缺席 console 按级兜底——诊断不静默；
   *  四域互禁边界约束下不经 projects/errors.ts 桥）。 */
  const report = (
    event: 'bug-git-identity' | 'bug-git-evidence',
    message: string,
  ): void => {
    emitDiagOrFallback(deps.onDiag, { event, level: 'warn', message })
  }
  /** 归属圈定（I5）：projectId → project_key；派生失败拒写/拒读（行级归属键 NOT NULL） */
  const keyOf = async (projectId: string): Promise<string> => {
    const k = await deps.resolveProjectKey(projectId)
    if (k === null || k === '')
      throw new BugProjectKeyRequiredError({ projectId })
    return k
  }
  const byId = (rows: readonly BugRow[], id: string): BugRow | undefined =>
    rows.find((r) => r.id === id)
  const suggestions = (projectKey: string): readonly string[] =>
    errorTypeSuggestionsOf(deps.bugs, projectKey)
  /** 定位本行（404 + 归属圈定守卫——单库多项目下他项目 bugId 不穿透） */
  const locate = async (
    projectId: string,
    bugId: string,
  ): Promise<{ key: string; row: BugRow }> => {
    const key = await keyOf(projectId)
    const row = byId(deps.bugs.listByProject(key), bugId)
    if (row === undefined) throw new BugNotFoundError({ projectId, bugId })
    return { key, row }
  }
  // 动词步骤协作缝（步骤函数显式传参——deps/report/keyOf/locate/suggestions 一次性装配）
  const ctx: BugServiceCtx = {
    deps,
    execFile,
    report,
    keyOf,
    locate,
    suggestions,
  }
  // resolve 三径协作面（既有 resolve-verbs.ts 步骤缝——deps/locate/report 一次性装配）
  const verbCtx: BugVerbCtx = {
    deps,
    execFile,
    locate,
    report,
  }
  const workbenchCtx: BugWorkbenchReadCtx = { deps, keyOf }
  return {
    /** 登记 → open 行 + errorType 参考集合（步骤本体归 service-verbs.ts registerBugStep） */
    registerBug(input: RegisterBugInput): Promise<RegisterBugResult> {
      return registerBugStep(ctx, input)
    },

    /** 终态回填（open→fixed｜unresolved｜closed 单向；outcome 三径步骤归 resolve-verbs.ts） */
    async resolveBug(input: ResolveBugInput): Promise<BugCard> {
      if (input.outcome === 'unresolved')
        return resolveUnresolvedOutcome(verbCtx, input)
      if (input.outcome === 'closed')
        return resolveClosedOutcome(verbCtx, input)
      return resolveFixedOutcome(verbCtx, input)
    },

    /** 登记后认知更新（修正面 v2——步骤本体归 service-verbs.ts updateBugStep） */
    updateBug(
      input: UpdateBugInput,
      session?: { readonly sessionId?: string },
    ): Promise<BugCard> {
      return updateBugStep(ctx, input, session)
    },

    /** 列表读面（search + status 过滤 + active|created 排序——步骤归 listBugsStep） */
    listBugs(q: ListBugsQuery): Promise<BugCard[]> {
      return listBugsStep(ctx, q)
    },

    /** 台账 recurrence 候选只读聚合（步骤归 findRecurrenceCandidatesStep） */
    findRecurrenceCandidates(
      projectId: string,
      scope: BugRecurrenceScope,
    ): Promise<readonly BugRecurrenceCandidate[]> {
      return findRecurrenceCandidatesStep(ctx, projectId, scope)
    },

    /** errorType 聚合读法（步骤归 aggregateByErrorTypeStep） */
    aggregateByErrorType(
      projectId: string,
    ): Promise<readonly BugErrorTypeAggregate[]> {
      return aggregateByErrorTypeStep(ctx, projectId)
    },

    /** 单条全卡读法（BugCard + 链上下文 + bug_revisions 留痕——步骤归 getBugStep） */
    getBug(q: GetBugQuery): Promise<GetBugResponse> {
      return getBugStep(ctx, q)
    },

    bugWorkbenchPage(q: BugWorkbenchQuery): Promise<BugWorkbenchPage> {
      return bugWorkbenchPageStep(workbenchCtx, q)
    },

    /** commit 变更文件清单（fixed 证据读面——步骤归 commitFilesStep） */
    commitFiles(q: BugCommitFilesQuery): Promise<BugCommitFile[]> {
      return commitFilesStep(ctx, q)
    },

    /** 单文件 unified diff（步骤归 fileDiffStep） */
    fileDiff(q: BugFileDiffQuery): Promise<{ diff: string }> {
      return fileDiffStep(ctx, q)
    },
  }
}
