import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// 循环收口评审指示的专家在场探测缝装配回归锚（装配漏接家族）：driver 声明并消费
// expertsPresent，生产装配漏注入 → P8 评审指示恒发 subagent 回落措辞，专家团在场亦不可达。
// 行为锚（experts 事件化）：探测改经 forge/expert-list-query 清单查询——清单键集合
// 包含三评审键全员 = true；查询无应答（池未装载）或任一键缺席 = false；每次现查不缓存。
// 源码锚：createLoopDriver 调用传入 expertsPresent（行为锚放走过本 bug，不单独承担接线正确性）。
import {
  FORGE_EXPERT_LIST_QUERY,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { HostCtxFace } from '../../host/faces.js'
import { LOOP_REVIEW_EXPERT_KEYS } from '../../host/loop/injection.js'
import { reviewExpertsPresent } from '../../host/assembly/tool-family.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** 清单查询替身（serial 发射面——FORGE_EXPERT_LIST_QUERY 回 rows，undefined = 无应答） */
function listQueryEmit(
  rows: readonly { key: string; title: string }[] | undefined,
): { emit: PluginEventEmit; calls: number } {
  let calls = 0
  const emit: PluginEventEmit = (event) => {
    calls++
    return event === FORGE_EXPERT_LIST_QUERY ? rows : undefined
  }
  return { emit, calls }
}

describe('reviewExpertsPresent 行为锚（三评审键清单查询探测）', () => {
  it('发射缝缺席 / 清单查询无应答（池未装载）= false', async () => {
    expect(await reviewExpertsPresent(necessarySeamsStub())).toBe(false)
    const { emit } = listQueryEmit(undefined)
    expect(
      await reviewExpertsPresent({ ...necessarySeamsStub(), serial: emit }),
    ).toBe(false)
  })

  it('三评审键齐备 = true（检测集 = LOOP_REVIEW_EXPERT_KEYS）', async () => {
    const { emit } = listQueryEmit(
      LOOP_REVIEW_EXPERT_KEYS.map((key) => ({ key, title: key })),
    )
    expect(
      await reviewExpertsPresent({ ...necessarySeamsStub(), serial: emit }),
    ).toBe(true)
  })

  it('任一评审键缺席 = false', async () => {
    for (const missing of LOOP_REVIEW_EXPERT_KEYS) {
      const rest = LOOP_REVIEW_EXPERT_KEYS.filter((k) => k !== missing)
      const { emit } = listQueryEmit(rest.map((key) => ({ key, title: key })))
      expect(
        await reviewExpertsPresent({ ...necessarySeamsStub(), serial: emit }),
        `${missing} 缺席`,
      ).toBe(false)
    }
  })

  it('每次调用现查不缓存（AGENTS 1.6）——在场性随清单应答变化', async () => {
    let rows: readonly { key: string; title: string }[] | undefined =
      LOOP_REVIEW_EXPERT_KEYS.map((key) => ({ key, title: key }))
    const ctx: HostCtxFace = {
      ...necessarySeamsStub(),
      serial: (_event: string) => rows,
    }
    expect(await reviewExpertsPresent(ctx)).toBe(true)
    rows = []
    expect(await reviewExpertsPresent(ctx)).toBe(false)
    rows = LOOP_REVIEW_EXPERT_KEYS.map((key) => ({ key, title: key }))
    expect(await reviewExpertsPresent(ctx)).toBe(true)
  })
})

describe('装配源码锚（bug 31cc76f5）', () => {
  it('tool-family 装配 createLoopDriver 时传 expertsPresent', () => {
    const src = readFileSync(
      resolve(pkgDir, 'host/assembly/tool-family.ts'),
      'utf8',
    )
    const call = src.slice(src.indexOf('createLoopDriver({'))
    expect(call.slice(0, call.indexOf('});')).includes('expertsPresent')).toBe(
      true,
    )
    // 探测取法单源：tool-family 内 reviewExpertsPresent 经 expertQueryEmitOf 取发射缝
    // （与 worker 路由档案同源——后零 experts 服务键读取）
    expect(src).toMatch(/expertQueryEmitOf\(ctx, diag\)/)
  })
})
