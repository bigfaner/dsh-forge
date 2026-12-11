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
// 判定在剥离普通注释与字符串之后进行：复用 lint-weak-assertions.mjs 的 stripForScan。
// 已知边界（本任务不改 stripForScan）：它不识别正则字面量，/'/ 形态可能误剥——
// 由任务 4.1 的 selftest 正样例固化该边界。
// 索引签名 [key: string]: T 计入（T 为 any/unknown 时值型与签名形态重叠，按归并规则只计一次）。
// 文件枚举、路径比较键、测试文件域判定复用 lint-comment-density.mjs 的共享导出
// （collectScanFiles / pathKey / isTestFilePath）；计数级基线读写复用其
// loadCountBaseline / compareCountBaseline。
// 基线 lints/lint-type-escape.baseline.json 为计数级 { files: { 文件: 条数 } }：实际 ≤ 记录值
// 放行、超出逐条报红、少于记录值提示下调（只减不增）、归零删条目。--write-baseline 走共享
// writeBaselineGuarded（只减不增护栏：基线不存在或新计数均不高于既有基线才写；超基线拒整体写、
// 不可解析拒写不覆盖）。
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireChainLock } from './lint-chain-lock.mjs'
import { stripForScan } from './lint-weak-assertions.mjs'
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

function* escapeWordHits(code, regex, occupied) {
  regex.lastIndex = 0
  let m
  while ((m = regex.exec(code)) !== null) {
    if (isObjectKeyLike(code, m.index, m[0].length)) continue
    if (inSpans(occupied, m.index, m.index + m[0].length)) continue
    yield {
      line: code.slice(0, m.index).split('\n').length,
      text: code.slice(Math.max(0, m.index - 16), m.index + m[0].length + 16),
    }
  }
}

/** 逐个取出真实的注释区间（字符串字面量内的 // 与 /* 不算注释；与 tsc 的指令识别前提一致） */
function* commentRegions(raw) {
  let i = 0
  while (i < raw.length) {
    const ch = raw[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      i++
      while (i < raw.length && raw[i] !== ch) i += raw[i] === '\\' ? 2 : 1
      i++
      continue
    }
    if (ch === '/' && raw[i + 1] === '/') {
      const nl = raw.indexOf('\n', i)
      const end = nl === -1 ? raw.length : nl
      yield { start: i, text: raw.slice(i, end) }
      i = end
      continue
    }
    if (ch === '/' && raw[i + 1] === '*') {
      const close = raw.indexOf('*/', i + 2)
      const end = close === -1 ? raw.length : close + 2
      yield { start: i, text: raw.slice(i, end) }
      i = end
      continue
    }
    i++
  }
}

function* directiveHits(raw, isTest) {
  for (const comment of commentRegions(raw)) {
    const prefix = /^(\/\/+|\/\*)/.exec(comment.text)
    if (prefix === null) continue
    const body = comment.text.slice(prefix[0].length)
    const m = RE_TS_DIRECTIVE.exec(body.replace(/^\s+/, ''))
    if (m === null) continue
    const kind = m[1]
    if (kind !== 'expect-error' || !isTest) {
      yield { line: raw.slice(0, comment.start).split('\n').length, text: kind }
      continue
    }
    const bodyLeadWs = body.length - body.replace(/^\s+/, '').length
    const markerEnd =
      comment.start + prefix[0].length + bodyLeadWs + m.index + m[0].length
    const lineEnd = raw.indexOf('\n', markerEnd)
    const rest = raw
      .slice(markerEnd, lineEnd === -1 ? raw.length : lineEnd)
      .replace(/\*\/\s*$/, '')
      .trim()
    if (rest !== '') continue
    yield { line: raw.slice(0, comment.start).split('\n').length, text: kind }
  }
}

/**
 * 单文件逃逸命中（剥离注释与字符串后判定；行号对原文保持）：
 * 返回逐处 { line, text }。
 */
export function typeEscapeHits(raw, isTest) {
  const code = stripForScan(raw)
  const occupied = indexSignatureSpans(code)
  return [
    ...indexSignatureHits(code, occupied),
    ...escapeWordHits(code, RE_ANY, occupied),
    ...escapeWordHits(code, RE_UNKNOWN, occupied),
    ...code
      .split('\n')
      .map((line, i) =>
        RE_OBJECT_TYPE.test(line) || RE_FUNCTION_TYPE.test(line)
          ? { line: i + 1, text: line.trim() }
          : null,
      )
      .filter((h) => h !== null),
    ...directiveHits(raw, isTest),
  ]
}

function* indexSignatureHits(code, spans) {
  for (const [start] of spans) {
    yield {
      line: code.slice(0, start).split('\n').length,
      text: code.slice(Math.max(0, start - 8), start + 40),
    }
  }
}

/** 扫描全仓：Map<比较键, { rel, hits, isTest }> */
export function scanTypeEscape(root) {
  const result = new Map()
  for (const absPath of collectScanFiles(root)) {
    const rel = toPosix(relative(root, absPath))
    const key = pathKey(rel)
    if (result.has(key)) continue
    const isTest = isTestFilePath(rel)
    const hits = typeEscapeHits(readFileSync(absPath, 'utf8'), isTest)
    result.set(key, { rel, hits, isTest })
  }
  return result
}

/** 基线文件注释头（--write-baseline 写入） */
const BASELINE_COMMENT =
  '类型逃逸计数级基线：由 lints/lint-type-escape.mjs --write-baseline 生成；键 = POSIX 相对仓库根路径（win32 下大小写折叠），值 = 该文件逃逸写法条数（剥离注释与字符串后判定）。只减不增：超出即红，缩减后同步下调，归零即删条目。'

function main() {
  const t0 = Date.now()
  const scanned = scanTypeEscape(ROOT)
  let total = 0
  let testTotal = 0
  for (const d of scanned.values()) {
    total += d.hits.length
    if (d.isTest) testTotal += d.hits.length
  }
  if (process.argv.includes('--write-baseline')) {
    const counts = new Map([...scanned].map(([key, d]) => [key, d.hits.length]))
    const n = writeBaselineGuarded(counts, BASELINE, BASELINE_COMMENT)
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
    `${TAG} 0 新增违规（${scanned.size} 个文件、逃逸写法 ${total} 处、${Date.now() - t0}ms）`,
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
