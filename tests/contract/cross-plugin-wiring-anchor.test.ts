// 接线锚结构测试（plugin-interaction-contract M1 批 1——spec「接线锚」「盘点基线」两节 +
// design/test-strategy §5）。对基线清单逐条扫描源码判定跨插件契约的生产提供方与消费方同时
// 在场；gap（存量缺口）条目豁免不判红；拆任一方接线即红并点名契约 id。
// 判定依据 TypeScript 编译器 API（AST），不用正则判接线（正则只留字面量匹配类渠道与常量表回值）。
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
  | { kind: 'literal'; literal: string; packages?: readonly string[] }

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

type FileIndex = {
  file: VFile
  /** 剥注释后的文本（literal 渠道匹配用——注释提及不再使判定命中） */
  strippedText: string
  libCalls: Set<string>
  reflectCalls: { method: 'get' | 'provide'; key: string }[]
  wiredLiteralArgs: { method: string; literal: string }[]
}

/** 剥除源码注释（行注释与块注释；字符串与模板字面量内容保留——literal 渠道的接线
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

  const idx: FileIndex = {
    file,
    strippedText: stripComments(file.text),
    libCalls: new Set(),
    reflectCalls: [],
    wiredLiteralArgs: [],
  }
  const visit = (node: TsNode): void => {
    if (ts.isCallExpression(node)) {
      const call = node as TsCallExpression
      const { expression } = call
      if (ts.isIdentifier(expression)) {
        if (libImports.has(expression.getText()))
          idx.libCalls.add(expression.getText())
      } else if (ts.isPropertyAccessExpression(expression)) {
        const names = chainNames(expression)
        const leaf = names[0] ?? ''
        if (
          EMIT_MEMBER_NAMES.has(leaf) &&
          call.arguments.length > 0 &&
          ts.isStringLiteral(call.arguments[0]!)
        ) {
          idx.wiredLiteralArgs.push({
            method: leaf,
            literal: (call.arguments[0] as TsStringLiteral).text,
          })
        }
        if (
          (leaf === 'get' || leaf === 'provide') &&
          names.slice(1).some((n) => n.startsWith('reflect'))
        ) {
          const arg = call.arguments[0]
          let key: string | undefined
          if (arg !== undefined && ts.isStringLiteral(arg)) {
            key = (arg as TsStringLiteral).text
          } else if (arg !== undefined && ts.isIdentifier(arg)) {
            key = constTable.get(arg.getText())
          }
          if (key !== undefined) idx.reflectCalls.push({ method: leaf, key })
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
    } else {
      // literal 渠道在剥注释后的文本上匹配（fix-4——清单里仍余 literal 条目：官方事件名
      // /服务键缝/会话事件键；注释提及不再使判定命中，诊断文案由 literalBan AST 判定管辖）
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
      consumerFound: consumerSites.length,
      consumerRequired,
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

/** 事件名字面量禁令（收编守卫——全仓唯一）：host/shared 生产源码里契约名作为接线调用
 *  第一实参即红（AST 判定——诊断文案与注释不是接线点，不判红） */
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
})

describe('事件名字面量禁令（收编守卫——插件 host/shared 生产源码零接线字面量）', () => {
  it('host/shared 源码里基线 cordis 事件契约名不作为接线调用第一实参出现', () => {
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
