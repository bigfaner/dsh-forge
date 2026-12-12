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

/**
 * 重建包装：storage 内部 InvalidKnowledgeDirError（无 code/data）→ 服务边界六码面（core 行为等价）
 */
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

/**
 * projectId → { wsPath, knowledgeDir }（两级解析 + workspace 域归一步，任一未命中
 * fail-loud）。文案收敛（fix-10）：裸错保留「项目不存在」语义面，不暴露内部操作词。
 */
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
  // 派生 key 域（fix-11 B 方案）：投影行 id = projectKeyOf(wsPath)——静态表/project_id 列
  // 双 miss 时逐注册行反派生比对命中
  if (bound === undefined) {
    for (const r of ctx.selectRegistryWsPaths.all()) {
      if (projectKeyOf(canonicalWsPath(r.ws_path)) === projectId) {
        bound = r.ws_path
        break
      }
    }
  }
  // A 方案兜底（fix-10 保留——防御径非主径）：旧客户端直传 workspace 域 id 归一步。
  // ④ 兜底先经归拢解析器归到主检出再查行（design §1.4）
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
  // 残留 worktree 行 warn（spec §3.3——迁移后注册表里不应再有能被判为 worktree 的行；
  // 解析时遇到不拒（目录残留行仍归主检出），但发 warn 不静默放行）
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

/**
 * 条目 slug → scope 归属派生（stage④ 1.7——registry 全行枚举 + 版本文件前缀归属，
 * 归属判定单一事实源 = collectEntryIdsUnderDir 与 projectEntryIds 同口径；global 行入表、
 * 调用方项目行 'project' 覆盖优先；每调用期现查禁缓存）。
 */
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

/** knowledgeDir → 该项目域内的条目 id 集（任一版本文件落在 knowledge_dir 下——
 *  归属判定单一事实源 internal.collectEntryIdsUnderDir，与动态段顶域聚合同口径） */
export function projectEntryIds(
  ctx: Pick<ServiceContext, 'selectVersionPaths'>,
  knowledgeDir: string,
): Set<string> {
  return collectEntryIdsUnderDir(ctx.selectVersionPaths.all(), knowledgeDir)
}

/** 项目条目数（域归属 id 集大小对账 entries 行——版本在而 entries 缺 = 0 面子） */
export function countProjectEntries(
  ctx: Pick<ServiceContext, 'selectVersionPaths'>,
  knowledgeDir: string,
): number {
  return projectEntryIds(ctx, knowledgeDir).size
}

/** 项目域行读取（全域/域前缀——JS 侧按 id 集过滤） */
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

/** 索引缺失（项目级零行）静默重建联动：失败按因降级（core rebuildMissingIndex 同语义） */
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

/** entryId 批量 → slug id 解析（selectEntryByRowid 惯例；未命中不入 gateway 批） */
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
