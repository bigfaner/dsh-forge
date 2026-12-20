// 读面模块 import 面结构 pin（audit-efficiency 2.2——test-strategy §二形态 2）：读面三件的
// import 面不含落盘文件读取通道（node:fs 读 API、node:zstd/.zstd、better-sqlite3 直连）；官方 @deepseek-ai/dsh-session-query 允许 type-only import（spec 明文），运行时 import 命中即红（按整条 import 语句匹配，语句体不跨下一个 import 关键字——多行 import 的 from 行不含 import type）。文本级机检先例：tests/contract/tools-thin-wrapper.test.ts / fold-import-face.pin.test.ts。
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const READ_FACE_MODULES = [
  'plugins/task-loop/host/assembly/audit-read.ts',
  'plugins/task-loop/host/assembly/audit-session-reader.ts',
  'plugins/task-loop/host/assembly/session-query-seam.ts',
] as const

const FORBIDDEN_DISK_READ_CHANNELS = [
  'node:fs',
  'readFileSync',
  'readFile',
  'createReadStream',
  'node:zstd',
  '.zstd',
  'better-sqlite3',
] as const

const REPO_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../..',
)

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

function sourceOf(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

describe('读面模块 import 面（结构 pin）', () => {
  it('被检清单非空（防清单清空成恒真断言）', () => {
    expect(READ_FACE_MODULES.length).toBeGreaterThan(0)
  })

  for (const relPath of READ_FACE_MODULES) {
    it(`${relPath}：import 面不含落盘文件读取通道`, () => {
      const code = stripComments(sourceOf(relPath))
      const violations = FORBIDDEN_DISK_READ_CHANNELS.filter((channel) =>
        code.includes(channel),
      )
      expect(
        violations,
        `forbidden channels: ${violations.join(', ')}`,
      ).toEqual([])
    })
  }

  it('官方 session-query 只允许 type-only import，运行时 import 即红（触达面非空守卫）', () => {
    const importRe =
      /import\s+(type\s+)?(?:(?!import)[\s\S])*?from\s+['"]@deepseek-ai\/dsh-session-query['"]/g
    let referenced = 0
    for (const relPath of READ_FACE_MODULES) {
      for (const match of stripComments(sourceOf(relPath)).matchAll(importRe)) {
        referenced++
        expect(
          match[1] !== undefined,
          `runtime import detected in ${relPath}: ${match[0].split('\n')[0]}`,
        ).toBe(true)
      }
    }
    expect(referenced).toBeGreaterThan(0)
  })
})
