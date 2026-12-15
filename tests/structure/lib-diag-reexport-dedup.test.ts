// lib/diag 四符号再导出去重结构守卫（M13b Goal 4）：
// ① lib/diag/src 不再导出 DIAG_EVENT / DiagLevel / DiagProcess / DiagEventPayload；
// ② 消费方对四符号的 import 源 = @dsh-forge/lib-api/diag，且所属包 package.json
//    声明了对 @dsh-forge/lib-api 的依赖——防回潮与「用了不声明」漂移。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..', '..')
const FOUR = new Set([
  'DIAG_EVENT',
  'DiagLevel',
  'DiagProcess',
  'DiagEventPayload',
])
const API_MODULE = '@dsh-forge/lib-api/diag'

const walk = (dir: string): string[] => {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.'))
      continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.ts') || p.endsWith('.tsx')) out.push(p)
  }
  return out
}

/** import/export 声明清单：{ names, source }（含 import type / export 形态） */
interface SymbolStmt {
  kw: 'import' | 'export'
  names: string[]
  source: string
  index: number
}

function symbolStatements(text: string): SymbolStmt[] {
  const out: SymbolStmt[] = []
  const re = /(import|export)(?:\s+type)?\s*\{([^}]*)\}\s*from\s*'([^']+)'/g
  for (const m of text.matchAll(re)) {
    const names = m[2]!
      .split(',')
      .map((s) => s.trim().replace(/^type\s+/, ''))
      .filter(Boolean)
    out.push({
      kw: m[1] as 'import' | 'export',
      names,
      source: m[3]!,
      index: m.index,
    })
  }
  return out
}

describe('lib/diag 四符号再导出去重（结构守卫）', () => {
  it('lib/diag/src 不再导出 DIAG_EVENT / DiagLevel / DiagProcess / DiagEventPayload', () => {
    for (const file of walk(join(ROOT, 'lib', 'diag', 'src'))) {
      const text = readFileSync(file, 'utf8')
      for (const stmt of symbolStatements(text)) {
        if (stmt.kw !== 'export') continue
        const leaked = stmt.names.filter((n) => FOUR.has(n))
        expect(
          leaked,
          `${relative(ROOT, file)} 不得再导出诊断四符号：${leaked.join(', ')}`,
        ).toEqual([])
      }
    }
  })

  it('诊断四符号消费方均从 @dsh-forge/lib-api/diag 取且所属包声明 lib-api 依赖', () => {
    for (const dirName of ['plugins', 'lib']) {
      for (const file of walk(join(ROOT, dirName))) {
        const rel = relative(ROOT, file)
        const pkgDir = join(ROOT, rel.split(/[/\\]/).slice(0, 2).join('/'))
        const pkg = JSON.parse(
          readFileSync(join(pkgDir, 'package.json'), 'utf8'),
        ) as {
          dependencies?: Record<string, string>
          devDependencies?: Record<string, string>
          peerDependencies?: Record<string, string>
        }
        const declared = [
          ...Object.keys(pkg.dependencies ?? {}),
          ...Object.keys(pkg.devDependencies ?? {}),
          ...Object.keys(pkg.peerDependencies ?? {}),
        ]
        for (const stmt of symbolStatements(readFileSync(file, 'utf8'))) {
          const used = stmt.names.filter((n) => FOUR.has(n))
          if (used.length === 0) continue
          if (rel.startsWith('lib/diag/')) continue
          if (stmt.source === API_MODULE) {
            expect(
              declared,
              `${rel} 所属包须声明 @dsh-forge/lib-api 依赖`,
            ).toContain('@dsh-forge/lib-api')
            continue
          }
          // 相对路径来源：仅当目标件把四符号 re-export 自 @dsh-forge/lib-diag 才判红
          // （同包内本地声明的同名类型与经本包面 re-export 自 lib-api 的转引不算）。
          if (stmt.source.startsWith('.')) {
            const target = join(
              file,
              '..',
              stmt.source.replace(/\.js$/, '') + '.ts',
            )
            const transit = symbolStatements(readFileSync(target, 'utf8')).find(
              (s) => s.kw === 'export' && s.names.some((n) => FOUR.has(n)),
            )
            expect(
              transit === undefined || transit.source !== '@dsh-forge/lib-diag',
              `${rel} 经 ${stmt.source} 转引已废弃的 lib-diag 诊断四符号再导出`,
            ).toBe(true)
            continue
          }
          expect(
            stmt.source,
            `${rel} 的诊断符号 ${used.join(', ')} 须取自 ${API_MODULE}`,
          ).toBe(API_MODULE)
        }
      }
    }
  })

  it('lib/diag 包自身声明 @dsh-forge/lib-api 依赖（内部 import 的正源）', () => {
    const pkg = JSON.parse(
      readFileSync(join(ROOT, 'lib', 'diag', 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> }
    expect(Object.keys(pkg.dependencies)).toContain('@dsh-forge/lib-api')
  })
})
