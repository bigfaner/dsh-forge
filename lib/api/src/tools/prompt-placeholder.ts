// 提示词目录占位符替换纯函数（prompt-consolidation 设计 3.2——lib/api 只承载机械，
// 占位符词表与退路映射归各插件自带，提示词文本不下沉 lib）。
// 两个原语：
//   · replacePromptPlaceholders —— 把正文中的 <名称> 占位符替换为值表给定值；
//     值表缺名的占位符原样保留（退路由调用方先行落到值表）。
//   · detectResidualPlaceholder —— 残留 <...> 检测，返回首个不在豁免集内的占位符名；
//     默认豁免 XML_TAG_SET（XML 标签非占位符）。
// 定位：纯函数，零 IO 零副作用。
import { XML_TAG_SET } from '../xml-tags.js'

/** 占位符形态：<名称>（名称不含尖括号与换行——跨行不是占位符） */
const PLACEHOLDER_PATTERN = /<([^<>\n]+)>/g

/** 占位符值表（键 = 占位符名，值 = 替换文本——目录绝对路径原样透传，不改写分隔符） */
export type PromptPlaceholderValues = Readonly<Record<string, string>>

/** 把 text 中值表已知的 <名称> 占位符替换为对应值；未知占位符原样保留 */
export function replacePromptPlaceholders(
  text: string,
  values: PromptPlaceholderValues,
): string {
  return text.replace(
    PLACEHOLDER_PATTERN,
    (match, name: string) => values[name] ?? match,
  )
}

/** 残留检测：返回首个不在豁免集内的 <名称> 占位符名，无残留 = undefined */
export function detectResidualPlaceholder(
  text: string,
  exempt: ReadonlySet<string> = new Set(XML_TAG_SET),
): string | undefined {
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const name = match[1]
    if (name !== undefined && !exempt.has(name)) return name
  }
  return undefined
}
