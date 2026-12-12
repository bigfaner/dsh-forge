// knowledge 插件自有 locale 词典（knowledge-plugin-migration 1.4 子提交 a——词条随迁：
// 'panel.knowledge' / 'view.recall' 两词条自 project 词典（FORGE_PROJECT_LOCALE_NS）
// 迁入本 NS；project 词典同步退役两词条）。与壳侧 '@dsh-forge/web-client' FORGE_LOCALE_NS
// 及 project 'dsh-forge.project' NS 三方分立——官方 locale 服务 register 对同 ns+locale
// 重复登记抛错，各 bundle 各持词典项各按 NS；绑定走官方 LocaleFace 同径（ui-trajectory 先例）。
import type {
  LocaleDict,
  Translate,
} from '@deepseek-ai/dsh-client-locale/client'

/** knowledge 插件侧词典登记键（与 project 'dsh-forge.project' NS 分立——见头注） */
export const FORGE_KNOWLEDGE_LOCALE_NS = 'dsh-forge.knowledge'

/** 官方 locale 服务消费投影（官方 LocaleRuntime 消费子集——register 单 locale 单 dict 重载、bind string 重载） */
export interface LocaleServiceFace {
  register(ns: string, locale: string, dict: LocaleDict): () => void
  bind(ns: string): Translate
}

/** knowledge 插件词典（词条随迁自 project 词典——1.42 knowledge 族两词条，字面逐字保留） */
export const FORGE_KNOWLEDGE_LOCALE_DICTS = {
  zh: {
    'panel.knowledge': '知识库',
    'view.recall': '知识召回',
  },
  en: {
    'panel.knowledge': 'Knowledge',
    'view.recall': 'Recall',
  },
} as const
