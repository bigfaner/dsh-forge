import { describe, expect, it } from 'vitest'
import { generateSlugBase } from '../../host/service/write.js'

describe('generateSlugBase：生成链分级', () => {
  it('中英混排标题（无 hint、无英译 keywords）不单抽英文词——落域前缀短哈希回退', () => {
    for (const title of [
      'e2e 真机取证配方',
      'id 路由规则备忘',
      'wire 协议格式',
      'dto 字段映射规范',
    ]) {
      const r = generateSlugBase({
        title,
        keywords: ['取证书写'],
        domain: 'conventions/testing',
      })
      expect(r.source).toBe('fallback')
      expect(r.base).toMatch(/^testing-[0-9a-f]{8}$/)
    }
  })

  it('纯中文标题无 hint：域前缀 + 短哈希；域缺省用 kb 前缀；同输入稳定、异输入互异', () => {
    const withDomain = generateSlugBase({
      title: '部署基线文档',
      keywords: ['部署'],
      domain: 'conventions/testing',
    })
    expect(withDomain.base).toMatch(/^testing-[0-9a-f]{8}$/)
    const noDomain = generateSlugBase({
      title: '部署基线文档',
      keywords: ['部署'],
    })
    expect(noDomain.base).toMatch(/^kb-[0-9a-f]{8}$/)
    const other = generateSlugBase({
      title: '认证基线文档',
      keywords: ['部署'],
      domain: 'conventions/testing',
    })
    expect(other.base).not.toBe(withDomain.base)
    expect(
      generateSlugBase({
        title: '部署基线文档',
        keywords: ['部署'],
        domain: 'conventions/testing',
      }).base,
    ).toBe(withDomain.base)
  })

  it('slug_hint 行为不变：中文 title 携 hint → hint 规范化产物', () => {
    expect(
      generateSlugBase({
        title: '部署基线文档',
        slugHint: 'Deploy Guide',
        keywords: [],
        domain: 'conventions/testing',
      }),
    ).toEqual({ base: 'deploy-guide', source: 'slug-hint' })
  })

  it('纯英文 title 行为不变：title 规范化产物优先', () => {
    expect(generateSlugBase({ title: 'deploy-guide', keywords: [] })).toEqual({
      base: 'deploy-guide',
      source: 'title',
    })
  })

  it('keywords 英译链仍在（中文 title 无 hint）——先于哈希兜底', () => {
    expect(
      generateSlugBase({ title: '认证基线文档', keywords: ['authbase'] }),
    ).toEqual({ base: 'authbase', source: 'keywords' })
  })
})
