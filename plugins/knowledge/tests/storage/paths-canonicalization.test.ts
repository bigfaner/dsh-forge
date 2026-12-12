// forge 根读取点规范化锁定（forge-home-path-canonicalization，forge 根层级）：
// resolveForgeRootOf（库文件路径解析腿）与装配期全局注册消费点（index.ts）两处均在链选出
// 最终值后 canonicalizePath——forge 根层级的值不被再拼 forge 段（db/knowledge、knowledge/global
// 为消费派生段，层级套错会出现 forge/forge）。反例 = 入口拼写与真实路径字符串不相等。
import type { SQLInputValue } from 'node:sqlite'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import knowledgePlugin from '../../host/index.js'
import type {
  KnowledgeContextFace,
  KnowledgePromptSection,
} from '../../host/tools/faces.js'
import type { KnowledgeService } from '../../host/service/index.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { openKnowledgeDatabase } from '../../host/storage/index.js'
import {
  resolveForgeRootOf,
  resolveKnowledgeDbFile,
} from '../../host/storage/paths.js'

/** 目录联接入口构造：真实目录 target + 指向它的入口 entry；建不了（权限/非 NTFS）= null 跳过。 */
function junctionEntry(
  prefix: string,
): { entry: string; target: string; cleanup: () => void } | null {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const target = join(root, 'target')
  const entry = join(root, 'entry')
  try {
    mkdirSync(target, { recursive: true })
    symlinkSync(
      target,
      entry,
      process.platform === 'win32' ? 'junction' : 'dir',
    )
  } catch {
    rmSync(root, { recursive: true, force: true })
    return null
  }
  return {
    entry,
    target,
    cleanup: () =>
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      }),
  }
}

const roots: string[] = []
afterEach(() => {
  for (const r of roots.splice(0))
    rmSync(r, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

/** 全局注册行（project_id IS NULL）的 knowledge_dir。 */
function globalRowDir(dbFile: string): string | undefined {
  const db = openKnowledgeDatabase(dbFile)
  const row = db
    .prepare<
      SQLInputValue | undefined,
      { knowledge_dir: string }
    >(`SELECT knowledge_dir FROM knowledge_registry WHERE project_id IS NULL`)
    .get()
  db.close()
  return row?.knowledge_dir
}

describe('resolveForgeRootOf 链后规范化（forge 根层级）', () => {
  it('服务腿：junction 入口拼写的 forge 根收敛真实路径；缺省库文件只派生 db/knowledge 段', () => {
    const j = junctionEntry('kn-canon-root-')
    if (j === null) return
    try {
      // junction 穿透的整段路径须存在（realpath 才解析）——预建 target\forge
      mkdirSync(join(j.target, 'forge'), { recursive: true })
      const entryForge = join(j.entry, 'forge')
      // 反例（纯字符串事实）：入口拼写 ≠ 真实路径
      expect(entryForge).not.toBe(join(j.target, 'forge'))
      const root = resolveForgeRootOf(() => entryForge)
      expect(root).toBe(join(realpathSync.native(j.target), 'forge'))
      const dbFile = resolveKnowledgeDbFile({}, root)
      expect(dbFile).toBe(
        join(j.target, 'forge', 'db', 'knowledge', 'knowledge.db'),
      )
      expect(dbFile).not.toContain(join('forge', 'forge'))
    } finally {
      j.cleanup()
    }
  })

  it('降级腿：~/.dsh/forge 兜底同样规范化（真实路径原样收敛——路径存在时）', () => {
    // 降级腿取 homedir 派生——本用例锁「链出口必经 canonicalizePath」的口径：真实路径输入
    // 原样返回（规范化幂等），不可达输入原样返回（兜底语义不漂移）。
    const real = canonicalRealOf(tmpdir())
    expect(resolveForgeRootOf(() => real)).toBe(real)
    expect(resolveForgeRootOf(() => 'X:\\no\\such\\forge')).toBe(
      'X:\\no\\such\\forge',
    )
  })

  it('显式 dbFile（下发值同径）：junction 入口拼写收敛真实路径文件', () => {
    const j = junctionEntry('kn-canon-dbfile-')
    if (j === null) return
    try {
      const dbFile = join(j.entry, 'shared', 'knowledge.db')
      // junction 穿透的整段路径（含文件）须存在——预建 target\shared\knowledge.db
      mkdirSync(join(j.target, 'shared'), { recursive: true })
      writeFileSync(join(j.target, 'shared', 'knowledge.db'), '')
      expect(dbFile).not.toBe(join(j.target, 'shared', 'knowledge.db'))
      expect(resolveKnowledgeDbFile({ dbFile }, '')).toBe(
        join(j.target, 'shared', 'knowledge.db'),
      )
    } finally {
      j.cleanup()
    }
  })
})

describe('装配期全局注册消费点（index.ts，forge 根层级）', () => {
  it('dshHomePath 服务下 junction 入口拼写 → 全局注册行落真实路径 knowledge/global（不被再拼 forge 段）', () => {
    const j = junctionEntry('kn-canon-global-')
    if (j === null) return
    const dbDir = mkdtempSync(join(tmpdir(), 'kn-canon-db-'))
    roots.push(dbDir)
    const dbFile = join(dbDir, 'knowledge.db')
    const entryForge = join(j.entry, 'forge')
    // junction 穿透的整段路径须存在——预建 target\forge
    mkdirSync(join(j.target, 'forge'), { recursive: true })
    // 反例：入口拼写的全局目录 ≠ 真实路径全局目录
    expect(join(entryForge, 'knowledge', 'global')).not.toBe(
      join(j.target, 'forge', 'knowledge', 'global'),
    )
    const tools: ToolDefinition[] = []
    const ctx: KnowledgeContextFace = {
      tools: { register: (d) => (tools.push(d), () => {}) },
      systemPrompt: { section: (_s: KnowledgePromptSection) => () => {} },
      reflect: {
        provide: (_name: string, _service: KnowledgeService) => () => {},
      },
      get: (name: string) =>
        name === 'dshHomePath'
          ? (segment: string) => join(j.entry, segment)
          : undefined,
      emit: (_event: 'diag/log', _payload: DiagEventPayload) => {},
      workspaceRegistry: { list: () => [], get: () => undefined },
    }
    const dispose = knowledgePlugin(ctx, { dbFile })
    try {
      expect(globalRowDir(dbFile)).toBe(
        join(j.target, 'forge', 'knowledge', 'global'),
      )
    } finally {
      dispose()
      j.cleanup()
    }
  })
})

/** 真实路径（tmpdir 在开发机上一般无联接——此处只取规范化幂等锚）。 */
function canonicalRealOf(p: string): string {
  mkdirSync(p, { recursive: true })
  readdirSync(p) // 触达目录确认存在
  return realpathSync.native(p)
}
