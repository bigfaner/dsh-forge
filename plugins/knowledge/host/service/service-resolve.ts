// 服务面解析与域归属（service.ts 解析方法族）：runRebuild 包装、requireProject 两级
// 解析、entryScopeIndex/projectEntryIds 项目域归属派生、entryId→slug 批量解析。
// 判例 d24a4464：read/search 解析须每调用期求值，禁装配期静态快照。
import type { SQLInputValue } from 'node:sqlite'
import { MARKER_PATTERN, projectKeyOf } from '@dsh-forge/lib-path'
import type { EntryScope } from '@dsh-forge/lib-api/dto/knowledge'
import { canonicalWsPath } from '../storage/registry.js'
import { rebuildKnowledgeIndex } from '../storage/rebuild.js'
import { collectEntryIdsUnderDir } from './internal.js'
import { InvalidKnowledgeDirError } from './errors.js'
import { IndexStaleError } from './errors.js'
import { InvalidKnowledgeDirError as StorageInvalidKnowledgeDirError } from '../storage/scan.js'
import {
  emitStorageDiag,
  storageDiag,
  KNOWLEDGE_OWNERSHIP_EVENT,
} from '../storage/diag.js'
import type { ServiceContext } from './service-context.js'

export function runRebuild(
  ctx: Pick<ServiceContext, 'db' | 'selectRegistryRow'>,
  rebuild: NonNullable<ServiceContext['deps']['rebuild']> | undefined,
  wsPath: string,
  opts: { emit?: ServiceContext['emit']; silent?: boolean },
): { indexed: number; skipped: number } {
  const effective =
    rebuild ??
    ((p: string, o: { emit?: ServiceContext['emit']; silent?: boolean }) =>
      rebuildKnowledgeIndex(ctx.db, o))
  try {
    return effective(wsPath, opts)
  } catch (cause) {
    if (cause instanceof StorageInvalidKnowledgeDirError) {
      const row = ctx.selectRegistryRow.get(canonicalWsPath(wsPath)) as
        | { knowledge_dir: string }
        | undefined
      throw new InvalidKnowledgeDirError(
        { knowledgeDir: cause.knowledgeDir ?? row?.knowledge_dir },
        cause,
      )
    }
    throw cause
  }
}

export async function requireProject(
  ctx: Pick<
    ServiceContext,
    | 'deps'
    | 'emit'
    | 'selectRegistryRow'
    | 'selectWsPathByProjectId'
    | 'selectRegistryWsPaths'
  >,
  projectId: string,
): Promise<{ wsPath: string; knowledgeDir: string }> {
  const direct =
    ctx.deps.resolveWsPath(projectId) ??
    ctx.selectWsPathByProjectId.get(projectId)?.ws_path
  let bound = direct
  if (bound === undefined) {
    for (const r of ctx.selectRegistryWsPaths.all()) {
      if (projectKeyOf(canonicalWsPath(r.ws_path)) === projectId) {
        bound = r.ws_path
        break
      }
    }
  }
  if (bound === undefined && ctx.deps.resolveWorkspacePath !== undefined) {
    try {
      const wsPath = await ctx.deps.resolveWorkspacePath(projectId)
      if (wsPath !== undefined) {
        bound =
          ctx.deps.resolveMainWsPath !== undefined
            ? ((await ctx.deps.resolveMainWsPath(wsPath)) ?? wsPath)
            : wsPath
      }
    } catch {
      bound = undefined // 归一步异常 = 未命中（fail-loud 在注册行缺席统一收口）
    }
  }
  const row =
    bound === undefined
      ? undefined
      : ctx.selectRegistryRow.get(canonicalWsPath(bound))
  if (row === undefined) {
    throw new Error(`项目不存在：${projectId}（未注册或已移除）`)
  }
  if (MARKER_PATTERN.test(row.ws_path)) {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_OWNERSHIP_EVENT,
        `解析命中疑似 worktree 残留注册行（一项目一行口径下的存量残留——不拒但留痕）：${row.ws_path}`,
        { cwd: row.ws_path, projectId },
      ),
    )
  }
  return { wsPath: row.ws_path, knowledgeDir: row.knowledge_dir }
}

export function entryScopeIndex(
  ctx: Pick<ServiceContext, 'selectRegistryDirs' | 'selectVersionPaths'>,
  callerKnowledgeDir: string,
): Map<string, EntryScope> {
  const map = new Map<string, EntryScope>()
  for (const row of ctx.selectRegistryDirs.all()) {
    if (row.scope !== 'global') continue
    for (const id of collectEntryIdsUnderDir(
      ctx.selectVersionPaths.all(),
      row.knowledge_dir,
    ))
      map.set(id, 'global')
  }
  for (const id of collectEntryIdsUnderDir(
    ctx.selectVersionPaths.all(),
    callerKnowledgeDir,
  ))
    map.set(id, 'project')
  return map
}

export function projectEntryIds(
  ctx: Pick<ServiceContext, 'selectVersionPaths'>,
  knowledgeDir: string,
): Set<string> {
  return collectEntryIdsUnderDir(ctx.selectVersionPaths.all(), knowledgeDir)
}

export function countProjectEntries(
  ctx: Pick<ServiceContext, 'selectVersionPaths'>,
  knowledgeDir: string,
): number {
  return projectEntryIds(ctx, knowledgeDir).size
}

export function selectRows<R extends { id: string }>(
  ctx: Pick<ServiceContext, 'selectVersionPaths'>,
  stmt: { all(...a: (SQLInputValue | undefined)[]): R[] },
  knowledgeDir: string,
  ...args: (SQLInputValue | undefined)[]
): R[] {
  const ids = projectEntryIds(ctx, knowledgeDir)
  const rows = stmt.all(...args)
  return rows.filter((r) => ids.has(r.id))
}

export async function rebuildMissingIndex(
  ctx: Pick<ServiceContext, 'deps' | 'emit' | 'selectRegistryRow' | 'db'>,
  projectId: string,
  wsPath: string,
): Promise<void> {
  try {
    runRebuild(ctx, ctx.deps.rebuild, wsPath, { emit: ctx.emit, silent: true })
  } catch (cause) {
    if (cause instanceof InvalidKnowledgeDirError) throw cause
    throw new IndexStaleError(
      { projectId, reason: String((cause as Error)?.message ?? cause) },
      cause instanceof Error ? cause : new Error(String(cause)),
    )
  }
}

export function resolveEntrySlugs(
  ctx: Pick<ServiceContext, 'selectEntryByRowid'>,
  entryIds: readonly number[],
): {
  slugs: string[]
  slugByEntry: Map<number, string>
} {
  const slugByEntry = new Map<number, string>()
  const slugs: string[] = []
  for (const eid of entryIds) {
    const row = ctx.selectEntryByRowid.get(eid)
    if (row !== undefined && !slugByEntry.has(eid)) {
      slugByEntry.set(eid, row.id)
      slugs.push(row.id)
    }
  }
  return { slugs, slugByEntry }
}
