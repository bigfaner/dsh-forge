// seal 在场清单与 aheadBehind 读取步骤拆分（sealStateOf 私有步骤——依赖单向：seal → 本件）。
import { readAheadBehind, type WorktreeListDiag } from './git-read-cache.js'
import type { WorktreeServiceContext } from './service.js'
import type { SealCallOptions } from './seal.js'

/**
 * 在场清单现查（R5：拦截回调内现查，不消费切换时点快照）。presenceFresh=true（发送拦截专供
 * 调用——sealForSendGuard 入口）走 listPresentFresh——绕过清单缓存实时 git worktree list；
 * followSeal 路径（缺省）走 listPresent——经清单缓存读面。在场性读取策略是每次调用的
 * 参数（单通道——bindBranchMemo/driftMemo 与漂移边沿全 seal 调用共闭包，边沿只发一次）。
 * P0-1：listPresent 失败 = 在场性不可判定 ≠ 树已删——禁止静默折叠空集（空集会被
 * seal-guard 恒判 sealed → git 瞬时故障即误封存）。warn 留痕 + presentUnknown=true
 * 显式降级（fail-open 于瞬时 IO，fail-loud 于诊断；seal 判定本次不封存）。
 */
export async function readPresentList(
  ctx: WorktreeServiceContext,
  resolution: { readonly projectRoot: string },
  callOptions: SealCallOptions,
): Promise<{ present: readonly string[]; presentUnknown: boolean }> {
  const readPresent =
    callOptions.presenceFresh === true ? ctx.listPresentFresh : ctx.listPresent
  try {
    return {
      present: await readPresent(resolution.projectRoot),
      presentUnknown: false,
    }
  } catch (cause) {
    ctx.warn(
      `[git-worktree] worktree-seal-degraded：在场清单现查失败（presentUnknown 显式降级——seal 判定本次不封存）：` +
        `projectRoot=${resolution.projectRoot}：${String(cause)}`,
    )
    return { present: [], presentUnknown: true }
  }
}

/**
 * aheadBehind 现算（树级操作——cwd 纪律同 aheadBehind 通道）：host 解析面单点，随 seal 通道
 * 一次带回（chip 内联展示数据源）；branch 落空（detached/unborn）= null 零注入。
 * 失败语义透传：读面经领先落后缓存（诊断经 cacheDiag 分级缝），失败不落缓存
 * （下次请求重新探测），seal 返回值 aheadBehind 仍为 null（对外形状不变）；debug 留痕不静默。
 */
export function readAheadBehindCounts(
  ctx: WorktreeServiceContext,
  cacheDiag: WorktreeListDiag,
  cwd: string,
  branch: string,
  projectRoot: string,
): Promise<{ ahead: number; behind: number } | null> {
  if (branch === '') return Promise.resolve(null)
  return readAheadBehind(projectRoot, cwd, branch, {
    ttlMs: ctx.aheadBehindTtlMs,
    diag: cacheDiag,
  }).catch((cause: Error) => {
    ctx.deps.debugDiag?.(
      `[git-worktree] seal aheadBehind 探测失败（不落缓存，下次重新探测）：cwd=${cwd}：${String(cause)}`,
    )
    return null
  })
}
