#!/usr/bin/env node
// 注释内任务号/排查编号拦截——注释里写 disc-N / fix-N / N-x / C-x / E-x / 台账与 bug 编号已两次
// 复发（R6 清过一轮、性能批又新引入），文字约定拦不住，按 AGENTS §1.11 沉淀机械拦截。
// 生态核实（2026-12-20）：oxlint / eslint 均无现成规则可表达「注释文本 + 项目专有词表」——
// banned-strings 与 eslint-plugin-regex 只覆盖字符串字面量与标识符，eslint AST 不含注释节点，
// no-restricted-syntax 无法锚定注释区间；故自写本 lint（受保护文件，用户 2026-12-20 批准新增）。
// 匹配面（只在注释内——行注释与块注释含 JSDoc；字符串里的 local_id 数据字面量如 'disc-1'
// 不属注释，不报）：注释区间复用 lint-comment-density 的 collectCommentSpans（TS 经典扫描器，
// 正则与模板字面量边界经既有判例钉死），不自写手剥器。
//   1. disc-\d+ / fix-\d+（任务 local_id 形态）
//   2. N-\d+ / C-\d+ / E-\d+（排查编号，编号后不跟字母数字）
//   3. 台账/bug 上下文词后的 8 位十六进制编号（台账/bug 编号须带上下文词，裸十六进制不判——
//      避免误伤注释里的普通哈希与地址示例）
// 处置口径：剥离编号、保留语义子句；编号追查走台账工具，不落注释。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectCommentSpans, loadTs } from './lint-comment-density.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = 'lint-comment-task-id.mjs'
const TAG = '[task-id-lint]'

const SCAN_DIRS = [
  'scripts',
  'plugins',
  'apps',
  'lib',
  'packages',
  'e2e',
  'tests',
  'lints',
]
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'release',
  'coverage',
  '.git',
  '.vite',
])
const EXTS = new Set(['.ts', '.tsx', '.mts', '.mjs', '.cjs', '.js'])

/** 任务 local_id 形态：disc-N / fix-N */
const RE_LOCAL_ID = /\b(?:disc|fix)-\d+\b/g
/** 排查编号：N-x / C-x / E-x（编号后不跟字母数字，排除 N-1a 这类非编号连写） */
const RE_INVESTIGATE_ID = /\b[NCE]-\d+(?![\w])/g
/** 台账/bug 编号：上下文词 + 8 位十六进制 */
const RE_LEDGER_ID = /\b(?:bug|台账)\s*[:：]?\s*[0-9a-f]{8}\b/g

/** 单条注释文本内的命中列表（含匹配文本与原文内偏移） */
function hitsInComment(commentText, offsetInRaw) {
  const out = []
  for (const re of [RE_LOCAL_ID, RE_INVESTIGATE_ID, RE_LEDGER_ID]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(commentText)) !== null) {
      out.push({ text: m[0], offset: offsetInRaw + m.index })
    }
  }
  return out
}

/** 单文件违规行：`${rel}:${line}: ${TAG} ...` */
export function commentTaskIdViolations(rel, raw, ts = loadTs()) {
  const out = []
  const lineOf = (at) => raw.slice(0, at).split('\n').length
  for (const [start, end] of collectCommentSpans(raw, ts)) {
    for (const hit of hitsInComment(raw.slice(start, end), start)) {
      out.push(
        `${rel}:${lineOf(hit.offset)}: ${TAG} 注释含任务号/排查编号「${hit.text}」——剥编号保语义，编号追查走台账工具不落注释`,
      )
    }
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
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    let stat
    try {
      stat = statSync(p)
    } catch {
      continue
    }
    if (stat.isDirectory()) yield* walk(p)
    else if (EXTS.has(extname(name))) yield p
  }
}

/** 仓库根级受管文件（R10 评审补面：vitest.config.ts 等根级配置文件此前漏检） */
function* walkRootFiles() {
  let entries
  try {
    entries = readdirSync(ROOT, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isFile() && EXTS.has(extname(entry.name)))
      yield join(ROOT, entry.name)
  }
}

function main() {
  const ts = loadTs()
  const errors = []
  let scanned = 0
  const scanFile = (p) => {
    if (basename(p) === SELF) return // 规则源码自身含规则文本
    scanned++
    const rel = relative(ROOT, p).replaceAll('\\', '/')
    errors.push(...commentTaskIdViolations(rel, readFileSync(p, 'utf8'), ts))
  }
  for (const p of walkRootFiles()) scanFile(p)
  for (const dir of SCAN_DIRS) {
    for (const p of walk(join(ROOT, dir))) scanFile(p)
  }
  if (errors.length > 0) {
    console.error(`${TAG} ${errors.length} 处违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 违规（${scanned} 个文件扫描：注释内 disc-N/fix-N/N-x/C-x/E-x/台账与 bug 编号）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main()
