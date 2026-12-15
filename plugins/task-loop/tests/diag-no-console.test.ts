import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// 结构 pin（诊断纪律正本 docs/conventions/diagnostic-emit-discipline.md——宿主侧包禁
// 新增直落 console.warn/console.error 诊断站点）：静态扫描 plugins/task-loop/host/
// 全部 .ts 源码，唯一允许的 console 站点 = host/faces.ts 的 emitForgeDiag 按级兜底
// （缝缺席/发射失败时的降级径，属发射面自身实现而非直落站点）。client 束（ui）不在
// 本守卫范围（client 束豁免面，见纪律正本豁免表）。

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOST_DIR = join(pkgDir, 'host')
const FALLBACK_FILE = 'host/faces.ts'
const FALLBACK_FN = 'export function emitForgeDiag'

/** 列出 host/ 子树全部 .ts 文件（相对 pkgDir 的正斜杠路径） */
function listHostTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listHostTsFiles(full, acc)
    else if (entry.isFile() && entry.name.endsWith('.ts'))
      acc.push(relative(pkgDir, full).replaceAll('\\', '/'))
  }
  return acc
}

/** 去除源码注释（行注释 + 块注释），防注释里的字面提及误报 */
function stripComments(src: string): string {
  return src
    .replaceAll(/\/\*[\s\S]*?\*\//g, (m) => m.replaceAll(/[^\n]/g, ' '))
    .replaceAll(
      /(^|[^:])\/\/[^\n]*/g,
      (m, lead: string) => lead + ' '.repeat(m.length - lead.length),
    )
}

/** 收集去注释后源码中的 console.warn/error 调用站点（行号 + 片段） */
function findConsoleSites(src: string): { line: number; snippet: string }[] {
  const lines = src.split('\n')
  const sites: { line: number; snippet: string }[] = []
  const re = /console\.(warn|error)\(/g
  for (const m of src.matchAll(re)) {
    const line = src.slice(0, m.index).split('\n').length
    sites.push({ line, snippet: lines[line - 1]?.trim() ?? '' })
  }
  return sites
}

describe('task-loop 宿主侧诊断纪律结构 pin（无直落 console 诊断站点）', () => {
  const hostFiles = listHostTsFiles(HOST_DIR)
  const strippedByFile = new Map(
    hostFiles.map((f) => [
      f,
      stripComments(readFileSync(join(pkgDir, f), 'utf8')),
    ]),
  )

  it('host/ 子树存在 .ts 源文件（扫描面非空——防目录移位守卫空转）', () => {
    expect(hostFiles.length).toBeGreaterThan(0)
  })

  it('faces.ts 的 emitForgeDiag 兜底函数在位（守卫语义锚——允许面自身可考）', () => {
    const src = strippedByFile.get(FALLBACK_FILE)
    expect(src, `${FALLBACK_FILE} 缺席`).toBeTypeOf('string')
    expect(src!.includes(FALLBACK_FN), 'emitForgeDiag 函数声明缺席').toBe(true)
    // 兜底两行允许站点（error→console.error、其余→console.warn）逐一在场
    expect(
      src!.includes('console.error(line)'),
      'emitForgeDiag error 兜底缺席',
    ).toBe(true)
    expect(
      src!.includes('console.warn(line)'),
      'emitForgeDiag 非 error 兜底缺席',
    ).toBe(true)
  })

  it('host/ 全部 console.warn/error 站点均落在 emitForgeDiag 兜底函数体内（零新增直落站点）', () => {
    const offenders: string[] = []
    for (const file of hostFiles) {
      const src = strippedByFile.get(file)!
      const fnStart = src.indexOf(FALLBACK_FN)
      const fnEnd =
        file === FALLBACK_FILE && fnStart >= 0
          ? nextTopLevelClose(src, fnStart)
          : -1
      for (const site of findConsoleSites(src)) {
        const offset = offsetOfLine(src, site.line)
        const insideFallback =
          fnStart >= 0 && fnEnd > 0 && offset >= fnStart && offset <= fnEnd
        if (!insideFallback)
          offenders.push(`${file}:${site.line}  ${site.snippet}`)
      }
    }
    expect(
      offenders,
      `宿主侧出现 emitForgeDiag 兜底之外的直落 console 站点（一律改经注入式诊断缝 emitForgeDiag 发射）:\n${offenders.join('\n')}`,
    ).toEqual([])
  })
})

/** emitForgeDiag 函数体右界：从声明行起下一个顶层右花括号（列 0 的 `}`） */
function nextTopLevelClose(src: string, from: number): number {
  const end = src.indexOf('\n}', from)
  return end < 0 ? src.length : end
}

/** 第 n 行（1-based）在源码中的字符偏移 */
function offsetOfLine(src: string, line: number): number {
  let offset = 0
  for (let i = 1; i < line; i++) {
    const nl = src.indexOf('\n', offset)
    if (nl < 0) break
    offset = nl + 1
  }
  return offset
}
