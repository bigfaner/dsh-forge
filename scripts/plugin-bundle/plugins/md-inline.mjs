// md 内联插件位（md-inline）——插件提示词正本 *.md 的构建期内联机械（spec
// 「prompt-consolidation」：正文以 prompts/*.md 为正本，构建期读入生成字符串常量，
// 插件运行期不读取 prompts/）。本模块只承载机械，零提示词正文。
//
// 三出口：
//   - loadMarkdownModule(path, promptsDirs)：核心读取——读盘 → 去 BOM → CRLF/CR 统一
//     为 LF。esbuild / vite 两形态共用此唯一归一点，测试 import 与真实构建同构。
//   - mdInline({ promptsDirs })：esbuild 插件——正式构建（plugin-bundle.mjs 内置位）。
//   - mdInlineVite({ promptsDirs })：vite 插件——vitest 测试进程（vitest 5 / vite 8
//     oxc 转换管道不消费 esbuild 插件，故测试侧经 transform 钩子挂同一核心读取）。
//
// 边界：只允许命中 promptsDirs 内的 .md；越出 prompts/ 的 .md import 不解析
// （fail-loud），防止读取器被滥用到别的 markdown。
// Run-once only（构建期消费）；无 watch、无子进程。
import { readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'

/** abs 是否位于 dir 内（含 dir 本身）。 */
function isInside(abs, dir) {
  const root = resolve(dir)
  return abs === root || abs.startsWith(root + sep)
}

/** 越界报错文本（esbuild onResolve errors / vite throw 共用一份措辞）。 */
function outsideError(abs) {
  return `md-inline: .md import 越出 prompts/ 目录（读取器只服务提示词正本，不解析其它 markdown）：${abs}`
}

/**
 * 核心读取：返回 LF 归一后的 md 文本。
 * @param {string} filePath md 绝对（或相对 cwd）路径
 * @param {readonly string[]} promptsDirs 允许的 prompts 目录白名单
 * @returns {string}
 */
export function loadMarkdownModule(filePath, promptsDirs) {
  const abs = resolve(filePath)
  if (!promptsDirs.some((dir) => isInside(abs, dir))) {
    throw new Error(outsideError(abs))
  }
  return normalizeMarkdown(readFileSync(abs, 'utf8'))
}

/** 去 BOM + CRLF/CR 统一为 LF（唯一归一点）。 */
function normalizeMarkdown(raw) {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/** 装配参数校验（两工厂共用）。 */
function assertPromptsDirs(promptsDirs) {
  if (
    !Array.isArray(promptsDirs) ||
    promptsDirs.length === 0 ||
    !promptsDirs.every((d) => typeof d === 'string' && d.length > 0)
  ) {
    throw new Error(
      'md-inline: 必须传入非空 string 数组 promptsDirs（允许内联的 prompts 目录白名单）',
    )
  }
}

/** md → `export default <字符串常量>` 模块体（两工厂共用）。 */
function markdownModuleBody(filePath, promptsDirs) {
  return `export default ${JSON.stringify(loadMarkdownModule(filePath, promptsDirs))}`
}

/**
 * esbuild 插件工厂：*.md 相对 import 解析限 promptsDirs 内，命中即标记
 * namespace `md-inline` 并以内联字符串常量模块交付。
 */
export function mdInline({ promptsDirs }) {
  assertPromptsDirs(promptsDirs)
  return {
    name: 'md-inline',
    setup(build) {
      build.onResolve({ filter: /\.md$/ }, (args) => {
        const abs = resolve(args.resolveDir ?? '.', args.path)
        if (!promptsDirs.some((dir) => isInside(abs, dir))) {
          return { errors: [{ text: outsideError(abs) }] }
        }
        return { path: abs, namespace: 'md-inline' }
      })
      build.onLoad({ filter: /\.md$/, namespace: 'md-inline' }, (args) => ({
        contents: markdownModuleBody(args.path, promptsDirs),
        loader: 'js',
      }))
    },
  }
}

/** vite 插件工厂：测试进程内 .md import 经同一核心读取交付同构常量。 */
export function mdInlineVite({ promptsDirs }) {
  assertPromptsDirs(promptsDirs)
  return {
    name: 'md-inline',
    enforce: 'pre',
    transform(_code, id) {
      const file = id.split('?')[0]
      if (!file.endsWith('.md')) return undefined
      // 越界直接抛错（fail-loud，与 esbuild 形态同措辞同边界）。
      return markdownModuleBody(file, promptsDirs)
    },
  }
}
