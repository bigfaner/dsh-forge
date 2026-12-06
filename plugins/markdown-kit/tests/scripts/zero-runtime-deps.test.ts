// 结构守卫（bug d00302ef 终局修——零运行时依赖防回归）：安装代闭包家族四代复发
// （ff55faad→e020f50e→d211bc24→d00302ef）定谳 = 部分内联 whack-a-mole，唯一终态 =
// 声明零运行时依赖 + host 半构建期全 bundling。本守卫钉住：
//   ① dependencies 零运行时依赖（mammoth/mermaid/pdfjs-dist 降 devDependencies 供开发期）；
//   ② bundledDependencies 内联面退役（零依赖后传递闭包为空）；
//   ③ bundle-host 外置表恰为 @deepseek-ai/*（官方单例外置，bug 5bc6d3c9）且三引擎全闭包内联进 dist
//      （引擎外置即回退到 whack-a-mole 形态）。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const PKG_DIR = join(import.meta.dirname, '..', '..')
const pkg = JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  bundledDependencies?: string[] | Record<string, string>
  bundleDependencies?: string[] | Record<string, string>
}
const ENGINES = ['mammoth', 'mermaid', 'pdfjs-dist']

describe('零运行时依赖守卫（bug d00302ef 终局修）', () => {
  it('dependencies 收敛零运行时依赖（安装代声明闭包 = 空——peer validation 零 flags 的结构前提）', () => {
    expect(
      Object.keys(pkg.dependencies ?? {}),
      'dependencies 出现运行时依赖（家族病理回归）',
    ).toEqual([])
  })

  it('三引擎（mammoth/mermaid/pdfjs-dist）降 devDependencies 精确 pin 供开发期（build/test 依赖面不丢）', () => {
    for (const engine of ENGINES) {
      expect(
        pkg.devDependencies?.[engine],
        `${engine} 缺席 devDependencies（开发期引擎解析断链）`,
      ).toBeTypeOf('string')
    }
  })

  it('bundledDependencies 内联面退役（零依赖后传递闭包为空——pack-bundled 打包链同步简化的结构前提）', () => {
    expect(
      pkg.bundledDependencies ?? pkg.bundleDependencies,
      'bundled 内联声明残留',
    ).toBeUndefined()
  })

  // bug 5bc6d3c9：@deepseek-ai/dsh-tools 官方单例外置——内联后 createRequire(import.meta.url)
  // ("../package.json") 位置敏感自引用搬到 bundle 位悬空；解析路径由宿主提供（与 plugins/spec 同形态）。
  it('bundle 配置外置表恰为 @deepseek-ai/*（官方单例外置；三引擎内联闭包不变——引擎出现在外置表即回退 registry 外置形态）', () => {
    const source = readFileSync(
      join(PKG_DIR, 'scripts', 'bundle.config.mjs'),
      'utf8',
    )
    const hostBlock = source.slice(
      source.indexOf('host: {'),
      source.indexOf('client: {'),
    )
    const external = /external:\s*(\[[^\]]*\])/.exec(hostBlock)?.[1]
    expect(external, 'host.external 缺席或非字面量数组').toBeDefined()
    expect(JSON.parse(external!.replace(/'/g, '"'))).toEqual(['@deepseek-ai/*'])
    for (const engine of ENGINES) {
      expect(
        external,
        `${engine} 出现在 host.external（引擎回退外置形态）`,
      ).not.toContain(engine)
    }
  })

  it('三引擎（mammoth/mermaid/pdfjs-dist）内联闭包：dist/host 产物无引擎裸名 import', () => {
    const distHost = join(PKG_DIR, 'dist', 'host')
    if (!existsSync(distHost)) return // dist 缺席时由 dist-bundle 探针承担（先 build）
    for (const file of readdirSync(distHost)) {
      if (!file.endsWith('.js') && !file.endsWith('.mjs')) continue
      const body = readFileSync(join(distHost, file), 'utf8')
      for (const engine of ENGINES) {
        expect(body, `${file} 裸名引用 ${engine}`).not.toMatch(
          new RegExp(
            `(?:from\\s*|import\\s*|require\\(\\s*)["']${engine}(?:/[^"']*)?["']`,
          ),
        )
      }
    }
  })
})
