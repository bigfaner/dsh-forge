#!/usr/bin/env node
// 子进程壳包装扫描——Windows 上「包 cmd /c」与「shell 包装不隐藏窗口」会拉起可见的
// cmd.exe 控制台窗口（长命令即黑窗常驻）。以下四类由本零依赖扫描器机械执行（入根 `pnpm lint`）：
//   1. 禁包 cmd 壳：spawn/exec 族首实参为 cmd / cmd.exe / ComSpec，或执行字符串含
//      `cmd /c`、`cmd /k`（含 .exe 变体）。
//   2. shell 包装须隐藏窗口：spawn/exec 族调用的实参区内 `shell` 键取非 false 值时，同一
//      实参区须带 `windowsHide: true`（Windows 上 shell 包装即 cmd.exe /d /s /c 包装）。
//      实参区以调用括号配对界定——类型字面量、数据表、夹具字符串里的 `shell:` 不属调用实参，不判。
//      选项对象经变量间接传入调用时不在实参区内，本规则不覆盖。
//   3. 子进程启动须隐藏窗口：child_process 的启动函数（spawn、exec、execFile、fork 及其 Sync
//      变体）的调用实参区须带 `windowsHide: true`——无控制台的父进程（宿主主进程）每启一个
//      控制台程序即新建一个带窗口的控制台宿主。覆盖三种导入形态：具名导入（含 as 改名）、
//      默认导入（`import childProcess from 'node:child_process'`）与命名空间导入
//      （`import * as cp`）后的成员调用。exec/execSync 自带 cmd 壳，同受本规则约束。
//      选项对象经变量间接传入调用时不在实参区内，本规则一律判违规（严格口径：内联，或行尾豁免）。
//      测试与 e2e 目录（tests/、test/、e2e/、*.test.*、*.spec.*）不在本规则与规则 4 范围——
//      测试进程继承测试运行器的控制台，其子进程随之继承、不新开窗口（2026-12-06 实测零泄漏）；
//      e2e 启动的应用窗口本就应可见。
//      存量违规登记在 lints/lint-shell-spawn.baseline.json（文件级，只减不增：登记文件不再
//      违规即报错，须删条目）。
//   4. 禁 detached 子进程：启动调用的实参区 `detached` 取非 false 值即违规——detached 让子进程
//      脱离父控制台，它此后每启一个控制台程序都各自新开窗口（外层 windowsHide 管不到孙进程）。
// 豁免：行尾 `// shell-spawn-exempt: <理由>`（无等价非壳形态时使用，理由须就地写明）。
// 不能换成成熟开源规则（eslint / typescript-eslint / eslint-plugin-unicorn 均无等价物）：
// 开源生态对子进程的规则面只有「禁用 shell / 禁用特定模块」这类粗粒度禁令，本文件守的是
// Windows 控制台窗口机械——`windowsHide: true` 在场性、detached 脱离控制台、三种导入形态
// 下的成员调用追踪，均无任何开源规则可表达；且规则须按调用括号配对界定实参区、按测试目录
// 豁免、走仓内文件级基线（只减不增），这些是项目方言，成熟规则不承载。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = 'lint-shell-spawn.mjs'
const BASELINE = join(ROOT, 'lints', 'lint-shell-spawn.baseline.json')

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

const MSG_CMD =
  '[shell-spawn-lint] 禁包 cmd 壳：spawn/exec 族不得经 cmd /c、cmd /k 执行（无等价非壳形态时行尾注 // shell-spawn-exempt: <理由>）' // platform-exempt: 本 lint 规则报错文案
const MSG_HIDE =
  '[shell-spawn-lint] shell 包装须隐藏窗口：调用的 shell 选项取非 false 值时同一实参区须带 windowsHide: true（Windows 上 shell 包装即 cmd.exe 包装）' // platform-exempt: 本 lint 规则报错文案
const MSG_CHILD_HIDE =
  '[shell-spawn-lint] 子进程启动须隐藏窗口：child_process 的 spawn/exec 族调用实参区须带 windowsHide: true（无控制台的父进程每启一个控制台程序即弹窗）'
const MSG_DETACHED =
  '[shell-spawn-lint] 禁 detached 子进程：detached 让子进程脱离父控制台，它此后每启一个控制台程序都各自新开窗口并可能残留 OpenConsole（确需独立进程组时行尾注 // shell-spawn-exempt: <理由>）'
/** 从 node:child_process 导入的本地名：`import { a, b as c } from 'child_process'` 与 `const { a } = require(...)` */
const RE_CP_IMPORT =
  /import\s*\{([^}]*)\}\s*from\s*(['"])(?:node:)?child_process\2/g
const RE_CP_REQUIRE =
  /\{([^}]*)\}\s*=\s*require\(\s*(['"])(?:node:)?child_process\2\s*\)/g
/** child_process 的默认/命名空间导入本地名：`import childProcess from 'node:child_process'`、`import * as cp from 'node:child_process'` */
const RE_CP_NAMESPACE =
  /import\s+(?:(?<!\*\s)([A-Za-z_$][\w$]*)\s+|\*\s+as\s+([A-Za-z_$][\w$]*)\s+)from\s*(['"])(?:node:)?child_process\3/g
/** child_process 导出的启动函数（含 Sync 变体） */
const CP_FUNCS = 'spawn|exec|execFile|fork|spawnSync|execSync|execFileSync'
/** 成员调用形态：`cp.spawn(`、`childProcess.execFileSync(` */
const RE_DETACHED = /\bdetached\s*:\s*(?!\s*false\b)\S/
/** 测试与 e2e 路径——规则 3 不判（测试目录，或文件名带 .test. / .spec. 的同目录测试） */
const RE_TEST_PATH = /(?:^|\/)(?:tests?|e2e|__tests__)\//

/** spawn/exec 族调用，首实参为 cmd / cmd.exe / ComSpec */
const RE_CMD_SPAWN =
  /\b[\w$]*(?:spawn|exec|fork)[\w$]*\s*\(\s*(['"])(?:cmd(?:\.exe)?|%ComSpec%|ComSpec)\1/g // platform-exempt: 本 lint 规则正则字面
/** spawn/exec 族调用，首实参表达式含 ComSpec（process.env.ComSpec 及其字面量回落） */
const RE_CMD_COMSPEC =
  /\b[\w$]*(?:spawn|exec|fork)[\w$]*\s*\(\s*[^,()]*?\bComSpec\b/g // platform-exempt: 本 lint 规则正则字面
/** 执行字符串内含 cmd /c | cmd /k（含引号与 .exe 变体） */
const RE_CMD_STRING = /\bcmd(?:\.exe)?['"]?\s+\/[ck]\b/g // platform-exempt: 本 lint 规则正则字面
/** spawn/exec 族调用起点（标识符含 spawn/exec/fork——含 promisify 包装名；regex.exec 等命中无害） */
const RE_CALL = /\b[\w$]*(?:spawn|exec|fork)[\w$]*\s*\(/g
/** 调用实参区内 shell 键取非 false 值 */
const RE_SHELL = /\bshell\s*:\s*(?!\s*false\b)\S/
const RE_HIDE = /\bwindowsHide\s*:\s*true\b/
const RE_EXEMPT = /\/\/\s*shell-spawn-exempt:\s*\S/

/**
 * 注释与字符串剥离（长度保持——偏移与行号不变；换行保留）：行注释到行尾、块注释到闭合。
 * keepStrings=true 保留字符串内容（规则 1 需读执行字符串）；false 把字符串内容置空
 * （规则 2 的括号配对与键名查找不受字符串内字符干扰）。
 */
export function stripForScan(text, keepStrings) {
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
      out += keepStrings ? ch : quote
      i++
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\' && i + 1 < n) {
          out += keepStrings ? text[i] + text[i + 1] : '  '
          i += 2
          continue
        }
        out += keepStrings ? text[i] : blank(text[i])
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

/** 自开括号后起到配对闭括号止的下标（括号计数；未闭合返回 -1） */
function matchBracket(code, open, openCh, closeCh) {
  let depth = 0
  const limit = Math.min(code.length, open + 2000)
  for (let i = open; i < limit; i++) {
    const ch = code[i]
    if (ch === openCh) depth++
    else if (ch === closeCh) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** 调用实参区：自开括号后起到配对闭括号止（括号计数；超长或未闭合时截断） */
export function callArgRegions(code) {
  const out = []
  RE_CALL.lastIndex = 0
  let m
  while ((m = RE_CALL.exec(code)) !== null) {
    const open = m.index + m[0].length - 1
    const end = matchBracket(code, open, '(', ')')
    out.push({
      start: open + 1,
      end: end < 0 ? Math.min(code.length, open + 2000) : end,
    })
  }
  return out
}

/** child_process 的默认/命名空间导入本地名 */
export function childProcessNamespaces(raw) {
  const names = new Set()
  RE_CP_NAMESPACE.lastIndex = 0
  let m
  while ((m = RE_CP_NAMESPACE.exec(raw)) !== null) {
    const local = m[1] ?? m[2]
    if (local !== undefined && !/^\btype\s/.test(m[0])) names.add(local)
  }
  return names
}

/** 指定被调表达式的调用实参区（规则 3 用——别名导入与命名空间成员调用不含 spawn/exec/fork 字样，不走 RE_CALL） */
export function namedCallRegions(code, names, member = false) {
  const out = []
  if (names.size === 0) return out
  const escaped = [...names].map((n) => n.replaceAll('$', '\\$')).join('|')
  const re = member
    ? new RegExp(`\\b(?:${escaped})\\.(?:${CP_FUNCS})\\s*\\(`, 'g')
    : new RegExp(`\\b(${escaped})\\s*\\(`, 'g')
  let m
  while ((m = re.exec(code)) !== null) {
    const open = m.index + m[0].length - 1
    const end = matchBracket(code, open, '(', ')')
    out.push({
      start: open + 1,
      end: end < 0 ? Math.min(code.length, open + 2000) : end,
      callee: m[0].replace(/\s*\($/, ''),
    })
  }
  return out
}

/** 从 child_process 导入的本地函数名（type-only 导入不计） */
export function childProcessLocals(raw) {
  const names = new Set()
  for (const re of [RE_CP_IMPORT, RE_CP_REQUIRE]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(raw)) !== null) {
      for (const part of m[1].split(',')) {
        const local = part
          .trim()
          .split(/\s+as\s+/)
          .pop()
          .trim()
        if (local !== '' && !/^\btype\s/.test(part.trim())) names.add(local)
      }
    }
  }
  return names
}

export function shellSpawnViolations(rel, raw) {
  const out = []
  const lines = raw.split('\n')
  const lineOf = (at) => raw.slice(0, at).split('\n').length
  const exempt = (at) => RE_EXEMPT.test(lines[lineOf(at) - 1] ?? '')
  const withStrings = stripForScan(raw, true)
  const noStrings = stripForScan(raw, false)
  for (const re of [RE_CMD_SPAWN, RE_CMD_COMSPEC, RE_CMD_STRING]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(withStrings)) !== null) {
      if (exempt(m.index)) continue
      out.push(`${rel}:${lineOf(m.index)}: ${MSG_CMD}`)
    }
  }
  const isTest =
    RE_TEST_PATH.test(rel) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel)
  for (const { start, end } of callArgRegions(noStrings)) {
    const region = noStrings.slice(start, end)
    const hit = RE_SHELL.exec(region)
    if (hit !== null && !exempt(start + hit.index) && !RE_HIDE.test(region)) {
      out.push(`${rel}:${lineOf(start + hit.index)}: ${MSG_HIDE}`)
    }
  }
  // 规则 3 与规则 4 的启动调用实参区：具名导入（含 as 改名）+ 默认/命名空间导入的成员调用
  const launchRegions = isTest
    ? []
    : [
        ...namedCallRegions(noStrings, childProcessLocals(raw)),
        ...namedCallRegions(noStrings, childProcessNamespaces(raw), true),
      ]
  for (const { start, end } of launchRegions) {
    const region = noStrings.slice(start, end)
    if (exempt(start)) continue
    if (!RE_HIDE.test(region)) {
      out.push(`${rel}:${lineOf(start)}: ${MSG_CHILD_HIDE}`)
    } else if (
      RE_DETACHED.test(region) &&
      !exempt(start + region.search(/\bdetached\b/))
    ) {
      out.push(
        `${rel}:${lineOf(start + region.search(/\bdetached\b/))}: ${MSG_DETACHED}`,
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

function loadBaseline() {
  let text
  try {
    text = readFileSync(BASELINE, 'utf8')
  } catch {
    return new Set()
  }
  return new Set(JSON.parse(text).files ?? [])
}

function main() {
  const errors = []
  const baseline = loadBaseline()
  const stillViolating = new Set()
  let scanned = 0
  for (const dir of SCAN_DIRS) {
    for (const p of walk(join(ROOT, dir))) {
      if (basename(p) === SELF) continue // 规则源码自身含规则文本
      scanned++
      const rel = relative(ROOT, p).replaceAll('\\', '/')
      for (const e of shellSpawnViolations(rel, readFileSync(p, 'utf8'))) {
        if (e.includes(MSG_CHILD_HIDE) && baseline.has(rel)) {
          stillViolating.add(rel)
          continue
        }
        errors.push(e)
      }
    }
  }
  for (const rel of baseline) {
    if (!stillViolating.has(rel))
      errors.push(
        `${rel}: [shell-spawn-lint] 基线缩空——该文件已无「子进程启动须隐藏窗口」违规，删去基线条目`,
      )
  }
  if (errors.length > 0) {
    console.error(`[shell-spawn-lint] ${errors.length} 处违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `[shell-spawn-lint] 0 违规（${scanned} 个文件扫描：禁包 cmd 壳 + shell 包装须隐藏窗口 + 子进程启动须隐藏窗口 + 禁 detached 子进程）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main()
