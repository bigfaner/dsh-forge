// bugs 域修正追加段叶子件（actual/suspected 修正口径——追加一段、带时间戳分隔、原文本保留）。
/** summary 字数上限（字 = Unicode 码点——全角汉字一字一计） */
export const BUG_SUMMARY_MAX_CHARS = 50

/**
 * 追加段渲染（actual/suspected 修正口径——追加一段、带时间戳分隔、原文本保留）：
 * `—— <ISO 时刻> 修正追加 ——` 头行 + 新文本段。
 */
export function appendRevisionSection(
  before: string | null,
  addition: string,
  at: string,
): string {
  const head = before === null || before.trim() === '' ? '' : `${before}\n\n`
  return `${head}—— ${at} 修正追加 ——\n${addition}`
}
