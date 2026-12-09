// 结构守卫：硬声明依赖不得有缺席分支（spec plugin-dependency-declaration-cleanup「方案」结构守卫两条）。
// 判据：依赖名是否在该插件的必要列内——必要列依赖（cordis 4.1.0 硬声明，装配期同步段缺席不可达）
// 的缺席形态回潮即红；可降级依赖（惰性读取）的同款写法与注释放行。
// 扫描器是纯函数：输入源文件列表（{ plugin, path, text }），输出逐插件命中清单；真实插件用例由
// 测试进程读盘喂入（只读 plugins/<name>/host/ 下非测试 .ts 源码，含子目录——host 内 *.test.ts 是
// 测试不是源码，且合法携带缺席形态替身夹具，不入扫描面）。
// 七类坏片段（必要列依赖命中并点名文件；可降级同款不报）：
//   ① 可选链读取 ② ?? 回落 ③ 与 undefined 比较 ④ 成员形状校验（typeof dep.member）
//   ⑤ 包住读取的 try/catch ⑥ 含必要列依赖名的「缺席不阻载」「降级不阻载」注释
//   ⑦ 必要依赖类型声明带 ?
// 读取表达式锚定在插件依赖读取根上：`ctx.<dep>` 与既有的解构 deps 形参 `deps.<dep>`
// （expert-squad host/tools.ts 先例）——别名（toolsFaceOf(ctx) 返回值等）与子会话 ctx 的
// 鸭子读（tool-whitelist 的 childCtx.tools）不是本插件依赖读取表达式，不在此判据内。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** 依赖分类（终态）必要列——与 spec「依赖分类」表一致，漂移时本表随 spec 回写。 */
const REQUIRED_DEPS: Readonly<Record<string, readonly string[]>> = {
  'expert-squad': [
    'connection',
    'subagents',
    'skills',
    'agentPresets',
    'systemPrompt',
  ],
  knowledge: ['tools', 'systemPrompt', 'connection', 'workspaceRegistry'],
  'markdown-kit': ['tools'],
  project: ['workspaceRegistry', 'tools', 'systemPrompt'],
  spec: [
    'tools',
    'systemPrompt',
    'workspaceRegistry',
    'sessionProjections',
    'agents',
  ],
  'task-loop': ['systemPrompt', 'tools', 'sessionProjections'],
} satisfies Record<string, readonly string[]>

/** 单条命中（kind = 坏片段类别，file/line 点名出处，excerpt 原文切片）。 */
export type AbsenceHit = {
  plugin: string
  kind:
    | 'optional-chain-read'
    | 'nullish-fallback'
    | 'undefined-compare'
    | 'member-shape-check'
    | 'try-catch-wrap'
    | 'false-comment'
    | 'optional-type-decl'
  file: string
  line: number
  excerpt: string
}

export type SourceFile = { plugin: string; path: string; text: string }

const BANNED_COMMENT_PHRASES = ['缺席不阻载', '降级不阻载'] as const

type CommentBlock = { startLine: number; text: string }

/**
 * 词法态机：字符串与注释掩成空格（保留换行与原行号），并收集注释行。
 * 注释禁令按「同一条注释」判——相邻注释行合并为一条注释块，但命中判定逐注释行做
 * （多行头部注释里禁令文案与依赖名分属不同行、各指其事的，不误判为一条不实注释）。
 */
function lex(text: string): {
  codeText: string
  commentBlocks: CommentBlock[]
} {
  const lines = text.split(/\r?\n/)
  const maskedLines: string[] = []
  const blocks: CommentBlock[] = []
  let openBlock: { lines: number[]; pieces: string[] } | undefined
  for (const rawLine of lines) {
    let out = ''
    let j = 0
    while (j < rawLine.length) {
      if (openBlock !== undefined) {
        const end = rawLine.indexOf('*/', j)
        if (end === -1) {
          openBlock.pieces.push(rawLine)
          openBlock.lines.push(maskedLines.length + 1)
          out = rawLine.replace(/[^\n]/g, ' ')
          j = rawLine.length
        } else {
          openBlock.pieces.push(rawLine.slice(j, end + 2))
          openBlock.lines.push(maskedLines.length + 1)
          out += ' '.repeat(end + 2 - j) + rawLine.slice(end + 2)
          j = end + 2
          const startLine = openBlock.lines.at(0)
          if (startLine === undefined)
            throw new Error('expected comment block start line')
          blocks.push({
            startLine,
            text: openBlock.pieces.join('\n'),
          })
          openBlock = undefined
        }
        continue
      }
      const ch = rawLine.charAt(j)
      if (ch === '/' && rawLine[j + 1] === '/') {
        blocks.push({
          startLine: maskedLines.length + 1,
          text: rawLine.slice(j),
        })
        out += ' '.repeat(rawLine.length - j)
        break
      }
      if (ch === '/' && rawLine[j + 1] === '*') {
        const end = rawLine.indexOf('*/', j + 2)
        if (end !== -1) {
          // 同行开合的单行块注释（/** … */）——只掩该段
          blocks.push({
            startLine: maskedLines.length + 1,
            text: rawLine.slice(j, end + 2),
          })
          out += ' '.repeat(end + 2 - j) + rawLine.slice(end + 2)
          j = end + 2
          continue
        }
        openBlock = {
          lines: [maskedLines.length + 1],
          pieces: [rawLine.slice(j)],
        }
        out += ' '.repeat(rawLine.length - j)
        break
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        out += ' '
        j += 1
        const quote = ch
        while (j < rawLine.length) {
          const c2 = rawLine.charAt(j)
          if (c2 === '\\') {
            out += '  '
            j += 2
            continue
          }
          out += ' '
          j += 1
          if (c2 === quote) break
        }
        continue
      }
      out += ch
      j += 1
    }
    maskedLines.push(out)
  }
  if (openBlock !== undefined) {
    const openStartLine = openBlock.lines.at(0)
    if (openStartLine === undefined)
      throw new Error('expected open comment block start line')
    blocks.push({
      startLine: openStartLine,
      text: openBlock.pieces.join('\n'),
    })
  }
  // 相邻注释行合并为一条注释（同一条注释的续行）。
  const merged: CommentBlock[] = []
  for (const b of blocks) {
    const prev = merged.at(-1)
    if (
      prev !== undefined &&
      prev.startLine + prev.text.split('\n').length - 1 === b.startLine - 1
    ) {
      prev.text = `${prev.text}\n${b.text}`
    } else {
      merged.push({ ...b })
    }
  }
  return { codeText: maskedLines.join('\n'), commentBlocks: merged }
}

/** 单文件扫描：对该文件跑全部七类规则，返回命中清单。 */
function scanFile(plugin: string, file: SourceFile): AbsenceHit[] {
  const deps = REQUIRED_DEPS[plugin]
  if (deps === undefined) return []
  const { codeText, commentBlocks } = lex(file.text)
  const sourceLines = file.text.split('\n')
  const lineOf = (index: number): number =>
    codeText.slice(0, index).split('\n').length
  const hits: AbsenceHit[] = []
  const add = (
    kind: AbsenceHit['kind'],
    line: number,
    excerpt: string,
  ): void => {
    hits.push({
      plugin,
      kind,
      file: file.path,
      line,
      excerpt: excerpt.trim().slice(0, 160),
    })
  }

  for (const dep of deps) {
    const root = `(?:ctx|deps)\\.${dep}\\b`
    const report =
      (kind: AbsenceHit['kind']) =>
      (m: RegExpMatchArray): void => {
        const index = m.index ?? 0
        add(kind, lineOf(index), sourceLines[lineOf(index) - 1] ?? '')
      }

    // ① 可选链读取：ctx.<dep>?. / deps.<dep>?.（含 ?.() 可选调用）
    for (const m of codeText.matchAll(new RegExp(`${root}\\s*\\?\\.`, 'g')))
      report('optional-chain-read')(m)

    // ② ?? 回落：同一行内 ctx.<dep> … ??（惰性 provider 缺省缝 deps.<dep> ?? (() => …) 是
    //    typed-unavailable 降级缝惯用法（spec typert-remotes 先例），非 ctx 依赖回落——不判）
    for (const m of codeText.matchAll(
      new RegExp(`${root}[^\\n]*\\?\\?(?!\\s*\\(?\\s*\\(\\s*\\)\\s*=>)`, 'g'),
    ))
      report('nullish-fallback')(m)

    // ③ 与 undefined 比较
    for (const m of codeText.matchAll(
      new RegExp(
        `${root}[^\\n]*(?:===?|!==?)\\s*undefined|undefined\\s*(?:===?|!==?)\\s*${root}`,
        'g',
      ),
    ))
      report('undefined-compare')(m)

    // ④ 成员形状校验：typeof ctx.<dep>[.member…] == 比较（比较对象字面量在掩码后不可见——
    //    只判「typeof + 比较运算符」形态本身）。getter-vs-闭包 union 档判别
    //    （typeof deps.<dep> === 'function'，project worktrees/service.ts 先例——注入面双形态
    //    兼容判别，无 undefined 径）不是成员形状校验——不判。
    const getterShape = new RegExp(`^typeof\\s+deps\\.${dep}\\s*[=!]==?$`)
    for (const m of codeText.matchAll(
      new RegExp(`typeof\\s+${root}(?:\\s*\\.\\s*\\w+)*\\s*[=!]==?`, 'g'),
    )) {
      if (getterShape.test((m[0] ?? '').trim())) continue
      report('member-shape-check')(m)
    }

    // ⑤ 包住读取的 try/catch：try { … } 块体内出现 ctx.<dep> / deps.<dep> 读取
    const depRead = new RegExp(`${root}`)
    for (const m of codeText.matchAll(/\btry\s*\{/g)) {
      const openBrace = codeText.indexOf('{', m.index ?? 0)
      if (openBrace === -1) continue
      let depth = 0
      let closeBrace = -1
      for (let k = openBrace; k < codeText.length; k += 1) {
        if (codeText[k] === '{') depth += 1
        else if (codeText[k] === '}') {
          depth -= 1
          if (depth === 0) {
            closeBrace = k
            break
          }
        }
      }
      if (closeBrace === -1) continue
      const body = codeText.slice(openBrace + 1, closeBrace)
      const depHit = depRead.exec(body)
      if (depHit !== null)
        add(
          'try-catch-wrap',
          lineOf(openBrace + 1 + depHit.index),
          body.slice(Math.max(depHit.index - 40, 0), depHit.index + 60),
        )
    }

    // ⑦ 必要依赖类型声明带 ?（ctx 窄面 type/interface 成员可选标记）。
    //    数据载荷字段（skills?: string[] / tools?: readonly string[]）与惰性 provider 缝
    //    （tools?: () => Face | undefined，typert 通道 typed unavailable 先例）不是 ctx 窄面
    //    服务声明——注解为非服务 face 形态的不判。
    for (const m of codeText.matchAll(
      new RegExp(`(?<![\\w.$])${dep}\\s*\\?\\s*:([^\\n]*)`, 'g'),
    )) {
      const annotation = (m[1] ?? '').trim()
      const isDataOrProvider =
        /=>|\[|string|number|boolean|Record<|Map<|Set<|['"]/.test(annotation) ||
        !/^[A-Z]/.test(annotation)
      if (isDataOrProvider) continue
      report('optional-type-decl')(m)
    }

    // ⑥ 不实注释：注释行内出现必要列依赖名 + 「缺席不阻载」/「降级不阻载」（逐注释行判，
    //    见 lex——多行注释各行各指其事的不并判）。
    for (const block of commentBlocks) {
      const blockLines = block.text.split('\n')
      for (let bi = 0; bi < blockLines.length; bi += 1) {
        const commentLine = blockLines[bi]
        if (commentLine === undefined) continue
        const hasDep = new RegExp(`(?<![\\w.$])${dep}(?![\\w$])`).test(
          commentLine,
        )
        if (!hasDep) continue
        if (!BANNED_COMMENT_PHRASES.some((p) => commentLine.includes(p)))
          continue
        add('false-comment', block.startLine + bi, commentLine)
      }
    }
  }
  return hits
}

/** 扫描器纯函数入口：输入源文件列表，输出逐插件命中清单（排序稳定）。 */
export function scanAbsenceBranches(
  files: readonly SourceFile[],
): AbsenceHit[] {
  return files
    .flatMap((f) => scanFile(f.plugin, f))
    .sort(
      (a, b) =>
        a.plugin.localeCompare(b.plugin) ||
        a.file.localeCompare(b.file) ||
        a.line - b.line ||
        a.kind.localeCompare(b.kind),
    )
}

/** 读盘：收集一个插件的 host/ 目录下全部非测试 .ts 源码（含子目录），标注插件归属。 */
function readPluginHostSources(plugin: string): SourceFile[] {
  const hostRoot = fileURLToPath(
    new URL(`../../plugins/${plugin}/host/`, import.meta.url),
  )
  const out: SourceFile[] = []
  const walk = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name)
      const relPath = rel === '' ? name : `${rel}/${name}`
      if (statSync(abs).isDirectory()) {
        walk(abs, relPath)
        continue
      }
      if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
        out.push({
          plugin,
          path: `plugins/${plugin}/host/${relPath}`,
          text: readFileSync(abs, 'utf8'),
        })
      }
    }
  }
  walk(hostRoot, '')
  return out
}

// ─── 内联夹具（自证：七类坏片段各使命中；可降级依赖同款写法不报）──────────────
// 夹具源码写在测试文件里，不改真实源码。必要列坏片段归 expert-squad（必要与可降级列并存，
// 恰好同时自证「可降级同款不报」）；夹具文件名以 fixture- 前缀与真实源码区分。

const FIXTURE_OPTIONAL_CHAIN = `
export function broken(ctx: unknown): void {
  const face = ctx.connection?.fetch
  void face
}
`
const FIXTURE_NULLISH = `
export function broken(ctx: unknown): unknown {
  const face = ctx.systemPrompt ?? undefined
  return face
}
`
const FIXTURE_UNDEFINED_COMPARE = `
export function broken(ctx: unknown): boolean {
  if (ctx.skills === undefined) return true
  if (undefined !== ctx.agentPresets) return true
  return false
}
`
const FIXTURE_SHAPE_CHECK = `
export function broken(ctx: unknown): boolean {
  return typeof ctx.agentPresets.register !== 'function'
}
`
const FIXTURE_TRY_CATCH = `
export function broken(ctx: unknown): string {
  try {
    const face = ctx.connection.fetch
    return String(face)
  } catch {
    return 'absent'
  }
}
`
const FIXTURE_FALSE_COMMENT = `
// systemPrompt 缺席不阻载——段文本退默认记法
export function broken(ctx: unknown): void {}
`
const FIXTURE_OPTIONAL_TYPE = `
type HostCtx = {
  connection?: ConnectionFace
  tools: ToolsFace
}
export type Alias = HostCtx
`

/** 可降级依赖（expert-squad 可降级列：storage/sessions/dshHomePath）同款写法——全部不报。 */
const FIXTURE_DEGRADABLE_OK = `
// sessions 缺席不阻载——子会话读面惰性现查（可降级列，注释如实）
export function ok(ctx: unknown, deps: { tools?: () => unknown }): unknown {
  const toolsOf = deps.tools ?? (() => undefined) // 惰性 provider 缺省缝——typed-unavailable 先例
  const sessions = ctx.sessions?.get?.()
  const storage = ctx.storage ?? null
  try {
    return ctx.dshHomePath.home()
  } catch {
    return undefined
  }
}
type Ctx = {
  dshHomePath?: { home(): string }
  sessions: unknown
  storage: unknown
}
export type Alias = Ctx
`

function fixture(name: string, text: string): SourceFile {
  return { plugin: 'expert-squad', path: `fixture-${name}.ts`, text }
}

describe('结构守卫：硬声明依赖不得有缺席分支（扫描器纯函数）', () => {
  it('内联夹具自证：七类坏片段各使命中并点名夹具文件', () => {
    const hits = scanAbsenceBranches([
      fixture('optional-chain', FIXTURE_OPTIONAL_CHAIN),
      fixture('nullish', FIXTURE_NULLISH),
      fixture('undefined-compare', FIXTURE_UNDEFINED_COMPARE),
      fixture('shape-check', FIXTURE_SHAPE_CHECK),
      fixture('try-catch', FIXTURE_TRY_CATCH),
      fixture('false-comment', FIXTURE_FALSE_COMMENT),
      fixture('optional-type', FIXTURE_OPTIONAL_TYPE),
    ])
    const kindsOf = (file: string): string[] => [
      ...new Set(hits.filter((h) => h.file === file).map((h) => h.kind)),
    ]
    expect(kindsOf('fixture-optional-chain.ts')).toEqual([
      'optional-chain-read',
    ])
    expect(kindsOf('fixture-nullish.ts')).toEqual(['nullish-fallback'])
    expect(kindsOf('fixture-undefined-compare.ts')).toEqual([
      'undefined-compare',
    ])
    expect(kindsOf('fixture-shape-check.ts')).toEqual(['member-shape-check'])
    expect(kindsOf('fixture-try-catch.ts')).toEqual(['try-catch-wrap'])
    expect(kindsOf('fixture-false-comment.ts')).toEqual(['false-comment'])
    expect(kindsOf('fixture-optional-type.ts')).toEqual(['optional-type-decl'])
    // 每条命中都点名夹具文件（file 字段逐类验过——上面 kindsOf 即点名面）
    expect(hits.every((h) => h.file.startsWith('fixture-'))).toBe(true)
  })

  it('内联夹具自证：可降级依赖的同款写法与注释不报（零命中）', () => {
    const hits = scanAbsenceBranches([
      fixture('degradable-ok', FIXTURE_DEGRADABLE_OK),
    ])
    expect(hits).toEqual([])
  })

  // ─── 真实源码：六插件各一条用例，断言零命中 ─────────────────────────────
  // 若有命中 = 前序实现有遗漏（本测试不改真实源码）——断言消息列出全部命中处供上报。
  for (const plugin of Object.keys(REQUIRED_DEPS)) {
    it(`${plugin}：host/ 目录源码对必要列依赖零缺席形态`, () => {
      const hits = scanAbsenceBranches(readPluginHostSources(plugin))
      expect(
        hits,
        hits
          .map((h) => `${h.file}:${h.line} [${h.kind}] ${h.excerpt}`)
          .join('\n') || 'no hits',
      ).toEqual([])
    })
  }
})
