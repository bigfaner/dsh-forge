// 无 expert-squad 单装行为验证（M2 experts 事件化——builtin-redistribution t-ac12 承接）：
// knowledge 只声明档案不消费 experts 服务（SC-2 零依赖红线）——
//   ① inject 名单零增（不含 'experts'）；
//   ② 单装（声明广播无接收方）：零 warn 零抛——emit 分发语义下无人接收即丢失，无收敛诊断径；
//   ③ emit 缝缺席：fail-soft warn 一次留痕；
//   ④ 整体装配无 expert-squad：插件照常装配（工具注册照常），行为面零变化。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FORGE_EXPERT_ROOT_DECLARED } from '@dsh-forge/lib-api/plugin-events'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import knowledgePlugin, {
  KNOWLEDGE_PACKAGE_NAME,
  declareBuiltinExpertsRoot,
} from '../host/index.js'
import { expertBusContext } from './support/faces.js'

// 自持存储自启的宿主环境锚摘除（hermetic——同 plugin.test.ts）
const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME
afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

const tempRoots: string[] = []
afterAll(() => {
  for (const root of tempRoots)
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    })
})

interface DiagEvent {
  event: string
  level: string
  message: string
  process?: string
}

describe('SC-2 零依赖红线：knowledge 只声明档案不消费 experts 服务', () => {
  it("inject 名单零增（不含 'experts'）——experts 缺席不构成装载前置", () => {
    expect(knowledgePlugin.inject).not.toContain('experts')
  })

  it('单装（广播无接收方）：声明照发零 warn 零抛——emit 分发语义下丢失不收敛', () => {
    const events: DiagEvent[] = []
    const declarations: Array<{ pluginName: string; dir: string }> = []
    const ctx = expertBusContext({
      emit: (event, payload) => {
        if (event === FORGE_EXPERT_ROOT_DECLARED)
          declarations.push(payload as { pluginName: string; dir: string })
      },
      on: () => () => {},
    })
    expect(() =>
      declareBuiltinExpertsRoot(ctx, (payload) => events.push(payload)),
    ).not.toThrow()
    // 声明照发（expert-squad 后装时经 expert-roots-request 补发收敛——集成测试承担）
    expect(declarations).toHaveLength(1)
    expect(declarations[0]!.pluginName).toBe(KNOWLEDGE_PACKAGE_NAME)
    // 单装常态零 experts 诊断（无「服务缺席」语义可缺席）
    expect(events.filter((e) => e.level === 'warn')).toHaveLength(0)
  })

  it('emit 缝缺席（undefined）：fail-soft warn 一次留痕零抛', () => {
    const events: DiagEvent[] = []
    expect(() =>
      declareBuiltinExpertsRoot(expertBusContext({}), (payload) =>
        events.push(payload),
      ),
    ).not.toThrow()
    expect(events).toHaveLength(1)
    expect(events[0]!.event).toBe('knowledge-experts-register')
    expect(events[0]!.level).toBe('warn')
    expect(events[0]!.message).toContain('ctx.emit 缺席')
    expect(events[0]!.process).toBe('main')
  })
})

describe('整体装配无 expert-squad（单装常态）——行为面零变化', () => {
  it('插件照常装配：零 experts 诊断 + 工具注册照常 + 卸载收口正常', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-noexp-'))
    tempRoots.push(tempRoot)
    const diag: DiagEventPayload[] = []
    const registeredTools: ToolDefinition[] = []
    const ctx = expertBusContext(
      {
        emit: (_event, payload) => {
          diag.push(payload as DiagEventPayload)
        },
        on: () => () => {},
      },
      {
        tools: {
          register: (d) => (registeredTools.push(d), () => {}),
        },
        reflect: {
          provide: () => () => {},
        },
      },
    )
    const dispose = knowledgePlugin(ctx, {
      dbFile: join(tempRoot, 'knowledge.db'),
    })
    // 声明广播制下无「experts 缺席」warn 径（声明事件无人接收即丢失）——恰一条 info 里程碑
    const expertWarns = diag.filter(
      (p) =>
        p['event'] === 'knowledge-experts-register' && p['level'] === 'warn',
    )
    expect(expertWarns).toHaveLength(0)
    expect(
      diag.filter(
        (p) =>
          p['event'] === 'knowledge-experts-register' && p['level'] === 'info',
      ),
    ).toHaveLength(1)
    // 本体照常：工具注册非空（/api 路由族 pin 随 Typert 接线退役——运输面 pin 归
    // typert-remotes.test.ts 装配断言）
    expect(registeredTools.length).toBeGreaterThan(0)
    dispose()
  })
})
