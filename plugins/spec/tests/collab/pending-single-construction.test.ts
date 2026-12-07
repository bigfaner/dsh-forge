// 结构 pin —— 挂起槽构造点唯一与会话缺席码单点（spec-review-and-design disc-7 收口）：
//   ① 非测试代码中 `new PendingSpecIntents(` 的出现次数恰为 1（host/index.ts 装配单源）；
//   ② ERR_SPEC_SESSION_ABSENT 字面量只在 collab/pending.ts 定义一次，两工具改为 import；
//   ③ registerSpecPromptSections 不自建回落——未传协作依赖时协作两段零注册，
//      传入时两段共用同一 pending 实例（叠加读与工具写入同源）。
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { registerSpecPromptSections } from '../../host/index.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import { initForgeSpecState } from '../../host/collab/projection.js'
import { SPEC_SECTION_NAME } from '../../host/collab/sections.js'
import { FORGE_PIPELINE_SECTION_NAME } from '../../host/prompt/index.js'

const HOST_DIR = fileURLToPath(new URL('../../host/', import.meta.url))

/** 递归收集 host/ 下全部 .ts 源文件（非测试代码——tests 不在其内）。 */
function hostSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...hostSourceFiles(full))
    else if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.d.ts')
    )
      out.push(full)
  }
  return out
}

function countOccurrences(files: string[], needle: string): number {
  return files.reduce((n, f) => {
    // 引号归一后计数（prettier 重排引号形态不敏感——只钉字面量出现次数语义）
    const src = readFileSync(f, 'utf8').replace(/['"]/g, '"')
    return n + src.split(needle).length - 1
  }, 0)
}

describe('挂起槽构造点唯一（结构 pin）', () => {
  it('非测试代码中 new PendingSpecIntents( 恰出现一次（host/index.ts 装配单源）', () => {
    const files = hostSourceFiles(HOST_DIR)
    expect(countOccurrences(files, 'new PendingSpecIntents(')).toBe(1)
    expect(
      files.filter((f) =>
        readFileSync(f, 'utf8').includes('new PendingSpecIntents('),
      ).length,
    ).toBe(1)
  })

  it('ERR_SPEC_SESSION_ABSENT 字面量只在 collab/pending.ts 单点定义', () => {
    const files = hostSourceFiles(HOST_DIR)
    expect(countOccurrences(files, '"ERR_SPEC_SESSION_ABSENT"')).toBe(1)
    // 引号归一后比对（prettier 重排引号形态不敏感——只钉单点定义语义）
    const defining = files.filter((f) =>
      readFileSync(f, 'utf8')
        .replace(/['"]/g, '"')
        .includes(
          'export const ERR_SPEC_SESSION_ABSENT = "ERR_SPEC_SESSION_ABSENT"',
        ),
    )
    expect(defining.length).toBe(1)
    expect(defining[0].replace(/\\/g, '/')).toContain('collab/pending.ts')
    // 两工具不再各自定义，改为 import
    for (const tool of ['enter-spec.ts', 'exit-spec.ts']) {
      const source = readFileSync(join(HOST_DIR, 'tools', tool), 'utf8')
      expect(source.includes('const ERR_SPEC_SESSION_ABSENT =')).toBe(false)
      expect(source).toMatch(
        /import\s*\{[^}]*ERR_SPEC_SESSION_ABSENT[^}]*\}\s*from\s*['"]\.\.\/collab\/pending\.js['"]/,
      )
    }
  })
})

describe('registerSpecPromptSections 不自建挂起槽', () => {
  function stubFace() {
    const sections: { name: string; order: number; text: unknown }[] = []
    const face = {
      section(section: { name: string; order: number; text: unknown }) {
        sections.push(section)
        return () => {
          const i = sections.indexOf(section)
          if (i >= 0) sections.splice(i, 1)
        }
      },
    }
    return { face, sections }
  }

  it('未传协作依赖：只注册 pipeline 一段（零自建回落；doc-style 段已撤——归 project 插件）', () => {
    const stub = stubFace()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, {})
    expect(stub.sections.map((s) => s.name)).toEqual([
      FORGE_PIPELINE_SECTION_NAME,
    ])
    dispose()
    expect(stub.sections).toHaveLength(0)
  })

  it('传入协作依赖：协作两段在场，且挂起意图写入即时改变叠加读（同一实例）', () => {
    const stub = stubFace()
    const pending = new PendingSpecIntents()
    const session = { header: {} }
    const dispose = registerSpecPromptSections(
      { systemPrompt: stub.face },
      {},
      {
        pending,
        stateOf: () => initForgeSpecState(),
        querySpec: () => undefined,
        queryAnchor: () => undefined,
      },
    )
    const collab = stub.sections.find((s) => s.name === SPEC_SECTION_NAME)!
    const text = collab.text as (context: unknown) => string
    expect(text({ agent: { id: 's1' } })).toBe('')
    // 与工具写入同一实例：挂起进入即非空（叠加读——挂起意图优先）
    pending.set(session, { active: true, slug: null })
    expect(text({ agent: { id: 's1', session } })).not.toBe('')
    pending.delete(session)
    dispose()
    expect(stub.sections).toHaveLength(0)
  })
})
