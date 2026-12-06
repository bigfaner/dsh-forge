// 装饰器降级 esbuild 插件位（dsh-decorators）——从 plugins/{project,spec,task-loop}
// bundle-host.mjs 内联实现收敛（三份逐字相同，见收敛差异表）。
//
// esbuild 不支持标准装饰器，onLoad 预降级（generator ./tsdown decoratorPlugin 同径：
// ts.transpileModule，仅命中含装饰器语法的 TS 模块）。
//
// 【typescript 取材铁律】ts 参数必须由调用方传入「从被构建插件 package.json 位
// createRequire 解析到的 typescript」模块对象（现为 6.0.3，来自 typert-generator
// 依赖链；根 typescript 7.0.2 无全量 API 形状，降级即坏）——本插件位内部绝不自行解析。
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const DECORATOR_TS_FILTER = /^[^?]*\.[cm]?tsx?$/
const DECORATOR_SYNTAX = /^\s*@[A-Za-z_$][\w$]*/m

export function decoratorDownlevel({ ts }) {
  if (!ts || typeof ts.transpileModule !== 'function') {
    throw new Error(
      'decorator-downlevel: 必须传入从被构建插件 package.json 位解析的 typescript 模块（根 7.0.2 无全量 API 形状，禁自行从根解析）',
    )
  }
  return {
    name: 'dsh-decorators',
    setup(build) {
      build.onLoad({ filter: DECORATOR_TS_FILTER }, (args) => {
        const code = readFileSync(args.path, 'utf8')
        if (!DECORATOR_SYNTAX.test(code)) return undefined
        const result = ts.transpileModule(code, {
          fileName: args.path,
          compilerOptions: {
            target: ts.ScriptTarget.ES2023,
            module: ts.ModuleKind.ESNext,
            ...(args.path.endsWith('x') ? { jsx: ts.JsxEmit.ReactJSX } : {}),
            sourceMap: false,
          },
        })
        return {
          contents: result.outputText,
          loader: 'js',
          resolveDir: dirname(args.path),
        }
      })
    },
  }
}
