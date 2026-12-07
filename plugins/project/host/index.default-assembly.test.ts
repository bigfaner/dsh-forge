// 单装缺省装配 RED 锚（fix-7，bug b6fdf125）：无 forge 组合器 config 的独立装配态中，
// 插件以缺省值自装配——db 路径缺省 {DSH_HOME}/forge/db/project/project.db、registry 缺省
// 取 ctx.workspaceRegistry 具名服务、bugs 依赖缺省自 db 派生——registerProject 成功且
// project.db 落行，forge.bugs registerBug 可用（007 实证 register 拒不可用 → 必须成功）。
import { mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { openDomainDb } from './db/connection.js'
import { PROJECT_SEAM_KEYS } from './assembly/seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import projectPlugin from './index.js'

/** 独立装配态 ctx：reflect 面在（dshHomePath / gitWorktree 能力防御读取），workspaceRegistry
 *  具名服务在场；on 捕获 project-ports-query 查询监听（M2 五缝消费面）。 */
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

describe('单装缺省装配（fix-7——无组合器 config 独立装配态）', () => {
  const home = mkdtempSync(join(tmpdir(), 'fix7-standalone-'))
  const previousDshHome = process.env.DSH_HOME

  afterAll(() => {
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
    try {
      rmSync(home, { recursive: true, force: true })
    } catch {
      // 插件装配态持有 db 句柄（Windows 锁文件）——临时目录留在盘上，不判失败
    }
  })

  it('config 缺席 → db 落 {DSH_HOME}/forge/db/project/project.db，registerProject 成功落行', async () => {
    process.env.DSH_HOME = home
    const { ctx, portsOf } = standaloneCtx()
    const dispose = projectPlugin(ctx as never, {})
    try {
      const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
      const result = await projects.registerProject({
        workspaceDir: 'Z:\\tmp\\fix7-ws',
        name: 'fix7-ws',
        forgeDir: 'Z:\\tmp\\fix7-ws\\.forge\\docs',
      })
      expect(result.attachedToExisting).toBe(false)
      const dbFile = join(home, 'forge', 'db', 'project', 'project.db')
      expect(existsSync(dbFile)).toBe(true)
      const db = openDomainDb(home, { prefix: 'project', file: dbFile })
      expect(db.repos.projects.get(result.projectId)?.title).toBe('fix7-ws')
      db.db.close()
    } finally {
      dispose()
    }
  })

  it('bugs 缝独立装配态接真实现（registerBug 落行，非 ErrUnavailable）', async () => {
    process.env.DSH_HOME = home
    const { ctx, portsOf } = standaloneCtx()
    const dispose = projectPlugin(ctx as never, {})
    try {
      const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
      const registered = await projects.registerProject({
        workspaceDir: 'Z:\\tmp\\fix7-ws2',
        name: 'fix7-ws2',
        forgeDir: 'Z:\\tmp\\fix7-ws2\\.forge\\docs',
      })
      const bugs = portsOf()[PROJECT_SEAM_KEYS.bugs]!
      const result = await bugs.registerBug({
        projectId: registered.projectId,
        summary: '独立装配态登记',
        bugDesc: 'd',
        triggerDesc: 't',
        expected: 'e',
        actual: 'a',
      })
      expect(result.card.bugId).toBeTruthy()
      const dbFile = join(home, 'forge', 'db', 'project', 'project.db')
      const db = openDomainDb(home, { prefix: 'project', file: dbFile })
      const row = db.repos.bugs.get(result.card.bugId)
      expect(row?.projectKey).toBeTruthy()
      expect(db.repos.projects.get(registered.projectId)).toBeDefined()
      db.db.close()
    } finally {
      dispose()
    }
  })

  it('五缝端口在独立装配态快照齐备（查询监听现答——M2 消费面）', () => {
    process.env.DSH_HOME = home
    const { ctx, portsOf } = standaloneCtx()
    const dispose = projectPlugin(ctx as never, {})
    try {
      const snapshot = portsOf()
      for (const key of Object.values(PROJECT_SEAM_KEYS)) {
        expect(snapshot[key], `端口 ${key} 在快照内`).toBeDefined()
      }
    } finally {
      dispose()
    }
  })

  it('P1-5 诊断兜底按级分流：config.diag 缺席 → consoleDiagFallback（error 级 → console.error 非 warn）', () => {
    // DSH_HOME 指向文件路径 → project.db 打开失败（error 级诊断源）
    const blockedHome = join(home, 'blocked-home-file')
    writeFileSync(blockedHome, 'not-a-dir')
    const previous = process.env.DSH_HOME
    process.env.DSH_HOME = blockedHome
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const { ctx } = standaloneCtx()
      const dispose = projectPlugin(ctx as never, {})
      dispose()
    } finally {
      const errorHit = error.mock.calls.some((c) =>
        String(c[0]).includes('project.db 打开失败'),
      )
      const warnHit = warn.mock.calls.some((c) =>
        String(c[0]).includes('project.db 打开失败'),
      )
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
      warn.mockRestore()
      error.mockRestore()
      expect(
        errorHit,
        'error 级经 consoleDiagFallback 分流到 console.error',
      ).toBe(true)
      expect(warnHit, 'error 级不再落 console.warn（按级分流）').toBe(false)
    }
  })
})
