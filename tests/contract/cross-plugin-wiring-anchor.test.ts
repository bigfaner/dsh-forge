// 接线锚结构测试（plugin-interaction-contract M1 批 1——spec「接线锚」「盘点基线」两节 +
// design/test-strategy §5）。对基线清单逐条扫描源码判定跨插件契约的生产提供方与消费方同时
// 在场；gap（存量缺口）条目豁免不判红；拆任一方接线即红并点名契约 id。
// 判定依据 TypeScript 编译器 API（AST），不用正则判接线（正则只留字面量匹配类渠道与常量表回值）。
// 发现模式（4.2）：服务键与字面量事件两渠道反向对账——代码里存在跨插件契约而基线未登记
// （漏登）也红，补齐「基线登记的 lib 导出 ↔ 代码调用」之外的两个渠道。
// literal 渠道调用点锚（5.1 假绿通道堵截）：cordis-event 的 literal 类条目锚在 emit 族
// 接线调用的事件名实参上（字面量或经常量表回值的标识符）——裸文本出现（常量声明、诊断
// 文案、注释）不再使判定命中；发现模式对经常量发射同样生效，字面量禁令口径不变（只禁字面量）。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
// typescript 取用走 plugins/project 的解析（与 vitest.config.ts 同径）：仓根 pin 是
// typescript 7 preview（顶层无 ScriptTarget 等编译器 API），编译器 API 在 project 依赖
// 的 typescript 5.x 上。
const requireProject = createRequire(
  fileURLToPath(new URL('../../plugins/project/package.json', import.meta.url)),
)
const ts = requireProject('typescript') as TsApi

// ── 最小编译器 API 结构类型：仓根 pin 的 typescript 7 .d.ts 无编译器 API（运行时经
//    plugins/project 解析的 typescript 5.x 提供）——只声明本扫描器用到的面 ──
interface TsNode {
  forEachChild(cb: (node: TsNode) => void): void
  getText(): string
}
interface TsPropertyAccess extends TsNode {
  expression: TsNode
  name: TsNode
}
interface TsStringLiteral extends TsNode {
  text: string
}
interface TsImportElement extends TsNode {
  isTypeOnly: boolean
  name: TsNode
}
interface TsImportDeclaration extends TsNode {
  moduleSpecifier: TsNode
  importClause?:
    | {
        namedBindings?: { elements: readonly TsImportElement[] } | undefined
        isTypeOnly?: boolean
      }
    | undefined
}
interface TsCallExpression extends TsNode {
  expression: TsNode
  arguments: readonly TsNode[]
}
interface TsParameter extends TsNode {
  name: TsNode
}
interface TsSourceFile extends TsNode {
  statements: readonly TsNode[]
}
interface TsApi {
  ScriptTarget: { Latest: number }
  ScriptKind: { TS: number; TSX: number }
  createSourceFile(
    fileName: string,
    sourceText: string,
    target: number,
    setParentNodes: boolean,
    scriptKind: number,
  ): TsSourceFile
  isIdentifier(node: TsNode): boolean
  isPropertyAccessExpression(node: TsNode): boolean
  isCallExpression(node: TsNode): boolean
  isImportDeclaration(node: TsNode): boolean
  isStringLiteral(node: TsNode): boolean
  isParameter(node: TsNode): boolean
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PLUGINS_DIR = join(ROOT, 'plugins')
const LIB_PLUGIN_EVENTS = '@dsh-forge/lib-api/plugin-events'
const EMIT_MEMBER_NAMES = new Set([
  'emit',
  'parallel',
  'bail',
  'serial',
  'waterfall',
  'on',
])

/** 官方自发事件白名单（前缀匹配）——官方宿主机械自发/官方域事件不经本仓插件间契约对账。
 *  常量置顶便于审阅。 */
export const OFFICIAL_SELF_EVENT_PREFIXES: readonly string[] = [
  'internal/',
  'diag/log',
  'session/created',
  'fs/observed',
  'agent/pre-step',
  'subagent/end',
]

export type VFile = { path: string; text: string }

type SideMatch =
  | { kind: 'lib-call'; exports: readonly string[] }
  | {
      kind: 'reflect'
      method: 'get' | 'provide'
      key: string
      keyPrefix?: boolean
      packages?: readonly string[]
    }
  | {
      kind: 'literal'
      literal: string
      /** call-site：锚在 emit 族接线调用的事件名实参上（字面量或经常量表回值标识符）——
       *  裸文本出现不算；缺省为剥注释文本匹配（服务键缝变量取键 / dirKeys. 枚举 /
       *  会话事件键等非调用点形态保持文本锚） */
      anchor?: 'call-site'
      /** 要求该次命中由具名常量回值承担（发射点纪律 pin——如 FORGE_BINDING_MISMATCH_EVENT） */
      viaConst?: string
      packages?: readonly string[]
    }

type SideSpec = {
  required?: number
  found: number
  sites: readonly string[]
  match: SideMatch
}

type Contract = {
  id: string
  export: string
  channel: 'cordis-event' | 'service-key' | 'session-event'
  mode?: 'emit' | 'parallel' | 'bail' | 'serial' | 'waterfall'
  producer: SideSpec
  consumer: SideSpec
  status: 'wired' | 'gap'
  note: string
}

type Baseline = {
  contracts: Contract[]
  literalBan: { scope: string; rule: string; note?: string }
}

// ─────────────────────────── 源码采集与索引 ───────────────────────────

const EXCLUDED_SEGMENTS = new Set([
  'node_modules',
  'tests',
  'dist',
  'scripts',
  'release',
  'build',
  'patches',
  'e2e',
])

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (!EXCLUDED_SEGMENTS.has(name)) walk(full, out)
    } else if (/\.[cm]?tsx?$/u.test(name)) {
      out.push(full)
    }
  }
}

/** 生产源码（全部插件包，tests/node_modules/dist 等排除；路径正斜杠归一） */
function collectProductionFiles(): VFile[] {
  const paths: string[] = []
  walk(PLUGINS_DIR, paths)
  return paths.map((p) => ({
    path: p.slice(ROOT.length).split('\\').join('/'),
    text: readFileSync(p, 'utf8'),
  }))
}

/** 指定目录段（host/shared 等）内的生产源码——事件名字面量禁令扫描面 */
function collectSegmentFiles(segments: readonly string[]): VFile[] {
  return collectProductionFiles().filter((f) => {
    if (!f.path.includes('/plugins/')) return false
    return segments.some((s) => f.path.includes(`/${s}/`))
  })
}

/** 常量表：全仓 `const NAME = 'value'` 回值（跨文件常量标识符 → 字符串值，键名解析用） */
function buildConstTable(files: readonly VFile[]): Map<string, string> {
  const table = new Map<string, string>()
  const re =
    /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:'([^']*)'|"([^"]*)")/gu
  for (const f of files) {
    for (const m of f.text.matchAll(re)) {
      const value = m[2] ?? m[3] ?? ''
      if (!table.has(m[1]!)) table.set(m[1]!, value)
    }
  }
  return table
}

type WiredEventArg = { method: string; literal: string; viaConst?: string }

type FileIndex = {
  file: VFile
  /** 剥注释后的文本（literal 渠道 legacy 文本锚匹配用——注释提及不再使判定命中） */
  strippedText: string
  libCalls: Set<string>
  reflectCalls: { method: 'get' | 'provide'; key: string }[]
  /** emit 族接线调用点的事件名实参（字面量或经常量表回值标识符——call-site literal 锚、
   *  发现模式与字面量禁令共用；viaConst 标记该次命中由具名常量回值承担） */
  wiredLiteralArgs: WiredEventArg[]
}

/** 剥除源码注释（行注释与块注释；字符串与模板字面量内容保留——legacy 文本锚的接线
 *  实参本身就在字符串字面量里，不能剥；诊断文案字符串由 literalBan 的 AST 判定管辖）。
 *  模板字面量 ${} 内回到代码态，嵌套模板不深入（仓内扫描面无此形态）。 */
function stripComments(src: string): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    const next = i + 1 < src.length ? src[i + 1]! : ''
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    if (c === '"' || c === "'") {
      out += c
      i++
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\' && i + 1 < src.length) {
          out += src.slice(i, i + 2)
          i += 2
          continue
        }
        out += src[i]
        i++
      }
      if (i < src.length) {
        out += c
        i++
      }
      continue
    }
    if (c === '`') {
      out += c
      i++
      let depth = 0
      while (i < src.length) {
        const ch = src[i]!
        if (ch === '\\' && i + 1 < src.length) {
          out += src.slice(i, i + 2)
          i += 2
          continue
        }
        if (ch === '`' && depth === 0) {
          out += ch
          i++
          break
        }
        if (ch === '$' && src[i + 1] === '{') {
          depth++
          out += '${'
          i += 2
          continue
        }
        if (ch === '}' && depth > 0) {
          depth--
          out += ch
          i++
          continue
        }
        out += ch
        i++
      }
      continue
    }
    out += c
    i++
  }
  return out
}

function chainNames(e: TsNode): string[] {
  const names: string[] = []
  let cur: TsNode = e
  while (ts.isPropertyAccessExpression(cur)) {
    const pa = cur as TsPropertyAccess
    names.push(pa.name.getText())
    cur = pa.expression
  }
  if (ts.isIdentifier(cur)) names.push(cur.getText())
  return names
}

function parseIndex(file: VFile, constTable: Map<string, string>): FileIndex {
  const sf = ts.createSourceFile(
    file.path,
    file.text,
    ts.ScriptTarget.Latest,
    true,
    file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  // lib plugin-events 值导入映射（type-only 导入不入——不产生调用点）
  const libImports = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue
    const imp = st as TsImportDeclaration
    if (!ts.isStringLiteral(imp.moduleSpecifier)) continue
    if ((imp.moduleSpecifier as TsStringLiteral).text !== LIB_PLUGIN_EVENTS)
      continue
    if (
      imp.importClause === undefined ||
      imp.importClause.namedBindings === undefined
    )
      continue
    for (const el of imp.importClause.namedBindings.elements) {
      if (el.isTypeOnly) continue
      libImports.add(el.name.getText())
    }
  }

  // 本文件参数名名单：参数遮蔽名（如窄面包装器的 name）不经全仓常量表回值——
  // 运行期实参是调用方传入值，与全仓同名常量无关（幻值误报堵截）
  const paramNames = new Set<string>()

  const idx: FileIndex = {
    file,
    strippedText: stripComments(file.text),
    libCalls: new Set(),
    reflectCalls: [],
    wiredLiteralArgs: [],
  }
  /** emit 族接线调用的事件名实参解析：优先第一实参；仅 bail 回落第二实参
   *  （actx 主语窄面 x.bail(subject, name, payload) 形态——仓内 scoped bail 窄面即此形态）。
   *  字面量直取；非参数遮蔽的标识符经常量表回值（viaConst 记常量名）；均不成立 =
   *  该调用无事件名命中（运行期变量事件名 / 裸文本不算——假绿通道堵截）。 */
  const resolveWiredEventArg = (
    args: readonly TsNode[],
  ): { literal: string; viaConst?: string } | undefined => {
    for (const pos of [0, 1] as const) {
      const arg = args[pos]
      if (arg === undefined) break
      if (ts.isStringLiteral(arg))
        return { literal: (arg as TsStringLiteral).text }
      if (ts.isIdentifier(arg)) {
        const name = arg.getText()
        if (paramNames.has(name)) continue // 参数遮蔽——该实参位是运行期值，跳过看下一位
        const value = constTable.get(name)
        if (value !== undefined) return { literal: value, viaConst: name }
      }
    }
    return undefined
  }
  const visit = (node: TsNode): void => {
    if (ts.isParameter(node)) {
      const pname = (node as TsParameter).name
      if (ts.isIdentifier(pname)) paramNames.add(pname.getText())
    }
    if (ts.isCallExpression(node)) {
      const call = node as TsCallExpression
      const { expression } = call
      if (ts.isIdentifier(expression)) {
        const name = expression.getText()
        if (libImports.has(name)) idx.libCalls.add(name)
        // emit 族窄面直呼：仅收 bail（仓内 scoped bail 辅助名——x.bail 主体形态的窄面
        // 引用；emit/serial 等同名局部闭包是包内自定义事件 sink，不是 cordis 接线，不收）
        if (name === 'bail') {
          const wired = resolveWiredEventArg(call.arguments)
          if (wired !== undefined)
            idx.wiredLiteralArgs.push({ method: name, ...wired })
        }
      } else if (ts.isPropertyAccessExpression(expression)) {
        const names = chainNames(expression)
        const leaf = names[0] ?? ''
        // 接线调用点锚：emit 族成员调用的事件名实参（见 resolveWiredEventArg）
        if (EMIT_MEMBER_NAMES.has(leaf)) {
          const wired = resolveWiredEventArg(call.arguments)
          if (wired !== undefined)
            idx.wiredLiteralArgs.push({ method: leaf, ...wired })
        }
        // 服务键判定：reflect.get/provide 直呼（reflect.x / ctx.x 前缀链），及
        // provide.call(reflect, …) / get.call(reflect, …) 接收者显传形态（key 在第二
        // 实参位——盘点补登的 knowledge provide.call(reflect, NAME, …) 即此形态）
        let reflectMethod: 'get' | 'provide' | undefined
        let keyArg: TsNode | undefined
        if (
          (leaf === 'get' || leaf === 'provide') &&
          names.slice(1).some((n) => n.startsWith('reflect') || n === 'ctx')
        ) {
          reflectMethod = leaf as 'get' | 'provide'
          keyArg = call.arguments[0]
        } else if (
          leaf === 'call' &&
          names.length === 2 &&
          (names[1] === 'get' || names[1] === 'provide')
        ) {
          reflectMethod = names[1] as 'get' | 'provide'
          keyArg = call.arguments[1]
        }
        if (reflectMethod !== undefined) {
          const arg = keyArg
          let key: string | undefined
          if (arg !== undefined && ts.isStringLiteral(arg)) {
            key = (arg as TsStringLiteral).text
          } else if (
            arg !== undefined &&
            ts.isIdentifier(arg) &&
            !paramNames.has(arg.getText())
          ) {
            key = constTable.get(arg.getText())
          }
          if (key !== undefined)
            idx.reflectCalls.push({ method: reflectMethod, key })
        }
      }
    }
    node.forEachChild(visit)
  }
  sf.forEachChild(visit)
  return idx
}

/** 文件集 → 判定索引（导出供负样例探针/夹具复用） */
export function buildIndexes(files: readonly VFile[]): FileIndex[] {
  // 常量表扩入 lib 单源（plugins 的 shared/contract-constants 等再导出的键名常量值在 lib
  // 源码里——标识符回值需要它；lib 本身不进扫描索引）
  const libFiles: VFile[] = collectLibSourceFiles()
  const constTable = buildConstTable([...libFiles, ...files])
  return files.map((f) => parseIndex(f, constTable))
}

/** lib 单源常量表来源：lib 下各包 src 生产源码（键名常量值的正本） */
function collectLibSourceFiles(): VFile[] {
  const paths: string[] = []
  const libDir = join(ROOT, 'lib')
  for (const name of readdirSync(libDir)) {
    const pkgDir = join(libDir, name)
    if (!statSync(pkgDir).isDirectory()) continue
    const src = join(pkgDir, 'src')
    if (statSync(src).isDirectory()) walk(src, paths)
  }
  return paths.map((p) => ({
    path: p.slice(ROOT.length).split('\\').join('/'),
    text: readFileSync(p, 'utf8'),
  }))
}

// ─────────────────────────── 判定 ───────────────────────────

function inPackages(
  path: string,
  packages: readonly string[] | undefined,
): boolean {
  if (packages === undefined) return true
  return packages.some(
    (p) => path === `plugins/${p}` || path.startsWith(`plugins/${p}/`),
  )
}

function findSites(match: SideMatch, indexes: readonly FileIndex[]): string[] {
  const sites = new Set<string>()
  for (const idx of indexes) {
    if (match.kind === 'lib-call') {
      if ([...match.exports].some((e) => idx.libCalls.has(e)))
        sites.add(idx.file.path)
    } else if (match.kind === 'reflect') {
      const hit = idx.reflectCalls.some(
        (c) =>
          c.method === match.method &&
          (match.keyPrefix === true
            ? c.key.startsWith(match.key)
            : c.key === match.key),
      )
      if (hit && inPackages(idx.file.path, match.packages))
        sites.add(idx.file.path)
    } else if (match.anchor === 'call-site') {
      // literal 调用点锚：emit 族接线调用的事件名实参为该字面量（或经常量表回值到它、
      // 且条目 pin 了具名常量时回值标识符须同名）——裸文本出现不算（5.1 假绿通道堵截）
      const hit = idx.wiredLiteralArgs.some(
        (a) =>
          a.literal === match.literal &&
          (match.viaConst === undefined || a.viaConst === match.viaConst),
      )
      if (hit && inPackages(idx.file.path, match.packages))
        sites.add(idx.file.path)
    } else {
      // literal legacy 文本锚：剥注释后的文本匹配（非调用点形态——服务键缝 seamFaceOf
      // 变量取键、dirKeys. 枚举、会话事件键、KNOWLEDGE_SERVICE_NAME 直传等）
      if (
        idx.strippedText.includes(match.literal) &&
        inPackages(idx.file.path, match.packages)
      )
        sites.add(idx.file.path)
    }
  }
  return [...sites].sort()
}

export type ContractRow = {
  id: string
  channel: string
  mode: string
  status: string
  producerFound: number
  producerRequired: number
  consumerFound: number
  consumerRequired: number
}

/** 对清单逐条判定；返回每条判定行 + 违约失败信息（wired 且任一侧缺席） */
export function checkContracts(
  contracts: readonly Contract[],
  indexes: readonly FileIndex[],
): { rows: ContractRow[]; failures: string[] } {
  const rows: ContractRow[] = []
  const failures: string[] = []
  for (const c of contracts) {
    const producerSites = findSites(c.producer.match, indexes)
    const consumerSites = findSites(c.consumer.match, indexes)
    const producerRequired = c.producer.required ?? 1
    const consumerRequired = c.consumer.required ?? 1
    rows.push({
      id: c.id,
      channel: c.channel,
      mode: c.mode ?? '-',
      status: c.status,
      producerFound: producerSites.length,
      producerRequired,
      consumerRequired,
      consumerFound: consumerSites.length,
    })
    if (c.status === 'gap') continue // 存量缺口——基线豁免，不判红（AC18 清零对象）
    if (
      producerSites.length < producerRequired ||
      consumerSites.length < consumerRequired
    )
      failures.push(
        `接线锚失败：契约 ${c.id}（${c.channel}${c.mode ? `/${c.mode}` : ''}）` +
          (producerSites.length < producerRequired
            ? ` 生产提供方缺席（found ${producerSites.length} < required ${producerRequired}）`
            : '') +
          (consumerSites.length < consumerRequired
            ? ` 消费方缺席（found ${consumerSites.length} < required ${consumerRequired}）`
            : ''),
      )
  }
  return { rows, failures }
}

/** lib 单源事件通道对账：基线登记的导出须有调用点；扫描发现的收发调用须有登记 */
export function reconcileLibEvents(
  contracts: readonly Contract[],
  indexes: readonly FileIndex[],
): string[] {
  const failures: string[] = []
  const registered = new Set<string>()
  for (const c of contracts) {
    for (const side of [c.producer, c.consumer]) {
      if (side.match.kind === 'lib-call')
        for (const e of side.match.exports) registered.add(e)
    }
  }
  for (const c of contracts) {
    for (const side of [c.producer, c.consumer]) {
      if (side.match.kind !== 'lib-call') continue
      const found = findSites(side.match, indexes)
      if (found.length === 0)
        failures.push(
          `对账失败：契约 ${c.id} 基线登记的 lib 导出（${side.match.exports.join(', ')}）生产源码零调用点——基线多登`,
        )
    }
  }
  for (const idx of indexes) {
    for (const name of idx.libCalls) {
      if (!registered.has(name))
        failures.push(
          `对账失败：扫描发现 lib plugin-events 收发调用 ${name}（${idx.file.path}）未登记进基线清单——清单漏登`,
        )
    }
  }
  return failures
}

// ──────────────────── 发现模式（服务键 / 字面量事件渠道漏登即红） ────────────────────

/** 包名取路径里 plugins/<包> */
export function packageOfPath(path: string): string | undefined {
  return /^plugins\/([^/]+)\//u.exec(path)?.[1]
}

/** 发现模式扫描面过滤：生产源码（同仓共置的 *.test.* / *.spec.* 不算——夹具桩不是接线点；
 *  目录级 tests/ 等段已在采集层排除） */
function isDiscoveryProductionFile(path: string): boolean {
  return !/\.(test|spec)\.[cm]?tsx?$/u.test(path)
}

type DiscoverySite = { pkg: string; file: string }

function formatSites(sites: readonly DiscoverySite[]): string {
  return [...new Set(sites.map((s) => s.file))].sort().join(', ')
}

/** 服务键发现：host/shared 生产源码里 reflect provide/get（字面量或常量回值实参）的名字
 *  构成「跨插件服务键契约」当且仅当提供方所在包与至少一个读取方所在包不同；判定名字是否
 *  都登记进基线 service-key 渠道（含 dirKeys. 这类前缀条目——名字以前缀条目的 key 加
 *  keyPrefix 匹配），未登记即红，失败信息点名漏登的名字与两侧位置 */
export function discoverUnregisteredServiceKeys(
  contracts: readonly Contract[],
  indexes: readonly FileIndex[],
): string[] {
  const failures: string[] = []
  const registeredExact = new Set<string>()
  const registeredPrefixes: string[] = []
  for (const c of contracts) {
    if (c.channel !== 'service-key') continue
    for (const side of [c.producer, c.consumer]) {
      if (side.match.kind === 'reflect') {
        if (side.match.keyPrefix === true)
          registeredPrefixes.push(side.match.key)
        else registeredExact.add(side.match.key)
      } else if (side.match.kind === 'literal') {
        registeredExact.add(side.match.literal)
      }
    }
  }
  const providers = new Map<string, DiscoverySite[]>()
  const readers = new Map<string, DiscoverySite[]>()
  for (const idx of indexes) {
    const path = idx.file.path
    if (!isDiscoveryProductionFile(path)) continue
    // 服务键发现扫描面：host 与 shared 生产源码
    if (!path.includes('/host/') && !path.includes('/shared/')) continue
    const pkg = packageOfPath(path)
    if (pkg === undefined) continue
    for (const call of idx.reflectCalls) {
      const target = call.method === 'provide' ? providers : readers
      const list = target.get(call.key) ?? []
      list.push({ pkg, file: path })
      target.set(call.key, list)
    }
  }
  for (const key of new Set([...providers.keys(), ...readers.keys()])) {
    const prov = providers.get(key) ?? []
    const read = readers.get(key) ?? []
    const cross = prov.some((p) => read.some((r) => r.pkg !== p.pkg))
    if (!cross) continue // 同包内交互（或单侧）不判
    const registered =
      registeredExact.has(key) ||
      registeredPrefixes.some((pfx) => key.startsWith(pfx))
    if (!registered)
      failures.push(
        `发现失败：服务键 ${key} 构成跨插件服务键契约（提供 ${formatSites(prov)} / 读取 ${formatSites(read)}）未登记进基线 service-key 渠道——清单漏登`,
      )
  }
  return failures
}

type EventSite = DiscoverySite & { method: string }

/** 字面量事件发现：plugins 生产源码里 emit/parallel/bail/serial/waterfall/on 成员调用
 *  （含 bail 同名窄面直呼）的事件名实参调用点——字面量或经常量表回值标识符俱收（经常量
 *  发射、另一包监听、基线未登的情形必须被抓到；emit 族 = 发射方，on = 监听方）；lib-api/
 *  plugin-events 值导入的收发函数调用由 reconcileLibEvents 对账（保持不变）。事件名构成
 *  「跨插件事件契约」当且仅当发射方与监听方不同包、或只有发射方无监听方（也要登记发射方）；
 *  与基线 cordis-event 渠道对账，未登记且不在官方自发白名单内即红并点名 */
export function discoverUnregisteredEvents(
  contracts: readonly Contract[],
  indexes: readonly FileIndex[],
  whitelistPrefixes: readonly string[] = OFFICIAL_SELF_EVENT_PREFIXES,
): string[] {
  const failures: string[] = []
  const registered = new Set<string>()
  for (const c of contracts) {
    if (c.channel !== 'cordis-event') continue
    registered.add(c.export)
    for (const side of [c.producer, c.consumer]) {
      if (side.match.kind === 'literal') registered.add(side.match.literal)
    }
  }
  const emitters = new Map<string, EventSite[]>()
  const listeners = new Map<string, EventSite[]>()
  for (const idx of indexes) {
    const path = idx.file.path
    if (!isDiscoveryProductionFile(path)) continue
    const pkg = packageOfPath(path)
    if (pkg === undefined) continue
    for (const arg of idx.wiredLiteralArgs) {
      const target = arg.method === 'on' ? listeners : emitters
      const list = target.get(arg.literal) ?? []
      list.push({ pkg, file: path, method: arg.method })
      target.set(arg.literal, list)
    }
  }
  for (const name of new Set([...emitters.keys(), ...listeners.keys()])) {
    const emit = emitters.get(name) ?? []
    const listen = listeners.get(name) ?? []
    const crossOrEmitterOnly =
      emit.length > 0 &&
      (listen.length === 0 ||
        emit.some((e) => listen.some((l) => l.pkg !== e.pkg)))
    if (!crossOrEmitterOnly) continue // 同包内交互不判；只有监听方不构成本仓契约
    if (whitelistPrefixes.some((pfx) => name.startsWith(pfx))) continue
    if (!registered.has(name))
      failures.push(
        `发现失败：事件 ${name} 构成跨插件事件契约（发射 ${formatSites(emit)} / 监听 ${formatSites(listen)}）未登记进基线 cordis-event 渠道——清单漏登`,
      )
  }
  return failures
}

/** 事件名字面量禁令（收编守卫——全仓唯一）：host/shared 生产源码里契约名作为接线调用
 *  事件名实参的字面量即红（AST 判定——诊断文案与注释不是接线点，不判红；经常量发射
 *  不是字面量，不在禁令口径内——发射点纪律由 call-site 锚 + viaConst pin 承担） */
export function literalBanHits(
  eventNames: readonly string[],
  files: readonly VFile[],
  constTable: Map<string, string>,
): { file: string; method: string; literal: string }[] {
  const names = new Set(eventNames)
  const hits: { file: string; method: string; literal: string }[] = []
  for (const f of files) {
    const idx = parseIndex(f, constTable)
    for (const arg of idx.wiredLiteralArgs) {
      if (arg.viaConst !== undefined) continue // 经常量发射——禁令口径只禁字面量
      if (names.has(arg.literal))
        hits.push({ file: f.path, method: arg.method, literal: arg.literal })
    }
  }
  return hits
}

// ─────────────────────────── 基线装载 ───────────────────────────

function loadBaseline(): Baseline {
  const raw = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('./cross-plugin-wiring.baseline.json', import.meta.url),
      ),
      'utf8',
    ),
  ) as Baseline
  expect(Array.isArray(raw.contracts)).toBe(true)
  expect(raw.contracts.length).toBeGreaterThan(0)
  for (const c of raw.contracts) {
    expect(c.id).toBeTruthy()
    expect(c.export).toBeTruthy()
    expect(['cordis-event', 'service-key', 'session-event']).toContain(
      c.channel,
    )
    if (c.channel === 'cordis-event')
      expect(['emit', 'parallel', 'bail', 'serial', 'waterfall']).toContain(
        c.mode,
      )
    expect(['wired', 'gap']).toContain(c.status)
    expect(c.producer.match).toBeTruthy()
    expect(c.consumer.match).toBeTruthy()
  }
  return raw
}

// ─────────────────────────── 测试 ───────────────────────────

describe('接线锚：基线文件 schema 校验（盘点清单按分发渠道登记——AC17）', () => {
  it('清单正本结构合法：六渠道元数据齐备、每条契约带渠道与（cordis 事件）分发模式', () => {
    const baseline = loadBaseline()
    const channels = new Set(baseline.contracts.map((c) => c.channel))
    expect(channels.has('cordis-event')).toBe(true)
    expect(channels.has('service-key')).toBe(true)
    expect(channels.has('session-event')).toBe(true)
    // bail/serial/waterfall 型契约单独标明分发模式
    const tiers = baseline.contracts.filter(
      (c) => c.mode === 'serial' || c.mode === 'bail',
    )
    expect(tiers.length).toBeGreaterThanOrEqual(2)
  })
})

describe('扫描器自测（临时夹具源码——拆任一方接线必红并点名，AC19）', () => {
  const LIB = LIB_PLUGIN_EVENTS
  const baseFixture = (): VFile[] => [
    {
      path: 'plugins/a/host/emitter.ts',
      text: `import { emitSpecTiersQuery } from '${LIB}'\nexport const go = (): unknown => emitSpecTiersQuery(null as never, { projectKey: 'p', slug: 's' })\n`,
    },
    {
      path: 'plugins/b/host/listener.ts',
      text: `import { onSpecTiersQuery } from '${LIB}'\nexport const off = onSpecTiersQuery(null as never, () => undefined)\n`,
    },
  ]
  const libContract = (): Contract => ({
    id: 'fixture/lib-event',
    export: 'SPEC_TIERS_QUERY_EVENT',
    channel: 'cordis-event',
    mode: 'serial',
    producer: {
      found: 1,
      sites: [],
      match: { kind: 'lib-call', exports: ['emitSpecTiersQuery'] },
    },
    consumer: {
      found: 1,
      sites: [],
      match: { kind: 'lib-call', exports: ['onSpecTiersQuery'] },
    },
    status: 'wired',
    note: '夹具',
  })

  it('正样本：emit + on 双侧在场 → wired 不红', () => {
    const { failures } = checkContracts(
      [libContract()],
      buildIndexes(baseFixture()),
    )
    expect(failures).toEqual([])
  })

  it('拆消费方（删 on 挂接）→ 红并点名契约 id', () => {
    const files = baseFixture().filter((f) => !f.path.includes('listener'))
    const { failures } = checkContracts([libContract()], buildIndexes(files))
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('fixture/lib-event')
  })

  it('拆生产方（删 emit 发射）→ 红并点名契约 id', () => {
    const files = baseFixture().filter((f) => !f.path.includes('emitter'))
    const { failures } = checkContracts([libContract()], buildIndexes(files))
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('fixture/lib-event')
  })

  it('serial 契约夹具（fix-4）：保留注释与诊断文案、删掉真实挂接 → 红并点名；注释与文案不再使判定命中', () => {
    // 消费方文件只剩：注释提及 + 诊断文案字符串——零真实 lib 调用（lib-call 判定）
    const commentOnly: VFile = {
      path: 'plugins/b/host/listener.ts',
      text:
        `// onForgeTaskSettlementsQuery 提供方挂接（注释提及不算接线点）\n` +
        `import { FORGE_TASK_SETTLEMENTS_QUERY } from '${LIB}'\n` +
        `export const log = (): string =>\n` +
        `  'forge/task-settlements-query 提供方监听挂接完成（诊断文案不算接线点）'\n`,
    }
    const contract: Contract = {
      ...libContract(),
      id: 'fixture/serial-lib-call',
      producer: {
        found: 1,
        sites: [],
        match: { kind: 'lib-call', exports: ['emitSpecTiersQuery'] },
      },
      consumer: {
        found: 1,
        sites: [],
        match: { kind: 'lib-call', exports: ['onForgeTaskSettlementsQuery'] },
      },
    }
    // 注释与文案在场、真实挂接缺席 → 红并点名契约 id（拆线即红）
    const { failures } = checkContracts(
      [contract],
      buildIndexes([...baseFixture().slice(0, 1), commentOnly]),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('fixture/serial-lib-call')
    // 同文件加上真实挂接调用 → 绿（判定锚在 lib 调用，不在文本）
    const wired: VFile = {
      path: 'plugins/b/host/listener.ts',
      text:
        `// onForgeTaskSettlementsQuery 提供方挂接（注释提及不算接线点）\n` +
        `import { onForgeTaskSettlementsQuery } from '${LIB}'\n` +
        `export const off = onForgeTaskSettlementsQuery(null as never, () => undefined)\n`,
    }
    expect(
      checkContracts([contract], buildIndexes([baseFixture()[0]!, wired]))
        .failures,
    ).toEqual([])
  })

  it('gap 存量条目拆线不判红（基线豁免——存量缺口与本次改动可分清）', () => {
    const contract = {
      ...libContract(),
      status: 'gap' as const,
      id: 'fixture/gap-event',
    }
    const files = baseFixture().filter((f) => !f.path.includes('listener'))
    const { failures } = checkContracts([contract], buildIndexes(files))
    expect(failures).toEqual([])
  })

  it('reflect 服务键夹具：拆 provide 或拆 get 任一侧 → 红并点名', () => {
    const provider: VFile = {
      path: 'plugins/pv/host/svc.ts',
      text: `export const boot = (ctx: unknown): unknown => (ctx as { reflect?: { provide?(k: string, v: unknown): unknown } }).reflect?.provide?.('expertsSvc', {})\n`,
    }
    const consumer: VFile = {
      path: 'plugins/cs/host/use.ts',
      text: `export const face = (ctx: unknown): unknown => (ctx as { reflect?: { get?(k: string): unknown } }).reflect?.get?.('expertsSvc')\n`,
    }
    const contract: Contract = {
      id: 'fixture/service-key',
      export: 'expertsSvc',
      channel: 'service-key',
      producer: {
        found: 1,
        sites: [],
        match: { kind: 'reflect', method: 'provide', key: 'expertsSvc' },
      },
      consumer: {
        found: 1,
        sites: [],
        match: {
          kind: 'reflect',
          method: 'get',
          key: 'expertsSvc',
          packages: ['cs'],
        },
      },
      status: 'wired',
      note: '夹具',
    }
    expect(
      checkContracts([contract], buildIndexes([provider, consumer])).failures,
    ).toEqual([])
    const noProvider = checkContracts([contract], buildIndexes([consumer]))
    expect(noProvider.failures).toHaveLength(1)
    expect(noProvider.failures[0]).toContain('fixture/service-key')
    const noConsumer = checkContracts([contract], buildIndexes([provider]))
    expect(noConsumer.failures).toHaveLength(1)
    expect(noConsumer.failures[0]).toContain('fixture/service-key')
  })

  it('字面量渠道夹具：拆发射方或拆监听方任一侧 → 红并点名', () => {
    const producer: VFile = {
      path: 'plugins/p/ui/prod.ts',
      text: `export const NAME = 'slash/x-event'\nexport const fire = (ctx: unknown): unknown => (ctx as { bail(n: string, p: unknown): unknown }).bail('slash/x-event', {})\n`,
    }
    const consumer: VFile = {
      path: 'plugins/c/ui/cons.ts',
      text: `// slash/x-event 监听方\nexport const on = (ctx: unknown): unknown => (ctx as { bail(n: string, h: unknown): unknown }).bail('slash/x-event', () => true)\n`,
    }
    const contract: Contract = {
      id: 'fixture/literal-event',
      export: 'slash/x-event',
      channel: 'cordis-event',
      mode: 'bail',
      producer: {
        found: 1,
        sites: [],
        match: { kind: 'literal', literal: 'slash/x-event', packages: ['p'] },
      },
      consumer: {
        found: 1,
        sites: [],
        match: { kind: 'literal', literal: 'slash/x-event', packages: ['c'] },
      },
      status: 'wired',
      note: '夹具',
    }
    expect(
      checkContracts([contract], buildIndexes([producer, consumer])).failures,
    ).toEqual([])
    expect(
      checkContracts([contract], buildIndexes([consumer])).failures[0],
    ).toContain('fixture/literal-event')
    expect(
      checkContracts([contract], buildIndexes([producer])).failures[0],
    ).toContain('fixture/literal-event')
  })

  it('对账自证：lib 收发调用漏登 → 红；基线登记导出零调用点 → 红', () => {
    const unregistered: VFile[] = [
      {
        path: 'plugins/a/host/emitter.ts',
        text: `import { queryForgeSpecList } from '${LIB}'\nexport const go = (): unknown => queryForgeSpecList(null as never, { cwd: '' })\n`,
      },
    ]
    const failures = reconcileLibEvents(
      [libContract()],
      buildIndexes(unregistered),
    )
    expect(failures.some((f) => f.includes('清单漏登'))).toBe(true)
    expect(failures.some((f) => f.includes('基线多登'))).toBe(true)
    expect(
      reconcileLibEvents([libContract()], buildIndexes(baseFixture())),
    ).toEqual([])
  })

  it('字面量禁令自证：host 源码接线实参位写事件名字面量 → 命中并点名', () => {
    const bad: VFile = {
      path: 'plugins/z/host/bad.ts',
      text: `export const fire = (ctx: unknown): void => { (ctx as { emit(n: string, p: unknown): void }).emit('forge/loop-started', {}) }\n`,
    }
    const good: VFile = {
      path: 'plugins/z/host/good.ts',
      text: `// forge/loop-started 诊断文案与注释不判红\nexport const log = (): string => 'forge/loop-started'\n`,
    }
    const constTable = new Map<string, string>()
    const files = [bad, good]
    const hits = literalBanHits(['forge/loop-started'], files, constTable)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.file).toBe('plugins/z/host/bad.ts')
    expect(literalBanHits(['forge/task-settled'], files, constTable)).toEqual(
      [],
    )
  })
})

describe('literal 渠道调用点锚（5.1 假绿通道堵截——常量回值与裸文本不计，临时夹具源码）', () => {
  const contractOf = (id: string): Contract => {
    const c = loadBaseline().contracts.find((x) => x.id === id)
    expect(c).toBeDefined()
    return c as Contract
  }
  const cordisLiteralContracts = (): Contract[] =>
    loadBaseline().contracts.filter(
      (c) =>
        c.channel === 'cordis-event' &&
        c.producer.match.kind === 'literal' &&
        c.consumer.match.kind === 'literal' &&
        c.producer.match.anchor === 'call-site',
    )

  /** actx 主语窄面发射/监听夹具（仓内 scoped bail 窄面同形态：事件名在第二实参位） */
  const wireFile = (pkg: string, literal: string, viaConst?: string): VFile => {
    const decl =
      viaConst === undefined ? '' : `const ${viaConst} = '${literal}'\n`
    const arg = viaConst === undefined ? `'${literal}'` : viaConst
    return {
      path: `plugins/${pkg}/ui/wire.ts`,
      text:
        `${decl}` +
        `export const fire = (ctx: unknown): unknown =>\n` +
        `  (ctx as { bail(s: unknown, n: string, p: unknown): unknown }).bail(ctx, ${arg}, {})\n`,
    }
  }

  it('案例 a（核心回归锚）：保留常量声明、删掉 emit 调用 → forge/binding-mismatch 红并点名', () => {
    const contract = contractOf('forge/binding-mismatch')
    expect(contract.producer.match).toEqual({
      kind: 'literal',
      literal: 'forge/binding-mismatch',
      anchor: 'call-site',
      viaConst: 'FORGE_BINDING_MISMATCH_EVENT',
      packages: ['project'],
    })
    // 常量声明在场、零 emit 调用（提交 9a41fa87 假绿通道的形态）→ 红并点名契约
    const constOnly: VFile = {
      path: 'plugins/project/host/assembly/host-side.ts',
      text: `const FORGE_BINDING_MISMATCH_EVENT = 'forge/binding-mismatch'\nexport const note = (): string => FORGE_BINDING_MISMATCH_EVENT\n`,
    }
    const red = checkContracts([contract], buildIndexes([constOnly]))
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('forge/binding-mismatch')
    // 加回经常量发射的 emit 调用 → 绿（判定锚在调用点，不在文本）
    const wired: VFile = {
      path: 'plugins/project/host/assembly/host-side.ts',
      text: `const FORGE_BINDING_MISMATCH_EVENT = 'forge/binding-mismatch'\nexport const fire = (ctx: unknown): void => { (ctx as { emit(n: string, p: unknown): void }).emit(FORGE_BINDING_MISMATCH_EVENT, {}) }\n`,
    }
    expect(checkContracts([contract], buildIndexes([wired])).failures).toEqual(
      [],
    )
    // 只留字面量直呼也不行：viaConst pin 要求具名常量回值（发射点纪律——literalBan 同款）
    const literalCall: VFile = {
      path: 'plugins/project/host/assembly/host-side.ts',
      text: `export const fire = (ctx: unknown): void => { (ctx as { emit(n: string, p: unknown): void }).emit('forge/binding-mismatch', {}) }\n`,
    }
    expect(
      checkContracts([contract], buildIndexes([literalCall])).failures,
    ).toHaveLength(1)
  })

  it('案例 b：cordis-event literal 类条目各自删发射方 → 红；required>0 的删监听方 → 红', () => {
    const entries = cordisLiteralContracts()
    expect(entries.map((c) => c.id).sort()).toEqual([
      'forge/binding-mismatch',
      'slash/input-insert-reference',
      'slash/input-insert-text',
    ])
    for (const c of entries) {
      const producer = c.producer.match
      const consumer = c.consumer.match
      if (
        producer.kind !== 'literal' ||
        consumer.kind !== 'literal' ||
        producer.anchor !== 'call-site'
      )
        continue
      const producerPkg = producer.packages?.[0] ?? 'anchor-a'
      const consumerPkg = consumer.packages?.[0] ?? 'anchor-b'
      const producerFile = wireFile(
        producerPkg,
        producer.literal,
        producer.viaConst,
      )
      const consumerFile = wireFile(consumerPkg, consumer.literal)
      // 双侧在场 → 绿
      expect(
        checkContracts([c], buildIndexes([producerFile, consumerFile]))
          .failures,
      ).toEqual([])
      // 删发射方 → 红并点名
      const noProducer = checkContracts([c], buildIndexes([consumerFile]))
      expect(noProducer.failures).toHaveLength(1)
      expect(noProducer.failures[0]).toContain(c.id)
      // 删监听方（consumer required > 0 时）→ 红并点名
      if ((c.consumer.required ?? 1) > 0) {
        const noConsumer = checkContracts([c], buildIndexes([producerFile]))
        expect(noConsumer.failures).toHaveLength(1)
        expect(noConsumer.failures[0]).toContain(c.id)
      }
    }
  })

  it('案例 c：经未登记常量发射、另一包监听 → 发现模式红并点名；登记后不红；禁令口径不变（只禁字面量）', () => {
    const emitter: VFile = {
      path: 'plugins/csa/host/fire.ts',
      text: `const FRESH_CONST_EVENT = 'ev/const-ping'\nexport const fire = (ctx: unknown): void => { (ctx as { emit(n: string, p: unknown): void }).emit(FRESH_CONST_EVENT, {}) }\n`,
    }
    const listener: VFile = {
      path: 'plugins/csb/host/hook.ts',
      text: `export const hook = (ctx: unknown): unknown => (ctx as { on(n: string, h: unknown): unknown }).on('ev/const-ping', () => undefined)\n`,
    }
    // 发现模式抓到经常量发射（提交 9a41fa87 后失明的形态）→ 红并点名名字与两侧位置
    const failures = discoverUnregisteredEvents(
      [],
      buildIndexes([emitter, listener]),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('ev/const-ping')
    expect(failures[0]).toContain('plugins/csa/host/fire.ts')
    expect(failures[0]).toContain('plugins/csb/host/hook.ts')
    // 登记进基线（call-site literal 条目）→ 不红
    const registered: Contract = {
      id: 'fixture/evt/const-ping',
      export: 'ev/const-ping',
      channel: 'cordis-event',
      mode: 'emit',
      producer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'ev/const-ping',
          anchor: 'call-site',
          viaConst: 'FRESH_CONST_EVENT',
        },
      },
      consumer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'ev/const-ping',
          anchor: 'call-site',
        },
      },
      status: 'wired',
      note: '夹具',
    }
    expect(
      discoverUnregisteredEvents(
        [registered],
        buildIndexes([emitter, listener]),
      ),
    ).toEqual([])
    expect(
      checkContracts([registered], buildIndexes([emitter, listener])).failures,
    ).toEqual([])
    // 字面量禁令口径不变：经常量发射不是命中，字面量直呼才是
    const emptyTable = new Map<string, string>()
    expect(literalBanHits(['ev/const-ping'], [emitter], emptyTable)).toEqual([])
    const literalForm: VFile = {
      path: 'plugins/csa/host/fire2.ts',
      text: `export const fire = (ctx: unknown): void => { (ctx as { emit(n: string, p: unknown): void }).emit('ev/const-ping', {}) }\n`,
    }
    expect(
      literalBanHits(['ev/const-ping'], [literalForm], emptyTable),
    ).toHaveLength(1)
  })

  it('扫描面精度：局部 emit 闭包与参数遮蔽名不构成接线调用点（零误报）', () => {
    // 包内自定义事件 sink 的局部 emit 闭包——不是 cordis 接线，发现模式不收
    const localSink: VFile = {
      path: 'plugins/loc/host/core.ts',
      text: `const emit = (n: string, p: unknown): void => {}\nexport const run = (): void => { emit('task-x', {}) }\n`,
    }
    expect(discoverUnregisteredEvents([], buildIndexes([localSink]))).toEqual(
      [],
    )
    // 窄面包装器的参数名遮蔽（name 参数撞全仓常量表某常量名）——不得经常量表幻值命中
    const wrapper: VFile = {
      path: 'plugins/sha/host/wrap.ts',
      text:
        `export const NAME = 'phantom/sink-value'\n` +
        `export const mk = (x: unknown): unknown => ({\n` +
        `  bail: (actx: unknown, name: string, payload: unknown): unknown =>\n` +
        `    (x as { bail(s: unknown, n: string, p: unknown): unknown }).bail?.(actx, name, payload),\n` +
        `})\n`,
    }
    expect(discoverUnregisteredEvents([], buildIndexes([wrapper]))).toEqual([])
    expect(
      discoverUnregisteredEvents([], buildIndexes([wrapper, localSink])),
    ).toEqual([])
  })
})

describe('发现模式自测（临时夹具源码——跨插件契约基线漏登即红并点名）', () => {
  const FRESH_KEY = 'sky/fresh-svc-key'
  const FRESH_EVENT = 'ev/fresh-ping'

  const reflectProvide = (pkg: string, file: string, key: string): VFile => ({
    path: `plugins/${pkg}/host/${file}`,
    text: `export const boot = (ctx: unknown): unknown => (ctx as { reflect?: { provide?(k: string, v: unknown): unknown } }).reflect?.provide?.('${key}', {})\n`,
  })
  const reflectGet = (pkg: string, file: string, key: string): VFile => ({
    path: `plugins/${pkg}/host/${file}`,
    text: `export const face = (ctx: unknown): unknown => (ctx as { reflect?: { get?(k: string): unknown } }).reflect?.get?.('${key}')\n`,
  })
  const emitLiteral = (pkg: string, file: string, event: string): VFile => ({
    path: `plugins/${pkg}/ui/${file}`,
    text: `export const fire = (ctx: unknown): unknown => (ctx as { emit(n: string, p: unknown): unknown }).emit('${event}', {})\n`,
  })
  const onLiteral = (pkg: string, file: string, event: string): VFile => ({
    path: `plugins/${pkg}/ui/${file}`,
    text: `export const hook = (ctx: unknown): unknown => (ctx as { on(n: string, h: unknown): unknown }).on('${event}', () => undefined)\n`,
  })
  const keyContract = (key: string, keyPrefix?: boolean): Contract => ({
    id: `fixture/svc/${key}`,
    export: key,
    channel: 'service-key',
    producer: {
      found: 1,
      sites: [],
      match: { kind: 'reflect', method: 'provide', key, keyPrefix },
    },
    consumer: {
      found: 1,
      sites: [],
      match: { kind: 'reflect', method: 'get', key, keyPrefix },
    },
    status: 'wired',
    note: '夹具',
  })
  const eventContract = (name: string): Contract => ({
    id: `fixture/evt/${name}`,
    export: name,
    channel: 'cordis-event',
    mode: 'emit',
    producer: {
      found: 1,
      sites: [],
      match: { kind: 'literal', literal: name },
    },
    consumer: {
      found: 1,
      sites: [],
      match: { kind: 'literal', literal: name },
    },
    status: 'wired',
    note: '夹具',
  })

  // ── 服务键发现 ──
  it('服务键：A 包 provide、B 包 get、基线无此条 → 红并点名名字与两侧位置', () => {
    const failures = discoverUnregisteredServiceKeys(
      [],
      buildIndexes([
        reflectProvide('svca', 'provide.ts', FRESH_KEY),
        reflectGet('svcb', 'get.ts', FRESH_KEY),
      ]),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain(FRESH_KEY)
    expect(failures[0]).toContain('plugins/svca/host/provide.ts')
    expect(failures[0]).toContain('plugins/svcb/host/get.ts')
  })

  it('服务键：同包内 provide 与 get → 不红', () => {
    expect(
      discoverUnregisteredServiceKeys(
        [],
        buildIndexes([
          reflectProvide('solo', 'provide.ts', FRESH_KEY),
          reflectGet('solo', 'get.ts', FRESH_KEY),
        ]),
      ),
    ).toEqual([])
  })

  it('服务键：已登记（精确条目 / dirKeys. 前缀条目）→ 不红', () => {
    const files = [
      reflectProvide('svca', 'provide.ts', FRESH_KEY),
      reflectGet('svcb', 'get.ts', FRESH_KEY),
      reflectProvide('svca', 'dirkeys.ts', 'dirKeys.svca'),
      reflectGet('project', 'collect.ts', 'dirKeys.svca'),
    ]
    expect(
      discoverUnregisteredServiceKeys(
        [keyContract(FRESH_KEY), keyContract('dirKeys.', true)],
        buildIndexes(files),
      ),
    ).toEqual([])
  })

  it('服务键：provide.call(reflect, 常量, …) 接收者显传形态也被发现，漏登即红', () => {
    const provider: VFile = {
      path: 'plugins/pkc/host/svc.ts',
      text: `export const CALL_KEY = 'sky/call-svc-key'\nexport const boot = (reflect: unknown): unknown => (reflect as { provide(k: string, v: unknown): unknown }).provide.call(reflect, CALL_KEY, {})\n`,
    }
    const failures = discoverUnregisteredServiceKeys(
      [],
      buildIndexes([
        provider,
        reflectGet('pkc2', 'get.ts', 'sky/call-svc-key'),
      ]),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('sky/call-svc-key')
  })

  // ── 字面量事件发现 ──
  it('字面量事件：A 包 emit、B 包 on、基线无 → 红并点名名字与两侧位置', () => {
    const failures = discoverUnregisteredEvents(
      [],
      buildIndexes([
        emitLiteral('eva', 'fire.ts', FRESH_EVENT),
        onLiteral('evb', 'hook.ts', FRESH_EVENT),
      ]),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain(FRESH_EVENT)
    expect(failures[0]).toContain('plugins/eva/ui/fire.ts')
    expect(failures[0]).toContain('plugins/evb/ui/hook.ts')
  })

  it('字面量事件：官方自发白名单事件（跨包 emit + on / 只有发射方）→ 不红', () => {
    const files = [
      emitLiteral('eva', 'fire.ts', 'diag/log'),
      onLiteral('evb', 'hook.ts', 'diag/log'),
      emitLiteral('evc', 'solo.ts', 'agent/pre-step'),
    ]
    expect(discoverUnregisteredEvents([], buildIndexes(files))).toEqual([])
  })

  it('字面量事件：只有发射方无监听方且基线未登 → 红；同包 emit + on → 不红', () => {
    const emitterOnly = discoverUnregisteredEvents(
      [],
      buildIndexes([emitLiteral('eva', 'solo.ts', 'ev/solo-pong')]),
    )
    expect(emitterOnly).toHaveLength(1)
    expect(emitterOnly[0]).toContain('ev/solo-pong')
    expect(
      discoverUnregisteredEvents(
        [],
        buildIndexes([
          emitLiteral('same', 'fire.ts', 'ev/intra-pong'),
          onLiteral('same', 'hook.ts', 'ev/intra-pong'),
        ]),
      ),
    ).toEqual([])
  })

  it('字面量事件：已登记进基线 cordis-event 渠道 → 不红', () => {
    const files = [
      emitLiteral('eva', 'fire.ts', FRESH_EVENT),
      onLiteral('evb', 'hook.ts', FRESH_EVENT),
    ]
    expect(
      discoverUnregisteredEvents(
        [eventContract(FRESH_EVENT)],
        buildIndexes(files),
      ),
    ).toEqual([])
  })
})

describe('接线锚：当前代码实扫（wired 判定 + 清单输出——AC18/AC20）', () => {
  const baseline = loadBaseline()
  const files = collectProductionFiles()
  const indexes = buildIndexes(files)

  it('全部 wired 契约生产提供方与消费方同时在场（拆任一方即红）', () => {
    const { rows, failures } = checkContracts(baseline.contracts, indexes)
    // 清单与结果输出（盘点清单运行结果——AC18）
    const lines = rows.map(
      (r) =>
        `[${r.status.toUpperCase()}] ${r.id} (${r.channel}${r.mode === '-' ? '' : `/${r.mode}`}) ` +
        `producer ${r.producerFound}/${r.producerRequired} · consumer ${r.consumerFound}/${r.consumerRequired}`,
    )
    // eslint-disable-next-line no-console
    console.log(
      `跨插件接线锚盘点（${rows.length} 条契约）：\n${lines.join('\n')}\n失败 ${failures.length} 条`,
    )
    expect(failures).toEqual([])
  })

  it('存量缺口已出清：spec-list/spec-anchor 翻 wired，清单零剩余 gap（fix-1）', () => {
    const gaps = baseline.contracts.filter((c) => c.status === 'gap')
    expect(gaps).toEqual([])
    const flipped = baseline.contracts.filter(
      (c) =>
        c.id === 'forge/spec-list-query' || c.id === 'forge/spec-anchor-query',
    )
    expect(flipped.map((c) => c.status)).toEqual(['wired', 'wired'])
  })

  it('对账：lib 单源事件通道基线登记与扫描发现互相闭合（清单漏登/多登即红）', () => {
    expect(reconcileLibEvents(baseline.contracts, indexes)).toEqual([])
  })

  it('发现模式实跑：服务键与字面量事件渠道与基线互相闭合（零漏登即绿）', () => {
    // 服务键发现扫描面 = host/shared 生产源码；字面量事件 = plugins 全部生产源码
    const segmentIndexes = buildIndexes(collectSegmentFiles(['host', 'shared']))
    expect(
      discoverUnregisteredServiceKeys(baseline.contracts, segmentIndexes),
    ).toEqual([])
    expect(discoverUnregisteredEvents(baseline.contracts, indexes)).toEqual([])
  })
})

describe('事件名字面量禁令（收编守卫——插件 host/shared 生产源码零接线字面量）', () => {
  it('host/shared 源码里基线 cordis 事件契约名不作为接线调用事件名实参的字面量出现', () => {
    const baseline = loadBaseline()
    const eventNames = baseline.contracts
      .filter((c) => c.channel === 'cordis-event')
      .map((c) => c.export)
    const files = collectSegmentFiles(['host', 'shared'])
    const constTable = buildConstTable(files)
    const hits = literalBanHits(eventNames, files, constTable)
    expect(
      hits.map(
        (h) => `${h.file}（${h.method} 调用实参位字面量 "${h.literal}"）`,
      ),
    ).toEqual([])
  })
})
