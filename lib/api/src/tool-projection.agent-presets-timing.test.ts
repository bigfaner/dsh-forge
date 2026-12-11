import { Context } from '@deepseek-ai/cordis'
import type { AgentPresetRegistry } from '@deepseek-ai/dsh-agent-preset-registry'
import { describe, expect, it } from 'vitest'
import { unionAcrossPresets, type AgentPresetsFace } from './tool-projection.js'

const GLOBAL_VIEW = [{ name: 'read' }, { name: 'write' }] as const

const readGlobal = (): readonly { name: string; description?: string }[] =>
  GLOBAL_VIEW.map((row) => ({ name: row.name }))

interface ScopedViewKey {
  readonly presetId: string
  readonly names: readonly string[]
}

function makePresetsFace(
  presetId: string,
  scopedNames: readonly string[],
): AgentPresetsFace {
  const scopeKey: ScopedViewKey = { presetId, names: scopedNames }
  return {
    list: async () => [{ id: presetId }],
    acquireScope: async () => ({
      key: scopeKey,
      [Symbol.asyncDispose]: async () => {},
    }),
  }
}

function providePresets(ctx: Context, face: AgentPresetsFace): () => void {
  return ctx.provide('agentPresets', face as AgentPresetRegistry)
}

function presetsOf(ctx: Context): AgentPresetsFace | undefined {
  return ctx.get('agentPresets')
}

async function readUnion(
  ctx: Context,
): Promise<{ names: string[]; note?: string }> {
  const { entries, note } = await unionAcrossPresets(
    readGlobal,
    (scope) => {
      const view = scope as ScopedViewKey
      return typeof view.presetId === 'string'
        ? view.names.map((name) => ({ name }))
        : undefined
    },
    presetsOf(ctx),
  )
  return { names: entries.map((entry) => entry.name), note }
}

describe('lib/api 可降级官方服务读取（agentPresets）三类时序', () => {
  it('服务缺席：ctx.get 得 undefined，读取走降级路径（仅 global 层 + 缺席 note）', async () => {
    const ctx = new Context()
    expect(presetsOf(ctx)).toBeUndefined()
    const { names, note } = await readUnion(ctx)
    expect(names).toEqual(['read', 'write'])
    expect(note).toMatch(/agentPresets absent/)
  })

  it('服务迟到：provide 后消费点取到服务（同引用），读取不再降级（并出 scope 视图）', async () => {
    const ctx = new Context()
    const face = makePresetsFace('preset-late', ['late_preset_tool'])
    expect((await readUnion(ctx)).note).toMatch(/agentPresets absent/)

    const dispose = providePresets(ctx, face)
    expect(presetsOf(ctx)).toBe(face)
    const { names, note } = await readUnion(ctx)
    expect(names).toEqual(['read', 'write', 'late_preset_tool'])
    expect(note).toBeUndefined()
    dispose()
  })

  it('服务重载：disposer 撤销后取 undefined，再 provide 取到新实例，读取消费新实例的 scope 视图', async () => {
    const ctx = new Context()
    const first = makePresetsFace('preset-v1', ['v1_preset_tool'])
    const disposeFirst = providePresets(ctx, first)
    expect(await readUnion(ctx)).toEqual({
      names: ['read', 'write', 'v1_preset_tool'],
      note: undefined,
    })

    disposeFirst()
    expect(presetsOf(ctx)).toBeUndefined()

    const second = makePresetsFace('preset-v2', ['v2_preset_tool'])
    const disposeSecond = providePresets(ctx, second)
    const reloaded = presetsOf(ctx)
    expect(reloaded).toBe(second)
    expect(reloaded).not.toBe(first)
    expect(await readUnion(ctx)).toEqual({
      names: ['read', 'write', 'v2_preset_tool'],
      note: undefined,
    })
    disposeSecond()
  })
})
