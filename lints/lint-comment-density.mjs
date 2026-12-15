#!/usr/bin/env node
// 注释密度 lint——扫描 plugins/** 与 lib/** 的 .ts/.tsx 源码与测试文件，统计注释行占比。
// 注释行口径：剥掉注释后该行剩余为纯空白才算一行注释；带代码的尾随注释不另计；JSDoc 逐行计入。
// 分母为非空行（原行 trim 后非空）。
// 注释区间的识别用 TypeScript 扫描器（createScanner，skipTrivia=false；正则字面量经 reScanSlashToken
// 二次扫描——否则正则体内的 // 与 /* 被误判为注释）。根 node_modules 无经典 typescript 时回落
// .pnpm 下的 6.x（同 lint-tool-schema 的 loadTs 先例）。
// 扫描范围排除：dist/、node_modules/、全部 *.d.ts（含各包根生成的 typert-protocol.d.ts）、
// 生成的副本目录（点开头目录，如 plugins/knowledge/.typert-ws/）、*.css、*.json（扩展名门天然排除）、
// 各包 scripts/ 子树。lints/ 自身不在计数面。
// 测试文件域：位于根 tests/ 目录，或文件名含 .test. / .spec.。
// 基线 lints/lint-comment-density.baseline.json 为计数级 { files: { 文件: 注释行数 } }
// （同 lint-tool-schema.baseline.json 形态）：实际 ≤ 记录值放行、超出逐条报红、少于记录值
// 提示下调（只减不增）、归零删条目。检查模式 fail-closed：基线文件缺席或为空对象均非零退出
// 并指名路径（缩空即删基线文件与放行分支）；--write-baseline 在基线缺席时仍允许整体新建。
// 不在基线中的新路径按纯机械规则判定，不设任何登记通道（用户裁决 2026-12-10）：
// 注释行数不超过 max(1 行, 非空行的 5%) 即放行；本轮既有基线条目的缩减量合计（含消失条目）
// 覆盖新路径注释行合计时，视为移动或拆分放行——该判定在全部文件扫完后统一做，不逐文件提前判。
// 本文件同时是后续 lint 的共享件：文件枚举（collectScanFiles）、路径比较键（pathKey）、
// 测试文件域判定（isTestFilePath）、注释区间提取（collectCommentSpans）与注释剥离（maskComments）、
// 计数（countCommentLines）、计数级基线读写三态比对（loadCountBaseline / compareCountBaseline）
// 与带只减不增护栏的基线写入口（writeBaselineGuarded——默认严格语义：基线不存在或新计数均
// 不高于既有基线才写入，任一条目超基线拒整体写、既有基线不可解析拒写不覆盖；可选回调
// options.allowNewPaths 供调用方放行机械规则允许的移动/拆分）均以导出形式提供，调用方直接 import 复用。
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireChainLock } from './lint-chain-lock.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = join(ROOT, 'lints', 'lint-comment-density.baseline.json')
const BASELINE_COMMENT =
  '注释密度计数级基线：由 lints/lint-comment-density.mjs --write-baseline 生成；键 = POSIX 相对仓库根路径（win32 下大小写折叠），值 = 该文件注释行数（剥掉注释后剩余为纯空白的行）。只减不增：超出即红，缩减后同步下调，归零即删条目。'
const TAG = '[comment-density-lint]'

const SCAN_ROOTS = ['plugins', 'lib']
const SKIP_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  'dist-types',
  'release',
  'coverage',
  '.git',
  '.vite',
])

/** 经典编译器 API：根 node_modules 的 typescript 无经典 createScanner 时回落 .pnpm 的 6.x */
export function loadTs() {
  const require = createRequire(import.meta.url)
  const rootPkg = join(
    ROOT,
    'node_modules',
    'typescript',
    'lib',
    'typescript.js',
  )
  if (existsSync(rootPkg)) return require(rootPkg)
  const pnpmDir = join(ROOT, 'node_modules', '.pnpm')
  const entries = readdirSync(pnpmDir)
    .filter((d) => /^typescript@\d/.test(d))
    .sort()
    .reverse()
  const entry = entries.find((d) =>
    existsSync(
      join(pnpmDir, d, 'node_modules', 'typescript', 'lib', 'typescript.js'),
    ),
  )
  if (entry === undefined)
    throw new Error('typescript 未安装：需要经典扫描器 API')
  return require(
    join(pnpmDir, entry, 'node_modules', 'typescript', 'lib', 'typescript.js'),
  )
}

const toPosix = (p) => p.replaceAll('\\', '/')
/** 文件路径比较键：分隔符归一 + 大小写折叠（后者仅 win32——POSIX 区分大小写，分支外归一会把不同文件判成同一个） */
export const pathKey = (p) =>
  toPosix(process.platform === 'win32' ? p.toLowerCase() : p)

/** 测试文件域：根 tests/ 目录内，或文件名含 .test. / .spec.（rel 为 POSIX 相对仓库根路径） */
export function isTestFilePath(rel) {
  const segments = rel.split('/')
  if (segments.includes('tests')) return true
  const base = segments.pop() ?? ''
  return base.includes('.test.') || base.includes('.spec.')
}

/** 扫描面判定：.ts/.tsx 源码与测试文件；排除 *.d.ts 与各包 scripts/ 子树 */
function isScanTarget(rel) {
  if (!(rel.endsWith('.ts') || rel.endsWith('.tsx'))) return false
  if (rel.endsWith('.d.ts')) return false
  const segments = rel.split('/')
  if (
    segments.length >= 3 &&
    (segments[0] === 'plugins' || segments[0] === 'lib') &&
    segments[2] === 'scripts'
  )
    return false
  return true
}

/**
 * 枚举扫描范围内的全部文件（绝对路径）：plugins/** 与 lib/** 下的 .ts/.tsx，排除规则见文件头。
 * extraRoots 追加额外扫描根（默认空 = 现行根不变；只有调用方显式传参时生效）。
 */
export function collectScanFiles(root, extraRoots = []) {
  const out = []
  for (const dirName of [...SCAN_ROOTS, ...extraRoots])
    walk(join(root, dirName), out)
  return out.sort()
}

function walk(dir, out) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    if (SKIP_DIR_NAMES.has(name) || name.startsWith('.')) continue
    const p = join(dir, name)
    let stat
    try {
      stat = statSync(p)
    } catch {
      continue
    }
    if (stat.isDirectory()) walk(p, out)
    else if (isScanTarget(toPosix(relative(ROOT, p)))) out.push(p)
  }
}

/** 正则字面量允许的出现位：前一个有义 token 为标识符/字面量/闭括号等时 `/` 只能是除法 */
function regexAllowed(ts, prevSignificant) {
  if (prevSignificant === undefined) return true
  switch (prevSignificant) {
    case ts.SyntaxKind.Identifier:
    case ts.SyntaxKind.NumericLiteral:
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.RegularExpressionLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
    case ts.SyntaxKind.TemplateTail:
    case ts.SyntaxKind.PrivateIdentifier:
    case ts.SyntaxKind.CloseParenToken:
    case ts.SyntaxKind.CloseBracketToken:
    case ts.SyntaxKind.CloseBraceToken:
    case ts.SyntaxKind.TrueKeyword:
    case ts.SyntaxKind.FalseKeyword:
    case ts.SyntaxKind.NullKeyword:
    case ts.SyntaxKind.ThisKeyword:
    case ts.SyntaxKind.SuperKeyword:
      return false
    default:
      return true
  }
}

/**
 * 注释区间提取（[[start, end], ...]，偏移对原文保持；供 maskComments 与
 * lint-type-escape 的 directiveHits 共用）。正则字面量经 reScanSlashToken 识别，
 * 正则体内的 // 与 /* 不误判为注释。
 */
export function collectCommentSpans(text, ts) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    text,
  )
  const spans = []
  const braceDepths = []
  let braceDepth = 0
  let prevSignificant
  let token = scanner.scan()
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      spans.push([scanner.getTokenPos(), scanner.getTextPos()])
      token = scanner.scan()
      continue
    }
    const isTrivia =
      token === ts.SyntaxKind.WhitespaceTrivia ||
      token === ts.SyntaxKind.NewLineTrivia ||
      token === ts.SyntaxKind.ConflictMarkerTrivia ||
      token === ts.SyntaxKind.ShebangTrivia
    if (!isTrivia) {
      if (
        token === ts.SyntaxKind.SlashToken &&
        regexAllowed(ts, prevSignificant)
      ) {
        const rescanned = scanner.reScanSlashToken()
        if (rescanned === ts.SyntaxKind.RegularExpressionLiteral) {
          prevSignificant = rescanned
          token = scanner.scan()
          continue
        }
      }
      // 模板上下文跟踪（bug c3acffd5）：TemplateHead 表示进入 `${` 插值表达式，此后
      // 花括号按深度配对；深度归零处遇 } 时调 reScanTemplateToken 区分 TemplateMiddle /
      // TemplateTail 与普通右括号。不能无条件调：reScanTemplateToken 会从 } 起把后续
      // 代码当模板文本重扫直到反引号，普通代码的 } 一旦被误调即整段脱同步。
      if (token === ts.SyntaxKind.TemplateHead) {
        braceDepths.push(braceDepth)
        braceDepth = 0
      } else if (braceDepths.length > 0) {
        if (token === ts.SyntaxKind.OpenBraceToken) braceDepth++
        else if (token === ts.SyntaxKind.CloseBraceToken && braceDepth > 0)
          braceDepth--
        else if (token === ts.SyntaxKind.CloseBraceToken) {
          const rescanned = scanner.reScanTemplateToken()
          token = rescanned
          if (rescanned !== ts.SyntaxKind.TemplateMiddle)
            braceDepth = braceDepths.pop()
        }
      }
      prevSignificant = token
    }
    token = scanner.scan()
  }
  return spans
}

/**
 * 注释剥离（长度保持——行号不变；换行保留，注释字符逐字置空格）：
 * 行注释到行尾、块注释（含 JSDoc）到闭合。
 */
export function maskComments(text, ts) {
  let masked = text
  for (const [start, end] of collectCommentSpans(text, ts)) {
    const slice = masked.slice(start, end).replaceAll(/[^\n]/g, ' ')
    masked = masked.slice(0, start) + slice + masked.slice(end)
  }
  return masked
}

/**
 * 单文件注释行计数：注释行 = 剥掉注释后剩余为纯空白且原行非空（带代码的尾随注释不另计，
 * JSDoc 逐行计入）；分母 = 非空行。
 */
export function countCommentLines(text, ts) {
  const masked = maskComments(text, ts)
  const rawLines = text.split('\n')
  const maskedLines = masked.split('\n')
  let commentLines = 0
  let nonEmptyLines = 0
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i].trim() === '') continue
    nonEmptyLines++
    if (maskedLines[i].trim() === '') commentLines++
  }
  return { commentLines, nonEmptyLines }
}

/**
 * 扫描全仓：Map<POSIX 相对路径, { commentLines, nonEmptyLines, isTest }>，按比较键去重。
 */
export function scanCommentDensity(root, ts) {
  const result = new Map()
  for (const absPath of collectScanFiles(root)) {
    const rel = toPosix(relative(root, absPath))
    const key = pathKey(rel)
    if (result.has(key)) continue
    const { commentLines, nonEmptyLines } = countCommentLines(
      readFileSync(absPath, 'utf8'),
      ts,
    )
    result.set(key, {
      rel,
      commentLines,
      nonEmptyLines,
      isTest: isTestFilePath(rel),
    })
  }
  return result
}

/** 读计数级基线：{ files: { 文件: 条数 } }；文件缺席视为空（容忍缺席） */
export function loadCountBaseline(path) {
  if (!existsSync(path)) return { exists: false, counts: new Map() }
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  const raw = parsed.files ?? {}
  if (Array.isArray(raw) || typeof raw !== 'object' || raw === null)
    throw new Error('基线格式须为计数级 { files: { 文件: 条数 } }')
  return {
    exists: true,
    counts: new Map(Object.entries(raw).map(([rel, n]) => [rel, Number(n)])),
  }
}

/**
 * 计数级基线三态比对：超出登记逐条报红；少于登记提示下调（只减不增）；文件归零提示删条目。
 * actual 与 baseline 均为 Map<比较键, 条数>。
 */
export function compareCountBaseline(actual, baseline) {
  const errors = []
  for (const [rel, count] of actual) {
    const recorded = baseline.get(rel) ?? 0
    if (count <= recorded) continue
    errors.push(
      `${rel}: ${TAG} 注释行 ${count} > 基线 ${recorded}（新增 ${count - recorded} 行不许）`,
    )
  }
  for (const [rel, recorded] of baseline) {
    const now = actual.get(rel) ?? 0
    if (now >= recorded) continue
    errors.push(
      now === 0
        ? `${rel}: ${TAG} 基线缩空——该文件已无注释行，删去基线条目`
        : `${rel}: ${TAG} 基线 ${recorded} > 现状 ${now}，下调该条（只减不增）`,
    )
  }
  return errors
}

/**
 * 新路径两条机械规则（不在基线中的路径，纯机械判定、不设登记通道）：
 * 规则 1：注释行数不超过 max(1, 非空行的 5%) 即放行，超出报红并写明阈值与实测占比。
 * 规则 2：在全部文件扫完后统一判定——本轮全部既有基线条目的缩减量合计（含消失条目，
 * freedTotal = Σ max(0, recorded - now)）大于 0 且新路径注释行合计不超过 freedTotal，
 * 视为移动或拆分，全部新路径放行。
 * scanned 为 scanCommentDensity 结果（Map<比较键, { commentLines, nonEmptyLines, ... }>），
 * baselineCounts 为 loadCountBaseline 的 counts。
 */
export function compareNewPaths(scanned, baselineCounts) {
  const newEntries = [...scanned].filter(([key]) => !baselineCounts.has(key))
  const newTotal = newEntries.reduce((sum, [, d]) => sum + d.commentLines, 0)
  let freedTotal = 0
  for (const [key, recorded] of baselineCounts)
    freedTotal += Math.max(0, recorded - (scanned.get(key)?.commentLines ?? 0))
  const movedSplit = freedTotal > 0 && newTotal <= freedTotal
  const errors = []
  if (!movedSplit) {
    for (const [, d] of newEntries) {
      const threshold = Math.max(1, d.nonEmptyLines * 0.05)
      if (d.commentLines <= threshold) continue
      const share =
        d.nonEmptyLines === 0
          ? '—'
          : `${((d.commentLines / d.nonEmptyLines) * 100).toFixed(1)}%`
      errors.push(
        `${d.rel}: ${TAG} 注释行 ${d.commentLines} 超新路径阈值 max(1, 非空行 ${d.nonEmptyLines} 的 5%) = ${threshold}（实测占比 ${share}）`,
      )
    }
  }
  return {
    errors,
    movedSplit,
    newCount: newEntries.length,
    newTotal,
    freedTotal,
  }
}

/** 由计数 Map 写基线文件（计数级；条目按比较键排序；零计数条目不入基线） */
export function writeCountBaselineFile(counts, file, comment) {
  const files = {}
  for (const key of [...counts.keys()].sort()) {
    if (counts.get(key) === 0) continue
    files[key] = counts.get(key)
  }
  const out = { comment, files }
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
  return Object.keys(files).length
}

/**
 * 带只减不增护栏的基线写入口（三条 lint 的 --write-baseline 共用；
 * 不照搬 lint-weak-assertions 的无条件整体重写）：
 * 基线文件不存在 → 整体写入；每个文件的新计数都不高于既有基线 → 写入；
 * 任一条目高于既有基线 → 默认拒绝整体写入（抛错，调用方转非零退出；默认严格语义下
 * 任何非零新路径即属此类）；调用方传 options.allowNewPaths(existingCounts, newCounts)
 * 回调时，回调返回 true 放行整体写入（机械规则允许的移动/拆分由回调判定）；
 * 既有基线无法解析 → 拒写、不得覆盖（bug 9d91a397 同类风险护栏）。
 */
export function writeBaselineGuarded(counts, file, comment, options) {
  if (existsSync(file)) {
    let existing
    try {
      existing = loadCountBaseline(file)
    } catch (e) {
      throw new Error(
        `既有基线无法解析，拒写不覆盖（${relative(ROOT, file)}）：${e.message}`,
      )
    }
    const over = [...counts]
      .filter(([key, n]) => n > (existing.counts.get(key) ?? 0))
      .map(([key, n]) => `${key}: ${n} > 基线 ${existing.counts.get(key) ?? 0}`)
    if (over.length > 0) {
      const allowed =
        options?.allowNewPaths?.(existing.counts, counts) === true
          ? true
          : false
      if (!allowed)
        throw new Error(
          `新计数高于既有基线，拒绝整体写入（只减不增）：\n  ${over.join('\n  ')}`,
        )
    }
  }
  return writeCountBaselineFile(counts, file, comment)
}

// —— 命令行入口（唯一固定仓库根的位置） ——

function main() {
  const t0 = Date.now()
  const ts = loadTs()
  const scanned = scanCommentDensity(ROOT, ts)
  let totalComment = 0
  let totalNonEmpty = 0
  let testComment = 0
  for (const d of scanned.values()) {
    totalComment += d.commentLines
    totalNonEmpty += d.nonEmptyLines
    if (d.isTest) testComment += d.commentLines
  }
  if (process.argv.includes('--write-baseline')) {
    try {
      const counts = new Map(
        [...scanned].map(([key, d]) => [key, d.commentLines]),
      )
      const n = writeBaselineGuarded(counts, BASELINE, BASELINE_COMMENT, {
        // 与检查模式同源（bug 88d4a2e5）：既有条目全部未上升且 compareNewPaths 无错误
        // 时放行整体写入——compareNewPaths 按两条机械规则判定移动/拆分
        allowNewPaths: (existingCounts, newCounts) => {
          for (const [key, recorded] of existingCounts)
            if ((newCounts.get(key) ?? 0) > recorded) return false
          return compareNewPaths(scanned, existingCounts).errors.length === 0
        },
      })
      console.log(`${TAG} 基线已写入 ${relative(ROOT, BASELINE)}：${n} 个文件`)
    } catch (e) {
      console.error(`${TAG} ${e.message}`)
      process.exit(1)
    }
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
  // 边界（照 lint-tool-schema.mjs:555-564）：文件存在但为空对象 → 报错要求删除（缩空即删基线）
  if (baseline.counts.size === 0) {
    console.error(`${TAG} 基线缩空——删除基线文件与放行分支（缩空即删基线）`)
    process.exit(1)
  }
  const actual = new Map([...scanned].map(([key, d]) => [key, d.commentLines]))
  const errors = compareCountBaseline(actual, baseline.counts)
  const {
    errors: newErrors,
    movedSplit,
    newCount,
    newTotal,
    freedTotal,
  } = compareNewPaths(scanned, baseline.counts)
  errors.push(...newErrors)
  if (movedSplit)
    console.log(
      `${TAG} 新路径 ${newCount} 个、注释行合计 ${newTotal} ≤ 既有基线条目释放量合计 ${freedTotal}，视为移动或拆分放行`,
    )
  if (errors.length > 0) {
    console.error(`${TAG} 违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 新增违规（${scanned.size} 个文件、注释行 ${totalComment} / 非空行 ${totalNonEmpty}、${Date.now() - t0}ms）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  // 单独运行时取 lint 链锁（与并发的 lint-all / lint-selftest 互斥；由 lint-all 拉起时锁在父进程，acquire 为空操作）
  const releaseChainLock = acquireChainLock(ROOT, 'lint-comment-density')
  process.on('exit', releaseChainLock)
  main()
}
