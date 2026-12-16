#!/usr/bin/env node
// 可选 cordis 服务裸读禁令（全仓硬禁、无基线）：包内经 `declare module '@deepseek-ai/cordis'` 把某服务声明为
// 可选成员（`name?: T`）后，该包源码不得对它做裸属性访问（`ctx.name` / `const { name } = ctx`）——
// 运行中的 cordis 对未声明 inject 的服务做属性访问即抛 `cannot get property "name" without inject`，
// `?.` 守卫到不了、装配整体失败（无运行时的 Context 上裸读却短路为 undefined，单测复现不了）。
// 可选服务取法：优先 `ctx.inject(['name'], scoped => ...)` 子 fiber 内具名直读；`ctx.get('name')` 现查次之。
// 不能交给 oxlint no-restricted-syntax：可选服务名单来自各包自己的模块增强，规则需先读包内声明再扫描，
// 是跨文件的判定；且要覆盖解构形态。
// 扫描面：plugins/* 与 lib/* 下的 host / ui / shared / src 源码，仅 .ts/.tsx/.mts，排除测试与 dist。
// 已知缺口（近似规则，按需收紧）：inject 名单命中即整包放行，不按 fiber 细分，也不剥注释——
// 同包多 fiber 各自 inject 不同服务时会误放行；接收者改名（hostCtx.foo、rename 解构）漏报。
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TAG = '[optional-service-lint]'
const MSG = `${TAG} 可选 cordis 服务禁止裸属性访问（运行中即抛 without inject）——改用 ctx.inject 子 fiber 内具名直读，或 ctx.get('<服务名>') 现查`
const SOURCE_DIRS = ['host', 'ui', 'shared', 'src']
/** 模块增强块：declare module '@deepseek-ai/cordis' { interface Context { ... } } */
const RE_AUGMENT =
  /declare\s+module\s+['"]@deepseek-ai\/cordis['"]\s*\{[\s\S]*?interface\s+Context[\s\S]*?\n\s*\}\s*\n\s*\}/g
/** 可选成员声明：`name?: T` 或 `readonly name?: T` */
const RE_OPTIONAL_MEMBER = /^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\?:/gm

function isSourceFile(p) {
  const ext = extname(p)
  if (ext !== '.ts' && ext !== '.tsx' && ext !== '.mts') return false
  const base = p.split(/[\\/]/).pop()
  if (/\.test\.|\.spec\.|\.d\.ts$/.test(base)) return false
  return !/[\\/]dist[\\/]/.test(p)
}

function* walk(dir) {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else yield p
  }
}

function* walkPackageSources(pkgDir) {
  for (const sub of SOURCE_DIRS) yield* walk(join(pkgDir, sub))
}

/** 包内声明的可选 cordis 服务名集合 */
function optionalServiceNames(files) {
  const names = new Set()
  for (const p of files) {
    const src = readFileSync(p, 'utf8')
    for (const block of src.match(RE_AUGMENT) ?? []) {
      for (const m of block.matchAll(RE_OPTIONAL_MEMBER)) names.add(m[1])
    }
  }
  return names
}

/** 裸读形态：成员访问 `ctx.name`（含可选链）与解构 `const { name } = ctx` */
function bareReadPattern(name) {
  return new RegExp(
    `\\b(?:ctx|context)\\s*\\??[.]\\s*${name}\\b|\\{\\s*${name}\\s*\\}\\s*=\\s*(?:ctx|context)\\b`,
  )
}

/** 包内是否把该服务名写进某个 `inject: [...]` 名单——写进了即属强注入，裸读合法（整包放行，不按 fiber 细分） */
function declaredInjected(name, sources) {
  const re = new RegExp(`inject[\\t ]*(?::|\\()[^\n]*['"]${name}['"]`)
  return sources.some((src) => re.test(src))
}

function* scanPackage(pkgDir, root) {
  const files = [...walkPackageSources(pkgDir)].filter(isSourceFile)
  const sources = files.map((p) => readFileSync(p, 'utf8'))
  const finders = [...optionalServiceNames(files)]
    .filter((name) => !declaredInjected(name, sources))
    .map((name) => ({
      name,
      re: bareReadPattern(name),
    }))
  for (const p of files) {
    const rel = relative(root, p).split('\\').join('/')
    const lines = readFileSync(p, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++)
      for (const { name, re } of finders)
        if (re.test(lines[i])) yield `${rel}:${i + 1} ${MSG}（服务 ${name}）`
  }
}

/**
 * 扫描 root 下各包，返回违规行清单（纯函数：不写盘、不退出进程；selftest 在临时副本根上直接调用）。
 */
export function scanOptionalServiceAccess(root) {
  const errors = []
  let packages = 0
  for (const group of ['plugins', 'lib']) {
    const groupDir = join(root, group)
    if (!existsSync(groupDir)) continue
    for (const name of readdirSync(groupDir)) {
      const pkgDir = join(groupDir, name)
      if (!statSync(pkgDir).isDirectory()) continue
      packages++
      errors.push(...scanPackage(pkgDir, root))
    }
  }
  return { packages, errors }
}

const isMain = resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)
if (isMain) {
  const { packages, errors } = scanOptionalServiceAccess(ROOT)
  if (errors.length > 0) {
    console.error(`${TAG} ${errors.length} 处违规：`)
    for (const e of errors) console.error('  ' + e)
    process.exit(1)
  }
  console.log(`${TAG} 0 违规（${packages} 个包扫描：可选 cordis 服务零裸读）`)
}
