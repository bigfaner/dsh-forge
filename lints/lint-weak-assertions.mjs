#!/usr/bin/env node
// 测试弱断言扫描——测试用例不得以「只验真假 / 只验在场」的 matcher 代替精确断言
// （用户裁决 2026-12-09：范围 = 核心集 toBeTruthy / toBeFalsy / toBeDefined，含 .not. 与 .resolves. 形态）。
// 由本零依赖扫描器机械执行（入根 `pnpm lint`，提交前拦截）：
//   扫描面：全部 *.test.ts / *.test.tsx / *.spec.ts / *.spec.tsx（测试目录内外一律按文件名认）。
//   判据：按 matcher 名匹配 `.toBeTruthy(` / `.toBeFalsy(` / `.toBeDefined(`——不依赖 expect 调用形态，
//     多行 expect、await expect(...).resolves.* 等写法一并覆盖。注释与字符串先剥离，提及不算调用。
//   存量：登记在 lints/lint-weak-assertions.baseline.json（计数级，文件 → 该文件既有弱断言条数，
//     只减不增：超出即红；少于登记须下调；归零须删条目）。
//   豁免：行尾 `// weak-assertions-exempt: <理由>`（理由须就地写明）。
// 替代写法：expect(x).toBe(true) / toBe(false) / toEqual(...) / toStrictEqual(...) / toBe(undefined) /
//   toHaveLength(n) / toMatchObject(...) / toContain(...) 等对值的精确断言。
// 不能换成成熟开源规则：oxlint 1.86 无 jest / vitest 插件规则（`oxlint --rules` 清单为证），
// eslint-plugin-vitest 也没有「禁用弱 matcher」规则；且规则须走仓内计数级基线（只减不增），是项目方言。
// 前身：tests/structure/no-bare-truthy-assertions.test.ts（正则扫源码 + 手工 allowlist，不在 lint 链内）——
//   已由本 lint 接管并退役。
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = 'lint-weak-assertions.mjs'
const DEFAULT_BASELINE = join(
  ROOT,
  'lints',
  'lint-weak-assertions.baseline.json',
)
const TAG = '[weak-assertions-lint]'

const SCAN_DIRS = ['plugins', 'lib', 'tests', 'e2e', 'scripts', 'lints']
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-types',
  'release',
  'coverage',
  '.git',
  '.vite',
])
const RE_TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/
/** 弱 matcher 调用（成员访问 + 调用括号；空白容忍） */
const RE_WEAK = /\.\s*(?:toBeTruthy|toBeFalsy|toBeDefined)\s*\(/g
const RE_EXEMPT = /\/\/\s*weak-assertions-exempt:\s*\S/

const MSG =
  '测试弱断言：禁用 toBeTruthy / toBeFalsy / toBeDefined，改为对值的精确断言（如 toBe(true)、toEqual、toHaveLength；确需保留时行尾注 // weak-assertions-exempt: <理由>）'

/**
 * 注释与字符串剥离（长度保持——偏移与行号不变；换行保留）：行注释到行尾、块注释到闭合、
 * 字符串（含模板字面量）内容置空。与 lint-shell-spawn 的 stripForScan(text, false) 同口径。
 */
export function stripForScan(text) {
  let out = ''
  let i = 0
  const n = text.length
  const blank = (ch) => (ch === '\n' ? '\n' : ' ')
  while (i < n) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < n && text[i] !== '\n') {
        out += ' '
        i++
      }
      continue
    }
    if (ch === '/' && next === '*') {
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        out += blank(text[i])
        i++
      }
      if (i < n) {
        out += '  '
        i += 2
      }
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      out += quote
      i++
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\' && i + 1 < n) {
          out += '  '
          i += 2
          continue
        }
        out += blank(text[i])
        i++
      }
      if (i < n) {
        out += quote
        i++
      }
      continue
    }
    out += ch
    i++
  }
  return out
}

/**
 * 单文件的弱断言命中：返回逐处 { line, text }（豁免行不计）。
 * 剥离后匹配（注释与字符串里的提及不算调用）；豁免标记本身是行尾注释，
 * 须在原文行上查——剥离文本里它已被置空。
 */
export function weakAssertionHits(raw) {
  const out = []
  const code = stripForScan(raw)
  const rawLines = raw.split('\n')
  RE_WEAK.lastIndex = 0
  let m
  while ((m = RE_WEAK.exec(code)) !== null) {
    const lineNo = code.slice(0, m.index).split('\n').length
    if (RE_EXEMPT.test(rawLines[lineNo - 1] ?? '')) continue
    out.push({ line: lineNo, text: m[0].replaceAll(/\s+/g, '') })
  }
  return out
}

function* walk(dir) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue
    const p = join(dir, entry)
    let stat
    try {
      stat = statSync(p)
    } catch {
      continue
    }
    if (stat.isDirectory()) yield* walk(p)
    else if (RE_TEST_FILE.test(entry)) yield p
  }
}

/** 扫描全仓测试文件：Map<相对路径（POSIX）, 命中列表>（只含有命中的文件） */
export function scanAll(root) {
  const result = new Map()
  for (const dir of SCAN_DIRS) {
    for (const p of walk(join(root, dir))) {
      if (basename(p) === SELF) continue
      const rel = relative(root, p).replaceAll('\\', '/')
      const hits = weakAssertionHits(readFileSync(p, 'utf8'))
      if (hits.length > 0) result.set(rel, hits)
    }
  }
  return result
}

function basename(p) {
  return p.split(/[\\/]/).pop()
}

function loadBaseline(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return {}
  }
  const parsed = JSON.parse(text)
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof parsed.files !== 'object'
  )
    throw new Error('基线结构非法：缺少 files 对象')
  return parsed.files
}

/** 计数级基线比对：超出登记逐条报出；少于登记提示下调；归零提示删条目 */
export function compareBaseline(scanned, baseline) {
  const errors = []
  let baselineCount = 0
  for (const [rel, hits] of scanned) {
    const budget = typeof baseline[rel] === 'number' ? baseline[rel] : 0
    baselineCount += budget
    if (hits.length <= budget) continue
    errors.push(
      `${rel}: 弱断言 ${hits.length} 处 > 基线 ${budget}（新增 ${hits.length - budget} 处不许）：`,
    )
    for (const h of hits) errors.push(`  ${rel}:${h.line}: ${h.text}  ${MSG}`)
  }
  for (const [rel, recorded] of Object.entries(baseline)) {
    const actual = scanned.get(rel)?.length ?? 0
    if (actual === recorded) continue
    errors.push(
      actual === 0
        ? `${rel}: 基线缩空——该文件已无弱断言，删去基线条目`
        : `${rel}: 基线 ${recorded} > 现状 ${actual}，下调该条（只减不增）`,
    )
  }
  return { errors, baselineCount }
}

/** 由当前扫描结果写基线文件（计数级；仅存量登记用，条目按键排序） */
export function writeBaselineFile(scanned, file) {
  const files = {}
  for (const rel of [...scanned.keys()].sort())
    files[rel] = scanned.get(rel).length
  const out = {
    comment:
      '测试弱断言计数级基线：由 lints/lint-weak-assertions.mjs --write-baseline 生成；键 = POSIX 相对仓库根路径，值 = 该文件既有 toBeTruthy/toBeFalsy/toBeDefined 条数。只减不增：超出即红，缩减后同步下调，归零即删条目。',
    files,
  }
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
  return Object.keys(files).length
}

function main(argv) {
  const writeIndex = argv.indexOf('--write-baseline')
  const baselineArgIndex = argv.indexOf('--baseline')
  const baselineFile =
    baselineArgIndex !== -1 && argv[baselineArgIndex + 1] !== undefined
      ? resolve(argv[baselineArgIndex + 1])
      : DEFAULT_BASELINE
  const scanned = scanAll(ROOT)
  if (writeIndex !== -1) {
    const target =
      argv[writeIndex + 1] !== undefined
        ? resolve(argv[writeIndex + 1])
        : baselineFile
    const n = writeBaselineFile(scanned, target)
    console.log(`${TAG} 基线已写入 ${relative(ROOT, target)}：${n} 个文件`)
    return
  }
  let baseline
  try {
    baseline = loadBaseline(baselineFile)
  } catch (e) {
    console.error(
      `${TAG} 基线不可用（${relative(ROOT, baselineFile)}）：${e.message}`,
    )
    process.exit(1)
  }
  const { errors, baselineCount } = compareBaseline(scanned, baseline)
  let hitCount = 0
  for (const hits of scanned.values()) hitCount += hits.length
  if (errors.length > 0) {
    console.error(`${TAG} 违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 新增违规（存量 ${baselineCount} 处在基线内；规则：禁 toBeTruthy / toBeFalsy / toBeDefined 弱断言）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main(process.argv.slice(2))
