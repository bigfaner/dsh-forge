#!/usr/bin/env node
// 随包专家档案（plugins/*/experts/*.md）形制机检。
// 档案 frontmatter 只有唯一一种写法（逐键单行、固定键序、数组一律行内），所以按行语法检查，
// 不引入第二个 YAML 解析器——运行时解析器见 plugins/expert-squad/host/store/frontmatter.ts。
// 工具名是否在宿主注册不在本检：官方工具名无法从仓内推导，运行时与宿主注册名求交。
// 规则：
//   1. frontmatter：起于首字节 ---，必需键 name/title/description/tools/skills 按序各一行，
//      可选键 model/provider/reasoning 续在其后；标量键的值须单行无结构符（`: ` 与 ` #`），不得用块/引号标量
//   2. name = 文件名；工具与技能名 = 单个名称且不重复；tools 非空
//   3. description 不超过 120 字（选人依据）
//   4. 正文：非空，含「职责 / 边界 / 信条」三个二级小节且有序
//   5. 文件卫生：UTF-8 无 BOM、无替换字符、LF、无行尾空白、文件尾恰一个换行
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TAG = '[expert-archives-lint]'
const REQUIRED_KEYS = ['name', 'title', 'description', 'tools', 'skills']
const OPTIONAL_KEYS = ['model', 'provider', 'reasoning']
export const DESCRIPTION_MAX = 120
const REASONING_VALUES = ['low', 'medium', 'high']
const REQUIRED_SECTIONS = ['职责', '边界', '信条']
const IDENT = /^[a-z][a-z0-9_]*$/
const KEY_NAME = /^[a-z][a-z0-9-]*$/
const NON_PLAIN_SCALAR = /(: | #|^[|>&*!`'{%@])/

function splitArchive(raw) {
  if (!raw.startsWith('---\n')) return undefined
  const end = raw.indexOf('\n---\n', 4)
  if (end === -1) return undefined
  return { lines: raw.slice(4, end).split('\n'), body: raw.slice(end + 5) }
}

function splitInlineList(value, rel, key, out) {
  const inner = /^\[(.*)\]$/.exec(value)
  if (inner === null) {
    out.push(`${rel}: frontmatter ${key} 须为行内数组「[a, b]」`)
    return []
  }
  const itemForm = key === 'tools' ? IDENT : KEY_NAME
  const label = key === 'tools' ? '工具名' : '技能名'
  const items =
    inner[1].trim() === '' ? [] : inner[1].split(',').map((s) => s.trim())
  const seen = new Set()
  for (const item of items) {
    if (!itemForm.test(item)) {
      out.push(`${rel}: frontmatter ${key} ${label}「${item}」不是单个名称`)
    } else if (seen.has(item)) {
      out.push(`${rel}: frontmatter ${key} ${label}「${item}」重复`)
    }
    seen.add(item)
  }
  return items
}

/** 单份档案的违规列表；fileStem = 文件名去扩展名，用于 name 一致性判据。 */
export function expertArchiveViolations(rel, raw, fileStem) {
  const out = []
  if (raw.charCodeAt(0) === 0xfeff) out.push(`${rel}: 文件带 UTF-8 BOM`)
  if (raw.includes('\uFFFD')) out.push(`${rel}: 文件含替换字符（编码损坏痕迹）`)
  if (raw.includes('\r')) out.push(`${rel}: 文件含 CR（行尾须为 LF）`)
  const trailing = raw.split('\n').findIndex((line) => /[ \t]+$/.test(line))
  if (trailing !== -1) out.push(`${rel}:${trailing + 1}: 行尾空白`)
  if (!raw.endsWith('\n') || raw.endsWith('\n\n')) {
    out.push(`${rel}: 文件尾须恰一个换行`)
  }

  const archive = splitArchive(raw)
  if (archive === undefined) {
    out.push(`${rel}: frontmatter 须起于首字节「---」并以「---」行闭合`)
    return out
  }

  const seenKeys = []
  for (const [index, line] of archive.lines.entries()) {
    const matched = /^([a-z]+): (.*)$/.exec(line)
    const where = `${rel}:${index + 2}`
    if (matched === null) {
      out.push(`${where}: frontmatter 须逐键单行「key: value」`)
      continue
    }
    const [, key, value] = matched
    const order = [...REQUIRED_KEYS, ...OPTIONAL_KEYS]
    if (!order.includes(key)) out.push(`${where}: frontmatter 未知键「${key}」`)
    if (seenKeys.includes(key))
      out.push(`${where}: frontmatter 键「${key}」重复`)
    if (
      seenKeys.every((k) => order.indexOf(k) < order.indexOf(key)) === false
    ) {
      out.push(
        `${where}: frontmatter 键「${key}」序不符（须 ${order.join(' > ')}）`,
      )
    }
    seenKeys.push(key)
    if (value === '') out.push(`${where}: frontmatter 键「${key}」值为空`)
    if (key !== 'tools' && key !== 'skills' && NON_PLAIN_SCALAR.test(value)) {
      out.push(
        `${where}: frontmatter 键「${key}」值须为单行标量，不得用块/引号标量或含结构符`,
      )
    }
  }
  for (const key of REQUIRED_KEYS) {
    if (!seenKeys.includes(key))
      out.push(`${rel}: frontmatter 缺必需键「${key}」`)
  }
  const valueOf = (key) => {
    const line = archive.lines.find((l) => l.startsWith(`${key}: `))
    return line === undefined ? '' : line.slice(key.length + 2)
  }

  const name = valueOf('name')
  if (KEY_NAME.test(name) === false)
    out.push(`${rel}: frontmatter name「${name}」不是小写键`)
  if (name !== fileStem)
    out.push(`${rel}: frontmatter name「${name}」与文件名「${fileStem}」不一致`)
  const tools = splitInlineList(valueOf('tools'), rel, 'tools', out)
  if (tools.length === 0) out.push(`${rel}: frontmatter tools 不得为空`)
  splitInlineList(valueOf('skills'), rel, 'skills', out)
  const reasoning = valueOf('reasoning')
  if (reasoning !== '' && !REASONING_VALUES.includes(reasoning)) {
    out.push(
      `${rel}: frontmatter reasoning「${reasoning}」非法（须 ${REASONING_VALUES.join('|')}）`,
    )
  }
  const description = valueOf('description')
  if (description.length > DESCRIPTION_MAX) {
    out.push(
      `${rel}: description ${description.length} 字，超过 ${DESCRIPTION_MAX} 字上限`,
    )
  }

  const body = archive.body.trim()
  if (body === '') out.push(`${rel}: 正文人设缺失`)
  else {
    const lines = `\n${body}\n`
    let cursor = -1
    for (const section of REQUIRED_SECTIONS) {
      const at = lines.indexOf(`\n## ${section}\n`)
      if (at === -1) out.push(`${rel}: 正文缺「## ${section}」小节`)
      else if (at < cursor) out.push(`${rel}: 正文小节「${section}」序不符`)
      else cursor = at
    }
  }
  return out
}

function* scanTargets(pluginsDir) {
  for (const plugin of readdirSync(pluginsDir).sort()) {
    const dir = join(pluginsDir, plugin, 'experts')
    let names
    try {
      if (!statSync(dir).isDirectory()) continue
      names = readdirSync(dir).sort()
    } catch {
      continue
    }
    for (const name of names) {
      if (name.endsWith('.md')) yield join(dir, name)
    }
  }
}

/** 扫描 root 下全部随包档案，返回违规行（空数组 = 通过）。 */
export function scanExpertArchives(root) {
  const errors = []
  for (const p of scanTargets(join(root, 'plugins'))) {
    const rel = relative(root, p).replaceAll('\\', '/')
    errors.push(
      ...expertArchiveViolations(
        rel,
        readFileSync(p, 'utf8'),
        basename(p, '.md'),
      ),
    )
  }
  return errors
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const errors = scanExpertArchives(root)
  if (errors.length > 0) {
    console.error(`${TAG} ${errors.length} 处违规：`)
    for (const e of errors) console.error(`  ${e}`)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 违规（随包专家档案形制：键序 / 标识符 / 小节骨架 / 文件卫生）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) main()
