// seal 漂移判定步骤拆分（sealStateOf 私有步骤——依赖单向：seal → 本件；
// memos 随通道闭包一次装配，bind-drift 边沿 emit 单点在位）。
import { SessionId } from '@deepseek-ai/dsh-session'
import { normalizePathForCompare } from './seal-guard.js'
import { readLatestWorktreeBind } from './session-attach.js'
import type { WorktreeServiceContext } from './service.js'
import type { BindEvents } from './bind-events.js'

/** 漂移判定产物（branchDrift = banner 数据源，判定随 seal 现算） */
export interface BranchDrift {
  readonly bindBranch: string
  readonly branch: string
}

/** 留痕校验读面（seal 惰性补写链共用——sessionPersistence 只读打开，返回官方 handle） */
export interface SealReadFactory {
  openRead(
    sessionId: string,
  ): ReturnType<
    NonNullable<
      import('./service.js').WorktreeServiceDeps['sessionPersistence']
    >['open']
  >
}

/**
 * 漂移判定追踪器（binding-derivation §2.2/§2.6）：实时 branch ≠ 留痕 branch → branchDrift
 * + 触发/消除边沿 bind-drift 埋点（info）。留痕缺读：缺留痕时首次校验以实时 branch 惰性补写
 * （补写值 ≈ 创建时刻快照，语义不失真）；读失败按「有留痕=当前」降级（fail-soft，
 * 不补写不警示）。branch 落空（detached/unborn）= 不判漂移。
 * bindBranchMemo/driftMemo 与漂移边沿全 seal 调用共闭包，边沿只发一次。
 */
export function createBranchDriftTracker(
  ctx: WorktreeServiceContext,
  bind: BindEvents,
  deps: WorktreeServiceContext['deps'],
  readFactory: SealReadFactory,
): (
  request: { readonly sessionId: string },
  cwd: string,
  branch: string,
) => Promise<BranchDrift | null> {
  // 留痕校验记忆（性能钉：seal 通道高频——每 (session, cwd) 只做一次「缺留痕」读+补写判定；
  // 值 = 留痕 branch（'' = 读失败按「有留痕=当前」降级），留痕一旦落定不再重读）。
  const bindBranchMemo = new Map<string, string>()
  // 漂移态记忆（边沿源：每会话上一 seal 的漂移态；触发/消除跳变才 emit——埋点与推送各一条）
  const driftMemo = new Map<string, boolean>()
  return async (request, cwd, branch) => {
    if (branch === '') return null
    const memoKey = normalizePathForCompare(cwd) + '|' + request.sessionId
    let bindBranch = bindBranchMemo.get(memoKey)
    if (bindBranch === undefined) {
      let found: string | null = null
      try {
        found =
          (await readLatestWorktreeBind(request.sessionId, readFactory))
            ?.branch ?? null
      } catch (cause) {
        // 补点（diag-milestone-coverage）：留痕读失败按「有留痕=当前」降级——漂移校验本次
        // 跳过（路由不受影响但漂移不警示），非零影响 → warn 不静默（memo 钉单会话单条）。
        ctx.warn(
          `[git-worktree] 留痕读失败（按有留痕=当前降级，漂移校验本次跳过）：sessionId=${request.sessionId} cwd=${cwd}：${String(cause)}`,
        )
        found = branch // 读失败降级（不补写——漂移校验按无漂移走，路由不受影响）
      }
      if (found === null) {
        await bind.appendBindMarker(request.sessionId, cwd) // 惰性补写（失败 fail-soft + warn）
        found = branch
      }
      bindBranch = found
      bindBranchMemo.set(memoKey, bindBranch)
    }
    let branchDrift: BranchDrift | null = null
    if (bindBranch !== '' && bindBranch !== branch)
      branchDrift = { bindBranch, branch }
    const drifted = branchDrift !== null
    const prev = driftMemo.get(request.sessionId)
    if (prev !== undefined && prev !== drifted) {
      deps.bindDriftDiag?.(
        `[git-worktree] bind-drift ${drifted ? '触发' : '消除'}：sessionId=${request.sessionId} cwd=${cwd} ` +
          `留痕=${bindBranch} 实时=${branch}`,
      )
    }
    driftMemo.set(request.sessionId, drifted)
    return branchDrift
  }
}

/** 留痕校验读面装配（SessionId 过桥——header 只读头；留痕读面单点） */
export function createSealReadFactory(
  deps: WorktreeServiceContext['deps'],
): SealReadFactory {
  return {
    openRead: async (sessionId: string) => {
      const handle = await deps.sessionPersistence?.open(
        SessionId(sessionId),
        'read',
      )
      if (handle === undefined)
        throw new Error('sessionPersistence 缺席——留痕读面不可用')
      return handle
    },
  }
}
