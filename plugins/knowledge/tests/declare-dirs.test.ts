// forge-dirs-unification 3.4 / M2 dirKeys 握手 —— knowledge 目录键声明单测：
// knowledge 插件装配期经 forge/dir-keys-declared 广播声明条目对象
// （Record<目录键, ForgeDirEntry>——消费方 project/task-loop 在声明表内维护）；
// emit/on 面缺席环境零生效零抛（AGENTS 1.6 在场性现查 fail-soft）；声明后经注册表
// 解析可查（resolveForgeDirs + 注入 ForgeDirSources 事实断言——forge-dirs 基座单源）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import knowledgePlugin, { KNOWLEDGE_DIR_ENTRIES } from '../host/index.js'
import {
  FORGE_DIR_KEYS_DECLARED,
  FORGE_DIR_KEYS_REQUEST,
  type DirKeysDeclaredPayload,
  type DirKeysEntryLocal,
  type DirKeysWithdrawnPayload,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import {
  FORGE_BASE_DIR_ENTRIES,
  resolveForgeDirs,
  type ForgeDirSources,
  type ForgeDirs,
} from '@dsh-forge/lib-path'
import { expertBusContext } from './support/faces.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

// 自持存储锚摘除（hermetic——plugin.test.ts 同口径）：装配走显式 dbFile。
const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME
const tempDirs: string[] = []
afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  for (const d of tempDirs)
    rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

function tempDbFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-dirs-'))
  tempDirs.push(dir)
  return join(dir, 'knowledge.db')
}

/** 假宿主 ctx 骨架（expertBusContext 同型——tool/段注册捕获 + 事件记录面）：
 * emit 记录广播事件；on 记录监听并暴露触发面（测试直接注入载荷断言监听体）。 */
interface CtxOverrides {
  readonly emitAbsent?: boolean
  readonly onAbsent?: boolean
}

type RecordedPayload =
  | DiagEventPayload
  | DirKeysDeclaredPayload
  | DirKeysWithdrawnPayload

interface RecordedEvent {
  readonly event: string
  readonly payload: RecordedPayload
}

type BusHandler = Parameters<PluginEventOn>[1]

function makeCtx(overrides: CtxOverrides = {}): {
  ctx: ReturnType<typeof expertBusContext>
  events: RecordedEvent[]
  handlers: Map<string, BusHandler[]>
  emitRequest(): void
} {
  const events: RecordedEvent[] = []
  const handlers = new Map<string, BusHandler[]>()
  const bus: { emit?: PluginEventEmit; on?: PluginEventOn } = {}
  if (overrides.emitAbsent !== true) {
    bus.emit = (event, payload) => {
      events.push({ event, payload: payload as RecordedPayload })
      return undefined
    }
  }
  if (overrides.onAbsent !== true) {
    bus.on = (event, handler): (() => void) => {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
      return () => {}
    }
  }
  return {
    ctx: expertBusContext(bus),
    events,
    handlers,
    emitRequest: (): void => {
      for (const h of handlers.get(FORGE_DIR_KEYS_REQUEST) ?? []) h({})
    },
  }
}

const SOURCES: ForgeDirSources = {
  dshHome: 'X:\\dsh-home',
  projectRoot: 'Z:\\ws\\proj-main',
  workspaceRoot: 'Z:\\ws\\proj',
}

/** 注册表解析（lib/path resolveForgeDirs 单源——本体基座声明 + knowledge 声明合并） */
function resolveDeclaredEntries(
  sources: ForgeDirSources = SOURCES,
): Record<string, string> {
  return resolveForgeDirs(
    [
      {
        source: 'forge 本体（@dsh-forge/lib-path）',
        entries: FORGE_BASE_DIR_ENTRIES,
      },
      { source: '@dsh-forge/knowledge', entries: KNOWLEDGE_DIR_ENTRIES },
    ],
    sources,
  )
}

/** 装配广播的声明载荷（declared 事件捕获——装配声明对象为唯一被测输入） */
function declaredEntriesOf(
  events: readonly RecordedEvent[],
): Record<string, DirKeysEntryLocal> {
  const declared = events.find((e) => e.event === FORGE_DIR_KEYS_DECLARED)
  expect(declared, '装配完成后声明广播应已发出').toBeDefined()
  return (declared!.payload as DirKeysDeclaredPayload).entries
}

/** 经装配广播的声明载荷注册表解析——装配声明对象为唯一被测输入 */
function resolvePulledEntries(
  pulled: Record<string, DirKeysEntryLocal>,
  sources: ForgeDirSources = SOURCES,
): Record<string, string> {
  return resolveForgeDirs(
    [
      {
        source: 'forge 本体（@dsh-forge/lib-path）',
        entries: FORGE_BASE_DIR_ENTRIES,
      },
      { source: '@dsh-forge/knowledge', entries: pulled as Partial<ForgeDirs> },
    ],
    sources,
  )
}

describe('knowledge 目录键声明形状（satisfies Partial<ForgeDirs> 编译期受检 + 运行期断言）', () => {
  it('登记键 = knowledge.root / knowledge.global（带插件前缀，非 forge.* 保留段）', () => {
    expect(Object.keys(KNOWLEDGE_DIR_ENTRIES).sort()).toEqual([
      'knowledge.global',
      'knowledge.root',
    ])
    for (const key of Object.keys(KNOWLEDGE_DIR_ENTRIES)) {
      expect(key.startsWith('forge.')).toBe(false)
      expect(key.includes('.')).toBe(true)
    }
  })

  it('deps：root 依赖 workspaceRoot；global 依赖 forge.home（与声明合并文件逐一相同）', () => {
    expect(KNOWLEDGE_DIR_ENTRIES['knowledge.root'].deps).toEqual([
      'workspaceRoot',
    ])
    expect(KNOWLEDGE_DIR_ENTRIES['knowledge.global'].deps).toEqual([
      'forge.home',
    ])
  })

  it('注册表解析（注入事实断言）：root = {workspaceRoot}/.knowledge；global 只随 forge 根 = {forge.home}/knowledge/global', () => {
    const resolved = resolveDeclaredEntries()
    expect(resolved['knowledge.root']).toBe(join('Z:\\ws\\proj', '.knowledge'))
    expect(resolved['knowledge.global']).toBe(
      join('X:\\dsh-home', 'forge', 'knowledge', 'global'),
    )
  })

  it('全局目录只随 forge 根，不随库文件路径（换 dbFile 装配两实例，声明解析的 global 不变）', () => {
    const globalOf = (dbFile: string): Record<string, string> => {
      const { ctx, events, handlers } = makeCtx()
      const dispose = knowledgePlugin(ctx, { dbFile })
      const pulled = declaredEntriesOf(events)
      // global 的依赖面 pin：只依赖 forge.home——改回从库文件路径上推（deps 变化）即红
      expect(pulled['knowledge.global']?.deps).toEqual(['forge.home'])
      const resolved = resolvePulledEntries(pulled)
      handlers.clear()
      dispose()
      return resolved
    }
    const expectedGlobal = join('X:\\dsh-home', 'forge', 'knowledge', 'global')
    const dbA = tempDbFile()
    const dbB = tempDbFile()
    // 真对照前置：两组库文件路径确实不同（独立 mkdtemp——对照组成立的前提）
    expect(dbA).not.toBe(dbB)
    const a = globalOf(dbA)
    const b = globalOf(dbB)
    // 库文件路径已变而 global 解析不变（两组各自锚同一 forge.home 派生值）
    expect(a['knowledge.global']).toBe(expectedGlobal)
    expect(b['knowledge.global']).toBe(expectedGlobal)
    expect(b['knowledge.global']).toBe(a['knowledge.global'])
  })
})

describe('装配期声明广播（M2 dirKeys 握手事件）', () => {
  it('启动广播 declared：declarer = @dsh-forge/knowledge，条目对象 = KNOWLEDGE_DIR_ENTRIES', () => {
    const { ctx, events, handlers } = makeCtx()
    const dispose = knowledgePlugin(ctx, { dbFile: tempDbFile() })
    const declared = events.filter((e) => e.event === FORGE_DIR_KEYS_DECLARED)
    expect(declared.length).toBe(1)
    const payload = declared[0]!.payload as DirKeysDeclaredPayload
    expect(payload.declarer).toBe('@dsh-forge/knowledge')
    expect(payload.entries).toEqual(KNOWLEDGE_DIR_ENTRIES)
    // 撤回在卸载函数真实执行时广播（bug 83729990 教训承继——不在 apply 当场发出）
    expect(events.some((e) => e.event === 'forge/dir-keys-withdrawn')).toBe(
      false,
    )
    dispose()
    const withdrawn = events.filter(
      (e) => e.event === 'forge/dir-keys-withdrawn',
    )
    expect(withdrawn.length).toBe(1)
    expect((withdrawn[0]!.payload as DirKeysWithdrawnPayload).declarer).toBe(
      '@dsh-forge/knowledge',
    )
    handlers.clear()
  })

  it('请求 → 补发：dir-keys-request 监听幂等重发声明（消费方后装顺序收敛径）', () => {
    const { ctx, events, emitRequest } = makeCtx()
    const dispose = knowledgePlugin(ctx, { dbFile: tempDbFile() })
    events.length = 0
    emitRequest()
    const redelivered = events.filter(
      (e) => e.event === FORGE_DIR_KEYS_DECLARED,
    )
    expect(redelivered.length).toBe(1)
    expect((redelivered[0]!.payload as DirKeysDeclaredPayload).declarer).toBe(
      '@dsh-forge/knowledge',
    )
    dispose()
  })

  it('集成断言：装配广播的声明对象（pulled）经注册表解析后三键全可见（resolved 消费 pulled——非静态常量）', () => {
    const { ctx, events, handlers } = makeCtx()
    const dispose = knowledgePlugin(ctx, { dbFile: tempDbFile() })
    const pulled = declaredEntriesOf(events)
    const resolved = resolvePulledEntries(pulled, {
      ...SOURCES,
      dshHome: '',
      projectRoot: '',
    })
    for (const key of Object.keys(KNOWLEDGE_DIR_ENTRIES)) {
      expect(Object.keys(resolved)).toContain(key)
      expect(typeof pulled[key]!.description).toBe('string')
      expect(pulled[key]!.description.trim()).not.toBe('')
      expect(resolved[key]).not.toBe('')
    }
    handlers.clear()
    dispose()
  })

  it('fail-soft：emit 缺席 / on 缺席 零生效零抛，双 tool 照常注册', () => {
    const cases: CtxOverrides[] = [{ emitAbsent: true }, { onAbsent: true }]
    for (const overrides of cases) {
      const { ctx } = makeCtx(overrides)
      const registered: string[] = []
      Object.assign(ctx, {
        tools: {
          register: (d: ToolDefinition) => {
            registered.push(d.name)
            return () => {}
          },
        },
      })
      expect(() => {
        const dispose = knowledgePlugin(ctx, { dbFile: tempDbFile() })
        dispose()
      }).not.toThrow()
      expect(registered.sort()).toEqual([
        'knowledge_browse',
        'knowledge_read',
        'knowledge_read_abstract',
        'knowledge_reinstate',
        'knowledge_search',
        'knowledge_supersede',
        'knowledge_write',
      ])
    }
  })

  it('声明为一次性装配动作，不进 inject 数组（cordis 无可选 inject——缺席不阻载）', () => {
    expect(knowledgePlugin.inject).toEqual([
      'tools',
      'systemPrompt',
      'workspaceRegistry',
    ])
  })
})
