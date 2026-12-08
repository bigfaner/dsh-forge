#!/usr/bin/env node
// 平台专有写法扫描——脚本须全平台通用：平台专有命令字面与路径大小写归一只允许出现在
// win32 判分支内，反斜杠分隔的路径字面一律不写（路径拼接经 node:path）。三条规则机械执行
// （入根 `pnpm lint`）：
//   1. 平台专有命令字面：cmd、cmd.exe、ComSpec、conhost.exe、taskkill、tasklist、icacls、
//      where.exe、reg.exe、wmic、chcp、powershell、pwsh、Get-CimInstance、Stop-Process、
//      Get-Process 等（含 .exe 变体），按词边界、大小写敏感，出现在 win32 判分支之外即违规。
//   2. 路径大小写归一：toLowerCase / toUpperCase / localeCompare 调用出现在 win32 判分支之外
//      即违规。纯文本无法判定接收者是不是路径，全量命中 + 行尾豁免兜底——豁免的放行是
//      白纸黑字的，启发式的漏判是静默的。
//   3. 反斜杠路径字面：字符串字面量里的 `\\` 转义前后被路径形字符（字母数字 . : - _）夹持
//      即违规；本规则不看 win32 分支，行尾豁免是唯一出口。正则字面量与字符类（正则内容
//      置空，不进扫描）、单个反斜杠字符（`\\` 后接非路径字符）、分隔符归一（`'\\'`）、
//      正则转义（`\d` 等单反斜杠）不算。
// win32 判分支只认三种守卫形态：`if (… === 'win32') { … }` 块、`… === 'win32' ? a : b` 的
// a 支、`… === 'win32' && <表达式>` 的右 operand（至行末）。认不出的一律视为分支外报出
// （fail-closed）。`!== 'win32'` 取反形态、switch (process.platform) 不识别。
// 已知识别盲区（命中即报，改写成可识别形态或加行尾豁免）：
//   - shebang 行（`#!`，仅文件首行）按注释置空，不参与三条规则扫描（bug 0213a160 修复）；
//   - 提前 return：`if (p !== 'win32') return` 之后的函数体是事实上的 win32 区，不识别；
//   - 判断结果存变量后再用：`const isWin = p === 'win32'; if (isWin)` 不识别；
//   - 函数体在分支外但只被分支内调用：静态不可见，判违规；
//   - UNC 前缀字面（`\\\\server\\share`）因夹持判定不含反斜杠而漏过，不在覆盖面。
// 豁免：行尾 `// platform-exempt: <理由>`，只放行该注所在行命中的那一条违规。
// 不能换成成熟开源规则（oxlint / eslint / typescript-eslint / eslint-plugin-unicorn 均无等价物）：
// 开源生态没有「平台专有写法须在判分支内」这类规则；分支识别需要轻量词法区间分析（括号配对 +
// 三元深度计数），规则引擎的 AST 规则做不了「字符串命令面扫描 + 行级豁免 + 区间判定」的组合，
// 这些是项目方言，成熟规则不承载。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = 'lint-platform.mjs'
const EXEMPT_TAG = '// platform-exempt:'

/** 规则 1 名单：平台专有命令字面（大小写敏感，词边界匹配） */
const COMMAND_TOKENS = [
  'cmd',
  'cmd.exe',
  'ComSpec',
  'conhost.exe',
  'taskkill',
  'tasklist',
  'icacls',
  'where.exe',
  'reg.exe',
  'wmic',
  'chcp',
  'powershell',
  'powershell.exe',
  'pwsh',
  'pwsh.exe',
  'Get-CimInstance',
  'Stop-Process',
  'Get-Process',
]
const RE_COMMANDS = new RegExp(
  COMMAND_TOKENS.map((t) => `\\b${t.replaceAll('.', '\\.')}\\b`).join('|'),
  'g',
)
/** 规则 2：路径大小写归一调用 */
const RE_CASE_NORM = /\.(?:toLowerCase|toUpperCase)\(\)|\.localeCompare\(/g
/** 规则 3：字符串内容里的 `\\` 转义对 */
const RE_BACKSLASH_PAIR = /\\\\/g
/** 路径形字符：反斜杠转义前后同时为路径形才判路径字面 */
const RE_PATHLIKE = /[A-Za-z0-9_.:-]/
/** win32 守卫：恒等比较写法（取反形态 !== 不匹配） */
const RE_WIN32_GUARD = /===\s*'win32'/g
const RE_WIN32_LITERAL = /'win32'/g
const RE_GUARD_CHECK = /===\s*'win32'/
const RE_IF = /\bif\s*\(/g
const RE_WIN32_AND = /===\s*'win32'\s*&&/g
/** 正则字面量起点判定：这些关键字之后的 `/` 是正则而非除号 */
const RE_KEYWORD_BEFORE_REGEX =
  /(?:return|typeof|instanceof|in|of|new|delete|void|do|else|case|yield|await|throw)$/

/**
 * 扫描视图（长度保持，偏移与原文对齐）：text 保留字符串内容（规则 1/3 读它），code 把字符串
 * 内容也置空但保留引号（区间判定用）。注释与正则字面量在两个视图里都置空。
 * 不复用 lint-shell-spawn 的 stripForScan：它不识别正则字面量，字符类里的引号（如 `(['"])`）
 * 会被当成字符串起点吞掉后续注释与豁免行，产生成片幻影命中——本规则的豁免行恰与正则字面
 * 相邻，必须先正确剥掉注释才能成立。正则起点按「前导字符/关键字」启发式识别，除号形态
 * （`a / b`、`) / 2`）不误判；未闭合的正则视为起点误判，整体回退为普通字符。
 */
function scanViews(raw) {
  const blank = (ch) => (ch === '\n' ? '\n' : ' ')
  let text = ''
  let code = ''
  let i = 0
  const n = raw.length
  const isRegexStart = () => {
    let j = code.length - 1
    while (j >= 0 && /\s/.test(code[j])) j--
    if (j < 0) return true
    if ('([{=,:;!&|?+-*%~^<>'.includes(code[j])) return true
    return RE_KEYWORD_BEFORE_REGEX.test(code.slice(0, j + 1))
  }
  while (i < n) {
    const ch = raw[i]
    const next = raw[i + 1]
    if (ch === '#' && next === '!' && i === 0) {
      // shebang 行（`#!` 不是注释语法，但不扫）：按行注释置空。
      // Root cause（bug 0213a160）：此前落到普通字符分支，`#!/usr/bin/…` 的首个 `/` 前导为 `!`，
      // 命中 isRegexStart 被当正则起点，向后吃到后续字符串里的下一个 `/` 才闭合——引号配对
      // 整体漂移，win32 判分支区间错判，分支内的大小写归一被误报为分支外。
      while (i < n && raw[i] !== '\n') {
        text += ' '
        code += ' '
        i++
      }
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < n && raw[i] !== '\n') {
        text += ' '
        code += ' '
        i++
      }
      continue
    }
    if (ch === '/' && next === '*') {
      text += '  '
      code += '  '
      i += 2
      while (i < n && !(raw[i] === '*' && raw[i + 1] === '/')) {
        text += blank(raw[i])
        code += blank(raw[i])
        i++
      }
      if (i < n) {
        text += '  '
        code += '  '
        i += 2
      }
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      text += quote
      code += quote
      i++
      while (i < n && raw[i] !== quote) {
        if (raw[i] === '\\' && i + 1 < n) {
          text += raw[i] + raw[i + 1]
          code += '  '
          i += 2
          continue
        }
        text += raw[i]
        code += blank(raw[i])
        i++
      }
      if (i < n) {
        text += quote
        code += quote
        i++
      }
      continue
    }
    if (ch === '/' && isRegexStart()) {
      // 正则字面量：内容置空（含转义与字符类），长度保持；未闭合则回退为普通字符
      const from = i
      let cls = false
      let closed = false
      i++
      while (i < n) {
        const c = raw[i]
        if (c === '\\') {
          text += '  '
          code += '  '
          i += 2
          continue
        }
        if (c === '[') cls = true
        else if (c === ']') cls = false
        else if (c === '/' && !cls) {
          text += ' '
          code += ' '
          i++
          closed = true
          break
        }
        text += blank(c)
        code += blank(c)
        i++
      }
      if (closed) continue
      text = text.slice(0, from) + '/'
      code = code.slice(0, from) + '/'
      i = from + 1
      continue
    }
    text += ch
    code += ch
    i++
  }
  return { text, code }
}

/**
 * win32 判分支的源码区间（fail-closed：只认三种守卫形态，认不出一律视为分支外）。
 * 在字符串置空的 code 视图上判定——字符串内的 { ? : 对括号配对与三元深度天然免疫；
 * 守卫字面 `'win32'` 从 text 视图原位拼回（区间判定需要它，且不含配对字符）。
 * 返回 [start, end) 偏移区间列表（与原文偏移对齐，视图长度保持）。
 */
function win32Regions(text, code) {
  let guardView = code
  RE_WIN32_LITERAL.lastIndex = 0
  let hit
  while ((hit = RE_WIN32_LITERAL.exec(text)) !== null) {
    guardView =
      guardView.slice(0, hit.index) +
      hit[0] +
      guardView.slice(hit.index + hit[0].length)
  }
  const regions = []
  // 形态 1：if 块——条件含 win32 恒等比较时，块体记为 win32 区
  RE_IF.lastIndex = 0
  let m
  while ((m = RE_IF.exec(guardView)) !== null) {
    const open = m.index + m[0].length - 1
    const condClose = matchBracket(guardView, open, '(', ')')
    if (condClose < 0) continue
    RE_GUARD_CHECK.lastIndex = 0
    if (!RE_GUARD_CHECK.test(guardView.slice(open, condClose))) continue
    let brace = condClose + 1
    while (brace < guardView.length && /\s/.test(guardView[brace])) brace++
    if (guardView[brace] !== '{') continue
    const close = matchBracket(guardView, brace, '{', '}')
    if (close < 0) continue
    regions.push([brace + 1, close])
    RE_IF.lastIndex = brace + 1 // 块体内继续扫（嵌套 if）
  }
  // 形态 2：三元 a 支——守卫后紧跟 `?`，a 支到同深度配对 `:` 止
  RE_WIN32_GUARD.lastIndex = 0
  while ((m = RE_WIN32_GUARD.exec(guardView)) !== null) {
    let q = m.index + m[0].length
    while (q < guardView.length && /\s/.test(guardView[q])) q++
    if (guardView[q] !== '?') continue
    const colon = matchTernaryColon(guardView, q)
    if (colon > 0) regions.push([q + 1, colon])
  }
  // 形态 3：`=== 'win32' && <表达式>`——右 operand 到行末
  RE_WIN32_AND.lastIndex = 0
  while ((m = RE_WIN32_AND.exec(guardView)) !== null) {
    const lineEnd = guardView.indexOf('\n', m.index)
    regions.push([
      m.index + m[0].length,
      lineEnd < 0 ? guardView.length : lineEnd,
    ])
  }
  return regions
}

/** 自 open 起到配对闭括号止的下标（计数；未闭合返回 -1） */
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

/** 三元 `?` 的同深度配对 `:`（括号/花括号/嵌套三元计数；语句断处未配对返回 -1） */
function matchTernaryColon(code, question) {
  let paren = 0
  let ternary = 0
  const limit = Math.min(code.length, question + 2000)
  for (let i = question + 1; i < limit; i++) {
    const ch = code[i]
    if ('([{'.includes(ch)) paren++
    else if (')]}'.includes(ch)) paren--
    else if (ch === '?') ternary++
    else if (ch === ':') {
      if (ternary > 0) ternary--
      else if (paren === 0) return i
    } else if (paren === 0 && ternary === 0 && (ch === ';' || ch === '\n')) {
      return -1 // 同深度语句已断，后面没有配对冒号
    }
  }
  return -1
}

/** 字符串内容扫描段：引号定界内保留原文（正则字面量与字符类已置空，天然不进段；含模板字面量） */
function stringSegments(text) {
  const segs = []
  const re =
    /'([^'\\\n]*(?:\\.[^'\\\n]*)*)'|"([^"\\\n]*(?:\\.[^"\\\n]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`/g
  let m
  while ((m = re.exec(text)) !== null) segs.push(m)
  return segs
}

/** 规则 3：字符串内容里的 `\\` 转义前后被路径形字符夹持 */
function backslashPathHits(text) {
  const hits = []
  for (const seg of stringSegments(text)) {
    const content = seg[1] ?? seg[2] ?? seg[3] ?? ''
    const base = seg.index + seg[0].indexOf(content)
    RE_BACKSLASH_PAIR.lastIndex = 0
    let m
    while ((m = RE_BACKSLASH_PAIR.exec(content)) !== null) {
      const before = content[m.index - 1]
      const after = content[m.index + 2]
      if (RE_PATHLIKE.test(before ?? '') && RE_PATHLIKE.test(after ?? '')) {
        hits.push(base + m.index)
      }
    }
  }
  return hits
}

/** 判定核心（纯函数）：输入相对路径与源码文本，输出违例列表 */
export function platformViolations(rel, raw) {
  const out = []
  const lines = raw.split('\n')
  const lineOf = (at) => raw.slice(0, at).split('\n').length
  const exempt = (at) => (lines[lineOf(at) - 1] ?? '').includes(EXEMPT_TAG)
  const { text, code } = scanViews(raw)
  const inWin32 = (at) =>
    win32Regions(text, code).some(([s, e]) => at >= s && at < e)

  // 规则 1 只扫字符串内容（命令以 spawn 实参字符串形态出现；代码标识符 cmd 不是命令字面）
  let m
  for (const seg of stringSegments(text)) {
    const content = seg[1] ?? seg[2] ?? seg[3] ?? ''
    const base = seg.index + seg[0].indexOf(content)
    RE_COMMANDS.lastIndex = 0
    while ((m = RE_COMMANDS.exec(content)) !== null) {
      const at = base + m.index
      if (exempt(at)) continue
      if (inWin32(at)) continue
      out.push({
        rule: 'platform-command',
        rel,
        line: lineOf(at),
        message: `平台专有命令字面「${m[0]}」须位于 win32 判分支内（认不出的分支形态视为分支外；无等价写法时行尾注 ${EXEMPT_TAG} <理由>）`,
      })
    }
  }
  RE_CASE_NORM.lastIndex = 0
  while ((m = RE_CASE_NORM.exec(text)) !== null) {
    if (exempt(m.index)) continue
    if (inWin32(m.index)) continue
    out.push({
      rule: 'case-normalization',
      rel,
      line: lineOf(m.index),
      message: `路径大小写归一「${m[0]}」须位于 win32 判分支内（非路径用途行尾注 ${EXEMPT_TAG} <理由>）`,
    })
  }
  for (const at of backslashPathHits(text)) {
    if (exempt(at)) continue
    out.push({
      rule: 'backslash-path',
      rel,
      line: lineOf(at),
      message: `反斜杠分隔的路径字面（本规则不看分支，行尾注 ${EXEMPT_TAG} <理由> 是唯一出口；路径拼接经 node:path）`,
    })
  }
  return out
}

/** lints/ 平铺一层 + scripts/ 递归 */
function* scanTargets(dir) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    const p = join(dir, name)
    let stat
    try {
      stat = statSync(p)
    } catch {
      continue
    }
    if (stat.isDirectory()) yield* scanTargets(p)
    else if (extname(name) === '.mjs') yield p
  }
}

function main() {
  const errors = []
  let scanned = 0
  for (const p of scanTargets(join(ROOT, 'lints'))) {
    if (basename(p) === SELF) continue // 规则源码自身含规则文本
    scanned++
    const rel = relative(ROOT, p).replaceAll('\\', '/')
    errors.push(...platformViolations(rel, readFileSync(p, 'utf8')))
  }
  for (const p of scanTargets(join(ROOT, 'scripts'))) {
    scanned++
    const rel = relative(ROOT, p).replaceAll('\\', '/')
    errors.push(...platformViolations(rel, readFileSync(p, 'utf8')))
  }
  if (errors.length > 0) {
    console.error(`[platform-lint] ${errors.length} 处违规：`)
    for (const e of errors) console.error(`  ${e.rel}:${e.line}: ${e.message}`)
    process.exit(1)
  }
  console.log(
    `[platform-lint] 0 违规（${scanned} 个文件扫描：平台专有命令字面与路径大小写归一须在 win32 判分支内 + 不写反斜杠路径字面）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main()
