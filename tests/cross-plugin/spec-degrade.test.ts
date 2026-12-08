// 降级用例：未登记自愈路径的事件型交互——forge/spec-transitioned 无监听方发射不报错
// （plugin-interaction-contract M4 任务 5）。提供方分组 = spec（emit 发射方）。
//
// 显式例外登记指认：M1 spec（plugin-interaction-contract-m1-foundation）丢失处理表
// 「forge/spec-transitioned：forge 少一条诊断日志；不需要收敛，台账是持久记录」行。
// 形态：真实 cordis Context 装发射方真实插件（spec），监听方 forge 不装（零监听方）；
// 发起方真实动作 = transition_spec 工具真实流转；发射观测 = onCtx 钩子在 Context 创建后
// 对 ctx.emit 做记录型透传包装（只记录不改变语义——包装发生在发射装饰捕获 rawEmit 之前，
// 非监听器、非契约替身：cordis 分发面仍是零监听方真身）。断言：流转照常完成 + 发射路径
// 真实执行且零抛错（事件名常量与载荷形状逐条对账）。
import { afterEach, describe, expect, it } from 'vitest'
import {
  FORGE_SPEC_TRANSITIONED,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { cleanupTempRoots, mountPlugins, type Mounted } from './assemble.js'

afterEach(() => {
  cleanupTempRoots()
})

function execOfRoot(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

async function mountWithEmitRecorder(): Promise<{
  m: Mounted
  emitCalls: Array<{ event: string; payload: unknown }>
}> {
  const emitCalls: Array<{ event: string; payload: unknown }> = []
  const m = await mountPlugins({
    // forge 不装——forge/spec-transitioned 零监听方（监听方 = forge registerSpecTransitionDiag）
    onCtx: (ctx) => {
      const raw = (ctx as unknown as { emit?: unknown }).emit
      expect(typeof raw, 'cordis ctx.emit 不在场——记录面无法接线').toBe(
        'function',
      )
      ;(ctx as unknown as { emit: unknown }).emit = ((
        event: string,
        payload: unknown,
      ) => {
        emitCalls.push({ event, payload })
        return (raw as (e: string, p: unknown) => unknown).call(
          ctx,
          event,
          payload,
        )
      }) as unknown
    },
  })
  return { m, emitCalls }
}

describe('forge/spec-transitioned 无监听方发射不报错（显式例外——M1 丢失处理表「不需要收敛」行）', () => {
  it('forge 缺席：transition_spec 真实流转照常完成，发射路径真实执行且零抛错（事件丢弃即忘）', async () => {
    const { m, emitCalls } = await mountWithEmitRecorder()
    try {
      // 发射方真实动作：create_spec 工具 + 三次真实流转（draft → awaiting_approval → approved
      // → in_progress——每次实际发生的状态变更各发一条）
      const created = (await m.byName.get('create_spec')!.execute(
        {
          cwd: m.root,
          slug: 'tx-degrade',
          title: '降级 pin',
          goals: [{ title: '目标一', acs: ['判据 A'] }],
          docRelPath: '.forge/specs/tx-degrade/spec.md',
        },
        execOfRoot(m.root),
      )) as { ok?: boolean }
      expect(created.ok === undefined || created.ok).toBe(true)
      for (const to of ['awaiting_approval', 'approved', 'in_progress']) {
        const out = (await m.byName
          .get('transition_spec')!
          .execute(
            { cwd: m.root, slug: 'tx-degrade', to, actor: 'plugin-tool' },
            execOfRoot(m.root),
          )) as { ok?: boolean }
        expect(out.ok === undefined || out.ok).toBe(true)
      }
      await new Promise((r) => setTimeout(r, 0))

      // 发射路径真实执行（拆掉发射装饰本断言即红——可红载体）：三次流转各一条
      const txs = emitCalls.filter((c) => c.event === FORGE_SPEC_TRANSITIONED)
      expect(txs).toHaveLength(3)
      expect(
        txs.every((c) => typeof c.payload === 'object' && c.payload !== null),
      ).toBe(true)
      const payloads = txs.map((c) => c.payload as SpecTransitionedPayload)
      expect(payloads[payloads.length - 1]).toMatchObject({
        specSlug: 'tx-degrade',
        from: 'approved',
        to: 'in_progress',
      })
      // 流转最终态（发射即忘不阻载——持久记录以 spec 台账为准）
      const chain = m.specs!.getSpec({ cwd: m.root, slug: 'tx-degrade' })!
      expect(chain.spec.specStatus).toBe('in_progress')
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('发射事件名 = lib 单源常量值（identity 锚——发射即忘语义下的名实一致）', () => {
    expect(FORGE_SPEC_TRANSITIONED).toBe('forge/spec-transitioned')
  })
})
