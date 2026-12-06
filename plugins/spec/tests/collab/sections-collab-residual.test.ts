// 单测 —— specCollabBody 残留占位符诊断（delivery-tiers-unification 2.2）：
// 占位符替换后接入 detectResidualPlaceholder，未登记尖括号命中 → warn 诊断
// spec-collab-placeholder-residual 留痕、正文原样渲染不阻载（缝缺席 console 兜底）。
// 经 vi.mock 注入含残留占位符的正本触发残留路径（生产正文零残留，脏文本只存在于测试进程）。
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host/prompt/prompts.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../host/prompt/prompts.js')>()
  return { ...actual, SPEC_COLLAB_MD: '- 正文含 <未登记占位> 一词。\n' }
})

const { renderSpecCollabSection } = await import(
  '../../host/collab/sections.js'
)

describe('specCollabBody 残留占位符扫描（渲染不阻载，warn 留痕）', () => {
  afterEach(() => vi.restoreAllMocks())

  it('残留命中：warn 诊断 spec-collab-placeholder-residual，正文原样渲染不阻载', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const text = renderSpecCollabSection({ active: true, slug: null })
    expect(text).toContain('<未登记占位>')
    const hit = warn.mock.calls
      .flat()
      .find((line) => String(line).includes('spec-collab-placeholder-residual'))
    expect(
      hit,
      'warn 兜底未命中 spec-collab-placeholder-residual',
    ).toBeDefined()
    expect(String(hit)).toContain('<未登记占位>')
  })

  it('干净正文零告警（正文无残留不 emit）', async () => {
    vi.resetModules()
    vi.doUnmock('../../host/prompt/prompts.js')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fresh = await import('../../host/collab/sections.js')
    fresh.renderSpecCollabSection({ active: true, slug: null })
    expect(
      warn.mock.calls
        .flat()
        .some((line) =>
          String(line).includes('spec-collab-placeholder-residual'),
        ),
    ).toBe(false)
  })
})
