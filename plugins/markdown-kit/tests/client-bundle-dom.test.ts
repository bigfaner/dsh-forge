import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'

/**
 * 浏览器半装载契约守卫（官方 clientBundle 生成形状——input-history 判例镜像，
 * 提案 md-mermaid-client-bundle）：宿主把 exports["./client"] 产物按 classic
 * <script> 装载，产物必须自注册——`window.__ModuleLoader__.load({ id, factory:
 * (require) => { var module = …; …cjs 体…; return module.exports; } })`；react 族
 * 经 factory 的 require（壳层冻结种子表 PLATFORM_MODULES）解析，mermaid 等其余依赖
 * 全部内联（不在壳层种子表——classic script 语境无解析径）。
 *
 * 反例判例：esbuild format:"esm" 产物带顶层 export/import.meta——classic script
 * 语法错误走 window.onerror 不触发 script error 事件，装载面只见「load 完成、
 * 工厂未注册」；内联 react 会造出第二副本——shell 渲染树组件 hooks 读到另一副本
 * 的 dispatcher（Invalid hook call）。
 */
const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = resolve(pkgDir, 'dist/client.js')
const PLUGIN_ID = '@dsh-forge/markdown-kit'

interface ClientExports {
  apply: (ctx: never) => void
}

interface Registration {
  id?: string
  factory?: (
    req: (spec: string) => typeof React | typeof jsxRuntime,
  ) => ClientExports
}

/** 按 classic <script> 语义求值产物（间接 eval = 全局作用域，非模块），捕获注册。 */
function evalBundleAsClassicScript(): Registration[] {
  const registrations: Registration[] = []
  const globals = globalThis as typeof globalThis & {
    window?: typeof globalThis
    __ModuleLoader__?: { load: (r: Registration) => void }
  }
  const previousLoader = globals.__ModuleLoader__
  // Node 求值环境无 window——classic <script> 语义里 window 即全局对象，别名补齐
  const previousWindow = globals.window
  globals.window = globals
  globals.__ModuleLoader__ = {
    load: (r) => registrations.push(r),
  }
  try {
    // eslint-disable-next-line no-eval -- 求值产物本身即测试目的（classic <script> 语义模拟）
    ;(0, eval)(readFileSync(bundlePath, 'utf8'))
  } finally {
    globals.__ModuleLoader__ = previousLoader
    globals.window = previousWindow
  }
  return registrations
}

describe('client bundle 装载契约（官方 clientBundle 配方断言）', () => {
  it('classic script 求值注册唯一工厂（id=@dsh-forge/markdown-kit）', () => {
    const registrations = evalBundleAsClassicScript()
    expect(registrations.length, '装载后无 __ModuleLoader__.load 注册').toBe(1)
    expect(registrations[0]!.id).toBe(PLUGIN_ID)
    expect(registrations[0]!.factory).toBeTypeOf('function')
  })

  it('工厂可物化——react 族经种子 require 解析，exports 顶层 apply（装载器正门）', () => {
    const [registration] = evalBundleAsClassicScript()
    const requested: string[] = []
    const seedRequire = (spec: string): typeof React | typeof jsxRuntime => {
      requested.push(spec)
      if (spec === 'react') return React
      if (spec === 'react/jsx-runtime') return jsxRuntime
      throw new Error(`种子表之外的 require: ${spec}`)
    }
    const exports = registration!.factory!(seedRequire)
    // 外置守卫：factory 物化期任何 require 都必须落在种子表内（seedRequire 对表外
    // 规格抛错）——react 实现被内联成第二副本会使 shell 渲染树组件 hooks 读到
    // 另一副本的 dispatcher（Invalid hook call）。物化期恰好只请求 react 族种子。
    expect([...new Set(requested)].sort()).toEqual([
      'react',
      'react/jsx-runtime',
    ])
    expect(
      exports.apply,
      'exports 顶层缺 apply（装载器不识别嵌套面）',
    ).toBeTypeOf('function')
  })

  it('产物不含顶层 ESM 语句与 import.meta（classic script 语法兼容）', () => {
    const code = readFileSync(bundlePath, 'utf8')
    expect(
      /^import[\s("']/m.test(code) || /^export\b/m.test(code),
      '顶层 import/export 语句在 classic script 是语法错误',
    ).toBe(false)
    expect(
      code.includes('import.meta'),
      'import.meta 在 classic script/CJS 不可用',
    ).toBe(false)
  })

  it('react 实现不内联（无 react 副本标记）', () => {
    const code = readFileSync(bundlePath, 'utf8')
    expect(
      code.includes('"react.element"'),
      "内联了 react 实现副本（Symbol.for('react.element') 标记在场）",
    ).toBe(false)
  })

  it('classic script 形状：头为 __ModuleLoader__.load 注册头、尾为 return module.exports 装载尾', () => {
    const code = readFileSync(bundlePath, 'utf8')
    expect(
      code.startsWith('window.__ModuleLoader__.load({'),
      '产物头非自注册注册头',
    ).toBe(true)
    expect(
      code.trimEnd().endsWith('return module.exports; } });'),
      '产物尾非 return module.exports; } }); 装载尾',
    ).toBe(true)
  })

  it('产物携带安装世代标记（PLUGIN_ID@版本——真机双校验 face2 锚）', () => {
    const code = readFileSync(bundlePath, 'utf8')
    expect(
      code.includes(`@dsh-forge-generation:${PLUGIN_ID}@`),
      '产物缺世代标记注释',
    ).toBe(true)
  })
})

describe('版本单源 pin（F3/N6——MD_MERMAID_WEB_VERSION 双真相源漂移守卫）', () => {
  const pkg = JSON.parse(
    readFileSync(resolve(pkgDir, 'package.json'), 'utf8'),
  ) as { version: string }

  it('世代标记版本 = package.json version（bundle 期注入，无第二版本真相源）', () => {
    const code = readFileSync(bundlePath, 'utf8')
    expect(code).toContain(`@dsh-forge-generation:${PLUGIN_ID}@${pkg.version}`)
  })

  it('ui 运行期面版本常量已回填为 package.json version（构建期 sync-version 单源回填）', () => {
    const uiIndexDist = readFileSync(
      resolve(pkgDir, 'dist/ui/index.js'),
      'utf8',
    )
    expect(uiIndexDist).toContain(
      `MD_MERMAID_WEB_VERSION = ${JSON.stringify(pkg.version)}`,
    )
    expect(uiIndexDist, '占位字面量残留（回填未执行）').not.toContain(
      '__MD_MERMAID_WEB_VERSION__',
    )
  })

  it('ui 源面零硬编码版本（占位字面量在场——手改即漂移，回填唯径）', () => {
    const src = readFileSync(resolve(pkgDir, 'ui/index.ts'), 'utf8')
    expect(src).toContain(`'__MD_MERMAID_WEB_VERSION__'`)
  })
})
