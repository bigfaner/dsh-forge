// 自持存储自启（index.ts 装配消费）：按 paths.autoStartDbFile 判定自启（config 显式/
// 宿主数据域锚在场），开库 + 建注册表 + 首启轻量种子迁移（migrate.ts——旧库只读、幂等、
// 失败不阻载）。开库失败 fail-soft 降级（不阻载插件）；迁移埋点经装配期注入的诊断发射面
// （diag.ts——AGENTS §7 禁直落 console）。
import type Database from '@dsh-forge/lib-db'
import { openKnowledgeDatabase } from './open.js'
import {
  autoStartDbFile,
  type DshHomePathProbe,
  type KnowledgeStorageConfig,
} from './paths.js'
import { createKnowledgeRegistry, type KnowledgeRegistry } from './registry.js'
import { runSeedMigration, type SeedMigrationResult } from './migrate.js'
import {
  runWorktreeRowCollapseMigration,
  type WorktreeRowCollapseResult,
} from './migrate-worktree.js'
import { emitStorageDiag, storageDiag, type DiagEmitter } from './diag.js'
import { rebuildKnowledgeIndex } from './rebuild.js'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'

/** 自持存储句柄（装配持有，disposer 调 close） */
export interface SelfHostedStorage {
  readonly db: Database.Database
  readonly registry: KnowledgeRegistry
  /** 首启种子迁移终态（诊断/测试消费；自启缺席 = undefined） */
  readonly migration: SeedMigrationResult | undefined
  /** worktree 注册行塌缩迁移终态（诊断/测试消费；自启缺席 = undefined） */
  readonly worktreeCollapse: WorktreeRowCollapseResult | undefined
  close(): void
}

/** 自启入参（emit = 装配期注入诊断发射面——缺席走 diag.ts 兜底；dshHomePathOf = 官方
 * dshHomePath 服务现查缝——消费点现查不缓存；worktreeGitRunner = git porcelain 探针缝，
 * 生产缺省 spawn 探针，测试侧组合根注入桩） */
export interface StartSelfHostedStorageOptions extends KnowledgeStorageConfig {
  readonly emit?: DiagEmitter
  readonly dshHomePathOf?: DshHomePathProbe
  readonly worktreeGitRunner?: GitPorcelainRunner
}

/**
 * 自启入口：dbFile 显式与 dshHomePath 服务双缺（裸环境）或开库失败 → undefined
 * （fail-soft 不阻载）。成功 → 打开的库 + 注册表面 + 种子迁移终态（调用方并入 disposer close）。
 */
export function startSelfHostedStorage(
  config: StartSelfHostedStorageOptions = {},
): SelfHostedStorage | undefined {
  const file = autoStartDbFile(config, config.dshHomePathOf)
  if (file === undefined) return undefined
  try {
    const db = openKnowledgeDatabase(file)
    let migration: SeedMigrationResult | undefined
    try {
      migration = runSeedMigration(db, {
        legacyStateDb: config.legacyStateDb,
        emit: config.emit,
      })
    } catch (cause) {
      // 迁移面意外异常兜底记账（不静默）；不阻载——自持库照常交出
      emitStorageDiag(
        config.emit,
        storageDiag(
          'error',
          'knowledge-migrate',
          `种子迁移意外异常：${String(cause)}`,
          {
            stack: cause instanceof Error ? cause.stack : undefined,
          },
        ),
      )
      migration = undefined
    }
    let worktreeCollapse: WorktreeRowCollapseResult | undefined
    try {
      worktreeCollapse = runWorktreeRowCollapseMigration(db, {
        emit: config.emit,
        gitRunner: config.worktreeGitRunner,
        dbFile: file,
      })
    } catch (cause) {
      // 塌缩迁移意外异常兜底记账（不静默）；不阻载——自持库照常交出，下次启动重试
      emitStorageDiag(
        config.emit,
        storageDiag(
          'error',
          'knowledge-migrate',
          `worktree 行塌缩迁移意外异常：${String(cause)}`,
          {
            stack: cause instanceof Error ? cause.stack : undefined,
          },
        ),
      )
      worktreeCollapse = undefined
    }
    if (worktreeCollapse?.status === 'done') {
      // 迁移提交后索引再生成一次（worktree 行已塌缩、归属改写完毕——缓存表按
      // 注册行全集再生）；失败 fail-soft 记账不阻载，索引由后续 rebuild 路径收敛
      try {
        rebuildKnowledgeIndex(db)
      } catch (cause) {
        emitStorageDiag(
          config.emit,
          storageDiag(
            'error',
            'knowledge-migrate',
            `塌缩迁移后 rebuild 失败：${String(cause)}`,
            {
              stack: cause instanceof Error ? cause.stack : undefined,
            },
          ),
        )
      }
    }
    return {
      db,
      registry: createKnowledgeRegistry(db),
      migration,
      worktreeCollapse,
      close: () => db.close(),
    }
  } catch (cause) {
    // fail-soft：自持库缺席不阻载（双态供数兜底）；开库失败不静默——error 级记账
    emitStorageDiag(
      config.emit,
      storageDiag(
        'error',
        'knowledge-migrate',
        `自持库开库失败：${String(cause)}`,
        {
          stack: cause instanceof Error ? cause.stack : undefined,
        },
      ),
    )
    return undefined
  }
}
