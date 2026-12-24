// 接线锚结构测试（plugin-interaction-contract M1 批 1——spec「接线锚」「盘点基线」两节 +
// design/test-strategy §5）。对基线清单逐条扫描源码判定跨插件契约的生产提供方与消费方同时
// 在场；gap（存量缺口）条目豁免不判红；拆任一方接线即红并点名契约 id。
// 判定依据 TypeScript 编译器 API（AST），不用正则判接线（正则只留字面量匹配类渠道与常量表回值）。
// 发现模式（4.2）：服务键与字面量事件两渠道反向对账——代码里存在跨插件契约而基线未登记
// （漏登）也红，补齐「基线登记的 lib 导出 ↔ 代码调用」之外的两个渠道。
// literal 渠道调用点锚（5.1/5.2——假绿通道堵截）：literal 类条目全部锚在调用点，剥注释文本
// 匹配分支已删除——「文本里出现过」不再是合法在场判据。锚形态：
//   · call-site：emit 族接线调用的事件名实参（字面量或经常量表回值标识符，bail 窄面回落第二实参位）；
//   · call-arg：任意调用的实参位字面量/经常量回值标识符（seamFaceOf 缝键、startsWith 前缀常量等）；
//   · session-append：session.append 写入第一实参位（role: append）与读侧 switch case 分发子句
//     （role: read）——删除调用/子句而保留常量定义即红；
//   · 循环 provide 形态：`provide.call(reflect, key, …)` 的 key 经本文件解构绑定追溯到常量表
//     （对象字面量/数组字面量表）——命中时表内每个字符串值各记一次带键 provide 调用点；
//   · provide.call(reflect, CONST, …) 接收者显传形态第二实参位（5.1 已收——本卡纳入基线判据）。
// 发现模式对经常量发射与循环 provide 同样生效，字面量禁令口径不变（只禁字面量）。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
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
interface TsVariableDeclaration extends TsNode {
  name: TsNode
  initializer?: TsNode | undefined
}
interface TsBindingElement extends TsNode {
  propertyName?: TsNode | undefined
  name: TsNode
}
interface TsObjectBindingPattern extends TsNode {
  elements: readonly TsBindingElement[]
}
interface TsPropertyAssignment extends TsNode {
  name: TsNode
  initializer?: TsNode | undefined
}
interface TsObjectLiteral extends TsNode {
  properties: readonly TsNode[]
}
interface TsArrayLiteral extends TsNode {
  elements: readonly TsNode[]
}
interface TsElementAccess extends TsNode {
  expression: TsNode
  argumentExpression: TsNode
}
interface TsBinaryExpression extends TsNode {
  operatorToken: TsNode
  left: TsNode
  right: TsNode
}
interface TsCaseClause extends TsNode {
  expression: TsNode
}
interface TsForOfStatement extends TsNode {
  initializer?: TsNode | undefined
  expression: TsNode
}
interface TsWrapper extends TsNode {
  expression: TsNode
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
  isVariableDeclaration(node: TsNode): boolean
  isObjectBindingPattern(node: TsNode): boolean
  isBindingElement(node: TsNode): boolean
  isPropertyAssignment(node: TsNode): boolean
  isObjectLiteralExpression(node: TsNode): boolean
  isArrayLiteralExpression(node: TsNode): boolean
  isElementAccessExpression(node: TsNode): boolean
  isBinaryExpression(node: TsNode): boolean
  isCaseClause(node: TsNode): boolean
  isForOfStatement(node: TsNode): boolean
  isForInStatement(node: TsNode): boolean
  isArrowFunction(node: TsNode): boolean
  isFunctionDeclaration(node: TsNode): boolean
  isFunctionExpression(node: TsNode): boolean
  isMethodDeclaration(node: TsNode): boolean
  isParenthesizedExpression(node: TsNode): boolean
  isAsExpression(node: TsNode): boolean
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PLUGINS_DIR = join(ROOT, 'plugins')
const LIB_PLUGIN_EVENTS = '@dsh-forge/lib-api/plugin-events'
/** lib-ui 工作台服务键单源模块（M3 任务 9——forgeWorkbench 取面/登记/写面值导入调用点按 lib-call 判定） */
const LIB_UI_WORKBENCH = '@dsh-forge/lib-ui/workbench-service'
/** 值导入调用点入索引的 lib 单源模块清单（事件收发 + 服务键取面）——lib 单源路径扩到 lib-ui 新模块 */
const LIB_CALL_MODULES = new Set([LIB_PLUGIN_EVENTS, LIB_UI_WORKBENCH])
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

/** 官方服务 inject 白名单（plugin-interaction-contract-m2 AC 1.3——inject 名单只含官方服务）。
 *  常量置顶便于审阅；白名单外命中即红（对账 plugin-contracts.ts 跨插件键名）。 */
export const OFFICIAL_INJECT_SERVICES: readonly string[] = [
  'tools',
  'systemPrompt',
  'commands',
  'sessionProjections',
  'agents',
  'workspaceRegistry',
  'webServer',
  'profileContext',
  'dshHomePath',
  'db',
  'diag',
]

// ──────────────────── inject 名单扫描（m2 AC 1.3/1.4——inject 只含官方服务） ────────────────────

type InjectList = { plugin: string; file: string; keys: readonly string[] }

/** 本文件平面对象常量表：`const NAME = { prop: 'value' } as const`（inject 数组元素的
 *  常量回值追溯正本——键名常量与字面量同判）。 */
function buildFlatObjectTables(
  files: readonly VFile[],
): Map<string, Map<string, string>> {
  const tables = new Map<string, Map<string, string>>()
  const unwrap = (n: TsNode): TsNode => {
    let cur = n
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) {
      cur = (cur as TsWrapper).expression
    }
    return cur
  }
  for (const f of files) {
    const sf = ts.createSourceFile(
      f.path,
      f.text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    )
    const visit = (node: TsNode): void => {
      if (ts.isVariableDeclaration(node)) {
        const decl = node as TsVariableDeclaration
        const init = decl.initializer
        if (init !== undefined && ts.isIdentifier(decl.name)) {
          const lit = unwrap(init)
          if (ts.isObjectLiteralExpression(lit)) {
            const props = new Map<string, string>()
            for (const p of (lit as TsObjectLiteral).properties) {
              if (!ts.isPropertyAssignment(p)) continue
              const pa = p as TsPropertyAssignment
              const v = pa.initializer
              if (v !== undefined && ts.isStringLiteral(v))
                props.set(pa.name.getText(), (v as TsStringLiteral).text)
            }
            if (props.size > 0) tables.set(decl.name.getText(), props)
          }
        }
      }
      node.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }
  return tables
}

/** 六插件 host/index.ts 的 inject 数组字面量扫描：元素取字符串字面量、常量回值标识符与
 *  `TABLE.prop` 平面表回值（复用常量表回值判定机制——字面量与常量同判）。 */
export function collectInjectLists(
  files: readonly VFile[],
  constTable: Map<string, string>,
): InjectList[] {
  const flatTables = buildFlatObjectTables(files)
  const lists: InjectList[] = []
  for (const f of files) {
    const plugin = packageOfPath(f.path)
    if (plugin === undefined || !f.path.endsWith('host/index.ts')) continue
    const sf = ts.createSourceFile(
      f.path,
      f.text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    )
    const resolveElement = (el: TsNode): string | undefined => {
      if (ts.isStringLiteral(el)) return (el as TsStringLiteral).text
      if (ts.isIdentifier(el)) {
        const name = el.getText()
        return constTable.get(name)
      }
      if (ts.isPropertyAccessExpression(el)) {
        const names = chainNames(el)
        const last = names.at(1)
        const first = names.at(0)
        if (names.length === 2 && last !== undefined && first !== undefined)
          return flatTables.get(last)?.get(first)
      }
      return undefined
    }
    const unwrap = (n: TsNode): TsNode => {
      let cur = n
      while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) {
        cur = (cur as TsWrapper).expression
      }
      return cur
    }
    const collectFromArray = (init: TsNode): void => {
      const lit = unwrap(init)
      if (!ts.isArrayLiteralExpression(lit)) return
      const keys = (lit as TsArrayLiteral).elements
        .map((el) => resolveElement(unwrap(el)))
        .filter((k): k is string => k !== undefined)
      if (keys.length > 0) lists.push({ plugin, file: f.path, keys })
    }
    const visit = (node: TsNode): void => {
      if (ts.isPropertyAssignment(node)) {
        const pa = node as TsPropertyAssignment
        const init = pa.initializer
        if (pa.name.getText() === 'inject' && init !== undefined)
          collectFromArray(init)
      }
      // 赋值形态（仓内现状：specCordisPlugin.inject = [...] as const——左端 `X.inject`）
      if (ts.isBinaryExpression(node)) {
        const bin = node as TsBinaryExpression
        if (
          bin.operatorToken.getText() === '=' &&
          ts.isPropertyAccessExpression(bin.left) &&
          (bin.left as TsPropertyAccess).name.getText() === 'inject'
        ) {
          collectFromArray(bin.right)
        }
      }
      node.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }
  return lists
}

/** lib/api/src/plugin-contracts.ts 的跨插件键名集（对账正本）：读文本取字符串字面量值。
 *  键名常量改值漂移即改变本集合——漂移对账由负样例自证。 */
export function collectCrossPluginKeys(
  pluginContractsText: string,
): Set<string> {
  const sf = ts.createSourceFile(
    'lib/api/src/plugin-contracts.ts',
    pluginContractsText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const keys = new Set<string>()
  const visit = (node: TsNode): void => {
    if (ts.isStringLiteral(node)) keys.add((node as TsStringLiteral).text)
    node.forEachChild(visit)
  }
  sf.forEachChild(visit)
  return keys
}

/** inject 名单 × 跨插件键名对账：命中即失败并点名插件与键名（白名单外的非契约键不判——
 *  官方名单演进由白名单常量扩展承载，本函数只管「跨插件键」。 */
export function reconcileInjectLists(
  lists: readonly InjectList[],
  crossKeys: ReadonlySet<string>,
): string[] {
  const failures: string[] = []
  for (const list of lists) {
    for (const key of list.keys) {
      if (crossKeys.has(key))
        failures.push(
          `inject 名单对账失败：插件 ${list.plugin}（${list.file}）inject 含跨插件服务键 "${key}"——inject 名单只允许官方服务`,
        )
    }
  }
  return failures
}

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
      /** 调用点锚形态（5.2 起必填——文本匹配退役）：
       *  call-site = emit 族接线调用事件名实参；call-arg = 任意调用实参位字面量/常量回值；
       *  session-append = 会话写入/读侧分发点 */
      anchor: 'call-site' | 'call-arg' | 'session-append'
      /** 要求该次命中由具名常量回值承担（发射点纪律 pin——如 FORGE_BINDING_MISMATCH_EVENT） */
      viaConst?: string
      /** session-append 锚的读写侧判别：append = session.append 写入实参位；
       *  read = 读侧 switch case 分发子句（同包读写分文件时防跨侧虚绿） */
      role?: 'append' | 'read'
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
  /** M4 对账字段：仓根相对用例文件路径，或 null（显式不立用例——note 写明对端位置）。扫描夹具契约可不带——真实基线由 schema 校验强制必填 */
  test?: string | null
  /** M4 抽检结论（任务 6 回填）——结论对象 { date, side, action, result } 或 "由正例覆盖" */
  spotCheck?:
    | string
    | { date: string; side: string; action: string; result: string }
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
    // 点目录不是生产源码：生成链的 staging（如 plugins/knowledge/.typert-ws）在测试期
    // 整树重建源码副本——扫进去会把同一文件数两遍，并行批跑下还会读到半拷贝
    if (name.startsWith('.')) continue
    const full = join(dir, name)
    let st
    try {
      st = statSync(full)
    } catch {
      continue // 并行批跑下文件在 readdir 与 stat 之间被物化/移除——跳过，不撕裂读
    }
    if (st.isDirectory()) {
      if (!EXCLUDED_SEGMENTS.has(name)) walk(full, out)
    } else if (/\.[cm]?tsx?$/u.test(name)) {
      out.push(full)
    }
  }
}

/** 生产源码（全部插件包，tests/node_modules/dist/点目录等排除；路径正斜杠归一） */
function collectProductionFiles(): VFile[] {
  const paths: string[] = []
  walk(PLUGINS_DIR, paths)
  return paths.flatMap((p) => {
    const path = p.slice(ROOT.length).split('\\').join('/')
    try {
      return [{ path, text: readFileSync(p, 'utf8') }]
    } catch {
      return [] // 并行批跑下扫描期间被移除的文件——跳过
    }
  })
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
      const name = m.at(1)
      if (name === undefined) continue
      const value = m[2] ?? m[3] ?? ''
      if (!table.has(name)) table.set(name, value)
    }
  }
  return table
}

type WiredEventArg = { method: string; literal: string; viaConst?: string }

type SessionEventSite = { key: string; role: 'append' | 'read' }

type FileIndex = {
  file: VFile
  libCalls: Set<string>
  reflectCalls: { method: 'get' | 'provide'; key: string }[]
  /** emit 族接线调用点的事件名实参（字面量或经常量表回值标识符——call-site literal 锚、
   *  发现模式与字面量禁令共用；viaConst 标记该次命中由具名常量回值承担） */
  wiredLiteralArgs: WiredEventArg[]
  /** 任意调用实参位的字面量/经常量回值（call-arg 锚——seamFaceOf 缝键、startsWith 前缀常量等） */
  argLiterals: Set<string>
  /** 会话事件调用点（session-append 锚——append = 写入实参位 / read = switch case 分发子句） */
  sessionEvents: SessionEventSite[]
}

/** 本文件常量对象/数组表：`const NAME = { prop: value } as const` 或 plan 数组
 *  （元素为对象字面量）——循环 provide 的键名追溯正本。 */
type FileTable = Map<string, string[]>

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
  // lib 单源模块值导入映射（plugin-events 收发 + lib-ui/workbench-service 服务键取面/登记/写面——type-only 导入不入，不产生调用点）
  const libImports = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue
    const imp = st as TsImportDeclaration
    if (!ts.isStringLiteral(imp.moduleSpecifier)) continue
    if (!LIB_CALL_MODULES.has((imp.moduleSpecifier as TsStringLiteral).text))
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

  const unwrap = (n: TsNode): TsNode => {
    let cur = n
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) {
      cur = (cur as TsWrapper).expression
    }
    return cur
  }

  // ── 第一遍：本文件常量对象/数组表 + 解构绑定（键名追溯数据流，先于调用点采集） ──
  const fileTables = new Map<string, FileTable>()
  /** 解构绑定（按函数作用域）：`const { key } = plan` / `for (const { key } of plan)` →
   *  表属性追溯。作用域化是幻值堵截的同族要求——同名参数（如 injectProjectSeam 的 key）
   *  在别的函数里不得借用别处循环解构的追溯链（file-global 名字表会跨函数误命中）。 */
  const scopeDestructures = new Map<
    TsNode,
    Map<string, { table: string; prop: string }>
  >()
  const scopeStack: TsNode[] = []
  const isScopeNode = (n: TsNode): boolean =>
    ts.isArrowFunction(n) ||
    ts.isFunctionDeclaration(n) ||
    ts.isFunctionExpression(n) ||
    ts.isMethodDeclaration(n)
  const currentScopeMap = ():
    | Map<string, { table: string; prop: string }>
    | undefined => {
    const top = scopeStack[scopeStack.length - 1]
    return top === undefined ? undefined : scopeDestructures.get(top)
  }

  const resolveValueExpr = (v: TsNode): string | undefined => {
    const n = unwrap(v)
    if (ts.isStringLiteral(n)) return (n as TsStringLiteral).text
    if (ts.isIdentifier(n)) {
      const name = n.getText()
      if (paramNames.has(name)) return undefined
      return constTable.get(name)
    }
    if (ts.isPropertyAccessExpression(n)) {
      const names = chainNames(n)
      const last = names.at(1)
      const first = names.at(0)
      if (names.length === 2 && last !== undefined && first !== undefined) {
        const t = fileTables.get(last)
        return t?.get(first)?.[0]
      }
    }
    return undefined
  }
  const addProp = (props: FileTable, name: TsNode, value: TsNode): void => {
    const key = ts.isIdentifier(name)
      ? name.getText()
      : ts.isStringLiteral(name)
        ? (name as TsStringLiteral).text
        : undefined
    if (key === undefined) return
    const v = resolveValueExpr(value)
    if (v === undefined) return
    const list = props.get(key) ?? []
    if (!list.includes(v)) list.push(v)
    props.set(key, list)
  }
  const collectObjectProps = (obj: TsNode, props: FileTable): void => {
    for (const p of (obj as TsObjectLiteral).properties) {
      if (ts.isPropertyAssignment(p)) {
        const pa = p as TsPropertyAssignment
        if (pa.name !== undefined && pa.initializer !== undefined)
          addProp(props, pa.name, pa.initializer)
      }
    }
  }
  const tableOfInitializer = (init: TsNode): FileTable | undefined => {
    const lit = unwrap(init)
    const props: FileTable = new Map()
    if (ts.isObjectLiteralExpression(lit)) {
      collectObjectProps(lit, props)
    } else if (ts.isArrayLiteralExpression(lit)) {
      for (const el of (lit as TsArrayLiteral).elements) {
        const o = unwrap(el)
        if (ts.isObjectLiteralExpression(o)) collectObjectProps(o, props)
      }
    } else {
      return undefined
    }
    return props.size > 0 ? props : undefined
  }

  const collectDecls = (node: TsNode): void => {
    const scopeMap = (() => {
      if (!isScopeNode(node)) return undefined
      const m = new Map<string, { table: string; prop: string }>()
      scopeDestructures.set(node, m)
      scopeStack.push(node)
      return m
    })()
    if (ts.isParameter(node)) {
      const pname = (node as TsParameter).name
      if (ts.isIdentifier(pname)) paramNames.add(pname.getText())
    }
    if (ts.isVariableDeclaration(node)) {
      const decl = node as TsVariableDeclaration
      const init = decl.initializer
      if (init !== undefined && ts.isObjectBindingPattern(decl.name)) {
        // `const { key, factory } = plan` / for-of 解构——记录到源表追溯
        if (ts.isIdentifier(init)) {
          const src = init.getText()
          const target = scopeMap ?? currentScopeMap()
          for (const el of (decl.name as TsObjectBindingPattern).elements) {
            if (!ts.isBindingElement(el)) continue
            const be = el as TsBindingElement
            const prop = be.propertyName ?? be.name
            if (ts.isIdentifier(prop) && ts.isIdentifier(be.name))
              target?.set(be.name.getText(), {
                table: src,
                prop: prop.getText(),
              })
          }
        }
      } else if (init !== undefined && ts.isIdentifier(decl.name)) {
        const props = tableOfInitializer(init)
        if (props !== undefined) fileTables.set(decl.name.getText(), props)
      }
    }
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      // for-of / for-in 解构：VariableDeclaration 无 initializer，源表达式在循环语句上
      const loop = node as TsForOfStatement
      const fl = loop.initializer as
        | { declarations?: readonly TsNode[] | undefined }
        | undefined
      const src = loop.expression
      if (fl?.declarations !== undefined && ts.isIdentifier(src)) {
        const srcName = src.getText()
        for (const d of fl.declarations) {
          if (!ts.isVariableDeclaration(d)) continue
          const decl = d as TsVariableDeclaration
          if (!ts.isObjectBindingPattern(decl.name)) continue
          const target = scopeMap ?? currentScopeMap()
          for (const el of (decl.name as TsObjectBindingPattern).elements) {
            if (!ts.isBindingElement(el)) continue
            const be = el as TsBindingElement
            const prop = be.propertyName ?? be.name
            if (ts.isIdentifier(prop) && ts.isIdentifier(be.name))
              target?.set(be.name.getText(), {
                table: srcName,
                prop: prop.getText(),
              })
          }
        }
      }
    }
    node.forEachChild(collectDecls)
    if (scopeMap !== undefined) scopeStack.pop()
  }
  sf.forEachChild(collectDecls)

  // ── 第二遍：调用点采集 ──
  const idx: FileIndex = {
    file,
    libCalls: new Set(),
    reflectCalls: [],
    wiredLiteralArgs: [],
    argLiterals: new Set(),
    sessionEvents: [],
  }
  /** 实参位键名解析（返回多值——循环 provide 命中时表内每值各记一次调用点）：
   *  字面量直取；标识符先查解构绑定（表属性追溯）、再经常量表回值（参数遮蔽除外）；
   *  `TABLE.prop` 链与本文件表回值；`TABLE[expr]` 元素访问回整个表的全部值。 */
  const resolveKeyArg = (arg: TsNode | undefined): string[] => {
    if (arg === undefined) return []
    const n = unwrap(arg)
    if (ts.isStringLiteral(n)) return [(n as TsStringLiteral).text]
    if (ts.isIdentifier(n)) {
      const name = n.getText()
      const d = lookupScopeDestructure(name)
      if (d !== undefined) return fileTables.get(d.table)?.get(d.prop) ?? []
      if (paramNames.has(name)) return []
      const v = constTable.get(name)
      return v !== undefined ? [v] : []
    }
    if (ts.isPropertyAccessExpression(n)) {
      const names = chainNames(n)
      const last = names.at(1)
      const first = names.at(0)
      if (names.length === 2 && last !== undefined && first !== undefined)
        return fileTables.get(last)?.get(first) ?? []
      return []
    }
    if (ts.isElementAccessExpression(n)) {
      const obj = unwrap((n as TsElementAccess).expression)
      if (ts.isIdentifier(obj)) {
        const t = fileTables.get(obj.getText())
        if (t !== undefined) return [...new Set([...t.values()].flat())]
      }
      return []
    }
    return []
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
  /** 解构绑定按作用域链查找（内层优先）——同名参数遮蔽处不经外层循环解构回值 */
  const lookupScopeDestructure = (
    name: string,
  ): { table: string; prop: string } | undefined => {
    for (let i = scopeStack.length - 1; i >= 0; i--) {
      const scopeKey = scopeStack.at(i)
      if (scopeKey === undefined) continue
      const m = scopeDestructures.get(scopeKey)
      const hit = m?.get(name)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  const visit = (node: TsNode): void => {
    const pushed = isScopeNode(node)
    if (pushed) scopeStack.push(node)
    if (ts.isCaseClause(node)) {
      // 会话事件读侧分发子句（case CONST:）——session-append 锚 read 侧调用点
      for (const key of resolveKeyArg((node as TsCaseClause).expression))
        idx.sessionEvents.push({ key, role: 'read' })
    }
    if (ts.isCallExpression(node)) {
      const call = node as TsCallExpression
      const { expression } = call
      // call-arg 锚采集：任意调用实参位的字面量/经常量回值标识符（参数遮蔽除外）
      for (const arg of call.arguments) {
        const n = unwrap(arg)
        if (ts.isStringLiteral(n)) {
          idx.argLiterals.add((n as TsStringLiteral).text)
        } else if (ts.isIdentifier(n)) {
          const name = n.getText()
          if (paramNames.has(name)) continue
          const v = constTable.get(name)
          if (v !== undefined) idx.argLiterals.add(v)
        }
      }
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
        // 实参位——knowledge provide.call(reflect, NAME, …) 即此形态）
        let reflectMethod: 'get' | 'provide' | undefined
        let keyArg: TsNode | undefined
        if (
          (leaf === 'get' || leaf === 'provide') &&
          names.slice(1).some((n) => n.startsWith('reflect') || n === 'ctx')
        ) {
          reflectMethod = leaf as 'get' | 'provide'
          keyArg = call.arguments[0]
        } else if (leaf === 'call' && names.length === 2) {
          // 接收者显传形态的方法名按后缀判别（本地窄面变量名可带前缀——如
          // declareProvide.call(declareReflect, KEY, …)；实参键仍须字面量/常量回值才命中）
          const member = (names[1] ?? '').toLowerCase()
          if (member === 'get' || member.endsWith('provide')) {
            reflectMethod = member.endsWith('provide') ? 'provide' : 'get'
            keyArg = call.arguments[1]
          }
        }
        if (reflectMethod !== undefined) {
          for (const key of resolveKeyArg(keyArg))
            idx.reflectCalls.push({ method: reflectMethod, key })
        }
        // 会话事件写入点：session.append(CONST, …) 直呼或 append.call(session, CONST, …)
        // 接收者显传——第一实参位（字面量或经常量表回值标识符）
        const isSessionAppend =
          (leaf === 'append' && names[1] === 'session') ||
          (leaf === 'call' && names[1] === 'append')
        if (isSessionAppend) {
          // 直呼 session.append(key, …) 键在第一实参位；append.call(session, key, …)
          // 接收者显传键在第二实参位
          const keyArg = leaf === 'call' ? call.arguments[1] : call.arguments[0]
          for (const key of resolveKeyArg(keyArg))
            idx.sessionEvents.push({ key, role: 'append' })
        }
      }
    }
    node.forEachChild(visit)
    if (pushed) scopeStack.pop()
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

/** 导出供负样例探针/夹具复用 */
export function findSites(
  match: SideMatch,
  indexes: readonly FileIndex[],
): string[] {
  const sites = new Set<string>()
  for (const idx of indexes) {
    // 只认生产源码（同仓共置 *.test.* / *.spec.* 夹具不是接线点——5.2 起全锚统一过滤）
    if (!isDiscoveryProductionFile(idx.file.path)) continue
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
    } else if (match.anchor === 'call-arg') {
      // call-arg 锚：任意调用实参位字面量/经常量回值标识符（seamFaceOf 缝键、
      // startsWith 前缀常量等非 emit 族接线调用形态）——裸文本出现不算
      if (idx.argLiterals.has(match.literal))
        if (inPackages(idx.file.path, match.packages)) sites.add(idx.file.path)
    } else {
      // session-append 锚：写入点（role append）或读侧 case 分发子句（role read），
      // 键为第一实参位/子句表达式的字面量或常量回值——同包读写分文件时以 role 判别防跨侧虚绿
      const hit = idx.sessionEvents.some(
        (e) =>
          e.key === match.literal &&
          (match.role === undefined || e.role === match.role),
      )
      if (hit && inPackages(idx.file.path, match.packages))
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

/** M4 对账判定（纯函数——负样例夹具注入 exists 替身自证可红）：每条契约要么 test 指向
 *  一个存在的用例文件，要么 test 为 null 且 note 非空写明对端位置。指向的文件缺席或
 *  null 且 note 为空即失败并点名契约 id。 */
export function checkTestFieldRefs(
  contracts: readonly Contract[],
  exists: (path: string) => boolean,
): string[] {
  const failures: string[] = []
  for (const c of contracts) {
    if (typeof c.test === 'string') {
      if (!exists(c.test))
        failures.push(
          `test 字段对账失败：契约 ${c.id} 的 test 指向的用例文件不存在：${c.test}`,
        )
    } else if (c.test === null) {
      if (typeof c.note !== 'string' || c.note.trim() === '')
        failures.push(
          `test 字段对账失败：契约 ${c.id} 显式不立用例（test 为 null）但 note 为空——须写明对端位置`,
        )
    } else {
      failures.push(
        `test 字段对账失败：契约 ${c.id} 缺少 test 字段——须指向用例文件或显式记 null`,
      )
    }
  }
  return failures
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

/** 服务键发现：host/shared/ui 生产源码里 reflect provide/get（字面量或常量回值实参，含
 *  循环 provide 常量表回值）的名字构成「跨插件服务键契约」当且仅当提供方所在包与至少
 *  一个读取方所在包不同；判定名字是否都登记进基线 service-key 渠道（含 dirKeys. 这类
 *  前缀条目——名字以前缀条目的 key 加 keyPrefix 匹配），未登记即红，失败信息点名漏登
 *  的名字与两侧位置 */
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
    // 服务键发现扫描面：host / shared / ui 生产源码（M3 任务 9——ui 侧服务键收敛入对账）
    if (
      !path.includes('/host/') &&
      !path.includes('/shared/') &&
      !path.includes('/ui/')
    )
      continue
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
    // M4 对账字段 schema：test 必填（用例文件路径字符串或 null），spotCheck 可缺省
    // （对象形态 { date, side, action, result }——任务 6 回填，或 "由正例覆盖" 文本）
    expect(c.test === null || typeof c.test === 'string').toBe(true)
    if (c.spotCheck !== undefined)
      expect(
        typeof c.spotCheck === 'string' ||
          (typeof c.spotCheck === 'object' && c.spotCheck !== null),
      ).toBe(true)
    expect(c.producer.match).toBeTruthy()
    expect(c.consumer.match).toBeTruthy()
    // 文本匹配退役（5.2）：literal 类条目必须带调用点锚形态——裸 literal（剥注释
    // 文本匹配）不再是合法基线判据
    for (const side of [c.producer, c.consumer]) {
      if (side.match.kind === 'literal')
        expect(['call-site', 'call-arg', 'session-append']).toContain(
          side.match.anchor,
        )
    }
  }
  return raw
}

// ─────────────────────────── 测试 ───────────────────────────

describe('接线锚：基线文件 schema 校验（盘点清单按分发渠道登记——AC17）', () => {
  it('清单正本结构合法：渠道元数据齐备、每条契约带渠道与（cordis 事件）分发模式', () => {
    const baseline = loadBaseline()
    const channels = new Set(baseline.contracts.map((c) => c.channel))
    expect(channels.has('cordis-event')).toBe(true)
    expect(channels.has('session-event')).toBe(true)
    // M3 任务 9：forgeWorkbench 服务键入册（window 全局退役）——service-key 渠道恢复
    // 一条目；其它服务键回潮仍由漏登发现模式红
    expect(channels.has('service-key')).toBe(true)
    // bail/serial 型契约单独标明分发模式
    const tiers = baseline.contracts.filter(
      (c) => c.mode === 'serial' || c.mode === 'bail',
    )
    expect(tiers.length).toBeGreaterThanOrEqual(2)
  })

  it('文本匹配退役（5.2）：基线零条目使用剥注释文本匹配——literal 类全部带调用点锚', () => {
    const baseline = loadBaseline()
    const textMatched = baseline.contracts.filter((c) =>
      [c.producer, c.consumer].some(
        (side) =>
          side.match.kind === 'literal' && side.match.anchor === undefined,
      ),
    )
    expect(textMatched.map((c) => c.id)).toEqual([])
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

  it('serial 契约夹具：保留注释与诊断文案、删掉真实挂接 → 红并点名；注释与文案不再使判定命中', () => {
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
    const baseFirst = baseFixture().at(0)
    if (baseFirst === undefined)
      throw new Error('expected base fixture first file')
    expect(
      checkContracts([contract], buildIndexes([baseFirst, wired])).failures,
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
        match: {
          kind: 'literal',
          literal: 'slash/x-event',
          packages: ['p'],
          anchor: 'call-site',
        },
      },
      consumer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'slash/x-event',
          packages: ['c'],
          anchor: 'call-site',
        },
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
    const hit = hits.at(0)
    if (hit === undefined) throw new Error('expected exactly one ban hit')
    expect(hit.file).toBe('plugins/z/host/bad.ts')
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

  it('案例 a（核心回归锚）：拆 project 登记调用 → forge/forgeWorkbench 红并点名；登记调用复原 → 绿', () => {
    const contract = contractOf('forge/forgeWorkbench')
    expect(contract.producer.match).toEqual({
      kind: 'lib-call',
      exports: ['provideWorkbenchBridge'],
    })
    const consumerA: VFile = {
      path: 'plugins/task-loop/ui/dock-tabs-face.tsx',
      text: `import { createWorkbenchBridgeStore } from '${LIB_UI_WORKBENCH}'\nexport const store = (ctx: unknown): unknown => createWorkbenchBridgeStore(ctx)\n`,
    }
    const consumerB: VFile = {
      path: 'plugins/project/ui/workspace-menu-face.ts',
      text: `import { writeWorkbenchBridge } from '${LIB_UI_WORKBENCH}'\nexport const write = (ctx: unknown, v: unknown): boolean => writeWorkbenchBridge(ctx, v)\n`,
    }
    // 登记调用缺席、只剩注释与文案（假绿通道形态）→ 红并点名契约
    const constOnly: VFile = {
      path: 'plugins/project/ui/overview-dock-face.ts',
      text: `// provideWorkbenchBridge 桥登记（注释提及不算接线点）\nexport const note = (): string => 'forgeWorkbench 桥登记'\n`,
    }
    const red = checkContracts(
      [contract],
      buildIndexes([constOnly, consumerA, consumerB]),
    )
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('forge/forgeWorkbench')
    // 加回 lib-ui/workbench-service 值导入的登记调用 → 绿（判定锚在调用点，不在文本）
    const wired: VFile = {
      path: 'plugins/project/ui/overview-dock-face.ts',
      text: `import { provideWorkbenchBridge } from '${LIB_UI_WORKBENCH}'\nexport const boot = (face: unknown, factory: unknown): unknown => provideWorkbenchBridge(face, factory)\n`,
    }
    expect(
      checkContracts([contract], buildIndexes([wired, consumerA, consumerB]))
        .failures,
    ).toEqual([])
    // 同名函数但非 lib-ui/workbench-service 导入也不行：判定锚在单源模块值导入
    const otherModule: VFile = {
      path: 'plugins/project/ui/overview-dock-face.ts',
      text: `import { provideWorkbenchBridge } from './local-copy.js'\nexport const boot = (face: unknown, factory: unknown): unknown => provideWorkbenchBridge(face, factory)\n`,
    }
    expect(
      checkContracts(
        [contract],
        buildIndexes([otherModule, consumerA, consumerB]),
      ).failures,
    ).toHaveLength(1)
  })

  it('案例 b：cordis-event literal 类条目各自删发射方 → 红；required>0 的删监听方 → 红', () => {
    const entries = cordisLiteralContracts()
    expect(entries.map((c) => c.id).sort()).toEqual([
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

describe('调用点锚扩展（5.2——循环 provide / provide.call / session.append 形态，临时夹具源码）', () => {
  const svcContract = (
    id: string,
    key: string,
    producer: Contract['producer']['match'],
    consumer: Contract['consumer']['match'],
  ): Contract => ({
    id,
    export: key,
    channel: 'service-key',
    producer: { found: 1, sites: [], match: producer },
    consumer: { found: 1, sites: [], match: consumer },
    status: 'wired',
    note: '夹具',
  })

  it('循环 provide 形态：常量表 + plan 数组 + for-of 解构 + provide.call → 表内每键各记一次 provide 调用点；删调用留表 → 不命中', () => {
    const table = `const SEAM_KEYS = { projects: 'lp.projects', bugs: 'lp.bugs' } as const\n`
    const wiredText =
      table +
      `export const register = (ctx: unknown): unknown => {\n` +
      `  const provide = (ctx as { reflect?: { provide?(k: string, v?: unknown): unknown } }).reflect?.provide\n` +
      `  const plan = [{ key: SEAM_KEYS.projects }, { key: SEAM_KEYS.bugs }]\n` +
      `  for (const { key } of plan) provide?.call(ctx.reflect, key, () => ({}))\n` +
      `}\n`
    const wired: VFile = { path: 'plugins/lp/host/seams.ts', text: wiredText }
    const consumer: VFile = {
      path: 'plugins/lc/host/use.ts',
      text: `export const face = (ctx: unknown): unknown => (ctx as { reflect?: { get?(k: string): unknown } }).reflect?.get?.('lp.projects')\n`,
    }
    // 两键各记一次带键 provide 调用点
    const idx = buildIndexes([wired]).find((i) =>
      i.file.path.endsWith('seams.ts'),
    )
    expect(idx?.reflectCalls).toEqual(
      expect.arrayContaining([
        { method: 'provide', key: 'lp.projects' },
        { method: 'provide', key: 'lp.bugs' },
      ]),
    )
    // 双侧在场 → 绿
    const contract = svcContract(
      'fixture/loop-provide',
      'lp.projects',
      { kind: 'reflect', method: 'provide', key: 'lp.projects' },
      { kind: 'reflect', method: 'get', key: 'lp.projects' },
    )
    expect(
      checkContracts([contract], buildIndexes([wired, consumer])).failures,
    ).toEqual([])
    // 删调用、保留常量表 → 红并点名（文本锚已退役，表在场不顶替调用点）
    const tableOnly: VFile = {
      path: 'plugins/lp/host/seams.ts',
      text:
        table +
        `// SEAM_KEYS.projects 注册已删（表与注释在场不构成调用点）\n` +
        `export const note = (): string => SEAM_KEYS.projects\n`,
    }
    const red = checkContracts([contract], buildIndexes([tableOnly, consumer]))
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fixture/loop-provide')
  })

  it('provide.call 形态：常量回值第二实参位 → 命中；删调用留常量 → 不命中', () => {
    const wired: VFile = {
      path: 'plugins/pk/host/svc.ts',
      text: `const SVC_NAME = 'sky/call-svc'\nexport const boot = (reflect: unknown): unknown => (reflect as { provide(k: string, v: unknown): unknown }).provide.call(reflect, SVC_NAME, {})\n`,
    }
    const consumer: VFile = {
      path: 'plugins/pk2/host/use.ts',
      text: `export const face = (reflect: unknown): unknown => (reflect as { reflect?: { get?(k: string): unknown } }).reflect?.get?.('sky/call-svc')\n`,
    }
    const contract = svcContract(
      'fixture/provide-call',
      'sky/call-svc',
      { kind: 'reflect', method: 'provide', key: 'sky/call-svc' },
      { kind: 'reflect', method: 'get', key: 'sky/call-svc' },
    )
    expect(
      checkContracts([contract], buildIndexes([wired, consumer])).failures,
    ).toEqual([])
    const constOnly: VFile = {
      path: 'plugins/pk/host/svc.ts',
      text: `const SVC_NAME = 'sky/call-svc'\nexport const note = (): string => SVC_NAME\n`,
    }
    const red = checkContracts([contract], buildIndexes([constOnly, consumer]))
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fixture/provide-call')
  })

  it('session.append 形态：写入第一实参位常量 → append 侧命中；读侧 case 子句 → read 侧命中；删调用/子句留常量 → 对应侧不命中且不跨侧虚绿', () => {
    const writer: VFile = {
      path: 'plugins/sw/host/write.ts',
      text: `const HANDOFF = 'se/handoff'\nexport const w = (session: unknown): void => { (session as { append(t: string, d: unknown): void }).append.call(session, HANDOFF, {}) }\n`,
    }
    const reader: VFile = {
      path: 'plugins/sw/host/projection.ts',
      text: `const HANDOFF = 'se/handoff'\nexport const r = (x: string): string => { switch (x) { case HANDOFF: return 'a' }\n return 'b' }\n`,
    }
    const contract: Contract = {
      id: 'fixture/session-append',
      export: 'se/handoff',
      channel: 'session-event',
      producer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'se/handoff',
          anchor: 'session-append',
          role: 'append',
        },
      },
      consumer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'se/handoff',
          anchor: 'session-append',
          role: 'read',
        },
      },
      status: 'wired',
      note: '夹具',
    }
    // 双侧调用点在场 → 绿
    expect(
      checkContracts([contract], buildIndexes([writer, reader])).failures,
    ).toEqual([])
    // 删写入调用留常量 → producer 红且不跨侧虚绿（read 子句不顶替 append 位）
    const constOnlyWriter: VFile = {
      path: 'plugins/sw/host/write.ts',
      text: `const HANDOFF = 'se/handoff'\nexport const note = (): string => HANDOFF\n`,
    }
    const noWriter = checkContracts(
      [contract],
      buildIndexes([constOnlyWriter, reader]),
    )
    expect(noWriter.failures).toHaveLength(1)
    expect(noWriter.failures[0]).toContain('fixture/session-append')
    // 删读侧 case 子句 → consumer 红
    const noReader: VFile = {
      path: 'plugins/sw/host/projection.ts',
      text: `const HANDOFF = 'se/handoff'\nexport const r = (x: string): string => (x === HANDOFF ? 'a' : 'b')\n`,
    }
    const noCase = checkContracts([contract], buildIndexes([writer, noReader]))
    expect(noCase.failures).toHaveLength(1)
    expect(noCase.failures[0]).toContain('fixture/session-append')
  })

  it('call-arg 锚：任意调用实参位字面量/常量回值 → 命中；删调用留常量/文本 → 不命中', () => {
    const wired: VFile = {
      path: 'plugins/ca/host/face.ts',
      text: `const SEAM = 'ca.seam'\nexport const boot = (ctx: unknown): unknown => (ctx as { reflect?: { provide?(k: string, v?: unknown): unknown } }).reflect?.provide?.('ca.seam', {})\nexport const h = (c: unknown): unknown => seamOf(c, SEAM, 'm')\n`,
    }
    const contract: Contract = {
      id: 'fixture/call-arg',
      export: 'ca.seam',
      channel: 'service-key',
      producer: {
        found: 1,
        sites: [],
        match: { kind: 'reflect', method: 'provide', key: 'ca.seam' },
      },
      consumer: {
        found: 1,
        sites: [],
        match: {
          kind: 'literal',
          literal: 'ca.seam',
          packages: ['ca'],
          anchor: 'call-arg',
        },
      },
      status: 'wired',
      note: '夹具',
    }
    expect(checkContracts([contract], buildIndexes([wired])).failures).toEqual(
      [],
    )
    // 删调用留常量声明与诊断文案字符串 → 红（文本锚退役）
    const constOnly: VFile = {
      path: 'plugins/ca/host/face.ts',
      text: `const SEAM = 'ca.seam'\nexport const note = (): string => 'ca.seam 缝已删（文案与常量不算调用点）'\n`,
    }
    const red = checkContracts([contract], buildIndexes([constOnly]))
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fixture/call-arg')
  })
})

describe('基线全条目拆线夹具（5.2 AC——每条契约提供方/消费方调用点锚均可红并点名，临时夹具源码）', () => {
  const LIB = LIB_PLUGIN_EVENTS

  /** 按基线 match 形态生成最小在 Wired 夹具（临时源码，不变异仓库文件）；
   *  idx = 同侧多文件序号（required > 1 的侧每 required 一份调用点——如
   *  project-ports-query producer 两包发射） */
  const fixtureOf = (
    match: SideMatch,
    side: 'producer' | 'consumer',
    idx = 0,
  ): VFile => {
    const pkg =
      match.kind === 'reflect' || match.kind === 'literal'
        ? (match.packages?.[0] ?? `${side}-pkg`)
        : `${side}-pkg`
    const path = `plugins/${pkg}/host/wire${idx}.ts`
    if (match.kind === 'lib-call') {
      const fn = match.exports.at(0)
      if (fn === undefined)
        throw new Error('expected lib-call match export name')
      return {
        path,
        text: `import { ${fn} } from '${LIB}'\nexport const go = (): unknown => ${fn}(null as never, {})\n`,
      }
    }
    if (match.kind === 'reflect') {
      const key = match.keyPrefix === true ? `${match.key}fixture` : match.key
      const arg = match.method === 'provide' ? `'${key}', {}` : `'${key}'`
      return {
        path,
        text: `export const go = (ctx: unknown): unknown => (ctx as { reflect?: { ${match.method}?(k: string, v?: unknown): unknown } }).reflect?.${match.method}?.(${arg})\n`,
      }
    }
    if (match.anchor === 'call-site') {
      const decl =
        match.viaConst === undefined
          ? ''
          : `const ${match.viaConst} = '${match.literal}'\n`
      const arg =
        match.viaConst === undefined ? `'${match.literal}'` : match.viaConst
      return {
        path,
        text: `${decl}export const fire = (ctx: unknown): unknown => (ctx as { bail(s: unknown, n: string, p: unknown): unknown }).bail(ctx, ${arg}, {})\n`,
      }
    }
    if (match.anchor === 'call-arg') {
      return {
        path,
        text: `export const h = (c: unknown): unknown => seamOf(c, '${match.literal}', 'm')\n`,
      }
    }
    if (match.role === 'read') {
      return {
        path,
        text: `const K = '${match.literal}'\nexport const r = (x: string): string => { switch (x) { case K: return 'a' }\n return 'b' }\n`,
      }
    }
    return {
      path,
      text: `const K = '${match.literal}'\nexport const w = (s: unknown): void => { (s as { append(t: string, d: unknown): void }).append.call(s, K, {}) }\n`,
    }
  }

  it.each(loadBaseline().contracts)(
    '$id：双侧调用点在场 → 绿；删提供方 → 红并点名；required>0 时删消费方 → 红并点名',
    (c) => {
      // required > 1 的侧按 required 份数各生一份调用点夹具（同侧多包发射——五缝查询等）
      const producerFixtures = Array.from(
        { length: Math.max(1, c.producer.required ?? 1) },
        (_, i) => fixtureOf(c.producer.match, 'producer', i),
      )
      const consumerFixtures = Array.from(
        { length: Math.max(1, c.consumer.required ?? 1) },
        (_, i) => fixtureOf(c.consumer.match, 'consumer', i),
      )
      // 双侧在场 → 全绿
      expect(
        checkContracts(
          [c],
          buildIndexes([...producerFixtures, ...consumerFixtures]),
        ).failures,
      ).toEqual([])
      // 删提供方（required > 0 时保留消费方）→ 红并点名（required 0 侧 = 改登记退役面，不判）
      if ((c.producer.required ?? 1) > 0) {
        const noProducer = checkContracts([c], buildIndexes(consumerFixtures))
        expect(noProducer.failures).toHaveLength(1)
        expect(noProducer.failures[0]).toContain(c.id)
      }
      // 删消费方（required > 0 时）→ 红并点名
      if ((c.consumer.required ?? 1) > 0) {
        const noConsumer = checkContracts([c], buildIndexes(producerFixtures))
        expect(noConsumer.failures).toHaveLength(1)
        expect(noConsumer.failures[0]).toContain(c.id)
      }
    },
  )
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
      match: { kind: 'literal', literal: name, anchor: 'call-site' },
    },
    consumer: {
      found: 1,
      sites: [],
      match: { kind: 'literal', literal: name, anchor: 'call-site' },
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

  it('服务键：循环 provide 常量表形态也被发现（表内每键 = 一次 provide 调用点），漏登即红', () => {
    const provider: VFile = {
      path: 'plugins/lpa/host/seams.ts',
      text:
        `const LP_KEYS = { a: 'sky/loop-a', b: 'sky/loop-b' } as const\n` +
        `export const register = (ctx: unknown): void => {\n` +
        `  const provide = (ctx as { reflect?: { provide?(k: string, v?: unknown): unknown } }).reflect?.provide\n` +
        `  const plan = [{ key: LP_KEYS.a }, { key: LP_KEYS.b }]\n` +
        `  for (const { key } of plan) provide?.call(ctx.reflect, key, () => ({}))\n` +
        `}\n`,
    }
    const failures = discoverUnregisteredServiceKeys(
      [],
      buildIndexes([
        provider,
        reflectGet('lpb', 'get.ts', 'sky/loop-a'),
        reflectGet('lpb', 'get2.ts', 'sky/loop-b'),
      ]),
    )
    expect(failures).toHaveLength(2)
    expect(failures.every((f) => f.includes('清单漏登'))).toBe(true)
    expect(failures.join('\n')).toContain('sky/loop-a')
    expect(failures.join('\n')).toContain('sky/loop-b')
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

  it('存量缺口已出清：spec-list/spec-anchor 翻 wired，清单零剩余 gap', () => {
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

  it('发现模式实跑：服务键与字面量事件渠道与基线互相闭合（零漏登零多登即绿）', () => {
    // 服务键发现扫描面 = host/shared/ui 生产源码（M3 任务 9 扩 ui 段）；字面量事件 = plugins 全部生产源码
    const segmentIndexes = buildIndexes(
      collectSegmentFiles(['host', 'shared', 'ui']),
    )
    expect(
      discoverUnregisteredServiceKeys(baseline.contracts, segmentIndexes),
    ).toEqual([])
    expect(discoverUnregisteredEvents(baseline.contracts, indexes)).toEqual([])
  })
})

describe('事件名字面量禁令（收编守卫——插件 host/shared/ui 生产源码零接线字面量）', () => {
  it('host/shared/ui 源码里基线 cordis 事件契约名不作为接线调用事件名实参的字面量出现', () => {
    const baseline = loadBaseline()
    const eventNames = baseline.contracts
      .filter((c) => c.channel === 'cordis-event')
      .map((c) => c.export)
    const files = collectSegmentFiles(['host', 'shared', 'ui'])
    const constTable = buildConstTable(files)
    const hits = literalBanHits(eventNames, files, constTable)
    expect(
      hits.map(
        (h) => `${h.file}（${h.method} 调用实参位字面量 "${h.literal}"）`,
      ),
    ).toEqual([])
  })
})

// ──────────────────── 三事件名 lib 单源（plugin-interaction-contract-m3 §事件类型化） ───────────────────────────

describe('三事件名 lib 单源（m3——forge/progress 与 slash/input-insert-* 事件名只在 lib 定义）', () => {
  /** m3 收敛的三个事件名 → lib 内唯一合法定义路径 */
  const SINGLE_SOURCE = [
    ['forge/progress', 'lib/api/src/plugin-events.ts'],
    ['slash/input-insert-reference', 'lib/ui/src/plugin-events.ts'],
    ['slash/input-insert-text', 'lib/ui/src/plugin-events.ts'],
  ] as const

  it('plugins 生产源码零字面量接线实参、零包内自定义常量；lib 内各恰一处定义于单源路径', () => {
    const names: string[] = SINGLE_SOURCE.map(([name]) => name)
    const pluginFiles = collectProductionFiles().filter((f) =>
      isDiscoveryProductionFile(f.path),
    )
    const pluginConsts = buildConstTable(pluginFiles)
    // 包内自定义常量：任何插件生产源码 const 回值到三个事件名即红
    const leakedConsts = [...pluginConsts.entries()].filter(([, value]) =>
      names.includes(value),
    )
    expect(leakedConsts.map(([key]) => `包内常量 ${key} 回值事件名`)).toEqual(
      [],
    )
    // 字面量：emit 族接线调用的事件名实参位出现三个名字即红（测试/夹具不入扫描面）
    const hits = literalBanHits(names, pluginFiles, pluginConsts)
    expect(
      hits.map(
        (h) => `${h.file}（${h.method} 调用实参位字面量 "${h.literal}"）`,
      ),
    ).toEqual([])
    // lib 单源：每个事件名在 lib 内恰一处 const 定义，且落在点名路径
    const libFiles = collectLibSourceFiles()
    for (const [name, path] of SINGLE_SOURCE) {
      const pathConsts = buildConstTable(
        libFiles.filter((f) => f.path === path),
      )
      const defs = [...pathConsts.entries()].filter(
        ([, value]) => value === name,
      )
      expect(defs, `${name} 恰一处定义于 ${path}`).toHaveLength(1)
      const elseConsts = buildConstTable(
        libFiles.filter((f) => f.path !== path),
      )
      expect(
        [...elseConsts.entries()].filter(([, value]) => value === name),
        `${name} 不得在 lib 其它路径定义`,
      ).toEqual([])
    }
  })
})

// ──────────────────── inject 名单扫描（plugin-interaction-contract-m2 AC 1.3/1.4） ────────────────────

describe('inject 名单扫描（m2——inject 只含官方服务，与 plugin-contracts 跨插件键名对账）', () => {
  /** 跨插件键名对账正本：读 lib/api/src/plugin-contracts.ts 实文 */
  const crossKeysOfLib = (): Set<string> =>
    collectCrossPluginKeys(
      readFileSync(
        fileURLToPath(
          new URL('../../lib/api/src/plugin-contracts.ts', import.meta.url),
        ),
        'utf8',
      ),
    )

  it('负样例一：夹具 inject 数组含跨插件键（forge.projects）→ 红并点名插件与键名', () => {
    const fixture: VFile[] = [
      {
        path: 'plugins/fx-a/host/index.ts',
        text: `export const config = { inject: ['tools', 'forge.projects'] }\n`,
      },
    ]
    const failures = reconcileInjectLists(
      collectInjectLists(fixture, buildConstTable(fixture)),
      crossKeysOfLib(),
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('fx-a')
    expect(failures[0]).toContain('forge.projects')
  })

  it('负样例二：夹具 inject 只含官方服务键 → 绿', () => {
    const fixture: VFile[] = [
      {
        path: 'plugins/fx-b/host/index.ts',
        text: `export const config = { inject: ['tools', 'systemPrompt', 'profileContext'] }\n`,
      },
    ]
    expect(
      reconcileInjectLists(
        collectInjectLists(fixture, buildConstTable(fixture)),
        crossKeysOfLib(),
      ),
    ).toEqual([])
  })

  it('负样例三：键名经常量回值注入（inject: [SEAM_KEYS.projects]）→ 对账红；常量改值漂移出契约键 → 不再命中（漂移可被机制察觉）', () => {
    const driftProbe = (value: string): VFile[] => [
      {
        path: 'plugins/fx-c/host/index.ts',
        text:
          `const SEAM_KEYS = { projects: '${value}' } as const\n` +
          `export const config = { inject: [SEAM_KEYS.projects] }\n`,
      },
    ]
    // 常量回值 = 跨插件契约键 → 红（常量逃不过扫描——改值漂移不是豁免通道）
    const hit = reconcileInjectLists(
      collectInjectLists(
        driftProbe('forge.projects'),
        buildConstTable(driftProbe('forge.projects')),
      ),
      crossKeysOfLib(),
    )
    expect(hit).toHaveLength(1)
    expect(hit[0]).toContain('fx-c')
    // 改值漂移后不再是对账正本内的键 → 不命中本对账（键若仍是跨插件服务，由服务键发现模式判漏登兜底）
    expect(
      reconcileInjectLists(
        collectInjectLists(
          driftProbe('drift.key'),
          buildConstTable(driftProbe('drift.key')),
        ),
        crossKeysOfLib(),
      ),
    ).toEqual([])
  })

  it('真扫描：六插件 host/index.ts 的 inject 名单与 plugin-contracts 跨插件键名对账（对账零失败即绿——inject 名单只含官方服务）', () => {
    const sixPlugins = [
      'spec',
      'task-loop',
      'project',
      'knowledge',
      'expert-squad',
      'forge',
    ]
    const files = collectProductionFiles().filter((f) =>
      sixPlugins.some((p) => f.path === `plugins/${p}/host/index.ts`),
    )
    expect(files).toHaveLength(sixPlugins.length)
    const lists = collectInjectLists(
      files,
      buildConstTable(collectProductionFiles()),
    )
    const failures = reconcileInjectLists(lists, crossKeysOfLib())
    // 白名单外非契约键（官方名单演进）由白名单常量承载：此处只判跨插件键
    expect(failures).toEqual([])
  })

  it('扫描器自证：真扫描装配面可解析六插件文件且对账零失败（inject 清零后的现状锚）', () => {
    const sixPlugins = [
      'spec',
      'task-loop',
      'project',
      'knowledge',
      'expert-squad',
      'forge',
    ]
    const files = collectProductionFiles().filter((f) =>
      sixPlugins.some((p) => f.path === `plugins/${p}/host/index.ts`),
    )
    expect(files).toHaveLength(sixPlugins.length)
    const lists = collectInjectLists(
      files,
      buildConstTable(collectProductionFiles()),
    )
    const failures = reconcileInjectLists(lists, crossKeysOfLib())
    // spec/task-loop 的 forge.projects 已随 M2 清零出 inject 名单——对账恒零失败
    expect(failures).toEqual([])
  })
})

// ──────────────────── forgeWorkbench 服务键（M3 任务 9——ui 段接线锚 + 键名单源） ────────────────────

describe('forgeWorkbench 服务键（M3 任务 9——三调用点逐一 pin + 键名 lib-ui 单源）', () => {
  const entryOf = (): Contract => {
    const c = loadBaseline().contracts.find(
      (x) => x.id === 'forge/forgeWorkbench',
    )
    expect(c).toBeDefined()
    return c as Contract
  }

  it('契约登记形态：service-key 渠道 wired，producer 1 + consumer 2（knowledge 消费方已随桥死面清理退役）', () => {
    const c = entryOf()
    expect(c.channel).toBe('service-key')
    expect(c.status).toBe('wired')
    expect(c.producer.required).toBe(1)
    expect(c.consumer.required).toBe(2)
  })

  it('真扫描三调用点逐一在场且落点名文件（per-export 精度——同侧多 exports 任一命中不算旁证）', () => {
    const indexes = buildIndexes(collectProductionFiles())
    const sitesOf = (exports: readonly string[]): string[] =>
      findSites({ kind: 'lib-call', exports }, indexes)
    expect(sitesOf(['provideWorkbenchBridge'])).toEqual([
      'plugins/project/ui/overview-dock-face.ts',
    ])
    expect(sitesOf(['createWorkbenchBridgeStore'])).toEqual([
      'plugins/forge/ui/workbench/ports/project-follow.ts',
      'plugins/task-loop/ui/dock-tabs-face.tsx',
    ])
    expect(sitesOf(['writeWorkbenchBridge'])).toEqual([
      'plugins/project/ui/workspace-menu-face.ts',
    ])
  })

  it('键名单源：forgeWorkbench 恰一处 const 定义于 lib/ui/src/workbench-service.ts，plugins 生产源码零包内自定义常量回值', () => {
    const libFiles = collectLibSourceFiles()
    const path = 'lib/ui/src/workbench-service.ts'
    const defs = [
      ...buildConstTable(libFiles.filter((f) => f.path === path)).entries(),
    ].filter(([, value]) => value === 'forgeWorkbench')
    expect(defs, 'forgeWorkbench 恰一处定义于 ' + path).toHaveLength(1)
    const elseConsts = buildConstTable(libFiles.filter((f) => f.path !== path))
    expect(
      [...elseConsts.entries()].filter(
        ([, value]) => value === 'forgeWorkbench',
      ),
      'forgeWorkbench 不得在 lib 其它路径定义',
    ).toEqual([])
    const pluginConsts = buildConstTable(
      collectProductionFiles().filter((f) => isDiscoveryProductionFile(f.path)),
    )
    expect(
      [...pluginConsts.entries()]
        .filter(([, value]) => value === 'forgeWorkbench')
        .map(([key]) => '包内常量 ' + key + ' 回值服务键名'),
    ).toEqual([])
  })
})

// ──────────────────── M4 对账：test 字段（每条契约指向存在的用例文件，或显式不立用例） ────────────────────

describe('M4 对账：基线 test 字段（指向存在的用例文件，或 null + note 写明对端位置）', () => {
  const baseline = loadBaseline()
  const existsInRepo = (p: string): boolean => existsSync(join(ROOT, p))

  it.each(baseline.contracts)('test 字段对账：$id', (c) => {
    expect(checkTestFieldRefs([c], existsInRepo)).toEqual([])
  })

  it('全量契约逐条判定汇总（结算输出）', () => {
    const failures = checkTestFieldRefs(baseline.contracts, existsInRepo)
    const lines = baseline.contracts.map(
      (c) =>
        `[PASS] ${c.id} → ` +
        (typeof c.test === 'string'
          ? c.test
          : 'null（显式不立用例，note 已写明对端位置）'),
    )
    // eslint-disable-next-line no-console
    console.log(
      `test 字段对账（${baseline.contracts.length} 条契约逐条判定）：\n${lines.join('\n')}\n失败 ${failures.length} 条`,
    )
    expect(failures).toEqual([])
  })
})

describe('test 字段判定自测（临时夹具——反例注入证明可红并点名契约 id）', () => {
  const fixtureOf = (test: string | null, note: string): Contract => ({
    id: 'fixture/test-field',
    export: 'FIXTURE_EVENT',
    channel: 'cordis-event',
    mode: 'emit',
    producer: {
      found: 1,
      sites: [],
      match: { kind: 'lib-call', exports: ['emitFixture'] },
    },
    consumer: {
      found: 1,
      sites: [],
      match: { kind: 'lib-call', exports: ['onFixture'] },
    },
    status: 'wired',
    note,
    test,
  })

  it('反例 1：test 指向不存在的用例文件 → 红并点名契约 id；文件在场（复原）→ 绿', () => {
    const c = fixtureOf('tests/missing/journey/case.test.ts', '夹具')
    // 弄坏点：exists 判定为假 = 指向的文件缺席
    const red = checkTestFieldRefs([c], () => false)
    expect(red).toHaveLength(1)
    expect(red[0]).toContain('fixture/test-field')
    expect(red[0]).toContain('tests/missing/journey/case.test.ts')
    // 复原：文件在场 → 绿
    expect(checkTestFieldRefs([c], () => true)).toEqual([])
  })

  it('反例 2：test 为 null 且 note 为空 → 红并点名契约 id；note 补齐（复原）→ 绿', () => {
    const c = fixtureOf(null, '')
    const red = checkTestFieldRefs([c], () => true)
    expect(red).toHaveLength(1)
    expect(red[0]).toContain('fixture/test-field')
    expect(red[0]).toContain('note 为空')
    // 复原：note 写明对端位置 → 绿
    expect(
      checkTestFieldRefs(
        [fixtureOf(null, '对端在官方编辑器包内（进程外）')],
        () => true,
      ),
    ).toEqual([])
  })

  it('缺 test 字段（undefined）→ 红并点名契约 id', () => {
    const c = fixtureOf(null, '夹具')
    const bad = { ...c, test: undefined } as Contract
    const red = checkTestFieldRefs([bad], () => true)
    expect(red).toHaveLength(1)
    expect(red[0]).toContain('fixture/test-field')
    expect(red[0]).toContain('缺少 test 字段')
  })
})

// ──────────────────── inject 名单扫描严格变体（plugin-dependency-declaration-cleanup——「恰为」名单断言基底） ────────────────────

// TsApi 接口扩充（声明合并）：严格变体需识别数组展开元素
interface TsApi {
  isSpreadElement(node: TsNode): boolean
}

/** inject 名单扫描严格变体（依赖声明清账 spec——每插件精确名单断言挂本函数，不在各插件测试散写）：
 *  与 collectInjectLists 同一扫描面（host/index.ts 的 inject 数组，元素取字符串字面量、
 *  常量回值标识符与平面表回值），但两类漏采形态不静默过滤而是报错点名：
 *  ① 元素解析失败——展开元素、运行期变量、其它非常量表达式、非数组初值 → 失败并点名插件与元素；
 *  ② 同一插件多处 inject 声明 → 失败并点名插件与各声明文件。
 *  既有 reconcileInjectLists（inject 只含官方服务对账）与 forge 相关断言保持不动。 */
export function collectInjectListsStrict(
  files: readonly VFile[],
  constTable: Map<string, string>,
): { lists: InjectList[]; failures: string[] } {
  const flatTables = buildFlatObjectTables(files)
  const lists: InjectList[] = []
  const failures: string[] = []
  const declarations = new Map<string, string[]>()
  const unwrap = (n: TsNode): TsNode => {
    let cur = n
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)) {
      cur = (cur as TsWrapper).expression
    }
    return cur
  }
  for (const f of files) {
    const plugin = packageOfPath(f.path)
    if (plugin === undefined || !f.path.endsWith('host/index.ts')) continue
    const sf = ts.createSourceFile(
      f.path,
      f.text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    )
    const resolveElement = (el: TsNode): string | undefined => {
      if (ts.isStringLiteral(el)) return (el as TsStringLiteral).text
      if (ts.isIdentifier(el)) return constTable.get(el.getText())
      if (ts.isPropertyAccessExpression(el)) {
        const names = chainNames(el)
        const last = names.at(1)
        const first = names.at(0)
        if (names.length === 2 && last !== undefined && first !== undefined)
          return flatTables.get(last)?.get(first)
      }
      return undefined
    }
    const countDeclaration = (): void => {
      const at = declarations.get(plugin) ?? []
      at.push(f.path)
      declarations.set(plugin, at)
    }
    const collectFromArray = (init: TsNode): void => {
      const lit = unwrap(init)
      if (!ts.isArrayLiteralExpression(lit)) {
        failures.push(
          `inject 名单严格解析失败：插件 ${plugin}（${f.path}）inject 初值不是数组字面量（${init.getText()}）——名单不可静态枚举，禁用`,
        )
        countDeclaration()
        return
      }
      const keys: string[] = []
      for (const el of (lit as TsArrayLiteral).elements) {
        const n = unwrap(el)
        if (ts.isStringLiteral(n)) {
          keys.push((n as TsStringLiteral).text)
          continue
        }
        if (ts.isSpreadElement(n)) {
          failures.push(
            `inject 名单严格解析失败：插件 ${plugin}（${f.path}）inject 数组含展开元素（${n.getText()}）——展开使名单不可静态枚举，禁用`,
          )
          continue
        }
        const resolved = resolveElement(n)
        if (resolved !== undefined) {
          keys.push(resolved)
          continue
        }
        failures.push(
          `inject 名单严格解析失败：插件 ${plugin}（${f.path}）inject 元素无法解析为静态键名（${n.getText()}）——运行期变量使名单不可静态枚举，禁用`,
        )
      }
      countDeclaration()
      lists.push({ plugin, file: f.path, keys })
    }
    const visit = (node: TsNode): void => {
      if (ts.isPropertyAssignment(node)) {
        const pa = node as TsPropertyAssignment
        if (pa.name.getText() === 'inject' && pa.initializer !== undefined)
          collectFromArray(pa.initializer)
      }
      // 赋值形态（specCordisPlugin.inject = [...] 同款——左端 `X.inject`）
      if (ts.isBinaryExpression(node)) {
        const bin = node as TsBinaryExpression
        if (
          bin.operatorToken.getText() === '=' &&
          ts.isPropertyAccessExpression(bin.left) &&
          (bin.left as TsPropertyAccess).name.getText() === 'inject'
        )
          collectFromArray(bin.right)
      }
      node.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }
  for (const [plugin, at] of declarations) {
    if (at.length > 1)
      failures.push(
        `inject 名单严格解析失败：插件 ${plugin} 存在 ${at.length} 处 inject 声明（${[...new Set(at)].join(', ')}）——每插件恰一处声明`,
      )
  }
  return { lists, failures }
}

// ──────────────────── 严格变体自证（内联夹具源码——反例注入：弄坏 → 红 → 复原 → 绿） ────────────────────

describe('inject 名单扫描严格变体（依赖声明清账——元素解析失败即失败、每插件恰一处声明）', () => {
  const pluginFile = (
    pkg: string,
    injectExpr: string,
    prelude = '',
  ): VFile => ({
    path: `plugins/${pkg}/host/index.ts`,
    text: `${prelude}export const config = { inject: ${injectExpr} }\n`,
  })
  const scan = (files: readonly VFile[]) =>
    collectInjectListsStrict(files, buildConstTable(files))

  it('反例一（展开元素）：inject 数组含展开 → 报错并点名插件与元素；复原为字面量 → 绿', () => {
    const red = scan([pluginFile('fx-sp', "['tools', ...runtimeKeys()]")])
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fx-sp')
    expect(red.failures[0]).toContain('展开元素')
    expect(red.failures[0]).toContain('runtimeKeys()')
    // 展开元素被报错点名而非静默漏采：lists 只含可解析的 'tools'，不含幻元素
    expect(red.lists[0]?.keys).toEqual(['tools'])
    // 复原：字面量数组 → 绿
    expect(scan([pluginFile('fx-sp', "['tools']")]).failures).toEqual([])
  })

  it('反例二（运行期变量）：inject 元素为非常量标识符 → 报错并点名插件与元素；常量回值标识符仍合法 → 绿', () => {
    const bad = pluginFile(
      'fx-var',
      '[RUNTIME_KEYS]',
      `const RUNTIME_KEYS = buildKeys()\n`,
    )
    const red = scan([bad])
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fx-var')
    expect(red.failures[0]).toContain('RUNTIME_KEYS')
    expect(red.failures[0]).toContain('无法解析为静态键名')
    // 复原：元素经全仓常量表/平面表回值（静态可枚举）→ 绿且全采
    const good = pluginFile(
      'fx-var',
      '[TOOLS_KEY, FACE_KEYS.a]',
      `const TOOLS_KEY = 'tools'\nconst FACE_KEYS = { a: 'systemPrompt' } as const\n`,
    )
    const ok = scan([good])
    expect(ok.failures).toEqual([])
    expect(ok.lists[0]?.keys).toEqual(['tools', 'systemPrompt'])
  })

  it('反例三（两处声明）：同一插件两处 inject 声明 → 报错并点名插件与声明处；复原单处 → 绿', () => {
    const twoDecls: VFile = {
      path: 'plugins/fx-dup/host/index.ts',
      text:
        `export const a = { inject: ['tools'] }\n` +
        `export const b = { inject: ['systemPrompt'] }\n`,
    }
    const red = scan([twoDecls])
    expect(red.failures).toHaveLength(1)
    expect(red.failures[0]).toContain('fx-dup')
    expect(red.failures[0]).toContain('2 处 inject 声明')
    expect(red.failures[0]).toContain('plugins/fx-dup/host/index.ts')
    // 复原：单处声明 → 绿
    expect(
      scan([pluginFile('fx-dup', "['tools', 'systemPrompt']")]).failures,
    ).toEqual([])
  })

  it('真扫描：分类表六插件（含 markdown-kit、不含 forge）host/index.ts 严格扫描零失败——每插件恰一处声明且全部元素可解析', () => {
    const sixPlugins = [
      'expert-squad',
      'knowledge',
      'markdown-kit',
      'project',
      'spec',
      'task-loop',
    ]
    const all = collectProductionFiles()
    const files = all.filter((f) =>
      sixPlugins.some((p) => f.path === `plugins/${p}/host/index.ts`),
    )
    expect(files).toHaveLength(sixPlugins.length)
    const { lists, failures } = collectInjectListsStrict(
      files,
      buildConstTable(all),
    )
    // 严格解析零失败：无展开/运行期元素、每插件恰一处 inject 声明
    expect(failures).toEqual([])
    expect(lists.map((l) => l.plugin).sort()).toEqual([...sixPlugins].sort())
    // forge 不在严格变体扫描清单内（既有 forge 断言保持不动）
    expect(lists.some((l) => l.plugin === 'forge')).toBe(false)
  })

  it('inject 精确名单（依赖分类表「恰为」——expert-squad / knowledge / project 集合相等）', () => {
    const anchorPlugins = ['expert-squad', 'knowledge', 'project']
    const all = collectProductionFiles()
    const scanned = collectInjectListsStrict(
      all.filter((f) =>
        anchorPlugins.some((p) => f.path === `plugins/${p}/host/index.ts`),
      ),
      buildConstTable(all),
    )
    // 严格解析零失败：无展开/运行期元素、每插件恰一处 inject 声明
    expect(scanned.failures).toEqual([])
    const byPlugin = new Map(scanned.lists.map((l) => [l.plugin, l.keys]))
    expect(byPlugin.size).toBe(3)
    // 集合相等（恰为）——排序后逐位比较：多登、漏登、改键均红
    const sortedKeys = (k: readonly string[]) => [...k].sort()
    expect(sortedKeys(byPlugin.get('expert-squad') ?? [])).toEqual(
      [
        'agentPresets',
        'connection',
        'skills',
        'subagents',
        'systemPrompt',
      ].sort(),
    )
    // knowledge：connection 随旧运输面退役（knowledge-typert-data-path——数据通路改走 Typert）
    expect(sortedKeys(byPlugin.get('knowledge') ?? [])).toEqual(
      ['systemPrompt', 'tools', 'workspaceRegistry'].sort(),
    )
    expect(sortedKeys(byPlugin.get('project') ?? [])).toEqual(
      ['systemPrompt', 'tools', 'workspaceRegistry'].sort(),
    )
  })
})

// ──────────────────── inject 精确名单（anchor-lists-b——spec / markdown-kit「恰为」集合相等） ────────────────────

describe('inject 精确名单（依赖分类表「恰为」——spec / markdown-kit 集合相等）', () => {
  const anchorPlugins = ['spec', 'markdown-kit']
  const all = collectProductionFiles()
  const scanned = collectInjectListsStrict(
    all.filter((f) =>
      anchorPlugins.some((p) => f.path === `plugins/${p}/host/index.ts`),
    ),
    buildConstTable(all),
  )
  // 严格解析零失败：无展开/运行期元素、每插件恰一处 inject 声明
  expect(scanned.failures).toEqual([])
  const byPlugin = new Map(scanned.lists.map((l) => [l.plugin, l.keys]))
  expect(byPlugin.size).toBe(2)
  // 集合相等（恰为）——排序后逐位比较：多登、漏登、改键均红
  const sortedKeys = (k: readonly string[]) => [...k].sort()
  expect(sortedKeys(byPlugin.get('spec') ?? [])).toEqual(
    [
      'agents',
      'sessionProjections',
      'systemPrompt',
      'tools',
      'workspaceRegistry',
    ].sort(),
  )
  expect(sortedKeys(byPlugin.get('markdown-kit') ?? [])).toEqual(
    ['tools'].sort(),
  )
})
