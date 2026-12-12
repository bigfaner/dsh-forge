import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  clientBundleHarness,
  type StubElement,
} from '../../../tests/support/client-bundle-harness.js'
import { QUOTE_REFERENCE_STYLE_MARKER } from '../src/client/styles.js'

/**
 * 浏览器半装载契约守卫（dsh-client-modules，官方 clientBundle 生成形状——
 * input-history 判例同构）：宿主把 exports["./client"] 产物按 classic <script> 装载，
 * 产物必须自注册——`window.__ModuleLoader__.load({ id, factory: (require) => {
 * var module = …; …cjs 体…; return module.exports; } })`。
 *
 * proposal 硬门 ⑨：client 半 esbuild 单文件预打包，守卫测试断言产物**非相对 import
 * 说明符全部落在 PLATFORM_MODULES 声明种子表内**——react 种子位（selection-menu
 * primitives Menu 组件化消费：组件 hooks 须与壳层渲染树共用同一 react dispatcher
 * 单例）；种子表之外的任何新非相对 require 漂移即测试失败，阻止「表外依赖真机
 * require 缺席」形态上机。
 */
const PLUGIN_ID = '@dsh-forge/quote-reference'
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/dsh-client-ui-primitives',
]
const harness = clientBundleHarness({
  bundlePath: resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../dist/client.js',
  ),
  pluginId: PLUGIN_ID,
  platformModules: PLATFORM_MODULES,
})

describe('client bundle 装载契约（官方 clientBundle 配方）', () => {
  it('classic script 求值注册唯一工厂（id=@dsh-forge/quote-reference）', () => {
    const registrations = harness.evalBundleAsClassicScript()
    expect(registrations.length, '装载后无 __ModuleLoader__.load 注册').toBe(1)
    expect(registrations[0]!.id).toBe(PLUGIN_ID)
    expect(registrations[0]!.factory).toBeTypeOf('function')
  })

  it('工厂可物化——种子 require 全落 PLATFORM_MODULES，exports 顶层为 cordis 插件面（apply）', () => {
    const [registration] = harness.evalBundleAsClassicScript()
    const requested: string[] = []
    const exports = registration!.factory(harness.seedRequire(requested))
    expect(
      typeof exports.apply,
      'loader 正门：顶层 apply（嵌套导出不被识别）',
    ).toBe('function')
    expect(
      [...new Set(requested)].filter(
        (spec) => !PLATFORM_MODULES.includes(spec),
      ),
      '物化期平台 require 全部落在声明种子表内（react 家族 + primitives）',
    ).toEqual([])
  })

  it('default 导出即插件本体：静态 inject 声明 sessions + apply（cordis unwrapExports 读 default）', () => {
    const exports = harness.materialize()
    const plugin = exports.default
    expect(plugin?.inject, 'client face 缺静态 inject 声明').toEqual([
      'sessions',
    ])
    expect(typeof plugin?.apply).toBe('function')
  })

  it('守卫硬门：产物非相对 import 说明符全落 PLATFORM_MODULES 种子表（表外依赖全内联）', () => {
    expect(
      harness
        .nonRelativeSpecifiers()
        .filter((spec) => !PLATFORM_MODULES.includes(spec)),
    ).toEqual([])
  })
})

describe('样式生命周期（dev-guide §5：factory 同步段注入——claimStyles 清点窗口）', () => {
  it('物化注入：求值产物（factory 同步段）即在 head 落未打标 <style>——可被官方 claim', () => {
    const { doc, head } = harness.stubDocument()
    harness.materialize(doc)
    expect(head.length, 'factory 同步段样式未注入').toBe(1)
    expect(head[0]!.tagName).toBe('style')
    expect(head[0]!.attrs.has(QUOTE_REFERENCE_STYLE_MARKER)).toBe(true)
    expect(head[0]!.attrs.has('data-plugin')).toBe(false)
  })

  it('无 document 环境（Node 求值）静默跳过，不炸装载', () => {
    expect(() => harness.materialize(undefined)).not.toThrow()
  })

  it('幂等：同标记元素在场 = 不重插', () => {
    const { doc, head } = harness.stubDocument()
    const existing: StubElement = doc.createElement('style')
    existing.setAttribute(QUOTE_REFERENCE_STYLE_MARKER, '')
    doc.head.appendChild(existing)
    harness.evalBundleAsClassicScript(doc)
    harness.materialize(doc)
    expect(head.length).toBe(1)
  })
})
