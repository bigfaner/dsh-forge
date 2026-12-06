// @dsh-forge/super-composer bundle 配置 —— 原 scripts/bundle-client.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// 纯 client 包（无 host 半、无离手审计）。平台基线外置表逐位对齐官方 dsh-client-web
// getStaticModules 冻结种子表（react 家族 + react-dom/client + primitives）；Lexical
// 家族不外置（1.23 判例：官方种子表无 lexical——复制件 editor 全链自洽用同一内联副本）。
// tsc 产物目录不搬 .module.css——bundle 前镜像复制（css-module 插件按相对路径解析）。
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/dsh-client-ui-primitives',
]

/**
 * official-input .module.css 转译（fix-12 复制件样式装配）：CJS bundle 无 vite 的
 * css-modules 通道——把每个 .module.css 转成「类名恒等映射对象 + 原文推入
 * globalThis.__DSCF_OFFICIAL_CSS__ 收集器」（styles.ts installOfficialInputStyles
 * factory 同步段落 <style>）。原文选择器在转译期作用域化 [data-dscf-official-input]
 * ——官方 .card/.root 等通用类名不碰撞宿主样式；@keyframes/@font-face 原样保留，
 * @media/@supports 内层递归作用域化。
 */
function scopeOfficialCss(cssInput) {
  // 注释先剥（1.23 判例：depth-0 注释文本漏进选择器 → 浏览器整条丢弃规则 →
  // .primary 基规则失效 = 替身发送钮黑方块）；字符串体内无注释语法面，全局剥离安全。
  const css = cssInput.replace(/\/\*[\s\S]*?\*\//g, '')
  const out = []
  let depth = 0
  let buffer = ''
  let atRule = null
  const flushSelectorBlock = (selector, body) => {
    const scoped = selector
      .split(',')
      .map((part) => {
        const sel = part.trim()
        if (sel === '' || /^(@|:root\b|html\b|body\b)/.test(sel)) return sel
        return `[data-dscf-official-input] ${sel}`
      })
      .filter((sel) => sel !== '')
      .join(',')
    if (scoped !== '') out.push(`${scoped}{${body}}`)
  }
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (depth === 0) {
      if (ch === '{') {
        const selector = buffer.trim()
        buffer = ''
        if (selector.startsWith('@')) {
          const name = selector.slice(
            1,
            selector.search(/[\s({]/) === -1
              ? selector.length
              : selector.search(/[\s({]/),
          )
          if (name === 'media' || name === 'supports' || name === 'layer') {
            // 递归作用域化内层
            let inner = 1
            let j = i + 1
            for (; j < css.length && inner > 0; j++) {
              if (css[j] === '{') inner++
              else if (css[j] === '}') inner--
            }
            out.push(
              `${selector}{${scopeOfficialCss(css.slice(i + 1, j - 1))}}`,
            )
            i = j - 1
            continue
          }
          // @keyframes / @font-face / @charset 等：原样保留整个块
          if (name === 'keyframes' || name === 'font-face') {
            let inner = 1
            let j = i + 1
            for (; j < css.length && inner > 0; j++) {
              if (css[j] === '{') inner++
              else if (css[j] === '}') inner--
            }
            out.push(`${selector}{${css.slice(i + 1, j - 1)}}`)
            i = j - 1
            continue
          }
          atRule = selector
          depth = 1
          continue
        }
        atRule = selector
        depth = 1
        continue
      }
      if (ch === '}' || ch === ';') {
        buffer = ''
        continue
      }
      buffer += ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        if (atRule !== null) {
          flushSelectorBlock(atRule, buffer)
          atRule = null
        }
        buffer = ''
        continue
      }
    }
    buffer += ch
  }
  return out.join('\n')
}

const cssModulesPlugin = {
  name: 'dscf-official-css-modules',
  setup(build) {
    build.onLoad({ filter: /\.module\.css$/ }, async (args) => {
      const css = await readFile(args.path, 'utf8')
      const names = [
        ...new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1])),
      ]
      const scoped = scopeOfficialCss(css)
      return {
        loader: 'js',
        contents:
          `module.exports = {${names.map((n) => `${JSON.stringify(n)}:${JSON.stringify(n)}`).join(',')}};\n` +
          `(globalThis.__DSCF_OFFICIAL_CSS__ = globalThis.__DSCF_OFFICIAL_CSS__ || []).push(${JSON.stringify(scoped)});\n`,
      }
    })
  },
}

// tsc 产物目录不搬 .module.css——bundle 前镜像复制（css-module 插件按相对路径解析）。
async function mirrorCssModules(fromDir, toDir) {
  for (const entry of await readdir(fromDir, { withFileTypes: true })) {
    const from = resolve(fromDir, entry.name)
    const to = resolve(toDir, entry.name)
    if (entry.isDirectory()) {
      await mkdir(to, { recursive: true })
      await mirrorCssModules(from, to)
    } else if (entry.name.endsWith('.module.css')) {
      await copyFile(from, to)
    }
  }
}

export default {
  id: '@dsh-forge/super-composer',
  client: {
    entries: [resolve(pkgDir, 'dist/client/index.js')],
    external: PLATFORM_MODULES,
    plugins: [cssModulesPlugin],
    preBuild: async () => {
      await mirrorCssModules(
        resolve(pkgDir, 'ui'),
        resolve(pkgDir, 'dist/client'),
      )
    },
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify('@dsh-forge/super-composer')}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;`,
  },
}
