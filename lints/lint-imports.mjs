#!/usr/bin/env node
// import 边界扫描（G0）——零依赖扫描器（与 oxlint 三铁律同入根 `pnpm lint`），只剩两条规则：
//   1. plugins 只依赖 lib（铁律）：plugins/* 禁 import 非 `lib-*` 的 @dsh-forge/*——插件只经
//      lib/ 基座取能力（白名单只放 @dsh-forge/lib-*）。存量已全部清账，对全部文件零容忍。
//   2. lib-api 裸根禁令：plugins/* 下 `@dsh-forge/lib-api` 裸根（无子路径）即违规，
//      只许 `@dsh-forge/lib-api/<域>`；其它 lib-* 裸根不限。
//   3. workbench 目录级引用边界：plugins/forge/ui/workbench/ 各目录的 import 禁令
//      （atomic/、layout/、page/、skeleton/ 四层 + 业务目录与 detail/ 自身禁令，未列为禁项即允许）。
//      业务目录（blocks/ views/ session/）禁引 page/、layout/、skeleton/、数据通道模块与其他插件；
//      detail/ 禁引业务目录（只收属性与回调，由 page/ 装配）。
//   4. workbench 全域禁引窗口宽度与窗口尺寸监听（window.innerWidth / matchMedia /
//      resize 监听——排布经骨架插槽由宿主决定，不读窗口宽度）。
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
const WB_ROOT = 'plugins/forge/ui/workbench/'
const MSG_WB_ATOMIC =
  '[import-lint] workbench atomic/ 禁引业务目录、page/、layout/、skeleton/、数据通道模块与其他插件'
const MSG_WB_LAYOUT =
  '[import-lint] workbench layout/ 禁引业务目录、page/ 与数据通道模块（仅 import type 引 skeleton/slots.ts 插槽类型）'
const MSG_WB_PAGE_REF =
  '[import-lint] workbench page/ 只可被 skeleton/entry.tsx 引用（atomic/、layout/、业务目录禁引）'
const MSG_WB_PAGE_PLUGIN = '[import-lint] workbench page/ 禁引其他插件'
const MSG_WB_SKELETON =
  '[import-lint] workbench skeleton/ 禁引 layout/、atomic/、业务目录、detail/ 与数据通道模块（仅 entry.tsx 可引 page/）'
const MSG_WB_BUSINESS =
  '[import-lint] workbench 业务目录（blocks/ views/ session/）禁引 page/、layout/、skeleton/、数据通道模块与其他插件'
const MSG_WB_DETAIL =
  '[import-lint] workbench detail/ 禁引业务目录（只收属性与回调，由 page/ 装配）'
const MSG_WB_WINDOW =
  '[import-lint] workbench 全域禁引窗口宽度与窗口尺寸监听（排布经骨架插槽由宿主决定）'

/** plugins 只依赖 lib：非 lib- 前缀的 @dsh-forge/* 子路径即违规（import / dynamic import / require 三形） */
const RE_PLUGINS_LIB =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]@dsh-forge\/(?!lib-)[\w-]*/
/** lib-api 裸根禁令：@dsh-forge/lib-api 裸根（无子路径）即违规，只许 @dsh-forge/lib-api/<域> */
const RE_LIB_API_BARE =
  /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]@dsh-forge\/lib-api['"]/
/** plugins 扫描面：四源码目录，排除测试与产物（测试可 import contracts 做断言——合理，不禁） */
const PLUGINS_SUBDIRS = ['host', 'ui', 'shared', 'src']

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
function checkPluginsLib(abs, root, found) {
  const rel2 = relative(root, abs).split('\\').join('/')
  stripComments(readFileSync(abs, 'utf8'))
    .split('\n')
    .forEach((line) => {
      if (/raw-import/.test(line)) return
      if (RE_PLUGINS_LIB.test(line)) found.push(`${rel2} ${MSG_PLUGINS_LIB}`)
      if (RE_LIB_API_BARE.test(line)) found.push(`${rel2} ${MSG_LIB_API_BARE}`)
    })
}

/** workbench 窗口宽度/尺寸监听：裸形态与可选链形态同一正则覆盖（形态自证见 selftest W1/W2） */
const RE_WB_WINDOW_WIDTH =
  /\bwindow\s*\??\.\s*(?:innerWidth|innerHeight|outerWidth|outerHeight)\b|\bwindow\s*\??\.\s*(?:matchMedia|resizeTo)\s*\(|\bmatchMedia\s*\(|['"]resize['"]/
/** import 目标说明符提取（import / dynamic import / require / from 四形，含零空白形态） */
const RE_WB_IMPORT_SPEC =
  /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/

/** 提取一行里 import 说明符（无则 null） */
function wbImportSpec(line) {
  const m = line.match(RE_WB_IMPORT_SPEC)
  return m === null ? null : m[1]
}

/** 业务目录名：blocks / views / session（business 为同义占位名）——既是被禁目标，也有自身引用禁令 */
const WB_BUSINESS_DIRS = ['business', 'blocks', 'views', 'session']

/** import 说明符目标分类：数据通道 rpc*、page/、layout/、skeleton/、业务目录、detail/、其他插件 */
function wbClassifyTarget(spec, line) {
  const t = {
    rpc: false,
    business: false,
    detail: false,
    page: false,
    layout: false,
    skeleton: false,
    atomic: false,
    slots: false,
    otherPlugin: false,
  }
  if (RE_PLUGINS_LIB.test(line)) t.otherPlugin = true
  if (!spec.startsWith('.')) return t
  const segs = spec.split('/')
  const dirs = segs.slice(0, -1).filter((s) => s !== '.' && s !== '..')
  const base = segs[segs.length - 1].replace(/\.[cm]?[jt]sx?$/, '')
  t.rpc = base.startsWith('rpc')
  t.business = dirs.some((d) => WB_BUSINESS_DIRS.includes(d))
  t.detail = dirs.includes('detail')
  t.page = dirs.includes('page')
  t.layout = dirs.includes('layout')
  t.skeleton = dirs.includes('skeleton')
  t.atomic = dirs.includes('atomic')
  t.slots = t.skeleton && base === 'slots'
  return t
}

/** 值导入判定放行的类型导入形态：import type / export type … from */
function wbIsTypeOnly(line) {
  const t = line.trim()
  return /^import\s+type\b/.test(t) || /^export\s+type\b/.test(t)
}

/** workbench 目录级引用边界（剥离注释、跳过 raw-import 后逐行匹配；窗口禁引对所有 workbench 文件生效） */
function checkWorkbenchBoundary(abs, root, found) {
  const rel2 = relative(root, abs).split('\\').join('/')
  if (!rel2.startsWith(WB_ROOT)) return
  const segs = rel2.slice(WB_ROOT.length).split('/')
  const dir = segs.length > 1 ? segs[0] : ''
  const file = segs.slice(1).join('/')
  for (const line of stripComments(readFileSync(abs, 'utf8')).split('\n')) {
    if (line.includes('raw-import')) continue
    if (RE_WB_WINDOW_WIDTH.test(line)) found.push(`${rel2} ${MSG_WB_WINDOW}`)
    const spec = wbImportSpec(line)
    if (spec === null) continue
    const t = wbClassifyTarget(spec, line)
    if (dir === 'atomic') {
      if (
        t.rpc ||
        t.business ||
        t.page ||
        t.layout ||
        t.skeleton ||
        t.otherPlugin
      )
        found.push(`${rel2} ${MSG_WB_ATOMIC}`)
    } else if (dir === 'layout') {
      if (
        t.rpc ||
        t.business ||
        t.page ||
        t.otherPlugin ||
        (t.skeleton && !(t.slots && wbIsTypeOnly(line)))
      )
        found.push(`${rel2} ${MSG_WB_LAYOUT}`)
      if (t.page) found.push(`${rel2} ${MSG_WB_PAGE_REF}`)
    } else if (dir === 'page') {
      if (t.otherPlugin) found.push(`${rel2} ${MSG_WB_PAGE_PLUGIN}`)
    } else if (dir === 'skeleton') {
      if (
        t.rpc ||
        t.business ||
        t.detail ||
        t.layout ||
        t.atomic ||
        t.otherPlugin ||
        (t.page && file !== 'entry.tsx')
      )
        found.push(`${rel2} ${MSG_WB_SKELETON}`)
    } else if (WB_BUSINESS_DIRS.includes(dir)) {
      if (t.rpc || t.page || t.layout || t.skeleton || t.otherPlugin)
        found.push(`${rel2} ${MSG_WB_BUSINESS}`)
    } else if (dir === 'detail') {
      if (t.business) found.push(`${rel2} ${MSG_WB_DETAIL}`)
    }
  }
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
function* walkPluginsSources(pluginsRoot) {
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

/**
 * 扫描 root 下的 plugins/* 源码，返回违规行清单（纯函数：不写盘、不退出进程）。
 * selftest 在临时副本根上直接调用，夹具不落真实源码树。
 */
export function scanImports(root) {
  const found = []
  let count = 0
  for (const p of walkPluginsSources(join(root, 'plugins'))) {
    count++
    checkPluginsLib(p, root, found)
    checkWorkbenchBoundary(p, root, found)
  }
  return { scanned: count, errors: found }
}

/** 被 import 时不扫描（selftest 只取 scanImports）；作为脚本直接执行时才扫真树 */
const isMain = resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)
if (isMain) {
  const { scanned, errors } = scanImports(ROOT)
  if (errors.length > 0) {
    console.error(`[import-lint] ${errors.length} 处违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `[import-lint] 0 违规（${scanned} 个文件扫描：plugins 只依赖 lib + lib-api 裸根禁令 + workbench 目录边界 + 窗口宽度禁引）`,
  )
}
