// fold.ts import 面结构 pin（先例 tools-thin-wrapper.test.ts）：剥注释后抽取 import 说明符，断言不含 IO 通道清单；清单非空防恒真。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const FOLD_SOURCE = fileURLToPath(
  new URL('../../host/domain/audit/fold.ts', import.meta.url),
)

const IO_CHANNEL_MODULES: readonly string[] = [
  'node:fs',
  'node:child_process',
  'node:os',
  'node:path',
  'node:net',
  'node:http',
  'node:https',
  'better-sqlite3',
  '@dsh-forge/lib-db',
]

function importSpecifiersOf(code: string): string[] {
  return [...code.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)].map(
    (m) => m[1] ?? '',
  )
}

describe('fold.ts import 面结构 pin', () => {
  const raw = readFileSync(FOLD_SOURCE, 'utf8')
  const src = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
  const importSpecifiers = importSpecifiersOf(src)

  it('IO 通道清单非空（防清单被清空成恒真断言）', () => {
    expect(IO_CHANNEL_MODULES.length).toBeGreaterThan(0)
  })

  it('import 声明面在位（被检文本确实含 import，防源文件缺席成空跑）', () => {
    expect(importSpecifiers.length).toBeGreaterThan(0)
  })

  it('抽取器自证：静态与动态 import 的说明符都被抽取（防正则退化为只认一种形态）', () => {
    expect(
      importSpecifiersOf(
        "import x from 'node:path'\nconst y = import('node:fs')",
      ),
    ).toEqual(['node:path', 'node:fs'])
  })

  for (const channel of IO_CHANNEL_MODULES) {
    it(`import 面不含 IO 通道 ${channel}`, () => {
      expect(importSpecifiers).not.toContain(channel)
    })
  }
})
