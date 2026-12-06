// 结构测试（spec plugin-core-projects-delegation-retirement §3.3）：plugins/knowledge/host
// 非测试 .ts 源码零 `forgeProjects` 服务键读取——`.get(` 调用首个实参为字符串 forgeProjects
// （单双引号变体与可选链形态均命中；先去注释再匹配）。不算命中：插件自有 Typert namespace
// 名 forgeProjects、点分缝 forge.projects。负例自证见末段（匹配器对正/负样例的判定）。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const hostDir = join(import.meta.dirname, '..', 'host')

/** 去 JS 注释（保留字符串字面量内容——注释态只由行注释与块注释进入，字符串内的注释符不改写） */
function stripComments(src: string): string {
  let out = ''
  let i = 0
  let mode: 'code' | 'line' | 'block' | 'string' = 'code'
  let quote = ''
  while (i < src.length) {
    const ch = src[i]!
    const next = src[i + 1]
    if (mode === 'code') {
      if (ch === '/' && next === '/') {
        mode = 'line'
        i += 2
        continue
      }
      if (ch === '/' && next === '*') {
        mode = 'block'
        i += 2
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        mode = 'string'
        quote = ch
        out += ch
        i += 1
        continue
      }
      out += ch
      i += 1
      continue
    }
    if (mode === 'line') {
      if (ch === '\n') {
        mode = 'code'
        out += ch
      }
      i += 1
      continue
    }
    if (mode === 'block') {
      if (ch === '*' && next === '/') {
        mode = 'code'
        i += 2
        continue
      }
      i += 1
      continue
    }
    // string
    if (ch === '\\') {
      out += src.slice(i, i + 2)
      i += 2
      continue
    }
    if (ch === quote) {
      mode = 'code'
      quote = ''
    }
    out += ch
    i += 1
  }
  return out
}

/**
 * 服务键读取匹配（spec §3.3 断言口径）：`.get(`（含 `?.get?.(`）调用首个实参为字符串
 * 字面量 forgeProjects。同名字面量不处于 get 首参位（Typert namespace 名、点分缝）不命中。
 */
export function matchesForgeProjectsKeyGet(code: string): boolean {
  // `.get(` / `?.get?.(` 调用点整体匹配，捕获首参字符串字面量
  const callRe = /(?:\?\.|\.)\s*get\s*(?:\?\.)?\s*\(\s*(["'])([^"']*)\1/g
  for (const m of code.matchAll(callRe)) {
    if (m[2] === 'forgeProjects') return true
  }
  return false
}

function walk(dir: string, rel: string, files: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const childRel = `${rel}/${entry.name}`
    const child = join(dir, entry.name)
    if (entry.isDirectory()) walk(child, childRel, files)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))
      files.push(childRel)
  }
}

describe('host 源码零 forgeProjects 服务键读取（core 委托退役——结构测试）', () => {
  it('plugins/knowledge/host 非测试 .ts 零 `.get("forgeProjects")` 调用（先去注释再匹配）', () => {
    const offenders: string[] = []
    if (statSync(hostDir).isDirectory()) {
      const files: string[] = []
      walk(hostDir, 'host', files)
      for (const rel of files) {
        const src = stripComments(
          readFileSync(join(hostDir, rel.slice('host/'.length)), 'utf8'),
        )
        if (matchesForgeProjectsKeyGet(src)) offenders.push(rel)
      }
    }
    expect(
      offenders,
      `forgeProjects 服务键读取命中：\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('匹配器负例自证：namespace 名 / 点分缝 / 注释内键不命中；可选链正例命中', () => {
    // 负例：自有 Typert namespace 名（非 get 首参位）
    expect(
      matchesForgeProjectsKeyGet(
        stripComments(
          'namespace forgeProjects {}\nconst x = ns.resolve("forgeProjects")',
        ),
      ),
    ).toBe(false)
    // 负例：点分缝 forge.projects
    expect(
      matchesForgeProjectsKeyGet(stripComments("ctx.get('forge.projects')")),
    ).toBe(false)
    // 负例：键只在注释里
    expect(
      matchesForgeProjectsKeyGet(
        stripComments(
          '// ctx.get("forgeProjects")\n/* servicesFace.get(\'forgeProjects\') */',
        ),
      ),
    ).toBe(false)
    // 负例：get 首参为其它键
    expect(
      matchesForgeProjectsKeyGet(
        stripComments("ctx.reflect?.get?.('dshHomePath')"),
      ),
    ).toBe(false)
    // 正例：可选链形态
    expect(
      matchesForgeProjectsKeyGet(
        stripComments('face.reflect?.get?.("forgeProjects")'),
      ),
    ).toBe(true)
    // 正例：单引号直调形态
    expect(
      matchesForgeProjectsKeyGet(
        stripComments("servicesFace.get('forgeProjects')"),
      ),
    ).toBe(true)
  })
})
