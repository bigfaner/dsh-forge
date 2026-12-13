import type {
  ForgeGatewayRemoteFace,
  ForgeNamespace,
  ForgeRemoteFace,
  ForgeRemoteNamespaceFace,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import type { ForgeRemoteMethodFn } from '@dsh-forge/lib-ui/rpc-core'
import type { ForgeRpcClient } from '../../ui/rpc.js'

export type NamespaceMethodTable = Record<string, ForgeRemoteMethodFn>

export function namespaceFaceStub(
  methods: NamespaceMethodTable,
): ForgeRemoteNamespaceFace {
  return Object.fromEntries(Object.entries(methods)) as ForgeRemoteNamespaceFace
}

export function forgeFaceStub(
  namespaces: Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>>,
): ForgeRemoteFace {
  return { ...namespaces }
}

export function stubFaceFromTable(
  table: NamespaceMethodTable,
  namespaces: readonly ForgeNamespace[],
): ForgeRemoteFace {
  const grouped: Partial<Record<ForgeNamespace, NamespaceMethodTable>> = {}
  for (const [key, fn] of Object.entries(table)) {
    const dot = key.indexOf('.')
    if (dot <= 0) continue
    const ns = key.slice(0, dot) as ForgeNamespace
    if (!namespaces.includes(ns)) continue
    const methods = grouped[ns] ?? {}
    methods[key.slice(dot + 1)] = fn
    grouped[ns] = methods
  }
  const face: Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>> = {}
  for (const [ns, methods] of Object.entries(grouped))
    if (methods !== undefined)
      face[ns as ForgeNamespace] = namespaceFaceStub(methods)
  return forgeFaceStub(face)
}

export function namespacesMapStub(
  entries: ReadonlyMap<
    ForgeNamespace,
    { readonly service: ForgeRemoteNamespaceFace }
  >,
): ForgeRemoteNamespaceFace {
  return { get: (ns: string) => entries.get(ns as ForgeNamespace) }
}

export function namespacesObjectStub(
  namespaces: ForgeRemoteFace,
): ForgeRemoteNamespaceFace {
  return namespaces as ForgeRemoteNamespaceFace
}

export function gatewayHolderStub(
  namespaces: ForgeRemoteNamespaceFace,
): ForgeGatewayRemoteFace {
  return { namespaces }
}

export function echoNamespaceFaceStub(
  ns: ForgeNamespace,
): ForgeRemoteNamespaceFace {
  return new Proxy<ForgeRemoteNamespaceFace>(
    {},
    {
      get: (_target, method: string | symbol) =>
        typeof method === 'string'
          ? (...args: never[]) => ({ ok: true, value: { ns, method, args } })
          : undefined,
    },
  )
}

function rejectedPromise(): Promise<never> {
  return Promise.reject(new Error('rpc-face-stubs: 通道未装配'))
}

export type RpcClientOverrides = {
  projects?: Partial<ForgeRpcClient['projects']>
  fs?: Partial<ForgeRpcClient['fs']>
  bugs?: Partial<ForgeRpcClient['bugs']>
  worktree?: Partial<ForgeRpcClient['worktree']>
  dirs?: Partial<ForgeRpcClient['dirs']>
  specs?: Partial<ForgeRpcClient['specs']>
}

export function rpcClientStub(overrides: RpcClientOverrides): ForgeRpcClient {
  return {
    projects: {
      list: () => rejectedPromise(),
      register: () => rejectedPromise(),
      deriveTaskStoreDir: () => rejectedPromise(),
      update: () => rejectedPromise(),
      ...overrides.projects,
    },
    fs: {
      listDir: () => rejectedPromise(),
      canonicalize: () => rejectedPromise(),
      ...overrides.fs,
    },
    bugs: {
      list: () => rejectedPromise(),
      ...overrides.bugs,
    },
    worktree: {
      list: () => rejectedPromise(),
      create: () => rejectedPromise(),
      delete: () => rejectedPromise(),
      aheadBehind: () => rejectedPromise(),
      branches: () => rejectedPromise(),
      checks: () => rejectedPromise(),
      seal: () => rejectedPromise(),
      followSeal: () => (async function* () {})(),
      select: () => rejectedPromise(),
      selected: () => rejectedPromise(),
      ensureWorkspace: () => rejectedPromise(),
      resolve: () => rejectedPromise(),
      ...overrides.worktree,
    },
    dirs: {
      facts: () => rejectedPromise(),
      ...overrides.dirs,
    },
    specs: {
      list: () => rejectedPromise(),
      detail: () => rejectedPromise(),
      roadmaps: () => rejectedPromise(),
      roadmapDetail: () => rejectedPromise(),
      transition: () => rejectedPromise(),
      deleteSpec: () => rejectedPromise(),
      ...overrides.specs,
    },
  }
}
