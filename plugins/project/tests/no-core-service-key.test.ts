// core forgeProjects 服务键零读取机检（插件去 core 服务键委托 spec §3.3）：
// plugins/project/host 下非测试 .ts 源码零「.get( 首参为字符串 forgeProjects」的调用
// 形态（单双引号、可选链调用均命中）。先去注释再匹配。插件自有 Typert namespace 名
// forgeProjects 与点分缝 forge.projects 不算命中。已知漏报面：别名解构后再调用
// （如 const g = ctx.get）——接受，由评审把关。
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const hostDir = join(import.meta.dirname, '..', 'host')

/** 去注释（行注释 + 块注释；不处理字符串内嵌注释伪影——扫描面为本仓自有源码，可接受）。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

/** 服务键读取形态：`.get(` 首参为字符串 'forgeProjects'（单双引号、可选链均命中）。 */
const READ_FORM = /\.get\s*(?:\?\.)?\s*\(\s*(["'])forgeProjects\1/

function scanFile(path: string, rel: string, offenders: string[]): void {
  const src = stripComments(readFileSync(path, 'utf8'))
  if (READ_FORM.test(src))
    offenders.push(`${rel}: forgeProjects 服务键读取形态`)
}

function walk(dir: string, rel: string, offenders: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const childRel = `${rel}/${entry.name}`
    const child = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['node_modules', 'dist'].includes(entry.name)) continue
      walk(child, childRel, offenders)
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      scanFile(child, childRel, offenders)
    }
  }
}

describe('core forgeProjects 服务键零读取（结构测试）', () => {
  it('plugins/project/host 源码零 forgeProjects 服务键读取形态', () => {
    const offenders: string[] = []
    walk(hostDir, 'host', offenders)
    expect(
      offenders,
      `forgeProjects 服务键读取命中：\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('负例自证：含读取形态的样本必红（单双引号、可选链均命中）', () => {
    const samples = [
      `const x = ctx.reflect?.get?.("forgeProjects");`,
      `const y = servicesFace.get('forgeProjects');`,
      `foo  ?.get("forgeProjects")`,
    ]
    for (const s of samples) {
      expect(READ_FORM.test(stripComments(s)), `样本应命中：${s}`).toBe(true)
    }
    // 注释内的读取形态去注释后不命中
    expect(
      READ_FORM.test(
        stripComments(`// ctx.get("forgeProjects")\nconst z = 1;`),
      ),
    ).toBe(false)
  })

  it('非命中形态：Typert namespace 名 forgeProjects、点分缝 forge.projects 不算读取', () => {
    const benign = [
      `super(ctx, "forgeProjectsController", { namespace: "forgeProjects" });`,
      `{ projects: 'forgeProjects' }`,
      `const seam = 'forge.projects';`,
    ]
    for (const s of benign) {
      expect(READ_FORM.test(stripComments(s)), `良性样本不应命中：${s}`).toBe(
        false,
      )
    }
  })
})
