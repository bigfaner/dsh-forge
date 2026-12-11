// forge apply 安装互斥守卫单测（INV-3——bug ef3e92ea，forge-aggregate-bundle 1.32）：
// forge 侧双向守卫改 bail 问询形态（M2 plugin-interaction-contract 任务 8）——挂应答
// 监听 + 问询五成员在同一同步段（RULE：守卫段不得跨 await）；patch comboMark 行形态 pin
// 保留；问询事件名常量对账（成员侧 forgePresenceProbeOf 同值单源——键字面量对账随
// forgeCombo/forgeTasks/forgeSpecs/knowledge 在场标记键退役）。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  FORGE_PLUGIN_PRESENCE_QUERY,
  forgePresenceProbeOf,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import {
  assertInstallMutex,
  FORGE_PKG,
} from '@dsh-forge/lib-util/install-mutex'
import { apply, name } from '../host/index.js'

const FORGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WORKTREE_ROOT = resolve(FORGE_ROOT, '..', '..')
const FIVE = [
  'project',
  'spec',
  'task-loop',
  'expert-squad',
  'knowledge',
] as const

/**
 * fake ctx（diag emit 捕获 + 可编程 bail 问询面 + on 监听记录）：
 * bail 对 forge/plugin-presence-query 派发到已挂监听——forge 自己的应答监听按被问
 * 名字自证（只答 FORGE_PKG）；成员在场由 opts.memberPresent 模拟（被问成员名即应答）。
 */
function makeCtx(opts: { memberPresent?: boolean } = {}) {
  const diag: Array<{ event: string; level?: string }> = []
  const provide = vi.fn()
  const listeners = new Map<string, Array<Parameters<PluginEventOn>[1]>>()
  const asked: string[] = []
  const ctx: Parameters<typeof apply>[0] & {
    reflect: { provide: typeof provide; get: () => undefined }
  } = {
    bail: (event, payload) => {
      if (event !== FORGE_PLUGIN_PRESENCE_QUERY) return undefined
      const query = payload as { plugin: string }
      asked.push(query.plugin)
      for (const handler of listeners.get(event) ?? []) {
        const answer = handler(payload)
        if (answer !== undefined && answer !== null && answer !== false)
          return answer
      }
      // 成员在场模拟：被问成员名应答 { present: true }（真实成员 apply 守卫段挂的
      // 应答监听同形——按被问名字自证在场）
      return opts.memberPresent &&
        (FIVE as readonly string[]).includes(query.plugin)
        ? { present: true }
        : undefined
    },
    on: (event, listener) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const at = list.indexOf(listener)
        if (at >= 0) list.splice(at, 1)
      }
    },
    reflect: { provide, get: () => undefined },
    emit: (event, payload) => {
      const diagPayload = payload as { event?: string; level?: string }
      diag.push({ event: diagPayload.event ?? event, level: diagPayload.level })
      return diagPayload
    },
  }
  return { ctx, diag, provide, asked, listeners }
}

describe('forge apply 安装互斥守卫（INV-3——bail 在场问询）', () => {
  it('问询事件名 pin（forge 侧与 lib/util 成员侧 forgePresenceProbeOf 同值单源）', () => {
    expect(FORGE_PLUGIN_PRESENCE_QUERY).toBe('forge/plugin-presence-query')
    expect(FORGE_PKG).toBe(name)
  })

  it('五件全缺席（问询无人应答 = 等同缺席）→ 放行：零 provide（组合标记已退役）+ forge-bundle-apply info 留痕', () => {
    const { ctx, diag, provide, asked } = makeCtx()
    expect(() => apply(ctx)).not.toThrow()
    expect(asked).toEqual([...FIVE])
    expect(provide).not.toHaveBeenCalled()
    expect(
      diag.some((d) => d.event === 'forge-bundle-apply' && d.level === 'info'),
    ).toBe(true)
  })

  it('问询应答 forge 在场 → 本件应答监听自证 { present: true }（forge 先装可被成员守卫检出）', () => {
    const { ctx, listeners } = makeCtx()
    apply(ctx) // 放行态即挂上了应答监听
    const handlers = listeners.get(FORGE_PLUGIN_PRESENCE_QUERY) ?? []
    expect(handlers).toHaveLength(1)
    const answer = handlers[0]!({ plugin: name })
    expect(answer).toEqual({ present: true })
    expect(handlers[0]!({ plugin: 'spec' })).toBeUndefined() // 问其它成员不代答
  })

  it('solo 成员在场（越装场景）→ throw loud-fail + forge-bundle-conflict error 留痕 + 零 provide', () => {
    const { ctx, diag, provide } = makeCtx({ memberPresent: true })
    expect(() => apply(ctx)).toThrow(/INV-3.*安装互斥/s)
    expect(
      diag.some(
        (d) => d.event === 'forge-bundle-conflict' && d.level === 'error',
      ),
    ).toBe(true)
    expect(provide).not.toHaveBeenCalled()
  })

  it('装载顺序：forge 先装（五件缺席）→ 放行；成员后装 solo 行（问询应答 forge 在场 + comboMark 缺席）→ 成员守卫 Path A loud-fail（翻译自改前 forgeCombo 快照用例）', () => {
    // forge 先装：五件全缺席，正常放行（应答监听随激活在位）
    const forgeFirst = makeCtx()
    expect(() => apply(forgeFirst.ctx)).not.toThrow()
    expect(forgeFirst.listeners.get(FORGE_PLUGIN_PRESENCE_QUERY)).toHaveLength(
      1,
    )
    // 成员后装：生产问询闭包（forgePresenceProbeOf——测试侧组合根直接装配）对 fake ctx
    // 问询 → forge 应答监听自证在场 → Path A throw
    const probe = forgePresenceProbeOf(forgeFirst.ctx)
    expect(probe()).toBe(true)
    expect(() =>
      assertInstallMutex(forgeFirst.ctx, {}, '@dsh-forge/spec', probe),
    ).toThrow(/INV-3/)
  })

  it('装载顺序：成员先装（solo 在场）→ forge 后装问询应答 present → throw loud-fail + conflict error + 零 provide', () => {
    const { ctx, diag, provide } = makeCtx({ memberPresent: true })
    expect(() => apply(ctx)).toThrow(/INV-3.*安装互斥/s)
    expect(
      diag.some(
        (d) => d.event === 'forge-bundle-conflict' && d.level === 'error',
      ),
    ).toBe(true)
    expect(provide).not.toHaveBeenCalled()
  })

  it('bail 发射面缺席（非 cordis 宿主）→ 问询通道降级：五成员全视缺席放行 + forge-presence-guard warn 留痕', () => {
    const { ctx, diag } = makeCtx()
    const degraded = { ...ctx, bail: undefined }
    expect(() => apply(degraded)).not.toThrow()
    expect(
      diag.some(
        (d) => d.event === 'forge-presence-guard' && d.level === 'warn',
      ),
    ).toBe(true)
  })

  it('patch 五件插行各携 comboMark: true（组合装载判据单源——成员行缺此键 = solo 越装行）', () => {
    const yaml = readFileSync(
      join(FORGE_ROOT, 'cordis.patch.yml'),
      'utf8',
    ).replace(/\r\n/g, '\n')
    for (const member of FIVE) {
      const block =
        yaml.match(
          new RegExp(`^ {4}- id: ${member}$[\\s\\S]*?(?=^ {4}- id: )`, 'm'),
        )?.[0] ?? ''
      expect(block, `插行 ${member} 携 comboMark: true`).toContain(
        'comboMark: true',
      )
    }
  })

  it('成员侧互斥判据单源对账（lib/util forgePresenceProbeOf 经 lib 常量问询 forge——漂移即红）', () => {
    const probeSrc = readFileSync(
      join(WORKTREE_ROOT, 'lib', 'api', 'src', 'plugin-events.ts'),
      'utf8',
    )
    expect(probeSrc).toMatch(
      /emitForgePluginPresenceQuery\(emit,\s*\{\s*plugin:\s*['"]@dsh-forge\/forge['"]\s*\}\s*\)/,
    )
    const mutexSrc = readFileSync(
      join(WORKTREE_ROOT, 'lib', 'util', 'src', 'install-mutex.ts'),
      'utf8',
    )
    expect(mutexSrc).toMatch(/FORGE_PKG = ['"]@dsh-forge\/forge['"]/)
  })
})
