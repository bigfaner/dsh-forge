// 随包内置专家档案声明广播（M2 experts 事件化——声明方零 experts 服务依赖）：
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
  FORGE_BUNDLE_PACKAGE_NAME,
} from '../host/index.js'

const expertsDir = fileURLToPath(new URL('../experts/', import.meta.url))

interface Declaration {
  pluginName: string
  dir: string
}

interface DiagCall {
  event: string
  level: string
  message: string
}

/** fake 事件总线：emit 同步派发收集声明载荷与诊断；on 收集 roots-request 触发器。 */
function makeBus(opts?: { brokenEmit?: boolean }): {
  ctx: Parameters<typeof declareBuiltinExpertsRoot>[0]
  declarations: Declaration[]
  requestTriggers: Array<() => void>
  diag: DiagCall[]
} {
  const declarations: Declaration[] = []
  const requestTriggers: Array<() => void> = []
  const diag: DiagCall[] = []
  const ctx = {
    emit: (event: string, payload: unknown) => {
      if (opts?.brokenEmit === true) throw new Error('boom')
      if (event === FORGE_EXPERT_ROOT_DECLARED)
        declarations.push(payload as Declaration)
      else if (event === 'diag/log') diag.push(payload as DiagCall)
    },
    on: (event: string, listener: (payload: unknown) => unknown) => {
      if (event === FORGE_EXPERT_ROOTS_REQUEST)
        requestTriggers.push(() => listener({}))
      return () => {}
    },
  }
  return { ctx, declarations, requestTriggers, diag }
}

describe('declareBuiltinExpertsRoot（expert-root-declared 声明广播）', () => {
  it('启动声明：以真实随包 experts/ 目录 + 本包包名广播一次 + info 留痕', () => {
    const { ctx, declarations, diag } = makeBus()
    expect(() => declareBuiltinExpertsRoot(ctx)).not.toThrow()
    expect(declarations).toHaveLength(1)
    expect(declarations[0]!.pluginName).toBe(FORGE_BUNDLE_PACKAGE_NAME)
    expect(declarations[0]!.dir).toBe(expertsDir)
    expect(existsSync(declarations[0]!.dir)).toBe(true)
    expect(
      diag.some(
        (d) => d.level === 'info' && d.message.includes('声明广播完成'),
      ),
    ).toBe(true)
  })

  it('ctx.emit 缺席：fail-soft 不抛、零声明', () => {
    const broken = makeBus()
    expect(() =>
      declareBuiltinExpertsRoot({
        ...broken.ctx,
        emit: undefined as unknown as Parameters<
          typeof declareBuiltinExpertsRoot
        >[0]['emit'],
      }),
    ).not.toThrow()
    expect(broken.declarations).toHaveLength(0)
  })

  it('广播抛错：fail-soft 不抛 + 零声明（诊断通道与广播同源，坏通道下静默）', () => {
    const { ctx, declarations, diag } = makeBus({ brokenEmit: true })
    expect(() => declareBuiltinExpertsRoot(ctx)).not.toThrow()
    expect(declarations).toHaveLength(0)
    expect(diag).toHaveLength(0)
  })

  it('expert-roots-request 补发：请求广播触发幂等再声明一次', () => {
    const { ctx, declarations, requestTriggers } = makeBus()
    declareBuiltinExpertsRoot(ctx)
    expect(declarations).toHaveLength(1)
    expect(requestTriggers).toHaveLength(1) // 补发监听已挂接
    requestTriggers[0]!()
    expect(declarations).toHaveLength(2)
    expect(declarations[1]).toEqual(declarations[0]) // 同载荷幂等补发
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
