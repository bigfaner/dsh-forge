import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type {
  ForgeSettings,
  ForgeSettingsService,
} from '@dsh-forge/lib-api/dto/forge'
import {
  FORGE_PROGRESS_EVENT_TYPE,
  type ForgeProgressEventData,
} from '@dsh-forge/lib-api/plugin-events'
import taskLoopPlugin, { settingsReadFaceOf } from '../host/index.js'
import type { AgentLookupFace, HostEventPayload } from '../host/faces.js'
import { createDiagEmitter } from '../host/faces.js'
import {
  adaptSessionProgressAppend,
  type ProgressAppendFace,
} from '../host/progress/index.js'
import { agentStubOf, hostFaceOf } from './support/assembly-ctx.js'

interface DiagRecord {
  readonly level: DiagEventPayload['level']
  readonly event: string
  readonly message: string
}

interface World {
  readonly ctx: Context
  readonly diags: DiagRecord[]
  readonly progress: ProgressAppendFace
  readonly settings: Pick<ForgeSettingsService, 'get'>
  dispose(): void
}

const tmpRoots: string[] = []
const liveWorlds: World[] = []
const pendingUnloads: Array<() => void | Promise<void>> = []

function tmpRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `task-loop-lifecycle-${label}-`))
  tmpRoots.push(dir)
  return dir
}

function agentsRegistryOf(ctx: Context): AgentLookupFace | undefined {
  const viaGet = hostFaceOf(ctx).get?.('agents')
  return viaGet !== undefined && typeof viaGet.get === 'function'
    ? viaGet
    : undefined
}

function settingsServiceOf(
  body: ForgeSettings,
): Pick<ForgeSettingsService, 'get'> {
  return { get: async (): Promise<ForgeSettings> => body }
}

function progressData(tag: string): ForgeProgressEventData {
  return {
    sourceSlug: 'lifecycle',
    verb: 'claim',
    status: 'running',
    taskKey: `lifecycle/${tag}`,
    at: Date.now(),
  }
}

function mountWorld(label: string): World {
  const home = tmpRoot(label)
  const ctx = new Context()
  const diags: DiagRecord[] = []
  ctx.on(DIAG_EVENT, (payload: DiagEventPayload) => {
    diags.push({
      level: payload.level,
      event: payload.event,
      message: payload.message,
    })
  })
  ctx.reflect.provide('tools', { register: () => () => {}, schemas: () => [] })
  ctx.reflect.provide('systemPrompt', { section: () => [] })
  ctx.reflect.provide('sessionProjections', { register: () => undefined })
  const disposePlugin = taskLoopPlugin(hostFaceOf(ctx), {
    home,
    dbFile: ':memory:',
  })
  const faceCtx = hostFaceOf(ctx)
  const progress = adaptSessionProgressAppend(
    () => agentsRegistryOf(ctx),
    createDiagEmitter(faceCtx.emit),
  )
  if (progress === undefined) throw new Error('progress append 面缺席')
  return {
    ctx,
    diags,
    progress,
    settings: settingsReadFaceOf(faceCtx),
    dispose: () => {
      disposePlugin()
      rmSync(home, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    },
  }
}

interface AppendedRecord {
  readonly type: string
  readonly data: HostEventPayload
}

function agentsRegistryOfRecorder(
  ownerSessionId: string,
  appended: AppendedRecord[],
): AgentLookupFace {
  const agent: Agent = agentStubOf({
    id: ownerSessionId,
    append: (type, data) => appended.push({ type, data }),
  })
  return { get: (id) => (id === ownerSessionId ? agent : undefined) }
}

afterEach(async () => {
  for (const unload of pendingUnloads.splice(0)) await unload()
  for (const world of liveWorlds.splice(0)) world.dispose()
  for (const root of tmpRoots.splice(0)) {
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

describe('可降级官方服务三态（真实 cordis Context 直调 taskLoopPlugin——消费点每次调用期现查不缓存）', () => {
  it('缺席：agents/forgeSettings 未 provide → 插件 apply 不失败，消费点走降级路径（零抛错、warn 诊断留痕）', async () => {
    const world = mountWorld('absent')
    liveWorlds.push(world)
    expect(() =>
      world.progress.append('owner-absent', progressData('absent')),
    ).not.toThrow()
    const settingsBody = await world.settings.get()
    expect(settingsBody).toEqual({})
    const absentWarn = world.diags.filter((record) => record.level === 'warn')
    expect(
      absentWarn.some((record) => record.message.includes('agents-absent')),
    ).toBe(true)
    expect(
      absentWarn.some(
        (record) =>
          record.event === 'task-loop-settings-read' &&
          record.message.includes('forgeSettings'),
      ),
    ).toBe(true)
  })

  it('迟到：apply（缺席态建面）后再 provide 服务 → 消费点现查命中迟到实例（无缓存）', async () => {
    const world = mountWorld('late')
    liveWorlds.push(world)
    expect(() =>
      world.progress.append('owner-late-pre', progressData('late-pre')),
    ).not.toThrow()
    expect(await world.settings.get()).toEqual({})

    const appended: AppendedRecord[] = []
    const settingsBody: ForgeSettings = {
      flywheel: { reviewWaveThreshold: 3 },
    }
    pendingUnloads.push(
      world.ctx.reflect.provide(
        'agents',
        agentsRegistryOfRecorder('owner-late', appended),
      ),
    )
    pendingUnloads.push(
      world.ctx.reflect.provide(
        'forgeSettings',
        settingsServiceOf(settingsBody),
      ),
    )

    world.progress.append('owner-late', progressData('late'))
    expect(appended).toHaveLength(1)
    expect(appended[0]?.type).toBe(FORGE_PROGRESS_EVENT_TYPE)
    expect(appended[0]?.data).toMatchObject({
      sourceSlug: 'lifecycle',
      taskKey: 'lifecycle/late',
    })
    const lateBody = await world.settings.get()
    expect(lateBody).toBe(settingsBody)
    expect(lateBody.flywheel?.reviewWaveThreshold).toBe(3)
  })

  it('重载：卸旧提供 → 消费点退回降级；provide 新实例 → 取到新实例（引用不等、旧实例不再命中）', async () => {
    const world = mountWorld('reload')
    liveWorlds.push(world)
    const appendedA: AppendedRecord[] = []
    const appendedB: AppendedRecord[] = []
    const settingsA: ForgeSettings = {
      flywheel: { reviewWaveThreshold: 3 },
    }
    const unloadAgentsA = world.ctx.reflect.provide(
      'agents',
      agentsRegistryOfRecorder('owner-reload-a', appendedA),
    )
    const unloadSettingsA = world.ctx.reflect.provide(
      'forgeSettings',
      settingsServiceOf(settingsA),
    )

    world.progress.append('owner-reload-a', progressData('reload-a'))
    expect(appendedA).toHaveLength(1)
    expect(await world.settings.get()).toBe(settingsA)

    await unloadAgentsA()
    await unloadSettingsA()
    expect(() =>
      world.progress.append('owner-reload-gap', progressData('reload-gap')),
    ).not.toThrow()
    expect(appendedA).toHaveLength(1)
    expect(await world.settings.get()).toEqual({})

    const settingsB: ForgeSettings = {
      flywheel: { reviewWaveThreshold: 7 },
    }
    const unloadAgentsB = world.ctx.reflect.provide(
      'agents',
      agentsRegistryOfRecorder('owner-reload-b', appendedB),
    )
    const unloadSettingsB = world.ctx.reflect.provide(
      'forgeSettings',
      settingsServiceOf(settingsB),
    )
    pendingUnloads.push(unloadAgentsB, unloadSettingsB)

    world.progress.append('owner-reload-b', progressData('reload-b'))
    expect(appendedB).toHaveLength(1)
    expect(appendedA).toHaveLength(1)
    const reloadedBody = await world.settings.get()
    expect(reloadedBody).toBe(settingsB)
    expect(reloadedBody).not.toBe(settingsA)
    expect(reloadedBody.flywheel?.reviewWaveThreshold).toBe(7)
  })
})
