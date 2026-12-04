// XML 标签包裹纯函数（prompt-consolidation 设计第五节）：标签 + 空行 + 修剪正文 +
// 空行 + 闭标签——正文内部原样透传（不转义、不改内部空白），空白正文输出空串。
// 系统提示段等 Markdown 正文注入 XML 块的共享原语，标签名经 XML_TAGS 封闭集约束。

/**
 * 用 XML 标签包裹一段 Markdown 正文：
 * - 正文首尾空白修剪后输出（开标签后/闭标签前各留一个空行，标签行独立成 HTML 块）；
 * - 正文内部（含围栏、HTML 标签、内部空白）原样透传，零转义零改写；
 * - 空白正文输出空串（不产空标签块）。
 */
export function wrapXmlBlock(tag: string, body: string): string {
  const trimmed = body.trim()
  return trimmed === '' ? '' : `<${tag}>\n\n${trimmed}\n\n</${tag}>`
}
