// 真 cordis 契约测试（knowledge 目录键声明——M2 dirKeys 握手事件装载面守卫钉）：
// 用真实 @deepseek-ai/cordis 包经 ctx.plugin 装载真实 knowledgePlugin（inject 四服务
// 桩 + 显式 dbFile hermetic），钉三条：
//   a) 装载完成后 forge/dir-keys-declared 广播到达（declarer = @dsh-forge/knowledge，
//      entries = 登记对象本体；键集 = knowledge.root / knowledge.global——删广播 = 红，
//      改错键集/形状 = 红）；
//   b) forge/dir-keys-request 请求 → 补发监听幂等重发声明（消费方后装顺序收敛径）；
//   c) fiber 卸载函数真实执行时广播 forge/dir-keys-withdrawn。
// 与 expert-squad tests/declare-dirs-cordis.test.ts 同款钉法。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  Context,
  type Context as CordisContext,
  type Fiber,
  type Plugin,
} from '@deepseek-ai/cordis'
import type {
  DirKeysDeclaredPayload,
  DirKeysWithdrawnPayload,
} from '@dsh-forge/lib-api/plugin-events'
import knowledgePlugin, {
  KNOWLEDGE_DIR_ENTRIES,
  type KnowledgePluginConfig,
} from '../host/index.js'

// 自持存储锚摘除（hermetic——declare-dirs.test.ts 同口径）：装配走显式 dbFile。
const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME
const tempDirs: string[] = []
function tempDbFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-dirs-cordis-'))
  tempDirs.push(dir)
  return join(dir, 'knowledge.db')
}

type KnPluginConfig = KnowledgePluginConfig & { name?: string }
const knPlugin = knowledgePlugin as Plugin.Function<KnPluginConfig>

interface RecordedEvent {
  readonly kind: 'declared' | 'withdrawn'
  readonly payload: DirKeysDeclaredPayload | DirKeysWithdrawnPayload
}

/** 消费方替身插件（测试侧组合根——记录两类握手事件） */
const events: RecordedEvent[] = []
const recorderPlugin: Plugin.Function<{ name?: string }> = (
  c2: CordisContext,
) => {
  c2.on('forge/dir-keys-declared', (payload) => {
    events.push({
      kind: 'declared',
      payload: payload as RecordedEvent['payload'],
    })
  })
  c2.on('forge/dir-keys-withdrawn', (payload) => {
    events.push({
      kind: 'withdrawn',
      payload: payload as RecordedEvent['payload'],
    })
  })
}

let ctx: CordisContext
let fiber: (Fiber & PromiseLike<Fiber>) | undefined

beforeAll(async () => {
  ctx = new Context()
  // inject 服务桩（tools/systemPrompt/connection/workspaceRegistry——最小形状）
  ctx.provide('tools', { register: () => () => {} })
  ctx.provide('systemPrompt', { section: () => () => {} })
  ctx.provide('connection', { fetch: { register: () => {} } })
  ctx.provide('workspaceRegistry', {})
  await ctx.plugin(recorderPlugin, { name: 'dir-keys-recorder' })
  fiber = ctx.plugin(knPlugin, {
    name: 'knowledge',
    dbFile: tempDbFile(),
  })
  await fiber
})

type ContextRuntime = CordisContext & {
  shutdown?: () => Promise<void>
  destroy?: () => void
}

afterAll(async () => {
  await (ctx as ContextRuntime).shutdown?.()
  ;(ctx as ContextRuntime).destroy?.()
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  for (const d of tempDirs) {
    try {
      rmSync(d, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    } catch {
      // 库句柄释放时序竞态（Windows EPERM）——临时目录留给系统清理，不影响断言
    }
  }
})

describe('真装载 + dirKeys 握手事件（knowledge 登记把守）', () => {
  it('装载广播 declared：declarer + 登记对象本体，键集受检（两键齐备）', () => {
    const declared = events.filter((e) => e.kind === 'declared')
    expect(declared.length).toBe(1)
    const payload = declared[0]!.payload as DirKeysDeclaredPayload & {
      entries: typeof KNOWLEDGE_DIR_ENTRIES
    }
    expect(payload.declarer).toBe('@dsh-forge/knowledge')
    expect(payload.entries).toBe(KNOWLEDGE_DIR_ENTRIES) // 同一登记对象本体
    expect(Object.keys(payload.entries).sort()).toEqual([
      'knowledge.global',
      'knowledge.root',
    ])
  })

  it('请求 → 补发（幂等重发声明）', () => {
    events.length = 0
    ctx.emit('forge/dir-keys-request', {})
    const redelivered = events.filter((e) => e.kind === 'declared')
    expect(redelivered.length).toBe(1)
    expect(redelivered[0]!.payload.declarer).toBe('@dsh-forge/knowledge')
  })

  it('fiber 卸载函数真实执行时广播 withdrawn', async () => {
    events.length = 0
    await fiber?.dispose()
    const withdrawn = events.filter((e) => e.kind === 'withdrawn')
    expect(withdrawn.length).toBe(1)
    expect(withdrawn[0]!.payload.declarer).toBe('@dsh-forge/knowledge')
  })
})
