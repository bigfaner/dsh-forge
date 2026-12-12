// 键位源 + mention 菜单态守卫（键位接线与守卫归插件域）：
//   ① 菜单开合态官方服务面：`ctx.get('inputTriggers')`（InputTriggerServiceContract，
//     dsh-client-ui-input-trigger/client 公开导出）——`sessionOf(binding.ctx)` 的
//     `menu.getSnapshot().open` 承载触发式菜单（键入 / @ 走 track 路径）真开合态，
//     `launcher.getSnapshot()` 仅承载程序化 toggleSource 打开的菜单（typed 菜单
//     每次都清空 launcher）；两者任一开 = 菜单开。sessionOf 在无 retained scope
//     时抛错、服务缺席 = undefined，均回落 DOM 降级。
//   ② DOM 降级面（dsh-client-ui-commands）：候选菜单弹层 = role="listbox" 容器 +
//     role="option" 行——pin 选择器 + option 结构要求即漂移守卫：读不到/结构不认识
//     一律判 false 不拦键（宁可历史失灵不可吞菜单导航）。
// 守卫只短路转发（菜单开 = 键归官方菜单导航），不动官方 keymap 与 composer DOM。

import type { Context } from '@deepseek-ai/cordis'
import type { SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'

/** 官方候选菜单弹层 pin 选择器（dsh-client-ui-commands 核销——role=listbox 容器） */
export const COMPOSER_MENU_POPUP_SELECTOR = '[role="listbox"]'

/** DOM 查询窄面（bundle/test 双 tsconfig 零 DOM lib——globalThis.document 结构消费切片） */
export interface ForgeComposerMenuDocument {
  querySelectorAll(selectors: string): { readonly length: number } | undefined
  getSelection?(): ForgeComposerSelection | null | undefined
}

/** selection 消费切片（光标偏移纯函数面——anchorNode 类型化窄面） */
export interface ForgeComposerSelection {
  readonly anchorNode: ForgeComposerDomNode | null
  readonly anchorOffset: number
}

/**
 * 官方服务面菜单开合判定（守卫第一优先）：每次消费点现查 `inputTriggers` 服务，
 * 经会话绑定上下文寻址 `sessionOf(actx)`，以 `menu.getSnapshot().open`（typed
 * 触发菜单真开合态）OR `launcher.getSnapshot() !== null`（程序化 toggleSource
 * 菜单）判开；服务在场的关态继续回落 DOM 兜底，不因 launcher 为 null 短路挡死。
 * 服务缺席 / 会话绑定缺席 / sessionOf 抛错（无 retained scope）= DOM 降级面接管。
 */
export function composerMenuGuardOf(
  ctx: Context,
  doc?: ForgeComposerMenuDocument,
): (sessionId: string) => boolean {
  return (sessionId: string): boolean => {
    try {
      const binding = ctx.sessions.binding(
        sessionId as SessionBinding['sessionId'],
      )
      if (binding === undefined) return domMenuPopupOpen(doc)
      const session = ctx.get('inputTriggers', false)?.sessionOf(binding.ctx)
      if (
        session !== undefined &&
        (session.menu.getSnapshot().open ||
          session.launcher.getSnapshot() !== null)
      )
        return true
    } catch {
      // sessionOf 无 retained scope 抛错 / sessions 服务缺席——回落 DOM 判定
    }
    return domMenuPopupOpen(doc)
  }
}

/**
 * DOM 弹层在场判定（守卫降级面）：pin 选择器（role=listbox）+ option 行结构要求——
 * 官方候选菜单弹层形态（漂移守卫：选择器不命中/option 结构不在 = 关；查询异常/文档
 * 缺席 = false 不拦键）。
 */
export function domMenuPopupOpen(
  doc: ForgeComposerMenuDocument | undefined,
): boolean {
  if (doc === undefined || typeof doc.querySelectorAll !== 'function')
    return false
  try {
    const options = doc.querySelectorAll(
      `${COMPOSER_MENU_POPUP_SELECTOR} [role="option"]`,
    )
    return options !== undefined && options.length > 0
  } catch {
    return false
  }
}

/** DOM 节点窄面（光标偏移纯函数消费切片——Node 测试环境零 DOM lib） */
export interface ForgeComposerDomNode {
  readonly nodeType?: number
  readonly textContent?: string
  readonly parentNode?: ForgeComposerDomNode | null
  readonly parentElement?: ForgeComposerDomNode | null
  readonly childNodes?: readonly ForgeComposerDomNode[]
  closest?(selectors: string): ForgeComposerDomNode | null
}

/** composer 编辑面目标判定（纯函数）：事件 target 在带 Lexical 编辑器标记的
 * contenteditable 内（官方 ComposerContentEditable 渲染面——contenteditable="true" +
 * `__lexicalEditor` 挂载标记；结构漂移 = false 不接键） */
export function isComposerEditableTarget(
  target: ForgeComposerDomNode | null | undefined,
): boolean {
  if (target === null || target?.closest === undefined) return false
  try {
    const editable = target.closest('[contenteditable="true"]')
    return (
      editable !== null &&
      editable !== undefined &&
      '__lexicalEditor' in editable
    )
  } catch {
    return false
  }
}

/** DOM 键盘事件窄面（真实按键源消费切片——preventDefault + stopImmediatePropagation =
 * 吞键：官方 Lexical keymap 的 target 级监听不再收到） */
export interface ForgeComposerDomKeyEvent {
  readonly key: string
  readonly target: ForgeComposerDomNode | null
  preventDefault(): void
  stopImmediatePropagation(): void
}

/** DOM 事件订阅窄面（capture 形态——document 捕获段先于 Lexical target 监听） */
export interface ForgeComposerEventTarget {
  addEventListener(
    type: string,
    listener: (event: ForgeComposerDomKeyEvent) => void,
    capture: boolean,
  ): void
  removeEventListener(
    type: string,
    listener: (event: ForgeComposerDomKeyEvent) => void,
    capture: boolean,
  ): void
}

/**
 * composer DOM 方向键源（真实按键接线——官方 keymap 保留面之外的窄缝接入，零
 * composer 改制）：document 捕获段 keydown，ArrowUp/ArrowDown 且 target 在 composer
 * 编辑面内时——mention 菜单开（menuOpen() = true）即不转发（键归官方菜单导航）；
 * 菜单关才向 handler 转发手势（preventDefault = DOM preventDefault + 捕获段
 * stopImmediatePropagation，官方 keymap 不再收到）。返回退订器；文档/订阅面缺席 =
 * undefined（调用方 fail-soft 跳过）。
 */
export function createComposerDomKeySource(
  doc: ForgeComposerEventTarget | undefined,
  menuOpen: () => boolean,
  handler: (gesture: { key: string; preventDefault(): void }) => void,
): (() => void) | undefined {
  if (doc === undefined || typeof doc.addEventListener !== 'function')
    return undefined
  const listener = (event: ForgeComposerDomKeyEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    if (!isComposerEditableTarget(event.target)) return
    if (menuOpen()) return
    handler({
      key: event.key,
      preventDefault: () => {
        try {
          event.preventDefault()
          event.stopImmediatePropagation()
        } catch {
          // 事件面漂移——吞键失败不外溢（键落官方 keymap，行为与未接线一致）
        }
      },
    })
  }
  doc.addEventListener('keydown', listener, true)
  return () => {
    try {
      doc.removeEventListener('keydown', listener, true)
    } catch {
      // 撤订失败不外溢（fiber 卸载对称口径）
    }
  }
}

/**
 * 光标文档偏移（纯函数）：anchor 相对编辑面 root 的前缀文本长度 + 段内偏移（collapsed
 * selection 消费）。换行计入偏移：root 级段落（块元素）间隙每处计 1（与 Lexical
 * $composerLayout 的块间 \n gap 同语义），段内零宽元素（<br> 行内换行）每处计 1——
 * 空段/空行对文本长度贡献为 0，不计数会把「空行后的行首」误读为文档起点（caret=0）
 * 触发历史翻阅、吞掉原生逐行光标移动。anchor 不在 root 内 = undefined（调用方退非零
 * = 不触发行首门——宁可历史失灵不可误触翻阅）。
 */
export function caretOffsetInEditor(
  root: ForgeComposerDomNode,
  anchor: ForgeComposerDomNode | null | undefined,
  offset: number,
): number | undefined {
  if (anchor === null || anchor === undefined) return undefined
  let acc = 0
  // 零宽元素（<br> 行内换行；段内不出现空块元素）= 行内换行一处
  const isInlineBreak = (node: ForgeComposerDomNode | undefined): boolean =>
    node !== undefined &&
    node.nodeType !== 3 &&
    (node.childNodes ?? []).length === 0
  const walk = (
    node: ForgeComposerDomNode,
    atRoot: boolean,
  ): number | undefined => {
    if (node === anchor) return acc + offset
    if (node.nodeType === 3) {
      acc += node.textContent?.length ?? 0
      return undefined
    }
    const kids = node.childNodes ?? []
    for (let i = 0; i < kids.length; i += 1) {
      const kid = kids[i]
      if (kid === undefined) continue
      const prev = kids[i - 1]
      if (i > 0 && prev !== undefined) {
        if (atRoot && prev.nodeType !== 3 && kid.nodeType !== 3) {
          acc += 1 // 块间隙：root 级段落间 \n（$composerLayout gap 同语义）
        } else if (isInlineBreak(prev)) {
          acc += 1 // 行内 <br> 换行（越过 <br> 时计一次，不重复计两侧边界）
        }
      }
      const hit = walk(kid, false)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  return walk(root, true)
}

/** 光标读面：当前 selection 在 composer 编辑面内 = 文档偏移（缺席/漂移/异常
 * = 1 非零——不满足行首门，原生光标移动不受扰） */
export function composerCaretOf(
  doc: ForgeComposerMenuDocument | undefined,
): number {
  try {
    const selection = doc?.getSelection?.()
    if (selection === null || selection === undefined) return 1
    const anchor = selection.anchorNode
    if (anchor === null || anchor === undefined) return 1
    const root = anchor.parentElement?.closest?.('[contenteditable="true"]')
    if (root === null || root === undefined || !('__lexicalEditor' in root))
      return 1
    return caretOffsetInEditor(root, anchor, selection.anchorOffset) ?? 1
  } catch {
    return 1
  }
}
