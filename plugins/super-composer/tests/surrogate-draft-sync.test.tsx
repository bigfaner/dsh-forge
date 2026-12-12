// @vitest-environment happy-dom
// fix-19 双 composer 草稿同步收敛测试（bug 65b8e9d0）：
//   - 复制件编辑回写必须保 chip 真值（官方 setDraft 契约 = 纯文本整稿替换、摧毁
//     chip 节点——回写不得走该径，chip 在稿时走 bail 'slash/input-insert-text'
//     span 正门）；自身回声零写。
//   - data-face tailSpanOf 必须输出 detect 平面 span（clipboard 平面旧径 = 官方
//     span-map 契约错位，chip 在稿时 span-CAS 必败 → 替身径插入静默被吞）。
// fix-18（bug d7fe1ab6）：setDraft 兜底摧毁官方 chip → 发送链零 occurrence 跳过
//   serializeReference，`〔引用：…〕` 明文原样落会话消息——兜底后按备忘逆序重物化。
// fake 官方 world 按官方源码核销语义铸造（ui-conversation 0.2.0-rc.2 facade.ts /
// runtime.ts）：setDraft 纯文本整稿替换（occurrences 清零）、insertReference span
// 覆盖域替换 chip（$replaceDetectSpanWithNodes）、insert-text bail 按 detect span 插文本。
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
} from 'lexical'
import { tailSpanOf } from '@dsh-forge/lib-ui/composer-span'
import type { Occurrence } from '../ui/official-input/contract/draft-editor.js'
import {
  createSuperComposerDataFace,
  type DataFaceServices,
} from '../ui/data-face.js'
import {
  SurrogateComposerModel,
  insertDeltaOf,
  detectOffsetAtClipboardOffset,
  type DraftSyncFace,
} from '../ui/official-input/surrogate-composer.js'
import {
  bailOf,
  bindingOf,
  occurrenceOf,
  sessionSummaryOf,
  sessionsOf,
  stubCtx,
} from './support/index.js'

// ─────────────────────────── fake 官方草稿机（官方语义） ───────────────────────────

const QUOTE_TOKEN_RE = /〔引用：([^〕\n]*)〕/g

interface FakeOfficial {
  draft: string
  draftRev: number
  occurrences: Occurrence[]
  /** setDraft spy（断言回写径） */
  setDraftCalls: string[]
  /** occurrences 投影是否带 chip 真值（legacy 无 ref 面测试旗标） */
  withChipTruth: boolean
}

function occurrencesOf(draft: string, withChipTruth: boolean): Occurrence[] {
  const out: Occurrence[] = []
  for (const match of draft.matchAll(QUOTE_TOKEN_RE)) {
    const clipboardText = match[0]
    const label = match[1] ?? ''
    out.push(
      occurrenceOf({
        offset: match.index,
        length: clipboardText.length,
        clipboardText,
        ...(withChipTruth
          ? // 官方 $projectComposer 投影带 chip 真值（source/ref/label）
            { source: 'quote', ref: `quote:${label}`, label }
          : { source: '', ref: '', label: '' }),
      }),
    )
  }
  return out
}

function makeOfficial(withChipTruth = true): FakeOfficial {
  return {
    draft: '',
    draftRev: 0,
    occurrences: [],
    setDraftCalls: [],
    withChipTruth,
  }
}

/** 官方 setDraft 契约（facade.ts:215 → runtime.setDraft）：等值早退；否则纯文本
 * 整稿替换——chip 节点摧毁（occurrences 清零、token 落明文）。 */
function officialSetDraft(official: FakeOfficial, text: string): void {
  official.setDraftCalls.push(text)
  if (text === official.draft) return
  official.draft = text
  official.occurrences = []
  official.draftRev += 1
}

/** 官方 insertReference bail（span 覆盖域换 chip + 尾插规则——测试用尾插形态）。 */
function officialInsertReference(
  official: FakeOfficial,
  clipboardText: string,
): void {
  official.draft = `${official.draft}${clipboardText} `
  official.occurrences = occurrencesOf(official.draft, official.withChipTruth)
  official.draftRev += 1
}

/** detect 坐标 → clipboard 坐标（官方 span-map 平面契约：chip 在 detect 投影坍缩 1 字符）。 */
function detectToClipboard(
  official: FakeOfficial,
  detectTarget: number,
): number {
  const tokens = [...official.occurrences].sort((a, b) => a.offset - b.offset)
  let clipboard = 0
  let detect = 0
  for (const occ of tokens) {
    const plainLen = occ.offset - clipboard
    if (detectTarget <= detect + plainLen)
      return clipboard + (detectTarget - detect)
    clipboard = occ.offset + occ.length
    detect += plainLen + 1
  }
  return clipboard + Math.max(0, detectTarget - detect)
}

/** 官方 insert-text bail（detect span → clipboard 平面换算后插文本）。 */
function officialInsertText(
  official: FakeOfficial,
  text: string,
  start: number,
): void {
  const clipboardAt = detectToClipboard(official, start)
  official.draft =
    official.draft.slice(0, clipboardAt) +
    text +
    official.draft.slice(clipboardAt)
  official.occurrences = occurrencesOf(official.draft, official.withChipTruth)
  official.draftRev += 1
}

interface BailPayload {
  text?: string
  reference?: {
    source: string
    ref: string
    label: string
    clipboardText: string
  }
  span?: { start: number; end: number; draftRev: number }
}

/** 替身数据面桩（模型消费切片——直连 fake 官方机）。 */
function faceStubOf(
  official: FakeOfficial,
  bailSpy?: Mock<(name: string, payload: BailPayload) => void>,
): DraftSyncFace & {
  setDraft: Mock<(text: string) => void>
  insertText: Mock<
    (
      text: string,
      span: { start: number; end: number; draftRev: number },
    ) => boolean
  >
  insertReference: Mock<
    (
      reference: {
        source: string
        ref: string
        label: string
        clipboardText: string
      },
      span: { start: number; end: number; draftRev: number },
    ) => boolean
  >
  notify(): void
} {
  let listener: (() => void) | null = null
  const state = (): ReturnType<typeof officialStateOf> => officialStateOf()
  const officialStateOf = () => ({
    draft: official.draft,
    draftRev: official.draftRev,
    phase: 'plain' as const,
    attachmentIds: [],
    occurrences: official.occurrences,
    queue: [],
  })
  const face = {
    state,
    notify: () => listener?.(),
    inputState: officialStateOf,
    setDraft: vi.fn((text: string) => officialSetDraft(official, text)),
    insertText: vi.fn(
      (
        text: string,
        span: { start: number; end: number; draftRev: number },
      ) => {
        bailSpy?.('slash/input-insert-text', { text, span })
        officialInsertText(official, text, span.start)
        return true
      },
    ),
    // 官方 insertReference 契约（draftEditor.insertReference）：span 覆盖域被 chip
    // 节点替换（$replaceDetectSpanWithNodes）——重物化径的 fake 同语义。
    insertReference: vi.fn(
      (
        reference: {
          source: string
          ref: string
          label: string
          clipboardText: string
        },
        span: { start: number; end: number; draftRev: number },
      ) => {
        bailSpy?.('slash/input-insert-reference', { reference, span })
        official.draft =
          official.draft.slice(0, span.start) +
          reference.clipboardText +
          official.draft.slice(span.end)
        official.occurrences = occurrencesOf(
          official.draft,
          official.withChipTruth,
        )
        official.draftRev += 1
        return true
      },
    ),
    trackMention: vi.fn(),
    mention: () => undefined,
    submit: vi.fn(),
    subscribe(l: () => void) {
      listener = l
      return () => {
        listener = null
      }
    },
  }
  return face
}

// ─────────────────────────── 失败测试（修复前红） ───────────────────────────

describe('fix-19: 复制件编辑回写不摧毁官方 chip 真值（bug 65b8e9d0）', () => {
  it('引用 chip 在稿时复制件端打字 → 官方草稿保 chip（occurrences 不清零、bail insert-text 正门）', () => {
    const official = makeOfficial()
    const bailSpy = vi.fn<(name: string, payload: BailPayload) => void>()
    const face = faceStubOf(official, bailSpy)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    // 添加到会话：引用落官方草稿（bail 正门径）
    officialInsertReference(official, '〔引用：文档摘要〕')
    face.notify()
    // 复制件已回灌 chip 投影
    expect(model.runtime.projection.clipboardText).toBe('〔引用：文档摘要〕 ')
    // 复制件端打字（尾部插入）
    model.runtime.paste('hi')
    // 修复后：chip 仍在官方 editor（occurrences 保真）；修复前 setDraft 全文替换 → 0
    expect(official.occurrences).toHaveLength(1)
    expect(official.draft).toBe('〔引用：文档摘要〕 hi')
    expect(bailSpy).toHaveBeenCalledWith(
      'slash/input-insert-text',
      expect.objectContaining({ text: 'hi' }),
    )
  })

  it('官方回声（复制件回灌后零差异）→ 零回写（不触碰官方 setDraft）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    official.draft = '预置草稿'
    official.draftRev = 1
    face.notify()
    expect(model.runtime.projection.clipboardText).toBe('预置草稿')
    expect(face.setDraft).not.toHaveBeenCalled()
  })

  it('chip 在稿时破坏性编辑（删除）→ 回落 setDraft（症状级兜底，不炸）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialInsertReference(official, '〔引用：文档摘要〕')
    face.notify()
    model.runtime.clearCommittedDraft(() => null) // 全清 = 破坏性编辑
    expect(official.draft).toBe('')
    expect(face.setDraft).toHaveBeenCalledWith('')
  })

  it('无 chip 草稿打字 → setDraft 径不变（无损面零改动）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    const faceSetDraft = face.setDraft
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    model.runtime.paste('hello')
    expect(faceSetDraft).toHaveBeenCalledWith('hello')
    expect(official.draft).toBe('hello')
  })
})

// ─────────────────────────── fix-18：setDraft 兜底后 chip 重物化（bug d7fe1ab6） ───────────────────────────
//
// 根因链：writeBack 兜底 face.setDraft（官方契约 = 纯文本整稿替换）摧毁官方 chip 节点
// （occurrences 清零）→ 官方发送链 sinkSerialized 对零 occurrence 草稿跳过
// serializeReference → clipboard 投影 `〔引用：…〕` 明文原样落会话消息。
// 修复：兜底 setDraft 后按 label→reference 备忘逆序把幸存 token 重物化为官方 chip
//（insertReference span 覆盖域替换语义，官方 draftEditor.insertReference 核销）。

describe('fix-18: setDraft 兜底不摧毁 quote chip 真值（bug d7fe1ab6）', () => {
  it('chip 在稿破坏性差量（回落 setDraft）→ 官方 chip 重物化（occurrences 保真，token 不落明文）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialInsertReference(official, '〔引用：文档摘要〕')
    officialSetDraft(official, '〔引用：文档摘要〕 x') // 尾部普通字符（非 chip 边缘空白）
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev += 1
    face.notify()
    // 复制件端破坏性差量：删去尾部 x（长度收缩 = 非纯插入 → 兜底径）
    model.runtime.setDraft('〔引用：文档摘要〕 ')
    // 修复后：token 被换回官方 chip（occurrences 1）；修复前 occurrences=0 → 发送明文
    expect(official.occurrences).toHaveLength(1)
    expect(official.draft).toBe('〔引用：文档摘要〕 ')
    expect(face.insertReference).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'quote',
        ref: 'quote:文档摘要',
        clipboardText: '〔引用：文档摘要〕',
      }),
      expect.objectContaining({ start: 0, end: 9 }),
    )
  })

  it('insert-text 正门漂移回落 setDraft → 同径重物化（纯插入丢 chip 面同堵）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    face.insertText.mockReturnValueOnce(false) // bail 正门漂移
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialInsertReference(official, '〔引用：文档摘要〕')
    face.notify()
    model.runtime.paste('hi')
    expect(official.occurrences).toHaveLength(1)
    expect(official.draft).toBe('〔引用：文档摘要〕 hi')
  })

  it('多 chip 稿破坏性差量 → 全部幸存 token 逆序重物化（offset 不漂移）', () => {
    const official = makeOfficial()
    const face = faceStubOf(official)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialSetDraft(official, '〔引用：甲〕 和 〔引用：乙〕')
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev = 1
    face.notify()
    model.runtime.setDraft('〔引用：甲〕 〔引用：乙〕') // 删「 和 」
    expect(official.draft).toBe('〔引用：甲〕 〔引用：乙〕')
    expect(official.occurrences).toHaveLength(2)
  })

  it('无 chip 真值备忘（legacy occurrences 无 ref）→ 保持 setDraft 兜底现行为（不重物化、不炸）', () => {
    const official = makeOfficial(false)
    const face = faceStubOf(official)
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialInsertReference(official, '〔引用：文档摘要〕')
    officialSetDraft(official, '〔引用：文档摘要〕 x')
    official.occurrences = occurrencesOf(official.draft, false)
    official.draftRev += 1
    face.notify()
    model.runtime.setDraft('〔引用：文档摘要〕 ') // 删尾部 x（非 chip 边缘空白）
    expect(face.insertReference).not.toHaveBeenCalled()
    expect(official.draft).toBe('〔引用：文档摘要〕 ')
  })
})

describe('fix-19: 回写增量纯函数', () => {
  it('insertDeltaOf：纯插入识别（公共前后缀收敛）', () => {
    expect(insertDeltaOf('〔引用：a〕 ', '〔引用：a〕 hi')).toEqual({
      at: 7,
      text: 'hi',
    })
    expect(insertDeltaOf('abc', 'axbc')).toEqual({ at: 1, text: 'x' })
    expect(insertDeltaOf('abc', 'ab')).toBeUndefined() // 删除 = 非纯插入
    expect(insertDeltaOf('abc', 'xyz')).toBeUndefined() // 替换 = 非纯插入
  })

  it('detectOffsetAtClipboardOffset：clipboard → detect 平面换算（chip 坍缩 1 字符）', () => {
    // 草稿 = 〔引用：文档摘要〕(8 字符 clipboard → 1 detect) + "hi"
    const occ = [
      occurrenceOf({
        offset: 0,
        length: 8,
        clipboardText: '〔引用：文档摘要〕',
      }),
    ]
    expect(detectOffsetAtClipboardOffset('〔引用：文档摘要〕hi', occ, 10)).toBe(
      3,
    )
    expect(detectOffsetAtClipboardOffset('〔引用：文档摘要〕hi', occ, 0)).toBe(
      0,
    )
    expect(detectOffsetAtClipboardOffset('plain', [], 3)).toBe(3)
  })
})

// ─────────────────────────── fix-28：真实 data-face 集成径（bug Backspace 删 chip 增殖） ───────────────────────────
//
// 上面的 faceStubOf 用 span 覆盖域语义 mock 了 insertReference，掩盖真实
// createSuperComposerDataFace.insertReference 的行为。此处按官方源码核销语义
//（ui-conversation facade.insertReference → draftEditor.insertReference(span,…)：
// span 覆盖域换 chip + draftRev CAS）铸造真实 bail 径官方机，集成验证删除收敛。

/** 真实 bail 径官方机（span 覆盖域 insertReference + draftRev CAS）。 */
function realFaceWorld() {
  const official = makeOfficial(true)
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const l of listeners) l()
  }
  const publish = (): void => {
    official.occurrences = occurrencesOf(official.draft, official.withChipTruth)
    official.draftRev += 1
    notify()
  }
  const bail = bailOf((record) => {
    if (record.name !== 'slash/input-insert-reference') return undefined
    if (!('reference' in record.request)) return undefined
    const { reference, span } = record.request
    if (span.draftRev !== official.draftRev) return undefined // 官方 span-CAS
    official.draft =
      official.draft.slice(0, span.start) +
      reference.clipboardText +
      official.draft.slice(span.end)
    publish()
    return true
  })
  const services: DataFaceServices = {
    sessions: sessionsOf({
      byId: { s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }) },
      binding: bindingOf({
        sessionId: 's1',
        actx: stubCtx(),
        eventSource: eventSourceWithNoEntries(),
      }),
    }),
    conversation: {
      input: {
        for: () => ({
          setDraft: (text: string) => {
            officialSetDraft(official, text)
            notify()
          },
          submit: () => undefined,
          focus: () => undefined,
          insertQuote: () => false,
          addAttachments: () => false,
          removeAttachment: () => false,
          pruneAttachments: () => undefined,
          notify: () => undefined,
          beginCommand: () => false,
          insertReference: () => false,
          state: {
            getSnapshot: () => ({
              draft: official.draft,
              draftRev: official.draftRev,
              phase: 'plain' as const,
              attachmentIds: [],
              occurrences: official.occurrences,
              queue: [],
            }),
            subscribe: (l: () => void) => {
              listeners.add(l)
              return () => {
                listeners.delete(l)
              }
            },
            set: () => undefined,
            update: () => undefined,
          },
        }),
      },
    },
    bail,
  }
  return { official, face: createSuperComposerDataFace(services), bail, notify }
}

function eventSourceWithNoEntries() {
  return {
    getSnapshot: () => ({
      entries: [],
      hasMore: false,
      revision: 0,
      change: { kind: 'replace', entries: [] } as const,
    }),
    subscribe: () => () => undefined,
  }
}

describe('fix-28: Backspace 删 chip 收敛（真实 data-face insertReference span 尊重）', () => {
  it('删 1 个 chip：官方草稿 token 单调减，不产生复制；同步后替身一致', () => {
    const { official, face, notify } = realFaceWorld()
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialSetDraft(official, '〔引用：甲〕 〔引用：乙〕')
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev = 1
    notify()
    // 模拟替身 Backspace 删 chip 乙（整稿收缩差量 → writeBack 兜底径）
    model.runtime.setDraft('〔引用：甲〕 ')
    // 删除是合法单向变更：官方草稿不再含乙，且甲不复制（修复前：甲明文 + 尾插 chip 双份）
    expect(official.draft).toBe('〔引用：甲〕 ')
    expect(official.occurrences).toHaveLength(1)
    expect(model.runtime.projection.clipboardText).toBe('〔引用：甲〕 ')
    expect(model.runtime.projection.occurrences).toHaveLength(1)
  })

  it('连续删除至空：occurrences 单调减到 0，全程无 chip 增殖', () => {
    const { official, face, notify } = realFaceWorld()
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialSetDraft(official, '〔引用：甲〕 〔引用：乙〕')
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev = 1
    notify()
    model.runtime.setDraft('〔引用：甲〕 ')
    expect(official.occurrences).toHaveLength(1)
    model.runtime.setDraft('')
    expect(official.draft).toBe('')
    expect(official.occurrences).toHaveLength(0)
    expect(model.runtime.projection.occurrences).toHaveLength(0)
  })

  it('data-face.insertReference 显式 span 载荷直达 bail（不回落尾插）', () => {
    const { face, bail } = realFaceWorld()
    face.insertReference(
      {
        source: 'quote',
        ref: 'quote:甲',
        label: '甲',
        clipboardText: '〔引用：甲〕',
      },
      { start: 2, end: 8, draftRev: 0 },
    )
    expect(bail.calls).toHaveLength(1)
    const record = bail.calls[0]!
    if (!('reference' in record.request)) {
      throw new Error('expected insert-reference request')
    }
    expect(record.request.span).toEqual({ start: 2, end: 8, draftRev: 0 })
  })
})

// ─────────────────────────── fix-31：Backspace 真键击径在 chip 边界收敛（bug 0c6f7504） ───────────────────────────
//
// 上面的删除测试都用 runtime.setDraft 程序化整稿写模拟删除——绕开了真键击径。
// 真机证据（logs/super-composer/1.66/003-backspace-chip/，commit da48dfa1）：替身
// 输入面真机 Backspace 在 chip 边界被吞（6 击零删减），'x' 对照可删。此处按 Lexical
// plain-text KEY_BACKSPACE 语义（caret 置末 → RangeSelection.deleteCharacter(true)）
// 驱动复制件 editor 的真删除径，验证删除经 writeBack→官方写入→onOfficialSync 回灌
// 全链后收敛不回滚。

/** 删除方向驱动（happy-dom 无 domSelection.modify——Lexical 0.49 向后删除的 DOM
 * 测量前提缺席）：按 deleteCharacter 扩展后的等价 RangeSelection 驱动共享删除原语
 * removeText——文本单元 = 尾字符；chip = 尾节点整体。 */
function backspaceUnitAtEnd(editor: {
  update: (fn: () => void, opts?: { discrete?: true }) => void
}): 'text' | 'chip' | 'noop' {
  let kind: 'text' | 'chip' | 'noop' = 'noop'
  editor.update(
    () => {
      const root = $getRoot()
      const para = root.getLastChild()
      if (para === null || !$isElementNode(para)) return
      const kids = para.getChildren()
      const last = kids[kids.length - 1]
      if (last === undefined) return
      const selection = $getSelection()
      if (!$isRangeSelection(selection)) return
      const paraKey = para.getKey()
      if ($isTextNode(last)) {
        const size = last.getTextContentSize()
        if (size === 0) return
        selection.anchor.set(last.getKey(), size - 1, 'text')
        selection.focus.set(last.getKey(), size, 'text')
        kind = 'text'
      } else {
        const index = kids.length - 1
        selection.anchor.set(paraKey, index, 'element')
        selection.focus.set(paraKey, index + 1, 'element')
        kind = 'chip'
      }
      selection.removeText()
    },
    { discrete: true },
  )
  return kind
}

describe('fix-31: Backspace 真键击径（deleteCharacter）在 chip 边界收敛（bug 0c6f7504）', () => {
  it('Backspace 删 chip 尾空格 → 复制件保持删除、官方保归一形态、chip 计数双面一致（fix-31 已知边界）', () => {
    const { official, face, notify } = realFaceWorld()
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialSetDraft(official, '〔引用：甲〕 〔引用：乙〕 ')
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev = 1
    notify()
    expect(model.runtime.projection.clipboardText).toBe(
      '〔引用：甲〕 〔引用：乙〕 ',
    )
    expect(backspaceUnitAtEnd(model.runtime.editor)).toBe('text')
    // 收敛：尾空格删除在复制件保持（不回灌回滚）；官方机经重物化尾规则保持归一
    // 形态（官方 insertReference 契约不可表达「chip 结尾无尾随空格」）；双面 chip
    // 真值一致、无增殖。
    expect(model.runtime.projection.clipboardText).toBe(
      '〔引用：甲〕 〔引用：乙〕',
    )
    expect(official.draft).toBe('〔引用：甲〕 〔引用：乙〕 ')
    expect(official.occurrences).toHaveLength(2)
  })

  it('连续 Backspace 删到 chip 本体 → chip 删除、官方 occurrences 单调减、零增殖', () => {
    const { official, face, notify } = realFaceWorld()
    const model = new SurrogateComposerModel(face, () => {})
    model.start()
    officialSetDraft(official, '〔引用：甲〕 〔引用：乙〕 ')
    official.occurrences = occurrencesOf(official.draft, true)
    official.draftRev = 1
    notify()
    backspaceUnitAtEnd(model.runtime.editor) // 删尾空格
    expect(backspaceUnitAtEnd(model.runtime.editor)).toBe('chip') // 删 chip 乙
    expect(model.runtime.projection.clipboardText).toBe('〔引用：甲〕 ')
    expect(official.occurrences).toHaveLength(1)
    expect(official.draft).toBe('〔引用：甲〕 ')
  })
})

describe('fix-19: data-face tailSpanOf 对齐 detect 平面（043166fc 同源漂移）', () => {
  it('chip 在稿：tail span = draft 长度 − Σ(chip 长 − 1)（clipboard 平面旧径否决）', () => {
    const draft = '〔引用：文档摘要〕x'
    const span = tailSpanOf({
      draft,
      draftRev: 4,
      occurrences: [
        occurrenceOf({
          offset: 0,
          length: 9,
          clipboardText: '〔引用：文档摘要〕',
        }),
      ],
    })
    expect(span).toEqual({ start: 2, end: 2, draftRev: 4 })
  })

  it('无 chip：tail span = draft 长度（现行为保持）', () => {
    expect(tailSpanOf({ draft: 'abc', draftRev: 1, occurrences: [] })).toEqual({
      start: 3,
      end: 3,
      draftRev: 1,
    })
  })
})
