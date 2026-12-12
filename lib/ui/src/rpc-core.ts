import type { DirFactRow } from '@dsh-forge/lib-api/dto/project'
import type { RpcErrorPayload } from '@dsh-forge/lib-api/errors'
import type { RpcResult } from '@dsh-forge/lib-api/dto/rpc'
import type {
  WorktreeAheadBehindRequest,
  WorktreeAheadBehindResult,
  WorktreeBranchesRequest,
  WorktreeBranchesResult,
  WorktreeChecksRequest,
  WorktreeChecksResult,
  WorktreeCreateRequest,
  WorktreeCreateResult,
  WorktreeDeleteRequest,
  WorktreeDeleteResult,
  WorktreeEnsureWorkspaceRequest,
  WorktreeEnsureWorkspaceResult,
  WorktreeListRequest,
  WorktreeListResult,
  WorktreeResolveRequest,
  WorktreeResolveResult,
  WorktreeSelectRequest,
  WorktreeSelectResult,
  WorktreeSealRequest,
  WorktreeSealResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  namespaceFaceOf,
  type ForgeRemoteFace,
  type ForgeRemoteNamespaceFace,
} from './forge-remote-namespaces.js'

export class RpcClientError extends Error {
  readonly code: RpcErrorPayload['code']
  readonly data: RpcErrorPayload['data']

  constructor(payload: RpcErrorPayload) {
    super(payload.message)
    this.name = 'RpcClientError'
    this.code = payload.code
    this.data = payload.data
  }
}

export type ForgeRemoteMethodFn = Exclude<
  ForgeRemoteNamespaceFace[string],
  undefined
>

export type ForgeRemoteRaw = ReturnType<ForgeRemoteMethodFn>

export type ForgeRemoteMethodCaller = (
  ...args: ForgeRemoteRaw[]
) => ForgeRemoteRaw

export interface ForgeRemoteFaceAnchor {
  readonly resolver: () => ForgeRemoteFace | undefined
  readonly diag?: (line: string) => void
}

type PageAnchorWake = () => void

type PageAnchorValue =
  | ForgeRemoteFaceAnchor
  | boolean
  | Set<PageAnchorWake>
  | undefined

export type ForgePageAnchorScope = Record<string, PageAnchorValue> &
  typeof globalThis

export function forgePageScopeOf(): ForgePageAnchorScope {
  return globalThis as ForgePageAnchorScope
}

function faceAnchorOf(
  faceAnchorKey: string,
): ForgeRemoteFaceAnchor | undefined {
  const anchor = forgePageScopeOf()[faceAnchorKey] as
    | ForgeRemoteFaceAnchor
    | undefined
  if (anchor === undefined || anchor === null || typeof anchor !== 'object')
    return undefined
  if (typeof anchor.resolver !== 'function') return undefined
  return anchor
}

function remoteMountSettled(
  mountSettledAnchorKey: string,
  faceAnchorKey: string,
): boolean {
  if (forgePageScopeOf()[mountSettledAnchorKey] === true) return true
  return faceAnchorOf(faceAnchorKey) !== undefined
}

function waitersSetOf(waitersAnchorKey: string): Set<PageAnchorWake> {
  const scope = forgePageScopeOf()
  const existing = scope[waitersAnchorKey]
  if (existing instanceof Set) return existing
  const created = new Set<PageAnchorWake>()
  scope[waitersAnchorKey] = created
  return created
}

function wakeMountSettledWaiters(waitersAnchorKey: string | undefined): void {
  if (waitersAnchorKey === undefined) return
  const waiters = waitersSetOf(waitersAnchorKey)
  for (const wake of waiters) wake()
  waiters.clear()
}

function waitForNextMountSettledOf(
  waitersAnchorKey: string | undefined,
): Promise<void> {
  if (waitersAnchorKey === undefined)
    return Promise.reject(new Error('等待者等待需要配置 waitersAnchorKey'))
  return new Promise((resolve) => {
    waitersSetOf(waitersAnchorKey).add(resolve)
  })
}

function waitForMountSettledOf(
  mountSettledAnchorKey: string,
  faceAnchorKey: string,
  waitersAnchorKey: string | undefined,
): Promise<void> {
  if (remoteMountSettled(mountSettledAnchorKey, faceAnchorKey))
    return Promise.resolve()
  return waitForNextMountSettledOf(waitersAnchorKey)
}

function methodOf(
  ns: ForgeRemoteNamespaceFace | undefined,
  method: string,
): ForgeRemoteMethodFn | undefined {
  const fn = ns?.[method]
  return typeof fn === 'function' ? fn : undefined
}

type RemoteResultProjection =
  | { ok: true; data: ForgeRemoteRaw }
  | {
      ok: false
      error: { code: string; message: string; data: RpcErrorPayload['data'] }
    }

function remoteResultOf(
  raw: ForgeRemoteRaw,
  channel: string,
  logPrefix: string,
): RemoteResultProjection {
  if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
    throw new Error(
      `${logPrefix}: forge remote 响应形状非法（channel=${channel}）——期望 RemoteResult 信封，实得 ${raw === null ? 'null' : typeof raw}`,
    )
  }
  const result = raw as {
    ok: boolean
    value?: ForgeRemoteRaw
    error?: {
      code?: string
      message?: string
      details?: RpcErrorPayload['data']
    }
  }
  if (result.ok) return { ok: true, data: result.value }
  return {
    ok: false,
    error: {
      code:
        typeof result.error?.code === 'string' ? result.error.code : 'internal',
      message:
        typeof result.error?.message === 'string'
          ? result.error.message
          : 'forge remote failure',
      data: result.error?.details,
    },
  }
}

export interface ForgeRpcCoreConfig {
  readonly faceAnchorKey: string
  readonly mountSettledAnchorKey: string
  readonly waitersAnchorKey?: string
  readonly logPrefix?: string
}

export interface ForgeRpcCore {
  readonly installForgeRemoteFace: (
    resolver: () => ForgeRemoteFace | undefined,
    onDiag?: (line: string) => void,
  ) => void
  readonly forgeRemoteFaceOf: () => ForgeRemoteFace | undefined
  readonly forgeRemoteMountSettled: () => boolean
  readonly publishForgeRemoteMountSettled: () => void
  readonly resetForgeRemoteMountSettled: () => void
  readonly waitForForgeRemoteMountSettled: () => Promise<void>
  readonly waitForNextForgeRemoteMountSettled: () => Promise<void>
  readonly forgeRemoteDiagOf: () => ((line: string) => void) | undefined
  readonly invokeRemote: <T>(
    namespace: keyof ForgeRemoteFace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ) => Promise<T>
  readonly streamRemote: <T>(
    namespace: keyof ForgeRemoteFace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ) => AsyncIterable<T>
}

export function createForgeRpcCore(config: ForgeRpcCoreConfig): ForgeRpcCore {
  const { faceAnchorKey, mountSettledAnchorKey } = config
  const waitersAnchorKey = config.waitersAnchorKey
  const logPrefix = config.logPrefix ?? 'dsh-forge client'

  let forgeRemoteResolver: (() => ForgeRemoteFace | undefined) | undefined
  let rpcDiag: ((line: string) => void) | undefined

  function faceSeamOf(): ForgeRemoteFaceAnchor {
    if (forgeRemoteResolver !== undefined)
      return { resolver: forgeRemoteResolver, diag: rpcDiag }
    return faceAnchorOf(faceAnchorKey) ?? { resolver: () => undefined }
  }

  function installForgeRemoteFace(
    resolver: () => ForgeRemoteFace | undefined,
    onDiag?: (line: string) => void,
  ): void {
    forgeRemoteResolver = resolver
    if (onDiag !== undefined) rpcDiag = onDiag
    forgePageScopeOf()[faceAnchorKey] = { resolver, diag: onDiag }
  }

  function forgeRemoteFaceOf(): ForgeRemoteFace | undefined {
    return faceSeamOf().resolver()
  }

  function forgeRemoteMountSettled(): boolean {
    return remoteMountSettled(mountSettledAnchorKey, faceAnchorKey)
  }

  function publishForgeRemoteMountSettled(): void {
    forgePageScopeOf()[mountSettledAnchorKey] = true
    wakeMountSettledWaiters(waitersAnchorKey)
  }

  function resetForgeRemoteMountSettled(): void {
    const scope = forgePageScopeOf()
    delete scope[mountSettledAnchorKey]
    delete scope[faceAnchorKey]
  }

  const waitForForgeRemoteMountSettled = (): Promise<void> =>
    waitForMountSettledOf(
      mountSettledAnchorKey,
      faceAnchorKey,
      waitersAnchorKey,
    )

  const waitForNextForgeRemoteMountSettled = (): Promise<void> =>
    waitForNextMountSettledOf(waitersAnchorKey)

  function forgeRemoteDiagOf(): ((line: string) => void) | undefined {
    return faceSeamOf().diag ?? rpcDiag
  }

  function remoteFaceMethodOf(
    namespace: keyof ForgeRemoteFace,
    method: string,
  ): ForgeRemoteMethodCaller {
    const seam = faceSeamOf()
    const face = seam.resolver()
    const ns = face === undefined ? undefined : namespaceFaceOf(face, namespace)
    const fn = methodOf(ns, method)
    if (fn === undefined) {
      const line = `${logPrefix}: 官方 forge remote 面缺席（${String(namespace)}.${method}）——通道不可用（诚实降级）`
      if (remoteMountSettled(mountSettledAnchorKey, faceAnchorKey)) {
        const emit = seam.diag ?? rpcDiag
        if (emit !== undefined) emit(line)
        else console.warn(`[forge-rpc-transport] ${line}`)
      }
      throw new Error(line)
    }
    return fn as ForgeRemoteMethodCaller
  }

  async function invokeRemote<T>(
    namespace: keyof ForgeRemoteFace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ): Promise<T> {
    const fn = remoteFaceMethodOf(namespace, method)
    return invokeEnvelope(await fn(...args), `${String(namespace)}/${method}`)
  }

  async function invokeEnvelope<T>(
    raw: ForgeRemoteRaw,
    channel: string,
  ): Promise<T> {
    const result = remoteResultOf(raw, channel, logPrefix) as RpcResult<T>
    if (result.ok) return result.data
    throw new RpcClientError(result.error)
  }

  function streamRemote<T>(
    namespace: keyof ForgeRemoteFace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ): AsyncIterable<T> {
    const fn = remoteFaceMethodOf(namespace, method)
    const handle = fn(...args) as AsyncIterable<T>
    return (async function* () {
      for await (const frame of handle) yield frame
    })()
  }

  return {
    installForgeRemoteFace,
    forgeRemoteFaceOf,
    forgeRemoteMountSettled,
    publishForgeRemoteMountSettled,
    resetForgeRemoteMountSettled,
    waitForForgeRemoteMountSettled,
    waitForNextForgeRemoteMountSettled,
    forgeRemoteDiagOf,
    invokeRemote,
    streamRemote,
  }
}

export interface ForgeWorktreeRpc {
  list(q: WorktreeListRequest): Promise<WorktreeListResult>
  create(q: WorktreeCreateRequest): Promise<WorktreeCreateResult>
  delete(q: WorktreeDeleteRequest): Promise<WorktreeDeleteResult>
  aheadBehind(q: WorktreeAheadBehindRequest): Promise<WorktreeAheadBehindResult>
  branches(q: WorktreeBranchesRequest): Promise<WorktreeBranchesResult>
  checks(q: WorktreeChecksRequest): Promise<WorktreeChecksResult>
  seal(q: WorktreeSealRequest): Promise<WorktreeSealResult>
  followSeal(q: WorktreeSealRequest): AsyncIterable<WorktreeSealResult>
  select(q: WorktreeSelectRequest): Promise<WorktreeSelectResult>
  selected(q: {
    readonly projectRoot: string
  }): Promise<{ readonly path?: string }>
  ensureWorkspace(
    q: WorktreeEnsureWorkspaceRequest,
  ): Promise<WorktreeEnsureWorkspaceResult>
  resolve(q: WorktreeResolveRequest): Promise<WorktreeResolveResult>
}

export interface ForgeDirsRpc {
  facts(projectId: string): Promise<DirFactRow[]>
}
