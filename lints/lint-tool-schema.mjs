#!/usr/bin/env node
// 工具契约守门 lint（AGENTS §1.10）——用 TypeScript 编译器 API 对 plugins/**/host 源码
// 机械执行两条规则（入根 `pnpm lint`）：
//   规则 1：带 name、output、execute 的工具对象字面量，外层必须是 defineTool(...) 调用
//           （允许括号 / as / satisfies 包裹）。
//   规则 2：output.schema 的顶层（oneOf 各分支根，否则根）以下的每个 type:'object' 节点
//           必须显式 additionalProperties: true（顶层严格、嵌套开放的方言约定）。
//           withFailureVariantSpec / withFailureVariant 包裹只解析成功支实参（失败支跳过）；
//           逐属性 required:true 与 required:[…] 两种方言都合法，不影响本规则。
//           数组展开、元素访问、跨包 identifier、无法跟随的调用一律显式报错，不静默跳过。
// program 以 plugins/*/tsconfig.host.json 的 fileNames 为 root（源码解析，不依赖 lib dist）。
// 基线 lints/lint-tool-schema.baseline.json 为计数级清单 { files: { 文件: 违规条数 } }：
// 实际违规数 ≤ 记录值即放行；实际 < 记录值时提示下调该条（只减不增）；实际 > 记录值时逐条报出多出的违规；
// 文件清零违规即报「基线缩空」；基线为空对象即报错要求删除——缺席时视为空（容忍缺席）。
// 不能换成成熟开源规则（eslint / typescript-eslint / oxlint 均无等价物）：两条规则都是本项目
// 方言——「工具对象必须经 defineTool 包裹」依赖识别带 name/output/execute 的对象字面量并
// 允许括号 / as / satisfies 任意包裹形态，「嵌套 object 必须 additionalProperties: true」依赖
// oneOf 分支根识别、required 双方言容忍、跨文件跟随函数返回值取 properties——这些需要
// 编译器 API 级的数据流跟随，规则 DSL（no-restricted-syntax 等）表达不了；overflow 类
// 检查（数组展开、无法跟随的调用显式报错）也不在任何开源规则的输出契约里。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = join(ROOT, 'lints', 'lint-tool-schema.baseline.json')
const PLUGINS_DIR = join(ROOT, 'plugins')

/** 经典编译器 API：根 node_modules 的 typescript@7 原生预览无 createProgram，回落 .pnpm 的 6.x */
function loadTs() {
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
    throw new Error('typescript 未安装：需要 node_modules 下的经典编译器 API')
  return require(
    join(pnpmDir, entry, 'node_modules', 'typescript', 'lib', 'typescript.js'),
  )
}

const ts = loadTs()
const toPosix = (p) => p.replaceAll('\\', '/')
const relFromRoot = (p) => toPosix(relative(ROOT, p))
/** 文件路径比较键：分隔符归一 + 大小写折叠（后者仅 win32——POSIX 区分大小写，分支外归一会把不同文件判成同一个） */
const norm = (p) => toPosix(process.platform === 'win32' ? p.toLowerCase() : p)
const lineOf = (sf, node) =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
const at = (sf, node) => `${relFromRoot(sf.fileName)}:${lineOf(sf, node)}`
const MSG_RULE1 =
  '[tool-schema-lint] rule1: 工具对象字面量（name/output/execute）外层须 defineTool(...) 调用'
const MSG_RULE2 =
  "[tool-schema-lint] rule2: 嵌套 type:'object' 节点须显式 additionalProperties: true"
const MSG_RESOLVE =
  '[tool-schema-lint] rule2: 无法解析 output.schema（显式报错策略）：'
/** withFailureVariantSpec（新）/ withFailureVariant（旧）——失败支跳过，只解析成功支实参 */
const FAILURE_VARIANT_WRAPPERS = new Set([
  'withFailureVariantSpec',
  'withFailureVariant',
])

// ---------- program 构造：roots = plugins/*/tsconfig.host.json 的 fileNames ----------

function hostTsconfigPaths() {
  return readdirSync(PLUGINS_DIR)
    .map((name) => join(PLUGINS_DIR, name, 'tsconfig.host.json'))
    .filter((p) => existsSync(p))
}

function buildPrograms() {
  const programs = []
  for (const cfgPath of hostTsconfigPaths()) {
    const raw = ts.readConfigFile(cfgPath, ts.sys.readFile)
    const parsed = ts.parseJsonConfigFileContent(
      raw.config,
      ts.sys,
      dirname(cfgPath),
    )
    programs.push({
      cfgPath,
      program: ts.createProgram({
        rootNames: parsed.fileNames,
        options: parsed.options,
        projectReferences: parsed.projectReferences,
      }),
      fileNames: new Set(parsed.fileNames.map((f) => norm(f))),
    })
  }
  return programs
}

function checkerFor(programs, filePath) {
  return programFor(programs, filePath)?.getTypeChecker()
}

/** 文件所属的 program（无 → undefined）。lintFile 须用 program 内已附着的 SourceFile——
 *  另起 createSourceFile 得到的节点不属于任何 program，getTypeChecker().getSymbolAtLocation
 *  对其恒返 undefined，跨文件声明永远跟不到（只剩同文件回退）。 */
function programFor(programs, filePath) {
  const key = norm(filePath)
  const hit = programs.find((p) => p.fileNames.has(key))
  return hit ? hit.program : undefined
}

/** program 内已附着的 SourceFile（按规范化路径比对；无 program 或未命中 → undefined） */
function attachedSourceFile(program, filePath) {
  if (program === undefined) return undefined
  const key = norm(filePath)
  return program.getSourceFiles().find((s) => norm(s.fileName) === key)
}

// ---------- host 源文件收集：plugins/*/host/**/*.ts（排除 .d.ts 与 *.test.ts） ----------

function collectHostFiles() {
  const out = []
  for (const plugin of readdirSync(PLUGINS_DIR)) {
    const hostDir = join(PLUGINS_DIR, plugin, 'host')
    if (!existsSync(hostDir)) continue
    walk(hostDir, out)
  }
  return out
}

function walk(dir, out) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === 'dist') continue
    const p = join(dir, name)
    let stat
    try {
      stat = statSync(p)
    } catch {
      continue
    }
    if (stat.isDirectory()) walk(p, out)
    else if (
      name.endsWith('.ts') &&
      !name.endsWith('.d.ts') &&
      !name.endsWith('.test.ts')
    )
      out.push(p)
  }
}

// ---------- 工具对象字面量识别：同时含 name / output / execute 三属性 ----------

function propName(p) {
  const n = p.name
  if (
    (ts.isPropertyAssignment(p) ||
      ts.isShorthandPropertyAssignment(p) ||
      ts.isMethodDeclaration(p)) &&
    (ts.isIdentifier(n) || ts.isStringLiteral(n))
  ) {
    return n.text
  }
  return undefined
}

function propMap(literal) {
  const byName = new Map()
  for (const p of literal.properties) {
    const name = propName(p)
    if (name !== undefined && !byName.has(name)) byName.set(name, p)
  }
  return byName
}

function isToolLiteral(literal) {
  const byName = propMap(literal)
  return byName.has('name') && byName.has('output') && byName.has('execute')
}

/** 合规 = 字面量（经括号/as/satisfies 包裹）是 defineTool(...) 调用的第一个实参 */
function wrappedByDefineTool(literal) {
  let node = literal
  for (
    let parent = node.parent;
    parent !== undefined;
    [node, parent] = [parent, parent.parent]
  ) {
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isSatisfiesExpression?.(parent)
    )
      continue
    return (
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      parent.expression.text === 'defineTool' &&
      parent.arguments[0] === node
    )
  }
  return false
}

// ---------- schema 节点解析（编译器 API）：返回 { nodes } 或 { error: { at, message } } ----------

/** 声明所在文件是否在仓内源码树（plugins/ 或 lib/ 下的 .ts）——否则视为跨包 identifier */
function isInSourceTree(sf) {
  const f = norm(sf.fileName)
  const root = norm(ROOT) + '/'
  if (!f.startsWith(root)) return false
  if (f.endsWith('.d.ts') || f.includes('/node_modules/')) return false
  return f.startsWith(root + 'plugins/') || f.startsWith(root + 'lib/')
}

function unwrap(n) {
  while (
    n !== undefined &&
    (ts.isParenthesizedExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isNonNullExpression(n) ||
      ts.isSatisfiesExpression?.(n))
  )
    n = n.expression
  return n
}

/** 函数体末尾的 return 表达式（找不到 → undefined） */
function lastReturnExpression(fnBody) {
  if (!fnBody || !ts.isBlock(fnBody)) return undefined
  for (let i = fnBody.statements.length - 1; i >= 0; i--) {
    const st = fnBody.statements[i]
    if (ts.isReturnStatement(st)) return st.expression
  }
  return undefined
}

function fnBodyOf(decl) {
  if (ts.isFunctionDeclaration(decl)) return decl.body
  if (
    ts.isVariableDeclaration(decl) &&
    decl.initializer !== undefined &&
    (ts.isArrowFunction(decl.initializer) ||
      ts.isFunctionExpression(decl.initializer))
  ) {
    return decl.initializer.body
  }
  return undefined
}

/** 同文件（无 checker 时）的变量声明 / 函数声明按名查找 */
function localDeclarations(sf, name) {
  const found = []
  const visit = (n) => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.name.text === name &&
      n.initializer !== undefined
    )
      found.push(n)
    if (
      ts.isFunctionDeclaration(n) &&
      n.name?.text === name &&
      n.body !== undefined
    )
      found.push(n)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

function declarationsOf(name, calleeNode, checker, sf) {
  if (checker !== undefined) {
    let sym = checker.getSymbolAtLocation(calleeNode)
    // Root cause: 跨文件导入的名字在调用点拿到的是导入别名符号，其 declarations 是 import
    // 说明符（既非变量声明也非函数声明）——被下方过滤清空后误报「无法跟随」。沿别名链
    // 解析到真实声明（支持再导出的多级别名）。
    for (
      let hop = 0;
      sym !== undefined && (sym.flags & ts.SymbolFlags.Alias) !== 0 && hop < 8;
      hop++
    ) {
      sym = checker.getAliasedSymbol(sym)
    }
    const decls = sym?.declarations ?? []
    if (decls.length > 0)
      return decls.filter(
        (d) => ts.isVariableDeclaration(d) || ts.isFunctionDeclaration(d),
      )
  }
  return localDeclarations(sf, name)
}

function resolveExpr(expr, sf, checker, seen, error) {
  const node = unwrap(expr)
  if (node === undefined) return { nodes: [] }
  const fail = (n, message) => {
    error({ at: at(sf, n), message })
    return { nodes: [] }
  }

  if (ts.isObjectLiteralExpression(node)) return { nodes: [node] }

  if (ts.isArrayLiteralExpression(node)) {
    const nodes = []
    for (const element of node.elements) {
      // required: ['a','b'] / enum: [...] 等字面量元素不递归；展开元素由下方 isSpreadElement 分支报错
      if (
        ts.isStringLiteral(element) ||
        ts.isNumericLiteral(element) ||
        element.kind === ts.SyntaxKind.TrueKeyword ||
        element.kind === ts.SyntaxKind.FalseKeyword ||
        element.kind === ts.SyntaxKind.NullKeyword
      )
        continue
      const r = resolveExpr(element, sf, checker, seen, error)
      nodes.push(...r.nodes)
    }
    return { nodes }
  }

  if (ts.isSpreadElement(node))
    return fail(node, '数组展开（…）——schema 须内联或以具名常量引用')
  if (ts.isElementAccessExpression(node))
    return fail(node, '元素访问——schema 须内联或以具名常量引用')
  if (ts.isPropertyAccessExpression(node))
    return fail(node, `成员访问 ${node.getText(sf)}——schema 须以具名常量引用`)
  if (ts.isIdentifier(node)) {
    if (seen.has(node.text)) return fail(node, `循环引用 ${node.text}`)
    seen.add(node.text)
    const decls = declarationsOf(node.text, node, checker, sf).filter(
      (d) => d.initializer !== undefined || ts.isFunctionDeclaration(d),
    )
    if (decls.length === 0)
      return fail(node, `identifier ${node.text} 无法跟随到声明`)
    const decl = decls.find((d) => isInSourceTree(d.getSourceFile()))
    if (decl === undefined)
      return fail(
        node,
        `跨包 identifier ${node.text}（声明不在 plugins/lib 源码树内）`,
      )
    if (ts.isFunctionDeclaration(decl))
      return resolveExpr(decl.body, sf, checker, seen, error)
    return resolveExpr(decl.initializer, sf, checker, seen, error)
  }
  if (ts.isCallExpression(node)) {
    const callee = unwrap(node.expression)
    const name =
      callee !== undefined && ts.isIdentifier(callee) ? callee.text : undefined
    if (name !== undefined && FAILURE_VARIANT_WRAPPERS.has(name)) {
      if (node.arguments.length === 0)
        return fail(node, `${name}() 缺成功支实参`)
      return resolveExpr(node.arguments[0], sf, checker, seen, error)
    }
    if (name === undefined)
      return fail(node, `无法跟随的调用 ${node.getText(sf)}`)
    const decls = declarationsOf(name, callee, checker, sf)
    const decl = decls.find((d) => isInSourceTree(d.getSourceFile()))
    if (decl === undefined)
      return fail(
        node,
        `调用 ${name} 无法跟随（声明不在 plugins/lib 源码树内）`,
      )
    const body = fnBodyOf(decl)
    const returned = lastReturnExpression(body)
    if (returned === undefined)
      return fail(node, `调用 ${name} 的函数体末尾无 return 表达式`)
    return resolveExpr(returned, sf, checker, seen, error)
  }
  return fail(node, `不支持的 schema 表达式 ${ts.SyntaxKind[node.kind]}`)
}

// ---------- 规则 2 遍历：顶层（oneOf 分支根否则根）以下 type:'object' 须 additionalProperties:true ----------

function stringProp(literal, name) {
  const p = propMap(literal).get(name)
  return p !== undefined &&
    ts.isPropertyAssignment(p) &&
    ts.isStringLiteral(p.initializer)
    ? p.initializer.text
    : undefined
}

/** isTop：顶层（含 oneOf 分支根）放行 additionalProperties: false——只查顶层以下的嵌套 object */
function visitSchemaNode(
  literal,
  sf,
  checker,
  seen,
  error,
  violations,
  isTop = false,
) {
  if (!isTop && stringProp(literal, 'type') === 'object') {
    const ap = propMap(literal).get('additionalProperties')
    const open =
      ap !== undefined &&
      ts.isPropertyAssignment(ap) &&
      ap.initializer.kind === ts.SyntaxKind.TrueKeyword
    if (!open) violations.push(`${at(sf, ap ?? literal)}: ${MSG_RULE2}`)
  }
  for (const p of literal.properties) {
    if (ts.isPropertyAssignment(p))
      visitExpr(p.initializer, sf, checker, seen, error, violations)
    else if (ts.isSpreadAssignment(p))
      error({ at: at(sf, p), message: '对象展开（…）——schema 节点须内联' })
  }
}

function visitExpr(expr, sf, checker, seen, error, violations) {
  const node = unwrap(expr)
  if (
    node === undefined ||
    node.kind === ts.SyntaxKind.StringLiteral ||
    node.kind === ts.SyntaxKind.NumericLiteral ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword
  )
    return
  const r = resolveExpr(expr, sf, checker, seen, error)
  for (const node of r.nodes) {
    if (ts.isObjectLiteralExpression(node))
      visitSchemaNode(node, sf, checker, seen, error, violations)
    else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements)
        visitExpr(element, sf, checker, seen, error, violations)
    }
  }
}

/** 顶层 = 根节点 oneOf 数组的各元素（逐一解析），否则根节点本身 */
function topSchemaNodes(schemaInit, sf, checker, seen, error) {
  const root = resolveExpr(schemaInit, sf, checker, seen, error)
  const tops = []
  for (const node of root.nodes) {
    const oneOf = propMap(node).get('oneOf')
    if (oneOf === undefined) {
      tops.push(node)
      continue
    }
    if (
      !ts.isPropertyAssignment(oneOf) ||
      !ts.isArrayLiteralExpression(oneOf.initializer)
    ) {
      error({ at: at(sf, oneOf), message: 'oneOf 须为数组字面量' })
      continue
    }
    for (const element of oneOf.initializer.elements)
      tops.push(...resolveExpr(element, sf, checker, seen, error).nodes)
  }
  return tops
}

// ---------- 单文件规则执行 ----------

function lintFile(filePath, checker, program) {
  // 优先用 program 内已附着的 SourceFile（跨文件符号可解析）；无 program 时回落独立解析（同文件回退）。
  // Root cause: 此前恒用独立解析的 SourceFile，却不属于 program——checker 不认识其节点，
  // 跨文件导入的 schema 构造函数被误报「无法跟随」。
  const sf =
    attachedSourceFile(program, filePath) ??
    ts.createSourceFile(
      filePath,
      readFileSync(filePath, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    )
  const violations = []
  const resolutionErrors = []
  const error = (e) =>
    resolutionErrors.push(`${e.at}: ${MSG_RESOLVE}${e.message}`)

  const visit = (n) => {
    if (ts.isObjectLiteralExpression(n) && isToolLiteral(n)) {
      if (!wrappedByDefineTool(n)) violations.push(`${at(sf, n)}: ${MSG_RULE1}`)
      const schemaProp = propMap(n).get('output')?.initializer
      if (ts.isObjectLiteralExpression(schemaProp)) {
        const schemaInit = propMap(schemaProp).get('schema')
        if (schemaInit !== undefined && ts.isPropertyAssignment(schemaInit)) {
          const seen = new Set()
          for (const top of topSchemaNodes(
            schemaInit.initializer,
            sf,
            checker,
            seen,
            error,
          )) {
            visitSchemaNode(top, sf, checker, seen, error, violations, true)
          }
        }
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return [...violations, ...resolutionErrors]
}

// ---------- 基线：计数级清单 { files: { 文件: 违规条数 } }，缺席视为空；空对象 / 缩空条目报错 ----------

function loadBaseline(path, explicit = false) {
  if (!existsSync(path)) {
    if (explicit) throw new Error(`[tool-schema-lint] 基线路径不存在：${path}`)
    return { counts: new Map() }
  }
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  const raw = parsed.files ?? {}
  if (Array.isArray(raw) || typeof raw !== 'object' || raw === null) {
    throw new Error(
      '[tool-schema-lint] 基线格式须为计数级 { files: { 文件: 违规条数 } }',
    )
  }
  return {
    counts: new Map(Object.entries(raw).map(([rel, n]) => [rel, Number(n)])),
    exists: true,
  }
}

// ---------- main ----------

function main({ baselinePath = BASELINE, explicitBaseline = false } = {}) {
  const t0 = Date.now()
  const programs = buildPrograms()
  const hostFiles = collectHostFiles()
  const hits = new Map()
  for (const file of hostFiles) {
    const errors = lintFile(
      file,
      checkerFor(programs, file),
      programFor(programs, file),
    )
    if (errors.length > 0) hits.set(relFromRoot(file), errors)
  }

  let baseline
  try {
    baseline = loadBaseline(baselinePath, explicitBaseline)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
  const errors = []
  if (baseline.exists && baseline.counts.size === 0)
    errors.push(
      '[tool-schema-lint] 基线缩空——删除基线文件与放行分支（缩空即删）',
    )
  for (const [rel, lines] of hits) {
    const recorded = baseline.counts.get(rel)
    if (recorded === undefined) {
      errors.push(...lines)
    } else if (lines.length > recorded) {
      errors.push(...lines.slice(recorded))
    } else if (lines.length < recorded) {
      errors.push(
        `${rel}: [tool-schema-lint] 基线缩空——该文件违规 ${lines.length} 处少于基线记录 ${recorded} 处，下调该条（只减不增）`,
      )
    }
  }
  for (const [rel] of baseline.counts) {
    if (!hits.has(rel))
      errors.push(
        `${rel}: [tool-schema-lint] 基线缩空——该文件已无违规，删去基线条目（只减不增）`,
      )
  }

  if (errors.length > 0) {
    console.error(
      `[tool-schema-lint] ${errors.length} 处违规（${hostFiles.length} 个 host 文件、${programs.length} 个 program、${Date.now() - t0}ms）：`,
    )
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  const baselined = [...hits.keys()].filter((rel) =>
    baseline.counts.has(rel),
  ).length
  console.log(
    `[tool-schema-lint] 0 违规（${hostFiles.length} 个 host 文件、${programs.length} 个 program、基线放行 ${baselined} 个文件、${Date.now() - t0}ms）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const arg = process.argv[2]
  main(arg === undefined ? {} : { baselinePath: arg, explicitBaseline: true })
}
