import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  clientBundleHarness,
  type ClientPluginFace,
  type StubElement,
} from '../../../tests/support/client-bundle-harness.js'
import {
  OFFICIAL_INPUT_STYLE_MARKER,
  SUPER_COMPOSER_STYLE_MARKER,
} from '../ui/styles.js'

/**
 * 浏览器半装载契约守卫（dsh-client-modules，官方 clientBundle 生成形状——
 * input-history 判例同构）：宿主把 exports["./client"] 产物按 classic <script> 装载，
 * 产物必须自注册——`window.__ModuleLoader__.load({ id, factory: (require) => {
 * var module = …; …cjs 体…; return module.exports; } })`。
 *
 * proposal 硬门 ⑨：client 半 esbuild 单文件预打包，守卫测试断言产物**非相对 import
 * 说明符全部落在 PLATFORM_MODULES 声明种子表内**——react 家族 + primitives 种子位
 * （mini-composer 一体卡替身组件化消费预留：组件 hooks 须与壳层渲染树共用同一
 * react dispatcher 单例）；种子表之外的任何新非相对 require 漂移即测试失败，阻止
 * 「表外依赖真机 require 缺席」形态上机。
 */
const PLUGIN_ID = '@dsh-forge/super-composer'
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/dsh-client-ui-primitives',
]
const bundlePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../dist/client.js',
)
const harness = clientBundleHarness({
  bundlePath,
  pluginId: PLUGIN_ID,
  platformModules: PLATFORM_MODULES,
})

describe('client bundle 装载契约（官方 clientBundle 配方）', () => {
  it('classic script 求值注册唯一工厂（id=@dsh-forge/super-composer）', () => {
    const registrations = harness.evalBundleAsClassicScript()
    expect(registrations.length, '装载后无 __ModuleLoader__.load 注册').toBe(1)
    expect(registrations[0]!.id).toBe(PLUGIN_ID)
    expect(registrations[0]!.factory).toBeTypeOf('function')
  })

  it('工厂可物化——种子 require 全落 PLATFORM_MODULES，exports 顶层为 cordis 插件面（apply + default + inject）', () => {
    const [registration] = harness.evalBundleAsClassicScript()
    const requested: string[] = []
    const exports = registration!.factory(harness.seedRequire(requested))
    expect(
      typeof exports.apply,
      'loader 正门：顶层 apply（嵌套导出不被识别）',
    ).toBe('function')
    expect(
      exports.default?.apply,
      'default 导出还原插件本体（esbuild CJS namespace 丢具名对象上的 inject——default 经 unwrapExports 还原）',
    ).toBeTypeOf('function')
    expect(
      exports.default?.inject,
      '必需服务静态 inject 声明（sessions 缺席 = cordis 挂起等待 provide）',
    ).toEqual(['sessions'])
    expect(
      (exports as { superComposerClient?: ClientPluginFace })
        .superComposerClient?.inject,
    ).toEqual(['sessions'])
    expect(
      [...new Set(requested)].filter(
        (spec) => !PLATFORM_MODULES.includes(spec),
      ),
      '物化期平台 require 全部落在声明种子表内（react 家族 + primitives）',
    ).toEqual([])
  })

  it('守卫硬门：产物非相对 import 说明符全落 PLATFORM_MODULES 种子表（表外依赖全内联）', () => {
    expect(
      harness
        .nonRelativeSpecifiers()
        .filter((spec) => !PLATFORM_MODULES.includes(spec)),
    ).toEqual([])
  })
})

describe('发送钮对齐 artifact 保鲜 pin（bug d5bae340 / fix-12 官方同源切换）', () => {
  // fix-12 起发送钮/输入形态 = 官方 InputBar 复制件（自绘 dscf-send 钮已退役）——
  // pin 改锚官方同源签名：作用域化官方 CSS 在场 + 官方主钮背景令牌 + 官方箭头 path。
  it('dist/client.js 产物含官方 InputBar 复制件（作用域 CSS + .primary 令牌 + 官方箭头 path）', () => {
    const bundle = readFileSync(bundlePath, 'utf8')
    expect(
      bundle,
      '复制件 CSS 已随 bundle 作用域化收集（[data-dscf-official-input] 前缀）',
    ).toContain('[data-dscf-official-input] .primary')
    expect(
      bundle,
      '作用域化不漏注释——.primary 基规则选择器洁净（注释漏入 = 浏览器整条丢弃 = 黑方块，1.23 判例）',
    ).toMatch(/\[data-dscf-official-input\] \.primary\{/)
    expect(
      bundle,
      '发送钮背景 = 官方 .primary 令牌（--dsw-alias-state-business-primary 主题圆钮）',
    ).toContain('var(--dsw-alias-state-business-primary)')
    expect(
      bundle,
      '发送图标 = 官方 16×16 箭头 svg path（非文本「↑」）',
    ).toContain('M8.3125 0.980183')
    expect(
      bundle,
      'Lexical 家族必须内联（官方种子表无 lexical——外置即真机 require 缺席）',
    ).not.toContain('require("lexical")')
    expect(bundle, '旧形态（自绘 dscf-send 钮）不得回流').not.toContain(
      '"dscf-send"',
    )
  })
})

describe('样式生命周期（dev-guide §5：factory 同步段注入——claimStyles 清点窗口）', () => {
  it('物化注入：求值产物（factory 同步段）即在 head 落未打标 <style>（本体 + 复制件官方 CSS）', () => {
    const { doc, head } = harness.stubDocument()
    harness.materialize(doc)
    expect(head.length, 'factory 同步段样式未注入').toBe(2)
    expect(head[0]!.tagName).toBe('style')
    expect(head[0]!.attrs.has(SUPER_COMPOSER_STYLE_MARKER)).toBe(true)
    expect(head.every((el) => el.attrs.has('data-plugin') === false)).toBe(true)
  })

  it('无 document 环境（Node 求值）静默跳过，不炸装载', () => {
    expect(() => harness.materialize(undefined)).not.toThrow()
  })

  it('幂等：同标记元素在场 = 不重插', () => {
    const { doc, head } = harness.stubDocument()
    const body: StubElement = doc.createElement('style')
    body.setAttribute(SUPER_COMPOSER_STYLE_MARKER, '')
    const officialInput: StubElement = doc.createElement('style')
    officialInput.setAttribute(OFFICIAL_INPUT_STYLE_MARKER, '')
    doc.head.appendChild(body)
    doc.head.appendChild(officialInput)
    harness.evalBundleAsClassicScript(doc)
    harness.materialize(doc)
    expect(head.length).toBe(2)
  })
})
