#!/usr/bin/env node
// 超长函数 lint——扫描 plugins/** 与 lib/** 的 .ts/.tsx 源码（不含测试文件），统计起止行数 ≥120 的函数。
// 判定用 TypeScript 编译器 API：ts.createSourceFile 逐文件建 SourceFile，遍历函数类节点
// （函数声明/函数表达式/箭头函数/方法/构造器/存取器），只取不嵌套在其它函数内的函数，
// 起止行经 getLineAndCharacterOfPosition 取声明行到结束行（含两端）——手写括号配对不可取。
// 只用解析器，不建 program 与 checker（建 program 会重复 lint-tool-schema 级成本）。
// 文件枚举、路径比较键、测试文件域判定复用 lint-comment-density.mjs 的共享导出
// （collectScanFiles / pathKey / isTestFilePath / loadTs）；计数级基线读写与三态比对复用其
// loadCountBaseline / compareCountBaseline。基线 lints/lint-long-function.baseline.json 为
// 计数级 { files: { 文件: 条数 } }：逐文件计数只减不增——实际 ≤ 记录值放行、超出逐条报红、
// 少于记录值提示下调、归零删条目。--write-baseline 走共享 writeBaselineGuarded
// （只减不增护栏：基线不存在或新计数均不高于既有基线才写；超基线拒整体写、不可解析拒写不覆盖）。
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireChainLock } from './lint-chain-lock.mjs'
import {
  collectScanFiles,
  compareCountBaseline,
  isTestFilePath,
  loadCountBaseline,
  loadTs,
  pathKey,
  writeBaselineGuarded,
} from './lint-comment-density.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = join(ROOT, 'lints', 'lint-long-function.baseline.json')
const TAG = '[long-function-lint]'

const LONG_FUNCTION_MIN_LINES = 120
const toPosix = (p) => p.replaceAll('\\', '/')

// 上游复制子树豁免：PROVENANCE.md 复制清单对应的 skeleton/ 与 input/ 不守卫，
// 同目录根下自建胶水（如 surrogate-composer.tsx）仍在扫描面
const EXCLUDED_PREFIXES = [
  'plugins/super-composer/ui/official-input/skeleton/',
  'plugins/super-composer/ui/official-input/input/',
]

const FUNCTION_KINDS = new Set()

/** 编译器 SyntaxKind 集合：函数类节点（幂等填充） */
function registerFunctionKinds(ts) {
  if (FUNCTION_KINDS.size > 0) return
  for (const kind of [
    ts.SyntaxKind.FunctionDeclaration,
    ts.SyntaxKind.FunctionExpression,
    ts.SyntaxKind.ArrowFunction,
    ts.SyntaxKind.MethodDeclaration,
    ts.SyntaxKind.ConstructorDeclaration,
    ts.SyntaxKind.GetAccessorDeclaration,
    ts.SyntaxKind.SetAccessorDeclaration,
  ])
    FUNCTION_KINDS.add(kind)
}

/** 单文件超长函数计数：不嵌套在其它函数内的函数，声明行到结束行 ≥120 行计一个 */
export function countLongFunctions(sourceText, ts, scriptKind) {
  const sourceFile = ts.createSourceFile(
    'scan.ts',
    sourceText,
    ts.ScriptTarget.Latest,
    false,
    scriptKind ?? ts.ScriptKind.TS,
  )
  registerFunctionKinds(ts)
  let count = 0
  const visit = (node, insideFunction) => {
    if (FUNCTION_KINDS.has(node.kind)) {
      if (!insideFunction) {
        const startLine = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        ).line
        const endLine = sourceFile.getLineAndCharacterOfPosition(node.end).line
        if (endLine - startLine + 1 >= LONG_FUNCTION_MIN_LINES) count++
      }
      ts.forEachChild(node, (child) => visit(child, true))
      return
    }
    ts.forEachChild(node, (child) => visit(child, insideFunction))
  }
  ts.forEachChild(sourceFile, (node) => visit(node, false))
  return count
}

/** 扫描全仓：Map<比较键, { rel, count, isTest }>，测试文件不进计数面 */
export function scanLongFunctions(root, ts) {
  const result = new Map()
  for (const absPath of collectScanFiles(root)) {
    const rel = toPosix(relative(root, absPath))
    const key = pathKey(rel)
    if (result.has(key)) continue
    if (isTestFilePath(rel)) continue
    if (EXCLUDED_PREFIXES.some((prefix) => rel.startsWith(prefix))) continue
    result.set(key, {
      rel,
      count: countLongFunctions(
        readFileSync(absPath, 'utf8'),
        ts,
        rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      ),
    })
  }
  return result
}

/** 基线文件注释头（--write-baseline 写入） */
const BASELINE_COMMENT =
  '超长函数计数级基线：由 lints/lint-long-function.mjs --write-baseline 生成；键 = POSIX 相对仓库根路径（win32 下大小写折叠），值 = 该文件起止行数 ≥120 的函数个数（编译器 API 口径，测试文件不在扫描面）。只减不增：超出即红，缩减后同步下调，归零即删条目。'

function main() {
  const t0 = Date.now()
  const ts = loadTs()
  const scanned = scanLongFunctions(ROOT, ts)
  let total = 0
  for (const d of scanned.values()) total += d.count
  if (process.argv.includes('--write-baseline')) {
    const counts = new Map([...scanned].map(([key, d]) => [key, d.count]))
    const n = writeBaselineGuarded(counts, BASELINE, BASELINE_COMMENT)
    console.log(
      `${TAG} 基线已写入 ${relative(ROOT, BASELINE)}：${n} 个文件、超长函数 ${total} 个`,
    )
    return
  }
  let baseline
  try {
    baseline = loadCountBaseline(BASELINE)
  } catch (e) {
    console.error(
      `${TAG} 基线不可用（${relative(ROOT, BASELINE)}）：${e.message}`,
    )
    process.exit(1)
  }
  if (!baseline.exists) {
    console.error(
      `${TAG} 基线文件缺席（${relative(ROOT, BASELINE)}）：检查模式 fail-closed，误删须以 --write-baseline 重建`,
    )
    process.exit(1)
  }
  if (baseline.counts.size === 0) {
    console.error(`${TAG} 基线缩空——删除基线文件与放行分支（缩空即删基线）`)
    process.exit(1)
  }
  const actual = new Map([...scanned].map(([key, d]) => [key, d.count]))
  const errors = compareCountBaseline(actual, baseline.counts)
  if (errors.length > 0) {
    console.error(`${TAG} 违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(
    `${TAG} 0 新增违规（${scanned.size} 个文件、超长函数 ${total} 个、${Date.now() - t0}ms）`,
  )
}

const isCli =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  // 单独运行时取 lint 链锁（与并发的 lint-all / lint-selftest 互斥；由 lint-all 拉起时锁在父进程，acquire 为空操作）
  const releaseChainLock = acquireChainLock(ROOT, 'lint-long-function')
  process.on('exit', releaseChainLock)
  main()
}
