import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import type { DiagLevel } from '@dsh-forge/lib-api/diag'
import { afterEach, describe, expect, it } from 'vitest'
import projectPlugin from '../host/index.js'
import {
  GIT_WORKTREE_IDENTITY_SERVICE,
  GIT_WORKTREE_SERVICE,
  type GitWorktreeCapability,
} from '../host/worktrees/index.js'
import type { WorktreeIdentityOverrides } from '../host/worktrees/extension-points.js'

const FIBER_STATE_ACTIVE = 2

interface DiagEntry {
  readonly line: string
  readonly level: DiagLevel
}

interface World {
  readonly ctx: Context
  readonly fiber: ReturnType<Context['plugin']>
  readonly diag: DiagEntry[]
  dispose(): Promise<void>
}

const tempRoots: string[] = []

function tmpRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `project-lifecycle-${label}-`))
  tempRoots.push(dir)
  return dir
}

async function mountWorld(label: string): Promise<World> {
  const home = tmpRoot(label)
  const ctx = new Context()
  const registered: ToolDefinition[] = []
  ctx.provide('tools', {
    register: (definition: ToolDefinition) => {
      registered.push(definition)
      return () => {}
    },
    get: (name: string) => registered.find((d) => d.name === name),
  })
  ctx.provide('systemPrompt', {
    section: (_section: Parameters<SystemPrompt['section']>[0]) => () => {},
  })
  ctx.provide('workspaceRegistry', {
    list: () => [],
    get: () => undefined,
  })
  const diag: DiagEntry[] = []
  const dbFile = join(home, 'blocked.db')
  writeFileSync(dbFile, 'not-a-sqlite-file', 'utf8')
  const fiber = ctx.plugin(projectPlugin, {
    home,
    dbFile,
    diag: (line: string, level?: DiagLevel) => {
      diag.push({ line, level: level ?? 'warn' })
    },
  })
  await fiber.await()
  expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
  return {
    ctx,
    fiber,
    diag,
    dispose: async () => {
      await fiber.dispose()
      rmSync(home, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    },
  }
}

async function waitForCapability(ctx: Context): Promise<GitWorktreeCapability> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const capability = ctx.get(GIT_WORKTREE_SERVICE)
    if (capability !== undefined) return capability
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('gitWorktree 能力服务未在超时内 provide')
}

function extensionPointsOf(capability: GitWorktreeCapability) {
  return capability.getExtensionPoints()
}

interface ProviderFiber {
  dispose(): Promise<void> | void
}

async function mountIdentity(
  ctx: Context,
  identity: WorktreeIdentityOverrides,
): Promise<ProviderFiber> {
  const fiber = ctx.plugin({
    apply: (fiberCtx: Context) => {
      fiberCtx.provide(GIT_WORKTREE_IDENTITY_SERVICE, identity)
      return () => {}
    },
  })
  await fiber.await()
  return fiber as ProviderFiber
}

function identityOf(
  projectId: string,
  dirLabel: string,
): WorktreeIdentityOverrides {
  return {
    resolveProject: async (cwd: string) => ({
      projectId,
      projectRoot: cwd,
      isGit: true,
    }),
    getWorktreeDir: (projectRoot: string) => join(projectRoot, dirLabel),
  }
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      continue
    }
  }
})

describe('可降级服务 forgeWorktreeIdentity 三态（真实 cordis Context 上 apply project host 插件；消费点 = host/worktrees/index.ts resolveExtensionPoints 的 ctx.get(GIT_WORKTREE_IDENTITY_SERVICE)——2.1 改造的类型化 ctx.get 懒查，每次消费现查；db 缺席装配态起跑——dbFile 指向非库文件 fail-soft，host 不自注入该可降级服务）', () => {
  it('缺席降级：注入缝缺席 → apply 不失败，消费点 ctx.get 返回 undefined，行为走独立模式降级路径且 warn 诊断可检索', async () => {
    const world = await mountWorld('absent')
    const capability = await waitForCapability(world.ctx)
    try {
      expect(world.ctx.get(GIT_WORKTREE_IDENTITY_SERVICE)).toBeUndefined()
      const points = extensionPointsOf(capability)
      const resolution = await points.resolveProject('Z:\\tmp\\lifecycle-ws')
      expect(resolution).toBeNull()
      expect(points.getWorktreeDir('Z:\\tmp\\proj')).toBe(
        join('Z:\\tmp\\proj', '.forge', 'worktrees'),
      )
      const warn = world.diag.find(
        (entry) =>
          entry.level === 'warn' &&
          entry.line.includes(GIT_WORKTREE_IDENTITY_SERVICE),
      )
      expect(warn?.line).toContain('独立模式')
    } finally {
      await world.dispose()
    }
  })

  it('迟到可达：缺席态 apply 完成后补注册注入缝服务 → 同一消费点懒查命中官方实例且方法可用（每次调用现查、不在 apply 期缓存 undefined）', async () => {
    const world = await mountWorld('late')
    const capability = await waitForCapability(world.ctx)
    const first = await mountIdentity(
      world.ctx,
      identityOf('p-late', 'wt-late'),
    )
    try {
      const points = extensionPointsOf(capability)
      const cwd = 'Z:\\tmp\\late-ws'
      const resolution = await points.resolveProject(cwd)
      expect(resolution?.projectId).toBe('p-late')
      expect(resolution?.projectRoot).toBe(cwd)
      expect(resolution?.isGit).toBe(true)
      expect(points.getWorktreeDir('Z:\\tmp\\late-proj')).toBe(
        join('Z:\\tmp\\late-proj', 'wt-late'),
      )
    } finally {
      await first.dispose()
      await world.dispose()
    }
  })

  it('重载换新：卸载旧提供者 fiber → 消费点退回降级；换新实例 → 消费点取到新实例身份', async () => {
    const world = await mountWorld('reload')
    const capability = await waitForCapability(world.ctx)
    const firstFiber = await mountIdentity(
      world.ctx,
      identityOf('p-first', 'wt-first'),
    )
    try {
      const cwd = 'Z:\\tmp\\reload-ws'
      expect(
        (await extensionPointsOf(capability).resolveProject(cwd))?.projectId,
      ).toBe('p-first')
      await firstFiber.dispose()
      expect(world.ctx.get(GIT_WORKTREE_IDENTITY_SERVICE)).toBeUndefined()
      expect(await extensionPointsOf(capability).resolveProject(cwd)).toBeNull()
      const secondFiber = await mountIdentity(
        world.ctx,
        identityOf('p-second', 'wt-second'),
      )
      const secondIdentity = world.ctx.get(GIT_WORKTREE_IDENTITY_SERVICE)
      expect(secondIdentity?.getWorktreeDir('Z:\\tmp\\proj')).toBe(
        join('Z:\\tmp\\proj', 'wt-second'),
      )
      expect(
        (await extensionPointsOf(capability).resolveProject(cwd))?.projectId,
      ).toBe('p-second')
      await secondFiber.dispose()
    } finally {
      await world.dispose()
    }
  })
})
