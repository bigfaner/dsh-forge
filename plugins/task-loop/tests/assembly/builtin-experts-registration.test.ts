// 随包内置专家档案声明广播（experts 事件化——task-loop 零 experts 服务依赖）：
// 启动声明（真实随包 experts/ 目录 + 本包包名）/ emit 面缺席 fail-soft 广播抛错
// fail-soft / expert-roots-request 补发监听 旧承重假设（装载序先于 expert-squad）退役 pin。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  FORGE_EXPERT_ROOT_DECLARED,
  FORGE_EXPERT_ROOTS_REQUEST,
  type ExpertRootDeclaredPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { declareBuiltinExpertsRoot } from '../../host/index.js'
import {
  FORGE_PACKAGE_NAME,
  type HostCtxFace,
  type HostEventPayload,
  type HostEventResult,
} from '../../host/faces.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'

const expertsDir = fileURLToPath(new URL('../../experts/', import.meta.url))

/** fake 事件总线：emit 只承载契约事件（诊断走 diag 参数）。 */
function makeBus(opts?: { brokenEmit?: boolean }): {
  ctx: HostCtxFace
  declarations: ExpertRootDeclaredPayload[]
  requestTriggers: Array<() => void>
  lines: Array<{ level?: string; line: string }>
} {
  const declarations: ExpertRootDeclaredPayload[] = []
  const requestTriggers: Array<() => void> = []
  const lines: Array<{ level?: string; line: string }> = []
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    emit: (event: string, payload: HostEventPayload) => {
      if (opts?.brokenEmit === true) throw new Error('boom')
      if (event === FORGE_EXPERT_ROOT_DECLARED)
        declarations.push(payload as ExpertRootDeclaredPayload)
      return undefined
    },
    on: (
      event: string,
      listener: (payload: HostEventPayload) => HostEventResult,
    ) => {
      if (event === FORGE_EXPERT_ROOTS_REQUEST)
        requestTriggers.push(() => listener({}))
      return () => {}
    },
  }
  return { ctx, declarations, requestTriggers, lines }
}

describe('declareBuiltinExpertsRoot（expert-root-declared 声明广播）', () => {
  it('启动声明：以真实随包 experts/ 目录 + 本包包名广播一次 + info 留痕', () => {
    const { ctx, declarations, lines } = makeBus()
    expect(() =>
      declareBuiltinExpertsRoot(ctx, (line, level) =>
        lines.push({ level, line }),
      ),
    ).not.toThrow()
    expect(declarations).toHaveLength(1)
    expect(declarations[0]!.pluginName).toBe(FORGE_PACKAGE_NAME)
    expect(declarations[0]!.dir).toBe(expertsDir)
    expect(existsSync(declarations[0]!.dir)).toBe(true)
    expect(
      lines.some((l) => l.level === 'info' && l.line.includes('声明广播完成')),
    ).toBe(true)
  })

  it('ctx.emit 缺席：fail-soft warn 零声明', () => {
    const lines: Array<{ level?: string; line: string }> = []
    expect(() =>
      declareBuiltinExpertsRoot({ ...necessarySeamsStub() }, (line, level) =>
        lines.push({ level, line }),
      ),
    ).not.toThrow()
    expect(
      lines.some((l) => l.level === 'warn' && l.line.includes('ctx.emit 缺席')),
    ).toBe(true)
  })

  it('广播抛错：fail-soft 不抛 + warn 留痕', () => {
    const { ctx, declarations, lines } = makeBus({ brokenEmit: true })
    expect(() =>
      declareBuiltinExpertsRoot(ctx, (line, level) =>
        lines.push({ level, line }),
      ),
    ).not.toThrow()
    expect(declarations).toHaveLength(0)
    expect(
      lines.some((l) => l.level === 'warn' && l.line.includes('声明广播失败')),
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

  it('旧承重假设退役 pin：host 源码零装载序承重假设、零补偿挂接调用、零 registerRoot 注册调用', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../../host/index.ts', import.meta.url)),
      'utf8',
    )
    expect(source).not.toContain('承重假设：expert-squad 装载序先于本插件')
    expect(source).not.toContain("on('internal/service'")
    expect(source).not.toContain('registerRoot(')
  })
})
