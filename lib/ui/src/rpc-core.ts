import type { RpcErrorPayload } from '@dsh-forge/lib-api/errors'
import type { RpcResult } from '@dsh-forge/lib-api/dto/rpc'
import type { ForgeNamespace } from './forge-remote-namespaces.js'
import {
  typedNamespaceFaceOf,
  type ForgeNamespaceFaceLike,
  type ForgeRemoteMethodArgs,
  type ForgeRemoteMethodFn,
  type ForgeRemoteMethodNames,
  type ForgeRemoteMethodOk,
  type ForgeRemoteRaw,
  type ForgeTypedRemoteFace,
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

export type { ForgeRemoteMethodFn, ForgeRemoteRaw }

export interface ForgeRemoteFaceAnchor<Face = ForgeRemoteRaw> {
  readonly resolver: () => Face | undefined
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

function faceAnchorOf<Face>(
  faceAnchorKey: string,
): ForgeRemoteFaceAnchor<Face> | undefined {
  const anchor = forgePageScopeOf()[faceAnchorKey] as
    | ForgeRemoteFaceAnchor
    | undefined
  if (anchor === undefined || anchor === null || typeof anchor !== 'object')
    return undefined
  if (typeof anchor.resolver !== 'function') return undefined
  return {
    resolver: () => anchor.resolver() as Face | undefined,
    ...(anchor.diag === undefined ? {} : { diag: anchor.diag }),
  }
}

function remoteMountSettled(
  mountSettledAnchorKey: string,
  faceAnchorKey: string,
): boolean {
  if (forgePageScopeOf()[mountSettledAnchorKey] === true) return true
  return faceAnchorOf<ForgeTypedRemoteFace>(faceAnchorKey) !== undefined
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

type RemoteResultProjection =
  | { ok: true; data: ForgeRemoteRaw }
  | {
      ok: false
      error: { code: string; message: string; data: RpcErrorPayload['data'] }
    }

type ForgeRemoteMethodCaller = (...args: ForgeRemoteRaw[]) => ForgeRemoteRaw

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

export interface ForgeRpcCore<
  Face extends ForgeTypedRemoteFace = ForgeTypedRemoteFace,
> {
  readonly installForgeRemoteFace: (
    resolver: () => Face | undefined,
    onDiag?: (line: string) => void,
  ) => void
  readonly forgeRemoteFaceOf: () => Face | undefined
  readonly forgeRemoteMountSettled: () => boolean
  readonly publishForgeRemoteMountSettled: () => void
  readonly resetForgeRemoteMountSettled: () => void
  readonly waitForForgeRemoteMountSettled: () => Promise<void>
  readonly waitForNextForgeRemoteMountSettled: () => Promise<void>
  readonly forgeRemoteDiagOf: () => ((line: string) => void) | undefined
  readonly invokeRemote: {
    <
      Ns extends keyof Face & ForgeNamespace,
      M extends ForgeRemoteMethodNames<Ns>,
    >(
      namespace: Ns,
      method: M,
      args: ForgeRemoteMethodArgs<Ns, M>,
    ): Promise<ForgeRemoteMethodOk<Ns, M>> // 契约推导形态：args/返回值由官方 TypertRemoteNamespaceMap 增广推导，方法名键集钉住（拼错编译红）；未增广族回退机械宽面
  }
  readonly invokeRemoteExplicit: <T>(
    namespace: keyof Face & ForgeNamespace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ) => Promise<T> // 显式供型形态（跨插件动态分发径——方法名不经增广键集钉住，调用方自证出参类型）
  readonly streamRemote: {
    <
      Ns extends keyof Face & ForgeNamespace,
      M extends ForgeRemoteMethodNames<Ns>,
    >(
      namespace: Ns,
      method: M,
      args: ForgeRemoteMethodArgs<Ns, M>,
    ): AsyncIterable<ForgeRemoteMethodOk<Ns, M>> // 同 invokeRemote 契约推导形态——返回流帧迭代器
  }
  readonly streamRemoteExplicit: <T>(
    namespace: keyof Face & ForgeNamespace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ) => AsyncIterable<T>
}

async function invokeEnvelopeOf<T>(
  raw: ForgeRemoteRaw,
  channel: string,
  logPrefix: string,
): Promise<T> {
  const result = remoteResultOf(raw, channel, logPrefix) as RpcResult<T>
  if (result.ok) return result.data
  throw new RpcClientError(result.error)
}

export function createForgeRpcCore<
  Face extends ForgeTypedRemoteFace = ForgeTypedRemoteFace,
>(config: ForgeRpcCoreConfig): ForgeRpcCore<Face> {
  const { faceAnchorKey, mountSettledAnchorKey } = config
  const waitersAnchorKey = config.waitersAnchorKey
  const logPrefix = config.logPrefix ?? 'dsh-forge client'

  let forgeRemoteResolver: (() => Face | undefined) | undefined
  let rpcDiag: ((line: string) => void) | undefined

  function faceSeamOf(): ForgeRemoteFaceAnchor<Face> {
    if (forgeRemoteResolver !== undefined)
      return { resolver: forgeRemoteResolver, diag: rpcDiag }
    return faceAnchorOf<Face>(faceAnchorKey) ?? { resolver: () => undefined }
  }

  function installForgeRemoteFace(
    resolver: () => Face | undefined,
    onDiag?: (line: string) => void,
  ): void {
    forgeRemoteResolver = resolver
    if (onDiag !== undefined) rpcDiag = onDiag
    forgePageScopeOf()[faceAnchorKey] = { resolver, diag: onDiag }
  }

  function forgeRemoteFaceOf(): Face | undefined {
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
    namespace: keyof Face & ForgeNamespace,
    method: string,
  ): ForgeRemoteMethodCaller {
    const seam = faceSeamOf()
    const face = seam.resolver()
    const ns =
      face === undefined ? undefined : typedNamespaceFaceOf(face, namespace)
    const methods: ForgeNamespaceFaceLike | undefined = ns
    const fn = methods === undefined ? undefined : methods[method]
    if (fn === undefined || typeof fn !== 'function') {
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

  const invokeRemote = async <T>(
    namespace: keyof Face & ForgeNamespace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ): Promise<T> =>
    invokeEnvelopeOf(
      await remoteFaceMethodOf(namespace, method)(...args),
      `${String(namespace)}/${method}`,
      logPrefix,
    )

  const streamRemote = <T>(
    namespace: keyof Face & ForgeNamespace,
    method: string,
    args: readonly ForgeRemoteRaw[],
  ): AsyncIterable<T> =>
    (async function* () {
      for await (const frame of remoteFaceMethodOf(
        namespace,
        method,
      )(...args) as AsyncIterable<T>)
        yield frame
    })()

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
    invokeRemoteExplicit: invokeRemote,
    streamRemote,
    streamRemoteExplicit: streamRemote,
  }
}
