// 打开项目库读取点规范化锁定（forge-home-path-canonicalization，dsh home 层级）：
// 插件装配 home 链（config.home > env DSH_HOME）选出最终值后 canonicalizePath——
// project.db 缺省落点在真实路径上派生，forge 段恰一次（层级套错会出现 forge/forge）。
// 反例 = 入口拼写与真实路径字符串不相等（纯字符串事实，不复制实现）。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDomainDb } from './db/connection.js'
import { PROJECT_SEAM_KEYS } from './assembly/seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import projectPlugin from './index.js'

/** 独立装配态 ctx（index.default-assembly.test.ts 同型——workspaceRegistry 具名服务在场；
 *  on 捕获 project-ports-query 查询监听，M2 五缝消费面）。 */
function standaloneCtx(): {
  ctx: Record<string, unknown>
  portsOf: () => ProjectPortsSnapshot
} {
  const registry = new Map<
    string,
    { id: string; path: string; title: string }
  >()
  let seq = 0
  const provided = new Map<string, () => unknown>()
  const queryListeners: ((payload: unknown) => unknown)[] = []
  const ctx: Record<string, unknown> = {
    workspaceRegistry: {
      list: async () => [...registry.values()],
      get: async (id: string) => registry.get(id),
      create: async (path: string, title?: string) => {
        const found = [...registry.values()].find((w) => w.path === path)
        if (found !== undefined) return found
        const w = { id: `ws-${++seq}`, path, title: title ?? path }
        registry.set(w.id, w)
        return w
      },
      delete: async (id: string) => {
        registry.delete(id)
      },
      resolveByPath: async (path: string) =>
        [...registry.values()].find((w) => w.path === path),
    },
    reflect: {
      provide: (name: string, value?: unknown) => {
        provided.set(name, value as () => unknown)
      },
      get: (name: string) => provided.get(name),
    },
    on: (event: string, listener: (payload: unknown) => unknown) => {
      if (event === FORGE_PROJECT_PORTS_QUERY) queryListeners.push(listener)
      return () => undefined
    },
  }
  return {
    ctx,
    portsOf: () => {
      const handler = queryListeners.at(-1)
      if (handler === undefined)
        throw new Error('project-ports-query 监听未挂接')
      return handler({}) as ProjectPortsSnapshot
    },
  }
}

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
    // Windows db 句柄释放有延迟——重试删；仍不可删则留盘不判失败（仓内惯例）
    cleanup: () => {
      try {
        rmSync(entry, { recursive: true, force: true })
      } catch {
        /* junction 先删失败不阻载 */
      }
      try {
        rmSync(root, {
          recursive: true,
          force: true,
          maxRetries: 2,
          retryDelay: 50,
        })
      } catch {
        /* 句柄释放延迟 → 留盘不判失败（仓内惯例） */
      }
    },
  }
}

describe('打开项目库 home 链后规范化（dsh home 层级）', () => {
  it('env DSH_HOME（junction 入口拼写）→ project.db 落真实路径 {target}/forge/db/project（forge 段恰一次）', async () => {
    const j = junctionEntry('proj-canon-home-')
    if (j === null) return
    const prev = process.env.DSH_HOME
    try {
      // 反例（纯字符串事实）：入口拼写的落点 ≠ 真实路径落点
      expect(join(j.entry, 'forge', 'db', 'project', 'project.db')).not.toBe(
        join(j.target, 'forge', 'db', 'project', 'project.db'),
      )
      process.env.DSH_HOME = j.entry
      const { ctx, portsOf } = standaloneCtx()
      const dispose = projectPlugin(ctx as never, {})
      try {
        const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
        const result = await projects.registerProject({
          workspaceDir: 'Z:\\tmp\\proj-canon-ws',
          name: 'proj-canon-ws',
          forgeDir: 'Z:\\tmp\\proj-canon-ws\\.forge\\docs',
        })
        expect(result.attachedToExisting).toBe(false)
        const dbFile = join(j.target, 'forge', 'db', 'project', 'project.db')
        expect(existsSync(dbFile)).toBe(true)
        const db = openDomainDb(j.target, { prefix: 'project', file: dbFile })
        expect(db.repos.projects.get(result.projectId)?.title).toBe(
          'proj-canon-ws',
        )
        db.db.close()
      } finally {
        dispose()
      }
    } finally {
      if (prev === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prev
      j.cleanup()
    }
  })
})
