// 交付档位词表正本（spec「六个档位」「存量取值映射」+ design §2）。
// 定位同 channels.ts：纯常量 + 纯函数，零依赖。spec 插件的 SPEC_TIERS /
// SPEC_TIER_MEANINGS 四值常量与 task-loop 的 facets 十五值词表一并退役，
// 双方只 import 本子路径（@dsh-forge/lib-api/delivery-tiers）。
//
// 档位回答一个问题：交付物以哪一类方式交付，用哪一层测试验证。
// 判别口径用测试金字塔的标准定义，不用「运行期装配」这类自造词：
// 全用替身即可验证的是单元，需要真实模块参与才能验证的是集成，
// 起真实应用经公开接口驱动的是 e2e。

/** 交付档位六值词表（封闭集，顺序即总纲渲染顺序） */
export const DELIVERY_TIERS = [
  'ui',
  'public-api',
  'internal-api',
  'function',
  'chore',
  'docs',
] as const

export type DeliveryTier = (typeof DELIVERY_TIERS)[number]

/** 单档含义三要素：交付物 / 交付做法 / 验证方式 */
export interface DeliveryTierMeaning {
  readonly deliverable: string
  readonly practice: string
  readonly verification: string
}

/**
 * 六档含义表。键面由 Record<DeliveryTier, …> 封闭——新增词表值而漏配含义时
 * tsc 编译失败，不靠运行期校验兜底。文字与 spec「六个档位」表逐条一致。
 */
export const DELIVERY_TIER_MEANINGS: Record<DeliveryTier, DeliveryTierMeaning> =
  {
    ui: {
      deliverable: '终端用户界面交互，只是形态或平台不同',
      practice: '原型走查',
      verification: 'e2e：起真实应用黑盒驱动',
    },
    'public-api': {
      deliverable: '系统边界之外的调用接口：HTTP、gRPC、WebSocket、命令行等',
      practice: '契约文档，命令行的契约是用法说明',
      verification: 'e2e：起真实服务黑盒调用，偏契约测试',
    },
    'internal-api': {
      deliverable: '系统边界之内的接口，验证需要真实模块或外部资源参与',
      practice: '无',
      verification: '集成：测试进程内组装真实模块',
    },
    function: {
      deliverable: '验证可以全部用替身完成的实现，含类型声明、schema 与提示词',
      practice: '无',
      verification: '单元：白盒单测',
    },
    chore: {
      deliverable:
        '行为中性的工程事务：版本递增、登记与清理、配置；改变对外行为的配置改动不属此档',
      practice: '无',
      verification: '质量门与逐条判据',
    },
    docs: {
      deliverable: '给人读的说明',
      practice: '无',
      verification: '质量门与逐条判据',
    },
  }

/**
 * 存量旧值 → 档位。覆盖 task-loop 现行 facets 15 值与 spec 现行 SPEC_TIERS 4 值；
 * 未登记值返回 undefined，由调用方决定丢弃或报错。
 */
const LEGACY_TIER_MAP: Readonly<Record<string, DeliveryTier>> = {
  // e2e faces 五值 → ui
  ui: 'ui',
  desktop: 'ui',
  'mobile-app': 'ui',
  tui: 'ui',
  'browser-extension': 'ui',
  // 公开接口两值 → public-api
  'web-server': 'public-api',
  cli: 'public-api',
  // 集成四值 → internal-api
  api: 'internal-api',
  mq: 'internal-api',
  cron: 'internal-api',
  'db-migration': 'internal-api',
  // 替身可验证三值 → function
  library: 'function',
  sdk: 'function',
  'pure-logic': 'function',
  // 直通值
  docs: 'docs',
}

export function legacyTierToDeliveryTier(v: string): DeliveryTier | undefined {
  return LEGACY_TIER_MAP[v]
}

export function isDeliveryTier(v: string): v is DeliveryTier {
  return (DELIVERY_TIERS as readonly string[]).includes(v)
}

/**
 * 批量归一：旧值换算、已是新值的原样保留，词表外值丢弃；
 * 按输入顺序保序去重；[] 归空。读侧换算与写侧归一共享本函数。
 */
export function normalizeTiers(values: readonly string[]): DeliveryTier[] {
  const result: DeliveryTier[] = []
  for (const value of values) {
    const tier = isDeliveryTier(value) ? value : legacyTierToDeliveryTier(value)
    if (tier !== undefined && !result.includes(tier)) result.push(tier)
  }
  return result
}

/** tiers 含 ui / public-api / internal-api 任一（设计阶段问询的分叉谓词） */
const DESIGN_STAGE_TIERS: readonly DeliveryTier[] = [
  'ui',
  'public-api',
  'internal-api',
]

export function needsDesignStage(tiers: readonly string[]): boolean {
  return normalizeTiers(tiers).some((tier) => DESIGN_STAGE_TIERS.includes(tier))
}
