#!/usr/bin/env node
// 受保护文件哈希基线（spec §2.2 枚举规则、§2.5 检查完整语义；设计 §A）：
//   检查入口：按枚举规则列出磁盘受保护文件，与基线键做集合差（磁盘多出即新增、基线多出即删除），
//   逐文件比对 sha256，再核对每条目的批准复述三字段（question/answer/date 任一缺失或为空即红）；
//   基线文件缺失、不可解析、version !== 1 均即红。失败按新增/缺失/哈希不符/缺复述分组逐条列出。
//   --update 入口：读 --approval 指向的临时 JSON（按文件逐条 { file, question, answer }），
//   对每个新增或哈希变化的条目都要求有对应复述，缺任一即拒绝且不写任何文件（CLI 退出 2）；
//   复述指向未变化文件同样拒绝（防拼错文件名被静默忽略）。
// 受保护文件枚举：lints/ 平铺一层全部 *.mjs、tests/structure/ 平铺一层 lint-baseline*.test.ts、
//   仓库根匹配 oxlint.config.* / prettier.config.* / .prettierrc* / eslint.config.* /
//   .oxlintrc* / .prettierignore。键一律 POSIX 相对路径；*.baseline.json 不在枚举面。
// 保证边界（如实，不夸大）：本检查机械保证「lint 变了而基线没更新就红」；agent 改完 lint 顺手
//   重算基线并编造复述仍可绕过——批准是否真实发生过，靠基线里的批准复述与「agent 不得直接合
//   main」的人工评审承担（AGENTS §1.11 口径）。
// 全部纯函数带 root 参数，不硬编码仓库根；只有命令行入口固定根目录。
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASELINE_VERSION = 1
const TAG = '[baseline-lint]'
/** 基线文件相对仓库根的 POSIX 路径（枚举面只收 .mjs 与 .test.ts，基线自身不会入键） */
export const BASELINE_REL = 'lints/lint-baseline.json'

const ROOT_PATTERNS = [
  /^oxlint\.config\..*$/,
  /^prettier\.config\..*$/,
  /^\.prettierrc.*$/,
  /^eslint\.config\..*$/,
  /^\.oxlintrc.*$/,
  /^\.prettierignore$/,
]

/** 目录平铺一层列举；目录不存在视为空集（其缺位由「基线登记文件不存在」红线兜住） */
function listDirFlat(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/** 按 spec §2.2 枚举规则列出全部受保护文件（POSIX 相对键，排序保证基线键序确定） */
export function enumerateProtectedFiles(root) {
  const files = []
  for (const e of listDirFlat(join(root, 'lints')))
    if (e.isFile() && e.name.endsWith('.mjs')) files.push(`lints/${e.name}`)
  for (const e of listDirFlat(join(root, 'tests', 'structure')))
    if (e.isFile() && /^lint-baseline.*\.test\.ts$/.test(e.name))
      files.push(`tests/structure/${e.name}`)
  for (const e of listDirFlat(root))
    if (e.isFile() && ROOT_PATTERNS.some((re) => re.test(e.name)))
      files.push(e.name)
  return files.sort()
}

/** 单文件 sha256（字节流），小写十六进制 */
export function hashFile(absPath) {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex')
}

/**
 * 对给定相对键逐文件求哈希；基线登记但磁盘不存在的键收入 missing（不作哈希）。
 * relPaths 允许重复，结果按键去重。
 */
export function hashAll(root, relPaths) {
  const hashes = new Map()
  const missing = []
  for (const rel of new Set(relPaths)) {
    try {
      hashes.set(rel, hashFile(join(root, rel)))
    } catch {
      missing.push(rel)
    }
  }
  return { hashes, missing: missing.sort() }
}

/** 读基线：文件缺失或 JSON.parse 失败即抛（调用方转非零退出；version 门由 runCheck 判） */
export function loadBaseline(root) {
  const parsed = JSON.parse(readFileSync(join(root, BASELINE_REL), 'utf8'))
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof parsed.files !== 'object' ||
    parsed.files === null
  )
    throw new Error('基线结构非法：缺少 files 对象')
  return { version: parsed.version, files: parsed.files }
}

/** 集合差 + 哈希比对（spec §2.5）：actualHashes 的键为磁盘实存文件的哈希 */
export function compareBaseline(baselineFiles, actualHashes) {
  const baselineKeys = new Set(Object.keys(baselineFiles))
  const added = []
  const mismatched = []
  for (const [rel, sha] of actualHashes) {
    if (!baselineKeys.has(rel)) added.push(rel)
    else if (baselineFiles[rel].sha256 !== sha) mismatched.push(rel)
  }
  const removed = [...baselineKeys].filter((rel) => !actualHashes.has(rel))
  return {
    added: added.sort(),
    removed: removed.sort(),
    mismatched: mismatched.sort(),
  }
}

/** 批准复述校验：approved 三字段（question/answer/date）任一缺失或为空的键列表 */
export function findMissingApprovals(baseline) {
  const bad = []
  for (const [rel, entry] of Object.entries(baseline.files)) {
    const a = entry?.approved
    const ok =
      typeof a === 'object' &&
      a !== null &&
      typeof a.question === 'string' &&
      a.question.trim() !== '' &&
      typeof a.answer === 'string' &&
      a.answer.trim() !== '' &&
      typeof a.date === 'string' &&
      a.date.trim() !== ''
    if (!ok) bad.push(rel)
  }
  return bad.sort()
}

/** 检查完整语义的一次编排：红类分组返回；基线缺失/不可解析/version 不符折入 error */
export function runCheck(root) {
  let baseline
  try {
    baseline = loadBaseline(root)
  } catch (e) {
    return { ok: false, error: `基线不可用（${BASELINE_REL}）：${e.message}` }
  }
  if (baseline.version !== BASELINE_VERSION)
    return {
      ok: false,
      error: `基线 version=${baseline.version}，脚本要求 ${BASELINE_VERSION}——基线格式演进必须经批准流程`,
    }
  const enumerated = enumerateProtectedFiles(root)
  const { hashes, missing } = hashAll(root, [
    ...enumerated,
    ...Object.keys(baseline.files),
  ])
  const { added, removed, mismatched } = compareBaseline(baseline.files, hashes)
  const unapproved = findMissingApprovals(baseline)
  const ok =
    added.length === 0 &&
    removed.length === 0 &&
    mismatched.length === 0 &&
    unapproved.length === 0 &&
    missing.length === 0
  return { ok, added, removed, mismatched, missing, unapproved }
}

/**
 * --update 本体：approvals 为逐条 { file, question, answer }（date 由本函数落当日）。
 * 每个新增或哈希变化的条目都须有对应复述；缺任一、复述指向未变化文件、或基线不可解析，
 * 均拒绝且不写任何文件。返回 { ok: false, reason }（CLI 转 exit 2）。
 */
export function updateBaseline(root, approvals) {
  let baseline
  try {
    baseline = loadBaseline(root)
  } catch {
    baseline = { version: BASELINE_VERSION, files: {} } // 首次建立：基线尚不存在
  }
  if (baseline.version !== BASELINE_VERSION)
    return {
      ok: false,
      reason: `基线 version=${baseline.version} ≠ ${BASELINE_VERSION}，拒绝写入`,
    }
  const enumerated = enumerateProtectedFiles(root)
  const { hashes, missing } = hashAll(root, [
    ...enumerated,
    ...Object.keys(baseline.files),
  ])
  if (missing.length > 0)
    return {
      ok: false,
      reason: `基线登记文件在磁盘不存在，先处理删除再更新：${missing.join('、')}`,
    }
  const approvalByFile = new Map(approvals.map((a) => [a.file, a]))
  const changed = [...hashes].filter(
    ([rel, sha]) => baseline.files[rel]?.sha256 !== sha,
  )
  const lacking = changed
    .filter(([rel]) => {
      const a = approvalByFile.get(rel)
      return (
        a === undefined ||
        typeof a.question !== 'string' ||
        a.question.trim() === '' ||
        typeof a.answer !== 'string' ||
        a.answer.trim() === ''
      )
    })
    .map(([rel]) => rel)
  if (lacking.length > 0)
    return {
      ok: false,
      reason: `以下新增/哈希变化条目缺批准复述（question/answer 逐字必填），未写入：${lacking.join('、')}`,
    }
  const stray = approvals
    .map((a) => a.file)
    .filter((file) => !changed.some(([rel]) => rel === file))
  if (stray.length > 0)
    return {
      ok: false,
      reason: `复述指向未变化或未登记的文件，拒绝写入（防拼错被静默忽略）：${stray.join('、')}`,
    }
  const date = new Date().toISOString().slice(0, 10)
  const files = { ...baseline.files }
  for (const [rel, sha] of changed) {
    const a = approvalByFile.get(rel)
    files[rel] = {
      sha256: sha,
      approved: { question: a.question, answer: a.answer, date },
    }
  }
  const out = {
    version: BASELINE_VERSION,
    comment:
      '受保护文件哈希基线：由 lints/lint-baseline.mjs --update 生成；键 = POSIX 相对仓库根路径；*.baseline.json 与 scripts/ 下文件不在枚举面。',
    files,
  }
  writeFileSync(
    join(root, BASELINE_REL),
    `${JSON.stringify(out, null, 2)}\n`,
    'utf8',
  )
  return {
    ok: true,
    written: Object.keys(files).length,
    changed: changed.length,
  }
}

// —— 命令行入口（唯一固定仓库根的位置） ——

function printGroups(result) {
  const groups = [
    ['新增（磁盘多出、基线未登记）', result.added],
    ['删除（基线登记、磁盘不存在）', [...result.removed, ...result.missing]],
    ['哈希不符（内容被改）', result.mismatched],
    ['缺批准复述', result.unapproved],
  ]
  let count = 0
  for (const [title, list] of groups) {
    if (list.length === 0) continue
    count += list.length
    console.error(`${TAG} ${title}（${list.length}）：`)
    for (const rel of list) console.error(`  ${rel}`)
  }
  return count
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const updateIndex = process.argv.indexOf('--update')
  if (updateIndex !== -1) {
    const approvalIndex = process.argv.indexOf('--approval')
    const approvalFile =
      approvalIndex !== -1 ? process.argv[approvalIndex + 1] : undefined
    if (approvalFile === undefined || approvalFile === '')
      usageExit(
        '--update 须带 --approval <临时 JSON：按文件逐条 { file, question, answer }>（批准复述逐字入基线）',
      )
    let approvals
    try {
      approvals = JSON.parse(readFileSync(approvalFile, 'utf8'))
    } catch (e) {
      usageExit(`--approval 文件不可读或不可解析：${e.message}`)
    }
    if (!Array.isArray(approvals))
      usageExit('--approval 文件须为逐条 { file, question, answer } 的数组')
    const result = updateBaseline(root, approvals)
    if (!result.ok) {
      console.error(`${TAG} ${result.reason}`)
      process.exit(2)
    }
    console.log(
      `${TAG} 基线已更新：${result.changed} 条新增/变化已复述登记，共 ${result.written} 条`,
    )
    return
  }
  const result = runCheck(root)
  if (!result.ok) {
    if (result.error !== undefined) console.error(`${TAG} ${result.error}`)
    else {
      const n = printGroups(result)
      console.error(`${TAG} ${n} 条违规：受保护文件与基线不一致`)
    }
    process.exit(1)
  }
  console.log(
    `${TAG} 基线一致（${enumerateProtectedFiles(root).length} 个受保护文件：哈希与批准复述全部核对通过）`,
  )
}

function usageExit(message) {
  console.error(`${TAG} ${message}`)
  process.exit(2)
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main()
