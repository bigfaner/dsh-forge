// 交付档位词表正本 pin —— spec「六个档位」「存量取值映射」+ design §2。
// 权威来源：spec.md「六个档位」含义表（交付物/交付做法/验证方式三要素）与
// 「存量取值映射」表（task-loop facets 15 值 + spec 现行 tiers 4 值）。
import { describe, expect, it } from 'vitest'
import {
  DELIVERY_TIERS,
  DELIVERY_TIER_MEANINGS,
  legacyTierToDeliveryTier,
  normalizeTiers,
  isDeliveryTier,
  needsDesignStage,
  type DeliveryTier,
} from './delivery-tiers.js'

/** task-loop 现行 facets 词表 15 值（含 e2e faces 七值 + integration 四值 + 替身三值 + docs） */
const LEGACY_TASK_LOOP_FACETS = [
  'ui',
  'desktop',
  'mobile-app',
  'cli',
  'web-server',
  'tui',
  'browser-extension',
  'api',
  'mq',
  'cron',
  'db-migration',
  'library',
  'sdk',
  'pure-logic',
  'docs',
] as const

/** spec 插件现行 SPEC_TIERS 四值 */
const LEGACY_SPEC_TIERS = ['ui', 'api', 'pure-logic', 'docs'] as const

describe('DELIVERY_TIERS 六值词表', () => {
  it('恰为六值、顺序固定、无重复', () => {
    expect([...DELIVERY_TIERS]).toEqual([
      'ui',
      'public-api',
      'internal-api',
      'function',
      'chore',
      'docs',
    ])
    expect(DELIVERY_TIERS).toHaveLength(6)
    expect(new Set(DELIVERY_TIERS).size).toBe(6)
  })
})

describe('DELIVERY_TIER_MEANINGS 含义表', () => {
  it('键集与词表一致（漏配档位由 Record<DeliveryTier, …> 在 tsc 编译期拦截）', () => {
    expect(new Set(Object.keys(DELIVERY_TIER_MEANINGS))).toEqual(
      new Set(DELIVERY_TIERS),
    )
  })

  it('每档三要素（交付物/交付做法/验证方式）齐备且非空', () => {
    for (const tier of DELIVERY_TIERS) {
      const m: Record<
        DeliveryTier,
        { deliverable: string; practice: string; verification: string }
      > = DELIVERY_TIER_MEANINGS
      expect(m[tier].deliverable.trim()).not.toBe('')
      expect(m[tier].practice.trim()).not.toBe('')
      expect(m[tier].verification.trim()).not.toBe('')
    }
  })

  it('ui：终端用户界面交互，形态无关（不点名 Web/桌面/移动端/TUI）', () => {
    const ui = DELIVERY_TIER_MEANINGS.ui
    expect(ui.deliverable).toContain('终端用户界面交互')
    expect(JSON.stringify(ui)).not.toContain('Web')
    expect(JSON.stringify(ui)).not.toContain('桌面')
    expect(JSON.stringify(ui)).not.toContain('移动端')
    expect(JSON.stringify(ui)).not.toContain('终端文本界面')
  })

  it('public-api：边界之外的调用接口（含命令行），验证偏契约测试', () => {
    const pa = DELIVERY_TIER_MEANINGS['public-api']
    expect(pa.deliverable).toContain('系统边界之外')
    expect(JSON.stringify(pa)).toContain('命令行')
    expect(pa.verification).toContain('契约测试')
  })

  it('internal-api：边界之内的接口，验证需真实模块或外部资源参与', () => {
    const ia = DELIVERY_TIER_MEANINGS['internal-api']
    expect(ia.deliverable).toContain('系统边界之内')
    expect(JSON.stringify(ia)).toContain('真实模块或外部资源')
  })

  it('function：全用替身即可验证，含类型声明、schema 与提示词', () => {
    const fn = DELIVERY_TIER_MEANINGS.function
    expect(fn.deliverable).toContain('替身')
    expect(JSON.stringify(fn)).toContain('类型声明')
    expect(JSON.stringify(fn)).toContain('schema')
    expect(JSON.stringify(fn)).toContain('提示词')
  })

  it('chore：行为中性的工程事务，不含提示词，改变对外行为的配置不属此档', () => {
    const chore = DELIVERY_TIER_MEANINGS.chore
    expect(JSON.stringify(chore)).toContain('行为中性')
    expect(JSON.stringify(chore)).not.toContain('提示词')
    expect(JSON.stringify(chore)).toContain('改变对外行为')
  })

  it('docs：给人读的说明', () => {
    expect(DELIVERY_TIER_MEANINGS.docs.deliverable).toContain('给人读的说明')
  })

  it('含义表不使用「运行期装配」一词（判别口径用测试金字塔标准定义）', () => {
    expect(JSON.stringify(DELIVERY_TIER_MEANINGS)).not.toContain('运行期装配')
  })
})

describe('legacyTierToDeliveryTier 存量映射', () => {
  const EXPECTED: Record<
    (typeof LEGACY_TASK_LOOP_FACETS)[number],
    DeliveryTier
  > = {
    ui: 'ui',
    desktop: 'ui',
    'mobile-app': 'ui',
    tui: 'ui',
    'browser-extension': 'ui',
    'web-server': 'public-api',
    cli: 'public-api',
    api: 'internal-api',
    mq: 'internal-api',
    cron: 'internal-api',
    'db-migration': 'internal-api',
    library: 'function',
    sdk: 'function',
    'pure-logic': 'function',
    docs: 'docs',
  }

  it('task-loop facets 15 值逐一映射到 spec「存量取值映射」表的档位', () => {
    for (const legacy of LEGACY_TASK_LOOP_FACETS) {
      expect(legacyTierToDeliveryTier(legacy)).toBe(EXPECTED[legacy])
    }
  })

  it('spec 现行 tiers 4 值全部可换算', () => {
    const EXPECTED_SPEC: Record<
      (typeof LEGACY_SPEC_TIERS)[number],
      DeliveryTier
    > = {
      ui: 'ui',
      api: 'internal-api',
      'pure-logic': 'function',
      docs: 'docs',
    }
    for (const legacy of LEGACY_SPEC_TIERS) {
      expect(legacyTierToDeliveryTier(legacy)).toBe(EXPECTED_SPEC[legacy])
    }
  })

  it('全部映射目标都在 DELIVERY_TIERS 内', () => {
    for (const legacy of LEGACY_TASK_LOOP_FACETS) {
      expect([...DELIVERY_TIERS], `${legacy} 映射目标不在词表内`).toContain(
        legacyTierToDeliveryTier(legacy),
      )
    }
  })

  it('未登记值返回 undefined', () => {
    expect(legacyTierToDeliveryTier('no-such-tier')).toBeUndefined()
  })
})

describe('normalizeTiers 换算与归一', () => {
  it('旧值换算为对应档位，已是新值的原样保留', () => {
    expect(normalizeTiers(['ui', 'api', 'function', 'pure-logic'])).toEqual([
      'ui',
      'internal-api',
      'function',
    ])
  })

  it('保序去重（换算后再去重）', () => {
    expect(
      normalizeTiers(['pure-logic', 'library', 'pure-logic', 'sdk']),
    ).toEqual(['function'])
    expect(normalizeTiers(['ui', 'desktop', 'ui'])).toEqual(['ui'])
    expect(normalizeTiers(['api', 'pure-logic'])).toEqual([
      'internal-api',
      'function',
    ])
  })

  it('[] 归空', () => {
    expect(normalizeTiers([])).toEqual([])
  })

  it('词表外值有明确行为：丢弃不入结果', () => {
    expect(normalizeTiers(['ui', 'no-such-tier', 'docs'])).toEqual([
      'ui',
      'docs',
    ])
  })
})

describe('isDeliveryTier 判别', () => {
  it('六值内为真、其余为假', () => {
    for (const tier of DELIVERY_TIERS) expect(isDeliveryTier(tier)).toBe(true)
    expect(isDeliveryTier('api')).toBe(false)
    expect(isDeliveryTier('desktop')).toBe(false)
    expect(isDeliveryTier('')).toBe(false)
  })
})

describe('needsDesignStage 设计阶段分叉谓词', () => {
  it('含 ui / public-api / internal-api 任一为真', () => {
    expect(needsDesignStage(['ui'])).toBe(true)
    expect(needsDesignStage(['public-api'])).toBe(true)
    expect(needsDesignStage(['internal-api'])).toBe(true)
    expect(needsDesignStage(['function', 'ui'])).toBe(true)
  })

  it('function / chore / docs / 空为假', () => {
    expect(needsDesignStage(['function'])).toBe(false)
    expect(needsDesignStage(['chore'])).toBe(false)
    expect(needsDesignStage(['docs'])).toBe(false)
    expect(needsDesignStage([])).toBe(false)
  })

  it('容忍存量旧值入参（先换算再判定）', () => {
    expect(needsDesignStage(['api'])).toBe(true)
    expect(needsDesignStage(['desktop'])).toBe(true)
  })
})

describe('子路径导出面', () => {
  it('不导出任何测试文件名模式或文件名后缀（INTEGRATION_TEST_SUFFIX 家族退役）', () => {
    const exportedStrings = [
      ...DELIVERY_TIERS,
      ...Object.keys(DELIVERY_TIER_MEANINGS),
      ...Object.values(DELIVERY_TIER_MEANINGS).flatMap((m) => Object.values(m)),
    ]
    for (const s of exportedStrings) {
      expect(s).not.toContain('.test.')
      expect(s).not.toMatch(/\.(ts|js|spec)\b/)
    }
  })
})
