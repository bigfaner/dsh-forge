// notify · 叙述骨架机械（S4 纯模块——不依赖循环；notification-samples.md「统一骨架与
// 文案原则」段 + decisions #24/#25/#27）。三件机械：
// ① key: val 单冒号格式——值内零冒号由 sanitizeValue 机械保证（冒号一律净化为全角逗号，
//    不与键冒号混淆——decisions #27③）；
// ② 「下一步动作:」单行封闭值——`无` / `按本消息下方的状态指引处理`（挂起/等待处理族——
//    指引全文随本消息送达（消息尾部的状态指引块），按消息行动）/ `提示用户"<指令文本>"`
//    （动作宾语在用户侧，agent 只做转达——防消息→执行→消息无限循环，decisions #27④；
//    样例 ⑬ 的「，并在问询中决定」为该封闭族的唯一终结后缀）/ `禁止任何行动……`（停止终局
//    ⑰ 专属——用户主动停止后禁止 agent 再行动，防停止后被再次派发）。
// ③ 机制词黑名单——「处置代理/宿主循环/adopt/退避/follow-up/收口」零进消息面（#25：
//    处置决策用户视角呈现，机制细节留 blueprint/decisions）。
// 指引块豁免（task-loop-status-off-system-prompt 2.6）：validateNarrative 对消息尾部的
// 状态指引块（GUIDANCE_BLOCK_HEADER 起始标记行起、至消息末尾）整块豁免逐行「key: val」、
// 值内冒号、机制词三项检查；类型行前缀与「下一步动作恰一行」照常生效。时间行（narrator
// 发射面统一追加、位于摘要正文与指引块之间）为冒号豁免行。
// 纯文本面：零 I/O、零上游依赖；validateNarrative 供测试锚与调用方自检共用。
// 通道无关（decisions #28——文案规格对 notice/followup 两通道同一套）。

/** 值内冒号净化（ASCII 与全角冒号 → 全角逗号） */
export function sanitizeValue(value: string): string {
  return value.replaceAll(':', '，').replaceAll('：', '，')
}

/** key: val 单行（值经净化——值内零冒号的机械保证点） */
export function line(key: string, value: string): string {
  return `${key}: ${sanitizeValue(value)}`
}

/** 类型行（decisions #25②——`[forge·X]` 前缀与首个 key: val 同物理行） */
export function typeLine(badge: string, key: string, value: string): string {
  return `[forge·${badge}] ${line(key, value)}`
}

/** 本地日期时间格式（2026-10-12 用户裁决「时间使用 LocalDateTime」——`YYYY-MM-DD HH:mm:ss`
 *  本地时区；注入消息「时间」行与进度详情行同源） */
export function formatLocalDateTime(at: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

/** 时间行（注入消息统一收尾行——本地时区完整日期时间；值 = 本地受控生成，冒号为时间
 *  语义必需，豁免 sanitizeValue 净化（decisions #27 值内零冒号只约束自由文本值）） */
export function localDateTimeLine(at: Date = new Date()): string {
  return `时间: ${formatLocalDateTime(at)}`
}

/** 下一步动作禁止值（停止终局 ⑰ 专属——用户主动停止后 agent 禁止任何后续行动） */
export const NEXT_ACTION_FORBID_ALL =
  '禁止任何行动——不得派发任务、重开循环或执行其它操作'

/** 下一步动作转指引值（挂起/等待处理族专属——指引全文随本消息送达（尾部状态指引块），
 *  处置按本消息下方的状态指引处理） */
export const NEXT_ACTION_BY_INJECTION_TEXT = '按本消息下方的状态指引处理'

/** 下一步动作值（封闭值形状——非封闭值不可构造，decisions #27④） */
export type NextAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'forbid-all' }
  | { readonly kind: 'by-injection' }
  | {
      readonly kind: 'prompt'
      readonly instruction: string
      readonly alsoInquiry?: boolean
    }

/** 无需任何处理（封闭值一） */
export const NEXT_ACTION_NONE: NextAction = { kind: 'none' }

/** 禁止任何行动（封闭值——⑰ 停止终局专属） */
export const NEXT_ACTION_FORBIDDEN: NextAction = { kind: 'forbid-all' }

/** 按本消息下方的状态指引处理（封闭值——挂起/等待处理族专属：指引全文在消息尾部指引块） */
export const NEXT_ACTION_BY_INJECTION: NextAction = { kind: 'by-injection' }

/** 提示用户"<指令文本>"（封闭值三——宾语定向用户侧；alsoInquiry = 样例 ⑬ 的问询终结后缀） */
export function nextActionPromptUser(
  instruction: string,
  options: { alsoInquiry?: boolean } = {},
): NextAction {
  return {
    kind: 'prompt',
    instruction,
    ...(options.alsoInquiry === true ? { alsoInquiry: true } : {}),
  }
}

/** 下一步动作行渲染 */
export function nextActionLine(action: NextAction): string {
  if (action.kind === 'none') return line('下一步动作', '无')
  if (action.kind === 'forbid-all')
    return line('下一步动作', NEXT_ACTION_FORBID_ALL)
  if (action.kind === 'by-injection')
    return line('下一步动作', NEXT_ACTION_BY_INJECTION_TEXT)
  const suffix = action.alsoInquiry === true ? '，并在问询中决定' : ''
  return line(
    '下一步动作',
    `提示用户"${sanitizeValue(action.instruction)}"${suffix}`,
  )
}

/** 下一步动作封闭值校验模式（枚举测试锚；运行期 validateNarrative 复用） */
export const NEXT_ACTION_PATTERN = new RegExp(
  `^无$|^${NEXT_ACTION_FORBID_ALL}$|^${NEXT_ACTION_BY_INJECTION_TEXT}$|^提示用户"[^"]*"(，并在问询中决定)?$`,
)

/** 机制词黑名单（decisions #25/#27——ASCII 词大小写不敏感） */
export const MECHANISM_WORDS: readonly string[] = [
  '处置代理',
  '宿主循环',
  'adopt',
  '退避',
  'follow-up',
  'followup',
  '收口',
]

/** 机制词扫描（返回命中的词清单——空数组 = 消息面干净） */
export function findMechanismWords(text: string): readonly string[] {
  const folded = text.toLowerCase()
  return MECHANISM_WORDS.filter((word) => folded.includes(word.toLowerCase()))
}

const KEY_LINE_RE = /^([^:：]+): (.*)$/

/** 冒号豁免行（结构化值行——值内冒号为语义必需，与「时间」行同款豁免，decisions #27
 *  值内零冒号只约束自由文本值）：详情 = 事件子文件夹绝对路径（Windows 盘符冒号）；
 *  时间 = narrator 发射面统一追加的本地日期时间（时间分隔冒号）。 */
const COLON_EXEMPT_LINE_PREFIXES: readonly string[] = [
  '详情: ',
  '复盘材料: ',
  '时间: ',
]

/** 指引块起始标记行（task-loop-status-off-system-prompt 2.5/2.6——挂起族与结算族六模板
 *  末尾占位，narrator 发送前在此行之后填充指引全文；validateNarrative 以该行为整块豁免的
 *  起始标记，豁免范围 = 该行起至消息末尾。逐字节固定。）
 *  （正本定义在 skeleton——纯文本面模块，templates.ts 转出复用既有导出面。） */
export const GUIDANCE_BLOCK_HEADER = '──── 状态指引 ────'

/** reason 摘要截断（decisions #24——reason 全文只进裁决问询，叙述面仅摘要） */
export const REASON_SUMMARY_MAX_CHARS = 80

export function summarizeReason(
  reason: string,
  maxLength = REASON_SUMMARY_MAX_CHARS,
): string {
  const firstLine = (reason.split('\n')[0] ?? '').trim()
  const flat =
    firstLine !== '' ? firstLine : reason.trim().replaceAll('\n', ' ')
  return flat.length > maxLength ? `${flat.slice(0, maxLength)}……` : flat
}

/**
 * 叙述骨架校验（每条叙述的机械门；返回问题清单——空数组 = 合法）：
 * 首行带 `[forge·X]` 类型行前缀；摘要正文每行 key: val 单冒号且值内零冒号；
 * 「下一步动作:」恰一行、为摘要正文末行、值取封闭族；机制词零出现。
 * 指引块豁免（2.6）：GUIDANCE_BLOCK_HEADER 起始标记行起至消息末尾整块豁免逐行
 * 「key: val」、值内冒号、机制词三项检查——类型行前缀与「下一步动作恰一行」照常生效；
 * 时间行（narrator 追加、块外）为冒号豁免行。块外一律照旧。
 */
export function validateNarrative(text: string): readonly string[] {
  const problems: string[] = []
  if (!text.startsWith('[forge·')) problems.push('首行缺 [forge·X] 类型行前缀')
  const lines = text.split('\n')
  // 指引块起始标记行起整块豁免；时间行（narrator 发射面追加、位于下一步动作与指引块之间）
  // 起为发射面尾——两者取先出现者为摘要正文终点，均不参与骨架检查
  const blockStart = lines.indexOf(GUIDANCE_BLOCK_HEADER)
  const timeStart = lines.findIndex((raw) => raw.startsWith('时间: '))
  const starts = [blockStart, timeStart].filter((index) => index !== -1)
  const trailerStart = starts.length === 0 ? -1 : Math.min(...starts)
  const bodyEnd = trailerStart === -1 ? lines.length : trailerStart
  // 摘要正文收尾的空行（时间行与指引块之间的分隔空行）不属于骨架面——剔除后再检查
  let summaryEnd = bodyEnd
  while (summaryEnd > 0 && (lines[summaryEnd - 1] ?? '').trim() === '')
    summaryEnd--
  const body = lines.slice(0, summaryEnd)
  const nextActionIndexes: number[] = []
  body.forEach((raw, index) => {
    if (raw.trim() === '') return
    const match = KEY_LINE_RE.exec(raw)
    if (match === null) {
      problems.push(`L${index + 1}: 非 key: val 单冒号行`)
      return
    }
    const value = match[2] ?? ''
    const colonExempt = COLON_EXEMPT_LINE_PREFIXES.some((prefix) =>
      raw.startsWith(prefix),
    )
    if (!colonExempt && (value.includes(':') || value.includes('：')))
      problems.push(`L${index + 1}: 值内出现冒号`)
    if (raw.startsWith('下一步动作:')) nextActionIndexes.push(index)
  })
  const last = body.length - 1
  if (nextActionIndexes.length !== 1) {
    problems.push('「下一步动作:」行必须恰一行')
  } else if (nextActionIndexes[0] !== last) {
    problems.push('「下一步动作:」行必须为末行')
  } else {
    const value = KEY_LINE_RE.exec(body[last] ?? '')?.[2] ?? ''
    if (!NEXT_ACTION_PATTERN.test(value))
      problems.push(`「下一步动作」值越出封闭族: ${value}`)
  }
  for (const word of findMechanismWords(body.join('\n')))
    problems.push(`机制词出现: ${word}`)
  return problems
}
