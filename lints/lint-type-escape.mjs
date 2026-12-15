#!/usr/bin/env node
// 类型逃逸 lint——扫描 plugins/** 与 lib/** 的 .ts/.tsx 源码与测试文件，统计逃逸类型写法
// （用户裁决 2026-12-09：禁 any / unknown 及同类逃逸；源码与测试同一口径）。
// 计入形态：any 系（: any / <any> / as any / any[] / 泛型实参 / Record<string, any>）、
// unknown 系（类型位置的 unknown / unknown[] / 泛型实参 / Record<string, unknown>）、
// as unknown as X（word 匹配天然只计一次）、类型位的 : object / : Function、
// @ts-ignore / @ts-nocheck；@ts-expect-error 在测试文件中、指令标记之后的同行文本非空时放行，
// 源码文件中与无同行理由的均计入。放行判定锚定「指令标记之后的同行剩余文本」——指令两种合法形态
// （行尾注释：code // @ts-expect-error 理由；单独成行写在代码上一行：// @ts-expect-error\ncode）都成立，
// 普通注释里提及该词（非指令）不计。
// 不计：`.` 后的成员访问（expect.any(...)）、对象键名（any: 后跟冒号且非类型注解位）、
// T extends object、typeof x === 'object'、注释与字符串里的同形词。
// 判定在剥离注释与字面量之后进行：先经 lint-comment-density.mjs 的 maskComments 置空注释
// （含正则字面量识别与模板插值跟踪），再叠加 ts.createSourceFile 的 AST 字面量掩码——
// StringLiteral / NoSubstitutionTemplateLiteral / TemplateHead / TemplateMiddle / TemplateTail /
// RegularExpressionLiteral / JsxText 节点区间按长度置空（保留换行与原文偏移）；模板插值 ${...}
// 内的表达式代码与正则字面量之后的代码保留参与逃逸计数。@ts-* 指令经 collectCommentSpans
// 提取真实注释区间识别（正则字面量后的指令不再漏计）。
// 索引签名 [key: string]: T 计入（T 为 any/unknown 时值型与签名形态重叠，按归并规则只计一次）。
// 文件枚举、路径比较键、测试文件域判定复用 lint-comment-density.mjs 的共享导出
// （collectScanFiles / pathKey / isTestFilePath）；计数级基线读写复用其
// loadCountBaseline / compareCountBaseline。
// 基线 lints/lint-type-escape.baseline.json 为计数级 { files: { 文件: 条数 } }：实际 ≤ 记录值
// 放行、超出逐条报红、少于记录值提示下调（只减不增）、归零删条目。--write-baseline 走共享
// writeBaselineGuarded（只减不增护栏：基线不存在或新计数均不高于既有基线才写；超基线拒整体写、
// 不可解析拒写不覆盖）。写入口带冻结目录登记白名单回调：只放行 plugins/project/ui/dock-tabs/overview/
// 前缀条目的新增与计数上升（spec §3.1，2026-12-13 用户裁决）；--register-frozen-as-never 把
// 冻结目录 as never 存量逐文件叠加进既有基线（登记口径与判定规则同一：剥离注释与字面量后匹配）。
// as never 规则本体（M13b 2.2）：剥离管线后的代码上词级匹配 as never 与 <never> 尖括号断言，
// 独立命中类别（不并入 any / unknown 系）——`: never`、never[]、satisfies never、assertNever 等
// 类型位合法用法不命中；@ts-expect-error 的放行只作用于指令命中本身，同一处 as never 仍计入。
// 扫描面（M13b 2.2）：本 lint 调用 collectScanFiles 时追加 tests、e2e 两个扫描根（共享默认根与
// 其余两条 lint 单参调用不变）；成功日志追加 any 系 / unknown 系 / as never 分类计数。
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireChainLock } from './lint-chain-lock.mjs'
import {
  collectCommentSpans,
  loadTs,
  maskComments,
} from './lint-comment-density.mjs'
import {
  compareCountBaseline,
  collectScanFiles,
  isTestFilePath,
  loadCountBaseline,
  pathKey,
  writeBaselineGuarded,
} from './lint-comment-density.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = join(ROOT, 'lints', 'lint-type-escape.baseline.json')
const TAG = '[type-escape-lint]'

const toPosix = (p) => p.replaceAll('\\', '/')

/** any / unknown 的同形词匹配（词边界；排除成员访问与标识符片段） */
const RE_ANY = /(?<![\w$.])any(?![\w$])/g
const RE_UNKNOWN = /(?<![\w$.])unknown(?![\w$])/g
/** ts 指令：注释体（剥掉 // 或 /* 前缀后）紧跟指令名——行中提及不命中（与 tsc 识别口径一致） */
const RE_TS_DIRECTIVE = /^@ts-(ignore|nocheck|expect-error)\b/
const RE_OBJECT_TYPE = /:\s*object\b/
const RE_FUNCTION_TYPE = /:\s*Function\b/
/** 索引签名：[键名: string]: —— 映射类型 [K in string] 不命中（分隔符是 in 不是冒号） */
const RE_INDEX_SIGNATURE = /\[\s*[\w$]+\s*:\s*string\s*\]\s*:/

function prevSignificantChar(text, index) {
  for (let i = index - 1; i >= 0; i--) {
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t' && ch !== '\n') return ch
  }
  return ''
}

function nextSignificantChar(text, index, end) {
  for (let i = index + end; i < text.length; i++) {
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t' && ch !== '\n') return ch
  }
  return ''
}

/** 对象键名位：any 后跟冒号、且前面不是类型注解的冒号（{ any: … } / (any: … 形参标签不存在于 TS) */
function isObjectKeyLike(code, index, end) {
  if (nextSignificantChar(code, index, end) !== ':') return false
  return prevSignificantChar(code, index) !== ':'
}

/** 索引签名命中的占有区间：自 `[` 起到值型结束（下一个 , ; } 或行尾）——值型里的 any/unknown 属同一处，不另计 */
function indexSignatureSpans(code) {
  const spans = []
  const re = new RegExp(RE_INDEX_SIGNATURE.source, 'g')
  let m
  while ((m = re.exec(code)) !== null) {
    let end = code.length
    for (let i = m.index + m[0].length; i < code.length; i++) {
      if (',;}\n'.includes(code[i])) {
        end = i
        break
      }
    }
    spans.push([m.index, end])
  }
  return spans
}

const inSpans = (spans, start, end) =>
  spans.some(([s, e]) => start < e && s < end)

function* escapeWordHits(code, regex, occupied, category) {
  regex.lastIndex = 0
  let m
  while ((m = regex.exec(code)) !== null) {
    if (isObjectKeyLike(code, m.index, m[0].length)) continue
    if (inSpans(occupied, m.index, m.index + m[0].length)) continue
    yield {
      line: code.slice(0, m.index).split('\n').length,
      text: code.slice(Math.max(0, m.index - 16), m.index + m[0].length + 16),
      category,
    }
  }
}

/** 逃逸计数字面量节点的 AST 掩码：字面量区间按长度置空（保留换行与原文偏移），插值表达式代码保留 */
function maskLiteralNodes(raw, ts, sourceFile) {
  let masked = raw
  const literalKinds = [
    ts.SyntaxKind.StringLiteral,
    ts.SyntaxKind.NoSubstitutionTemplateLiteral,
    ts.SyntaxKind.TemplateHead,
    ts.SyntaxKind.TemplateMiddle,
    ts.SyntaxKind.TemplateTail,
    ts.SyntaxKind.RegularExpressionLiteral,
    ts.SyntaxKind.JsxText,
  ]
  const walk = (node) => {
    if (literalKinds.includes(node.kind)) {
      const start = node.getStart(sourceFile)
      const end = node.getEnd()
      masked =
        masked.slice(0, start) +
        masked.slice(start, end).replaceAll(/[^\n]/g, ' ') +
        masked.slice(end)
    }
    node.forEachChild(walk)
  }
  walk(sourceFile)
  return masked
}

/** 逃逸计数用代码剥离：先置空注释（maskComments，长度保持故 AST 偏移不变），再置空 AST 字面量节点区间 */
export function stripTypeEscapeCode(raw, ts, isTsx) {
  const sourceFile = ts.createSourceFile(
    isTsx ? 'scan.tsx' : 'scan.ts',
    raw,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  return maskLiteralNodes(maskComments(raw, ts), ts, sourceFile)
}

function* directiveHits(raw, isTest, ts) {
  for (const [start] of collectCommentSpans(raw, ts)) {
    const text = raw.slice(start)
    const prefix = /^(\/\/+|\/\*)/.exec(text)
    if (prefix === null) continue
    const body = text.slice(prefix[0].length)
    const m = RE_TS_DIRECTIVE.exec(body.replace(/^\s+/, ''))
    if (m === null) continue
    const kind = m[1]
    if (kind !== 'expect-error' || !isTest) {
      yield { line: raw.slice(0, start).split('\n').length, text: kind }
      continue
    }
    const bodyLeadWs = body.length - body.replace(/^\s+/, '').length
    const markerEnd =
      start + prefix[0].length + bodyLeadWs + m.index + m[0].length
    const lineEnd = raw.indexOf('\n', markerEnd)
    const rest = raw
      .slice(markerEnd, lineEnd === -1 ? raw.length : lineEnd)
      .replace(/\*\/\s*$/, '')
      .trim()
    if (rest !== '') continue
    yield { line: raw.slice(0, start).split('\n').length, text: kind }
  }
}

/**
 * 单文件逃逸命中（剥离注释与字面量后判定；行号对原文保持）：
 * 返回逐处 { line, text }。ts / isTsx 缺省时按默认 TypeScript 常量加载（scanTypeEscape 传入）。
 */
export function typeEscapeHits(raw, isTest, ts = loadTs(), isTsx = false) {
  const code = stripTypeEscapeCode(raw, ts, isTsx)
  const occupied = indexSignatureSpans(code)
  return [
    ...indexSignatureHits(code, occupied),
    ...escapeWordHits(code, RE_ANY, occupied, 'any'),
    ...escapeWordHits(code, RE_UNKNOWN, occupied, 'unknown'),
    // as never 与 <never> 独立命中类别（不并入 any / unknown 系；登记口径同 RE_AS_NEVER）
    ...escapeWordHits(code, RE_AS_NEVER, [], 'as-never'),
    ...escapeWordHits(code, RE_ANGLE_NEVER, [], 'as-never'),
    ...code
      .split('\n')
      .map((line, i) =>
        RE_OBJECT_TYPE.test(line) || RE_FUNCTION_TYPE.test(line)
          ? { line: i + 1, text: line.trim() }
          : null,
      )
      .filter((h) => h !== null),
    ...directiveHits(raw, isTest, ts),
  ]
}

function* indexSignatureHits(code, spans) {
  const reAny = new RegExp(RE_ANY.source)
  const reUnknown = new RegExp(RE_UNKNOWN.source)
  for (const [start, end] of spans) {
    const slice = code.slice(start, end)
    yield {
      line: code.slice(0, start).split('\n').length,
      text: code.slice(Math.max(0, start - 8), start + 40),
      category: reAny.test(slice)
        ? 'any'
        : reUnknown.test(slice)
          ? 'unknown'
          : undefined,
    }
  }
}

/** 本 lint 追加的扫描根（spec §3.1：共享默认根与其余两条 lint 单参调用不变，M13b 2.2） */
const EXTRA_SCAN_ROOTS = ['tests', 'e2e']

/** 扫描全仓：Map<比较键, { rel, hits, isTest }>；ts 由调用方（main）加载传入 */
export function scanTypeEscape(root, ts) {
  const result = new Map()
  for (const absPath of collectScanFiles(root, EXTRA_SCAN_ROOTS)) {
    const rel = toPosix(relative(root, absPath))
    const key = pathKey(rel)
    if (result.has(key)) continue
    const isTest = isTestFilePath(rel)
    const hits = typeEscapeHits(
      readFileSync(absPath, 'utf8'),
      isTest,
      ts,
      rel.endsWith('.tsx'),
    )
    result.set(key, { rel, hits, isTest })
  }
  return result
}

/** 基线文件注释头（--write-baseline 写入） */
const BASELINE_COMMENT =
  '类型逃逸计数级基线：由 lints/lint-type-escape.mjs --write-baseline 生成；键 = POSIX 相对仓库根路径（win32 下大小写折叠），值 = 该文件逃逸写法条数（剥离注释与字符串后判定）。只减不增：超出即红，缩减后同步下调，归零即删条目。'

/**
 * 冻结目录（spec：plugins/project/ui/dock-tabs/overview/**，存量只登记不修改）前缀。
 * 写基线入口的登记白名单只放行该前缀条目（spec §3.1，2026-12-13 用户裁决）。
 */
const FROZEN_PREFIX = 'plugins/project/ui/dock-tabs/overview/'
/** as never 类型断言词级匹配（登记口径与判定规则上线后一致：剥离注释与字面量后匹配） */
const RE_AS_NEVER = /(?<![\w$.])as\s+never(?![\w$])/g

/** as never 尖括号断言（<never>x）：词级匹配，类型位合法用法（Promise<never> 等泛型实参前有标识符）不命中 */
const RE_ANGLE_NEVER = /(?<![\w$.])<never>/g

/**
 * 冻结目录登记白名单回调：只放行冻结前缀条目的新增与计数上升；其它前缀的新增条目
 * 与既有条目计数上升一律拒绝。writeBaselineGuarded 仅在存在超基线条目时调用本回调。
 */
function frozenRegisterAllowed(existingCounts, newCounts) {
  for (const [key, n] of newCounts) {
    if (n <= (existingCounts.get(key) ?? 0)) continue
    if (!key.startsWith(FROZEN_PREFIX)) return false
  }
  return true
}

/**
 * 冻结目录 as never 存量逐文件计数（剥离注释与字面量后判定）：
 * Map<比较键, 处数>。登记通道专用（与检查路径同一判定：escapeWordHits + RE_AS_NEVER）。
 */
function frozenAsNeverCounts(root, ts) {
  const counts = new Map()
  for (const absPath of collectScanFiles(root)) {
    const rel = toPosix(relative(root, absPath))
    if (!rel.startsWith(FROZEN_PREFIX)) continue
    const code = stripTypeEscapeCode(
      readFileSync(absPath, 'utf8'),
      ts,
      rel.endsWith('.tsx'),
    )
    const hits = [...escapeWordHits(code, RE_AS_NEVER, [])]
    if (hits.length > 0) counts.set(pathKey(rel), hits.length)
  }
  return counts
}

function main() {
  const t0 = Date.now()
  const ts = loadTs()
  const scanned = scanTypeEscape(ROOT, ts)
  let total = 0
  let testTotal = 0
  let anyCount = 0
  let unknownCount = 0
  let asNeverCount = 0
  for (const d of scanned.values()) {
    total += d.hits.length
    if (d.isTest) testTotal += d.hits.length
    for (const h of d.hits) {
      if (h.category === 'any') anyCount++
      else if (h.category === 'unknown') unknownCount++
      else if (h.category === 'as-never') asNeverCount++
    }
  }
  if (process.argv.includes('--register-frozen-as-never')) {
    // 冻结目录 as never 存量登记：在既有基线计数上叠加冻结前缀文件的 as never 处数后走
    // 同一写入口（白名单回调只放行冻结前缀条目上升）。不在基线的文件按 0 基线起算。
    const existing = loadCountBaseline(BASELINE)
    const asNever = frozenAsNeverCounts(ROOT, ts)
    const counts = new Map(existing.counts)
    for (const [key, n] of asNever) counts.set(key, (counts.get(key) ?? 0) + n)
    const n = writeBaselineGuarded(counts, BASELINE, BASELINE_COMMENT, {
      allowNewPaths: frozenRegisterAllowed,
    })
    console.log(
      `${TAG} 冻结目录 as never 存量已登记 ${relative(ROOT, BASELINE)}：${asNever.size} 个文件、${[...asNever.values()].reduce((a, b) => a + b, 0)} 处（基线 ${n} 个文件）`,
    )
    return
  }
  if (process.argv.includes('--write-baseline')) {
    const counts = new Map([...scanned].map(([key, d]) => [key, d.hits.length]))
    const n = writeBaselineGuarded(counts, BASELINE, BASELINE_COMMENT, {
      // 冻结目录登记白名单：只放行冻结前缀条目（spec §3.1，2026-12-13 用户裁决）
      allowNewPaths: frozenRegisterAllowed,
    })
    console.log(`${TAG} 基线已写入 ${relative(ROOT, BASELINE)}：${n} 个文件`)
    return
  }
  let baseline
  try {
    baseline = loadCountBaseline(BASELINE)
  } catch (e) {
    console.error(
      `${TAG} 基线不可用（${relative(ROOT, BASELINE)}）：${e.message}`,
    )
    process.exit(1)
  }
  if (!baseline.exists) {
    console.error(
      `${TAG} 基线文件缺席（${relative(ROOT, BASELINE)}）：检查模式 fail-closed，误删须以 --write-baseline 重建`,
    )
    process.exit(1)
  }
  if (baseline.counts.size === 0) {
    console.error(`${TAG} 基线缩空——删除基线文件与放行分支（缩空即删基线）`)
    process.exit(1)
  }
  const actual = new Map([...scanned].map(([key, d]) => [key, d.hits.length]))
  const errors = compareCountBaseline(actual, baseline.counts)
  if (errors.length > 0) {
    console.error(`${TAG} 违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 新增违规（${scanned.size} 个文件、逃逸写法 ${total} 处：any 系 ${anyCount}、unknown 系 ${unknownCount}、as never ${asNeverCount}、测试文件 ${testTotal} 处、${Date.now() - t0}ms）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  // 单独运行时取 lint 链锁（与并发的 lint-all / lint-selftest 互斥；由 lint-all 拉起时锁在父进程，acquire 为空操作）
  const releaseChainLock = acquireChainLock(ROOT, 'lint-type-escape')
  process.on('exit', releaseChainLock)
  main()
}
