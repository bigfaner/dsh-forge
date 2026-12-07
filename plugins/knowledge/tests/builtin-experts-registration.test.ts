// 随包内置专家档案声明广播（M2 experts 事件化——knowledge 只声明档案零 experts 依赖）：
// 启动声明（真实随包 experts/ 目录 + 本包包名）/ emit 面缺席 fail-soft / 广播抛错
// fail-soft / expert-roots-request 补发监听 / 迟到补偿退役 pin。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  FORGE_EXPERT_ROOT_DECLARED,
  FORGE_EXPERT_ROOTS_REQUEST,
} from '@dsh-forge/lib-api/plugin-events'
import {
  declareBuiltinExpertsRoot,
  KNOWLEDGE_PACKAGE_NAME,
} from '../host/index.js'

const expertsDir = fileURLToPath(new URL('../experts/', import.meta.url))

interface Declaration {
  pluginName: string
  dir: string
}

interface DiagEvent {
  event: string
  level: string
  message: string
  process?: string
}

/** fake 事件总线：emit 只承载契约事件（诊断走 diagEmit 参数——生产两通道同总线）。 */
function makeBus(opts?: { brokenEmit?: boolean }): {
  ctx: Parameters<typeof declareBuiltinExpertsRoot>[0]
  declarations: Declaration[]
  requestTriggers: Array<() => void>
  events: DiagEvent[]
} {
  const declarations: Declaration[] = []
  const requestTriggers: Array<() => void> = []
  const events: DiagEvent[] = []
  const ctx = {
    emit: (event: string, payload: unknown) => {
      if (opts?.brokenEmit === true) throw new Error('boom')
      if (event === FORGE_EXPERT_ROOT_DECLARED)
        declarations.push(payload as Declaration)
    },
    on: (event: string, listener: (payload: unknown) => unknown) => {
      if (event === FORGE_EXPERT_ROOTS_REQUEST)
        requestTriggers.push(() => listener({}))
      return () => {}
    },
  }
  return {
    // KnowledgeContextFace 全字段夹具缺 tools/systemPrompt——声明面零消费，测试侧窄面收窄
    ctx: ctx as unknown as Parameters<typeof declareBuiltinExpertsRoot>[0],
    declarations,
    requestTriggers,
    events,
  }
}

/** 诊断收集器（diagEmit 参数——生产装配 = ctx.emit 包装，同总线不同通道）。 */
const collectDiag =
  (events: DiagEvent[]) =>
  (payload: unknown): void => {
    events.push(payload as DiagEvent)
  }

describe('declareBuiltinExpertsRoot（expert-root-declared 声明广播）', () => {
  it('启动声明：以真实随包 experts/ 目录 + 本包包名广播一次 + info 留痕', () => {
    const { ctx, declarations, events } = makeBus()
    expect(() =>
      declareBuiltinExpertsRoot(ctx, collectDiag(events)),
    ).not.toThrow()
    expect(declarations).toHaveLength(1)
    expect(declarations[0]!.pluginName).toBe(KNOWLEDGE_PACKAGE_NAME)
    expect(declarations[0]!.dir).toBe(expertsDir)
    expect(existsSync(declarations[0]!.dir)).toBe(true)
    expect(
      events.some(
        (e) => e.level === 'info' && e.message.includes('声明广播完成'),
      ),
    ).toBe(true)
  })

  it('ctx.emit 缺席：fail-soft warn 零声明', () => {
    const events: DiagEvent[] = []
    expect(() =>
      declareBuiltinExpertsRoot({} as never, (payload) =>
        events.push(payload as DiagEvent),
      ),
    ).not.toThrow()
    expect(
      events.some(
        (e) => e.level === 'warn' && e.message.includes('ctx.emit 缺席'),
      ),
    ).toBe(true)
  })

  it('广播抛错：fail-soft 不抛 + warn 留痕', () => {
    const { ctx, declarations, events } = makeBus({ brokenEmit: true })
    expect(() =>
      declareBuiltinExpertsRoot(ctx, collectDiag(events)),
    ).not.toThrow()
    expect(declarations).toHaveLength(0)
    expect(
      events.some(
        (e) => e.level === 'warn' && e.message.includes('声明广播失败'),
      ),
    ).toBe(true)
  })

  it('expert-roots-request 补发：请求广播触发幂等再声明一次', () => {
    const { ctx, declarations, requestTriggers } = makeBus()
    declareBuiltinExpertsRoot(ctx, () => {})
    expect(declarations).toHaveLength(1)
    expect(requestTriggers).toHaveLength(1)
    requestTriggers[0]!()
    expect(declarations).toHaveLength(2)
    expect(declarations[1]).toEqual(declarations[0])
  })

  it('迟到补偿退役 pin：host 源码零补偿挂接调用、零 registerRoot 注册调用', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../host/index.ts', import.meta.url)),
      'utf8',
    )
    expect(source).not.toContain("on('internal/service'")
    expect(source).not.toContain('registerRoot(')
  })
})
