#!/usr/bin/env node
// import 边界扫描（G0）——零依赖扫描器（与 oxlint 三铁律同入根 `pnpm lint`），只剩两条规则：
//   1. plugins 只依赖 lib（铁律）：plugins/* 禁 import 非 `lib-*` 的 @dsh-forge/*——插件只经
//      lib/ 基座取能力（白名单只放 @dsh-forge/lib-*）。存量已全部清账，对全部文件零容忍。
//   2. lib-api 裸根禁令：plugins/* 下 `@dsh-forge/lib-api` 裸根（无子路径）即违规，
//      只许 `@dsh-forge/lib-api/<域>`；其它 lib-* 裸根不限。
// 不能换成 oxlint no-restricted-imports 规则（探针 .forge/probes/oxlint-restricted-imports/
// RESULT.md，oxlint 1.86 实测）：其 pattern 正则不支持负向先行断言——`(?!lib-)` 静默永不命中、
// 零报错；group 写法对 `@dsh-forge/*` 无排除机制，会把 lib-* 一并拦掉；且它不查 require()。
// 「lib-api 裸根」单条虽可迁（`^@dsh-forge/lib-api$` 可表达），但与上一条同属一个自写脚本，不单独迁。
// 已知缺口：副作用导入（`import '@dsh-forge/xxx'`，无 from、无调用括号）不被上述两条规则拦截。
// 扫描面：plugins/* 下的 host / ui / shared / src 四个源码子目录，仅 .ts/.tsx/.mts；
// 排除测试文件（*.test.* / *.spec.*）与 dist/ 产物——测试可 import contracts 做断言，合理，不禁。
// （SC2 无投影 watch 禁令、renderer 侧 RPC 禁令、文件监听回流、mobile 边界等规则的扫描载体随 core 包
//   与 apps/packages 整体退役（host-and-packages-retirement），规则本体与自证面已一并移除。）
// 豁免：行尾 `// raw-import`（使用须在执行记录说明理由）。
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const MSG_PLUGINS_LIB =
  '[import-lint] dsh-forge plugins 只依赖 lib 铁律：plugins/* 禁 import 非 lib-* 的 @dsh-forge/*（插件只经 lib/ 基座取能力）'
const MSG_LIB_API_BARE =
  '[import-lint] dsh-forge lib-api 裸根禁令：plugins/* 禁 import @dsh-forge/lib-api 裸根（无子路径），只许 @dsh-forge/lib-api/<域>'

/** plugins 只依赖 lib：非 lib- 前缀的 @dsh-forge/* 子路径即违规（import / dynamic import / require 三形） */
const RE_PLUGINS_LIB =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]@dsh-forge\/(?!lib-)[\w-]*/
/** lib-api 裸根禁令：@dsh-forge/lib-api 裸根（无子路径）即违规，只许 @dsh-forge/lib-api/<域> */
const RE_LIB_API_BARE =
  /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]@dsh-forge\/lib-api['"]/
/** plugins 扫描面：四源码目录，排除测试与产物（测试可 import contracts 做断言——合理，不禁） */
const PLUGINS_SUBDIRS = ['host', 'ui', 'shared', 'src']

const errors = []

/**
 * 注释剥离（单次扫描状态机）：行注释跳到行尾、块注释跳到闭合、单/双/反引号字符串整体跳过
 * （字符串内的注释符不是注释）。
 * Root cause（selftest _lintneg_comment_fake_block_opener 判例）：旧实现「先剥块注释再剥行注释」
 * 两遍正则——行注释里出现字面块注释开头符（如「（/* 消费面）」）会被误当块注释起点，一路吃到
 * 下一个真闭合符，把中间的 import 整段吞掉，四条规则在该文件上全部失效。
 * 保留行数（注释替换为空、不删行）——调用方按行号定位。
 */
function stripComments(src) {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    const next = i + 1 < n ? src[i + 1] : ''
    if (c === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n' // 保留行数
        i++
      }
      i = Math.min(i + 2, n)
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c
      out += c
      i++
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') {
          out += src[i] + (src[i + 1] ?? '')
          i += 2
          continue
        }
        if (src[i] === '\n') out += '\n'
        else out += src[i]
        i++
      }
      if (i < n) {
        out += q
        i++
      }
      continue
    }
    out += c
    i++
  }
  return out
}

/** plugins 违规行核验（铁律 + lib-api 裸根，剥离注释、跳过 raw-import 行后逐行匹配） */
function checkPluginsLib(abs) {
  const rel2 = relative(ROOT, abs).split('\\').join('/')
  stripComments(readFileSync(abs, 'utf8'))
    .split('\n')
    .forEach((line) => {
      if (/raw-import/.test(line)) return
      if (RE_PLUGINS_LIB.test(line)) errors.push(`${rel2} ${MSG_PLUGINS_LIB}`)
      if (RE_LIB_API_BARE.test(line)) errors.push(`${rel2} ${MSG_LIB_API_BARE}`)
    })
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) yield* walk(p)
    else yield p
  }
}

/** plugins/* 的源码文件枚举（四子目录；排除测试与产物） */
function* walkPluginsSources() {
  const pluginsRoot = join(ROOT, 'plugins')
  if (!existsSync(pluginsRoot)) return
  for (const pkg of readdirSync(pluginsRoot)) {
    const pkgDir = join(pluginsRoot, pkg)
    if (!statSync(pkgDir).isDirectory()) continue
    for (const sub of PLUGINS_SUBDIRS) {
      const subDir = join(pkgDir, sub)
      if (!existsSync(subDir)) continue
      for (const p of walk(subDir)) {
        const ext = extname(p)
        if (ext !== '.ts' && ext !== '.tsx' && ext !== '.mts') continue
        const base = p.split(/[\\/]/).pop()
        if (/\.test\.|\.spec\./.test(base)) continue
        if (/[\\/]dist[\\/]/.test(p)) continue
        yield p
      }
    }
  }
}

let scanned = 0
for (const p of walkPluginsSources()) {
  scanned++
  checkPluginsLib(p)
}
if (errors.length > 0) {
  console.error(`[import-lint] ${errors.length} 处违规：`)
  for (const e of errors) console.error('  ' + e)
  process.exit(1)
}
console.log(
  `[import-lint] 0 违规（${scanned} 个文件扫描：plugins 只依赖 lib + lib-api 裸根禁令）`,
)
