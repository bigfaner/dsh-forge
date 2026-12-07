// forge/spec-transitioned 监听缝装配锚（plugin-interaction-contract M1——真实 cordis
// Context，硬要求）：在真实 Context 上装 forge host apply 装配面，经真实 ctx.emit 走
// 完整分发链发射 forge/spec-transitioned，断言诊断面收到 spec-transition info 日志；
// 临时拆掉 apply 内监听装配行（registerSpecTransitionDiag 调用）本锚即红（监听零命中）。
// 假 ctx 会把注入语义遮住（bug ef93a72c 判例），故不许手写假 ctx。配方借用
// plugins/task-loop/tests/assembly/forge-event-seams.test.ts 的 mini-plugin 作用域捕获。
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  FORGE_SPEC_TRANSITIONED,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { apply } from '../host/index.js'

const tick = () => new Promise((r) => setTimeout(r, 0))

interface DiagRecord {
  event: string
  level: string
  message: string
}

/** 真实 cordis Context：根面订阅 diag/log + mini-plugin 捕获 forge apply 的作用域 ctx。 */
async function mountForgeOnRealContext(): Promise<{
  root: Context
  diags: DiagRecord[]
}> {
  const root = new Context()
  const diags: DiagRecord[] = []
  // diag/log 不在 cordis Events 声明域（lib 侧诊断域）——诊断面订阅走窄面 cast（HostCtx.on 同形）
  const on = root.on as unknown as (
    event: string,
    listener: (...args: unknown[]) => unknown,
  ) => () => unknown
  on(DIAG_EVENT, (payload: unknown) => {
    const p = payload as DiagEventPayload
    diags.push({ event: p.event, level: p.level, message: p.message })
  })
  let pluginCtx: unknown
  await root.plugin({
    name: 'forge-capture',
    async apply(ctx: unknown) {
      pluginCtx = ctx
    },
  })
  await tick()
  apply(pluginCtx as Parameters<typeof apply>[0])
  await tick()
  return { root, diags }
}

describe('forge/spec-transitioned → spec-transition 诊断监听（真实 Context 装配锚）', () => {
  it('发射流转事件：诊断面收到 spec-transition info，slug/from/to 入 message（拆掉监听装配行本锚即红）', async () => {
    const { root, diags } = await mountForgeOnRealContext()
    const payload: SpecTransitionedPayload = {
      projectKey: 'proj-1',
      specSlug: 'demo-spec',
      from: 'approved',
      to: 'in_progress',
    }
    root.emit(FORGE_SPEC_TRANSITIONED, payload)
    await tick()
    const hits = diags.filter((d) => d.event === 'spec-transition')
    expect(hits, '监听装配行在场 = 诊断面恰收到一条').toHaveLength(1)
    expect(hits[0]!.level).toBe('info')
    expect(hits[0]!.message).toContain('demo-spec')
    expect(hits[0]!.message).toContain('approved')
    expect(hits[0]!.message).toContain('in_progress')
  })

  it('无关诊断事件不串扰：仅 forge 自身诊断在场，spec-transition 缺席前零命中', async () => {
    const { diags } = await mountForgeOnRealContext()
    expect(
      diags.filter((d) => d.event === 'spec-transition'),
      '未发射时零命中（非 Apply 期误发）',
    ).toHaveLength(0)
  })
})
