// 封存判定快照通道（plugin-project 1.13 单体拆解——binding-derivation §2.1/§2.3 推导制读侧）。
// 绑定 = header.cwd——实时 branch + 盘上在场性（evaluateSeal）+ aheadBehind 现算；
// G7② 判序：request.cwd 在场时先查项目能力缓存——判非 git 直接返回（零会话日志读）。
// 依赖方向：service 单向（type-only import 协作面）；留痕惰性补写经 bind-events 注入实例。
// 私有步骤拆分（依赖单向）：seal-drift（漂移判定）/ seal-present（在场清单 + aheadBehind 现算）。
import type {
  WorktreeSealRequest,
  WorktreeSealResult,
} from '@dsh-forge/lib-api/dto/worktree'
import { type WorktreeListDiag } from './git-read-cache.js'
import { evaluateSeal } from './seal-guard.js'
import { worktreeNameOf } from './git-client.js'
import type { WorktreeServiceContext } from './service.js'
import type { BindEvents } from './bind-events.js'
import {
  createBranchDriftTracker,
  createSealReadFactory,
} from './seal-drift.js'
import { readAheadBehindCounts, readPresentList } from './seal-present.js'

export type SealChannel = (
  request: WorktreeSealRequest,
  callOptions?: SealCallOptions,
) => Promise<WorktreeSealResult>

/** 单次 seal 调用的读取策略（内部函数形态——不改 lib 的 WorktreeSealRequest DTO） */
export interface SealCallOptions {
  /** presenceFresh = 发送拦截专供——在场清单绕过清单缓存现查（每次调用声明，非通道级） */
  readonly presenceFresh?: boolean | undefined
}

export function createSealChannel(
  ctx: WorktreeServiceContext,
  bind: BindEvents,
): SealChannel {
  const { deps } = ctx
  // 清单缓存诊断缝（分级最小面）：命中 debug（debugDiag 缺席 = no-op 零发射）、失效与监听
  // 退回 info（经 warn 缝带级别——bug 5a9568c8）——生产路径零 console 直落。
  const cacheDiag: WorktreeListDiag = {
    debug: (line) => deps.debugDiag?.(line),
    info: (line) => deps.warn?.(line, 'info'),
  }
  const evaluateDrift = createBranchDriftTracker(
    ctx,
    bind,
    deps,
    createSealReadFactory(deps),
  )

  return async function sealStateOf(
    request,
    callOptions: SealCallOptions = {},
  ) {
    if (
      request.cwd !== undefined &&
      (await ctx.cachedResolve(request.cwd)) === null
    ) {
      return { isGit: false, sealed: false, binding: null }
    }
    const header = await ctx.headerOf(request.sessionId)
    const cwd = header.cwd ?? request.cwd
    if (cwd === undefined || cwd === '')
      return { isGit: false, sealed: false, binding: null }
    const resolution = await ctx.cachedResolve(cwd)
    if (resolution === null)
      return { isGit: false, sealed: false, binding: null }
    const branch = await ctx.resolveBranch(cwd)
    const { present, presentUnknown } = await readPresentList(
      ctx,
      resolution,
      callOptions,
    )
    const decision = presentUnknown
      ? { sealed: false }
      : evaluateSeal({ worktreePath: cwd, branch }, present)
    const counts = await readAheadBehindCounts(
      ctx,
      cacheDiag,
      cwd,
      branch,
      resolution.projectRoot,
    )
    // 漂移判定（binding-derivation §2.2/§2.6——步骤归 seal-drift.ts）
    const branchDrift = await evaluateDrift(request, cwd, branch)
    deps.bindDiag?.(
      `[git-worktree] session-bind 推导判定：sessionId=${request.sessionId} cwd=${cwd} branch=${branch || '(落空)'} ` +
        `sealed=${decision.sealed} aheadBehind=${counts === null ? 'null' : `${counts.ahead}/${counts.behind}`}`,
    )
    return {
      isGit: true,
      sealed: decision.sealed,
      binding: { worktreePath: cwd, branch },
      projectRoot: resolution.projectRoot,
      worktreeName: worktreeNameOf(cwd),
      aheadBehind: counts,
      branchDrift,
      ...(presentUnknown ? { presentUnknown: true } : {}),
    }
  }
}
