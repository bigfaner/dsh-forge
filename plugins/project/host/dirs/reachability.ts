import { stat } from 'node:fs/promises'
import type { DirAnchorFact } from '@dsh-forge/lib-api/ports'

export type DirReachabilityState = 'reachable' | 'dangling' | 'unreachable'

export interface DirReachabilityFact {
  readonly dirKey: string
  readonly dir: string
  readonly state: DirReachabilityState
  readonly message?: string
}

export type DirReachabilityReport =
  | { readonly kind: 'listed'; readonly dirs: readonly DirReachabilityFact[] }
  | { readonly kind: 'unreachable'; readonly message: string }

export interface DirReachabilityDeps {
  readonly listAnchors: (
    projectId: string,
    dirKey?: string,
  ) => Promise<readonly DirAnchorFact[]>
  readonly statOf?: (
    path: string,
  ) => Promise<{ readonly isDirectory: () => boolean }>
}

async function classifyDir(
  deps: DirReachabilityDeps,
  dirKey: string,
  dir: string,
): Promise<DirReachabilityFact> {
  try {
    const info = await (deps.statOf ?? stat)(dir)
    if (info.isDirectory()) return { dirKey, dir, state: 'reachable' }
    return { dirKey, dir, state: 'dangling', message: '路径在盘但不是目录' }
  } catch (error) {
    const code =
      error instanceof Error
        ? (error as { readonly code?: string }).code
        : undefined
    if (code === 'ENOENT') return { dirKey, dir, state: 'dangling' }
    return {
      dirKey,
      dir,
      state: 'unreachable',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

export interface DirReachabilityPort {
  probe(projectId: string, dirKey?: string): Promise<DirReachabilityReport>
}

export function createDirReachabilityPort(
  deps: DirReachabilityDeps,
): DirReachabilityPort {
  return {
    async probe(projectId, dirKey) {
      let anchors: readonly DirAnchorFact[]
      try {
        anchors = await deps.listAnchors(projectId, dirKey)
      } catch (error) {
        return {
          kind: 'unreachable',
          message: error instanceof Error ? error.message : String(error),
        }
      }
      const dirs: DirReachabilityFact[] = []
      for (const anchor of anchors) {
        dirs.push(await classifyDir(deps, anchor.dirKey, anchor.dir))
      }
      return { kind: 'listed', dirs }
    },
  }
}
