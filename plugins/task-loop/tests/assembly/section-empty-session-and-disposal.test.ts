// assembly · forge:task-loop 段会话级门控（主会话非无条件常驻）+ disposer 段注销回收。
// ① 未触达循环的会话中，经 taskLoopPlugin 本体装配取得的 forge:task-loop 段文本为空串
// （origin 缺席兜底落主会话门控）；触达后（粘性标记）等于主会话常量；
// ② 调用插件 disposer 后，forge:task-loop 段的注销器被调用（替身记录 section 注册
// 与注销调用逐段核对，不靠单一布尔标量）。forge:commander 段已迁出本插件
// （prompt-consolidation——归 expert-squad 注册），不在本装配面。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import taskLoopPlugin from '../../host/index.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'
import type {
  ForgeAssembleContext,
  ForgePromptSection,
  HostCtxFace,
} from '../../host/faces.js'
import { FORGE_TASK_LOOP_SECTION_NAME } from '../../host/loop/injection.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
} from '../../host/loop/registry.js'
import { LOOP_STATIC_MD } from '../../host/prompt/prompts.js'

interface Harness {
  readonly dispose: () => void
  readonly sections: readonly ForgePromptSection[]
  /** 注册 → 注销调用流水（段名 → 该段注销器调用次数） */
  readonly unregisterCalls: ReadonlyMap<string, number>
  readonly registry: LoopAwaitingRegistry
}

/** 装配注入缝替身服务表（commands 注册面——inject 缝唯一消费键） */
type InjectCallback = NonNullable<
  Parameters<NonNullable<HostCtxFace['inject']>>[1]
>
type InjectServices = {
  commands?: NonNullable<Parameters<InjectCallback>[0]['commands']>
}

/** 经 taskLoopPlugin 本体装配（systemPrompt 缝替身记录注册与注销调用） */
function apply(ctxServices: InjectServices = {}): Harness {
  const sections: ForgePromptSection[] = []
  const unregisterCounts = new Map<string, number>()
  const registry = createLoopRegistry()
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    plugin() {},
    emit() {},
    get(name: string) {
      return name === 'commands' ? ctxServices.commands : undefined
    },
    inject(
      deps: readonly string[],
      cb: Parameters<NonNullable<HostCtxFace['inject']>>[1],
    ) {
      const key = deps[0]
      if (key === 'commands' && ctxServices.commands !== undefined)
        cb({ commands: ctxServices.commands })
    },
    systemPrompt: {
      section: (s: ForgePromptSection) => {
        sections.push(s)
        return () => {
          unregisterCounts.set(s.name, (unregisterCounts.get(s.name) ?? 0) + 1)
        }
      },
    },
    tools: { register: () => () => {} },
  }
  const dispose = taskLoopPlugin(ctx, {
    home: mkdtempSync(join(tmpdir(), 'tl-secd-home-')),
    dbFile: ':memory:',
    tasksHome: mkdtempSync(join(tmpdir(), 'tl-secd-')),
    registry,
    diag: () => {},
  })
  return { dispose, sections, unregisterCalls: unregisterCounts, registry }
}

describe('forge:task-loop 段会话级门控与 disposer 注销', () => {
  it('无循环登记的会话：forge:task-loop 段文本空串；触达后等于主会话常量（origin 缺席兜底）', () => {
    const h = apply()
    try {
      const section = h.sections.find(
        (s) => s.name === FORGE_TASK_LOOP_SECTION_NAME,
      )
      if (section === undefined)
        throw new Error('expected forge:task-loop section registered')
      const text = section.text as (context: ForgeAssembleContext) => string
      expect(text({ agent: { id: 'sess-1' } } as ForgeAssembleContext)).toBe('')
      h.registry.engage('sess-1')
      expect(text({ agent: { id: 'sess-1' } } as ForgeAssembleContext)).toBe(
        LOOP_STATIC_MD,
      )
    } finally {
      h.dispose()
    }
  })

  it('disposer 调用后：forge:task-loop 段已注销（恰好一次）', () => {
    const h = apply()
    expect(
      h.sections.some((s) => s.name === FORGE_TASK_LOOP_SECTION_NAME),
    ).toBe(true)
    expect(h.unregisterCalls.size).toBe(0) // 装配期零注销
    h.dispose()
    expect(h.unregisterCalls.get(FORGE_TASK_LOOP_SECTION_NAME)).toBe(1)
  })
})
