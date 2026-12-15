// @vitest-environment happy-dom
// 选区浮出菜单全链路单测（真实 DOM——happy-dom）：物化（mouseup）→ 触发（scope 过滤）
// → 菜单（primitives Menu portal）→ 落 chip（insertReferenceAtTail 同径）→ 聚焦。
import { beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {
  AgentContext,
  ISessions,
  SessionBinding,
  SessionEventSource,
  SessionEventWindow,
  SessionFace,
  SessionSnapshot,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IConversation,
  InputState,
  InsertReferenceRequest,
  SessionInput,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  extractSelection,
  insertReferenceAtTail,
  mountSelectionMenu,
  referenceApplied,
  resolveSelectionSource,
  selectionAnchorRect,
  tailSpanOf,
  type QuoteInsertServices,
  type SelectionExtraction,
} from '../src/client/selection-menu.js'
import { SLASH_INPUT_INSERT_REFERENCE_EVENT } from '@dsh-forge/lib-ui/plugin-events'
import {
  createQuoteReferenceSource,
  QUOTE_REF_PREFIX,
  type QuoteReferenceSource,
} from '../src/client/quote-source.js'
import { DEFAULT_SELECTION_ROOTS } from '../src/client/scope.js'
import { mountQuoteSelectionMenu } from '../src/client/index.js'
import {
  installQuoteReferenceStyles,
  QUOTE_REFERENCE_CSS,
} from '../src/client/styles.js'

const PARA_TEXT = '文本引用锚定的核心是把一段选区映射为稳定描述符。'

const unused = (): never => {
  throw new Error('test fixture: 官方面成员未被 quote-reference 消费')
}

type SessionIdOf = SessionBinding['sessionId']
type OccurrenceOf = InputState['occurrences'][number]

const SESSION_ID = 's-1' as SessionIdOf

function codecOf(
  src: QuoteReferenceSource,
): NonNullable<QuoteReferenceSource['codec']> {
  const codec = src.codec
  if (codec === undefined) throw new Error('codec absent')
  return codec
}

/** 组装可划选 DOM：scope 域内段落 + 编辑域 + 域外文本。 */
function seedDom(): void {
  document.body.innerHTML = `
    <div data-chat-flow>
      <p id="para">${PARA_TEXT}</p>
      <div id="box" contenteditable="true">编辑域文本</div>
    </div>
    <div id="outside">域外文本</div>
  `
}

/** 划选段落全部文本（真实 Selection + Range）。 */
function selectPara(): void {
  const para = document.getElementById('para')
  if (para === null) throw new Error('missing #para')
  const range = document.createRange()
  range.selectNodeContents(para)
  const selection = document.getSelection()
  if (selection === null) throw new Error('missing selection')
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 官方 SessionFace 最小替身（quote-reference 只消费 binding.ctx / input.for 路径）。 */
function sessionFaceOf(id: SessionIdOf): SessionFace {
  const snapshot: SessionSnapshot = {
    sessionId: id,
    pendingSubmissions: [],
    running: false,
    subagent: null,
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,
    historyWasPartial: false,
    loadingOlder: false,
    historyLoadStatus: 'idle',
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
  }
  return {
    sessionId: id,
    projections: { faceOf: unused },
    beginSubmission: unused,
    prompt: unused,
    readAttachment: unused,
    updateQueue: unused,
    cancel: unused,
    rename: unused,
    loadOlder: unused,
    consumeOlder: () => false,
    loadThrough: unused,
    command: unused,
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
  }
}

function eventSourceOf(): SessionEventSource {
  const window: SessionEventWindow = {
    entries: [],
    hasMore: false,
    revision: 1,
    change: { kind: 'replace', entries: [] },
  }
  return { getSnapshot: () => window, subscribe: () => () => undefined }
}

function sessionBindingOf(scopeCtx: AgentContext): SessionBinding {
  return {
    sessionId: SESSION_ID,
    session: sessionFaceOf(SESSION_ID),
    eventSource: eventSourceOf(),
    ctx: scopeCtx,
  }
}

/** 官方 InputState 快照替身（quote-reference 消费 draft/draftRev/occurrences 切片）。 */
function inputStateOf(
  draft: string,
  draftRev: number,
  occurrences: readonly OccurrenceOf[],
): InputState {
  return {
    draft,
    attachmentIds: [],
    draftRev,
    phase: 'plain',
    occurrences: [...occurrences],
    queue: [],
  }
}

function occurrenceOf(
  occurrenceId: number,
  offset: number,
  length: number,
  clipboardText: string,
): OccurrenceOf {
  return {
    occurrenceId,
    source: 'quote',
    ref: 'quote:u',
    offset,
    length,
    label: clipboardText,
    clipboardText,
  }
}

/** composer 输入 face 替身（官方 SessionInput 面：state 快照 + focus 间谍）。 */
interface FaceSpy {
  focusCalls: number
  snapshot: InputState
  face: SessionInput
}

function makeFaceSpy(): FaceSpy {
  const spy: FaceSpy = {
    focusCalls: 0,
    snapshot: inputStateOf('', 3, []),
    face: undefined!,
  }
  spy.face = {
    focus() {
      spy.focusCalls += 1
    },
    beginCommand: () => false,
    insertReference: () => false,
    insertQuote: () => false,
    setDraft: () => undefined,
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => undefined,
    submit: () => undefined,
    notify: () => undefined,
    state: {
      getSnapshot: () => spy.snapshot,
      subscribe: () => () => undefined,
      update: unused,
      set: unused,
    },
  }
  return spy
}

/** 引用插入服务替身（真实 cordis scoped 事件径；bailImpl 可覆盖返回值漂移形态）。 */
function makeServices(
  face: FaceSpy,
  bailImpl?: (request: InsertReferenceRequest) => true | undefined,
): {
  services: QuoteInsertServices
  bails: InsertReferenceRequest[]
  disposeBail: () => void
} {
  const ctx = new Context()
  const scopeCtx = ctx.extend() as AgentContext
  const bails: InsertReferenceRequest[] = []
  const off = scopeCtx.on(SLASH_INPUT_INSERT_REFERENCE_EVENT, (request) => {
    bails.push(request)
    if (bailImpl !== undefined) return bailImpl(request)
    const clipboardText = request.reference.clipboardText
    face.snapshot = inputStateOf(
      face.snapshot.draft + clipboardText,
      face.snapshot.draftRev + 1,
      [
        ...face.snapshot.occurrences,
        occurrenceOf(
          face.snapshot.occurrences.length + 1,
          face.snapshot.draft.length,
          clipboardText.length,
          clipboardText,
        ),
      ],
    )
    return true
  })
  const services: QuoteInsertServices = {
    sessions: {
      binding: (sessionId) =>
        sessionId === SESSION_ID ? sessionBindingOf(scopeCtx) : undefined,
    },
    conversation: { input: { for: () => face.face } },
  }
  return { services, bails, disposeBail: off }
}

function makeSource(): QuoteReferenceSource {
  return createQuoteReferenceSource()
}

interface MountSpy {
  dispose(): void
}

function mount(
  deps: Partial<Parameters<typeof mountSelectionMenu>[0]> = {},
): MountSpy {
  return mountSelectionMenu({
    doc: document,
    roots: DEFAULT_SELECTION_ROOTS,
    resolveSessionId: () => SESSION_ID,
    source: makeSource(),
    services: makeServices(makeFaceSpy()).services,
    ...deps,
  })
}

function menuItems(): HTMLElement[] {
  return Array.from(document.body.querySelectorAll('[role="menuitem"]'))
}

beforeEach(() => {
  seedDom()
})

describe('extractSelection（DOM → SelectionProbe 提取）', () => {
  it('scope 域内非折叠选区：collapsed=false / editable=false / scopeRoot 命中声明选择器', () => {
    selectPara()
    const probe: SelectionExtraction = extractSelection(
      document,
      DEFAULT_SELECTION_ROOTS,
    )
    expect(probe.collapsed).toBe(false)
    expect(probe.editableTarget).toBe(false)
    expect(probe.overlayRole).toBeNull()
    expect(probe.scopeRoot).toBe('[data-chat-flow]')
    expect(probe.text).toBe(PARA_TEXT)
  })

  it('编辑域选区：editableTarget=true（contenteditable 内——input/textarea 内选区不进 document Selection，排除集同判）', () => {
    const box = document.getElementById('box')
    if (box === null) throw new Error('missing #box')
    const range = document.createRange()
    range.selectNodeContents(box)
    const selection = document.getSelection()
    if (selection === null) throw new Error('missing selection')
    selection.removeAllRanges()
    selection.addRange(range)
    expect(
      extractSelection(document, DEFAULT_SELECTION_ROOTS).editableTarget,
    ).toBe(true)
  })

  it('折叠选区：collapsed=true（文本空）', () => {
    const selection = document.getSelection()
    if (selection === null) throw new Error('missing selection')
    selection.removeAllRanges()
    expect(extractSelection(document, DEFAULT_SELECTION_ROOTS).collapsed).toBe(
      true,
    )
  })

  it('scope 域外选区：scopeRoot=null（声明外划选域不触发）', () => {
    const outside = document.getElementById('outside')
    if (outside === null) throw new Error('missing #outside')
    const range = document.createRange()
    range.selectNodeContents(outside)
    const selection = document.getSelection()
    if (selection === null) throw new Error('missing selection')
    selection.removeAllRanges()
    selection.addRange(range)
    expect(
      extractSelection(document, DEFAULT_SELECTION_ROOTS).scopeRoot,
    ).toBeNull()
  })
})

/** 矩形桩（DOMRect 只读面同型——clientRects 产物即可，不依赖真实布局）。 */
function rectOf(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
  } as DOMRect
}

describe('selectionAnchorRect（菜单锚点纯函数——rects → 末行下一行锚矩形）', () => {
  it('单行选区：锚矩形 top/bottom = 末矩形 bottom（下一行），左对齐末矩形左缘，行高沿用末矩形', () => {
    const anchor = selectionAnchorRect([rectOf(100, 200, 300, 24)])
    expect(anchor).not.toBeNull()
    expect(anchor!.top).toBe(224)
    expect(anchor!.bottom).toBe(248) // bottom + 一行距（末行高）
    expect(anchor!.left).toBe(100)
    expect(anchor!.height).toBe(24)
  })

  it('多行选区：锚定末行（末矩形）而非首行——top 取末矩形 bottom 而非包围盒顶', () => {
    const anchor = selectionAnchorRect([
      rectOf(100, 200, 300, 24),
      rectOf(100, 224, 300, 24),
      rectOf(100, 248, 200, 24),
    ])
    expect(anchor!.top).toBe(272) // 末行底部
    expect(anchor!.bottom).toBe(296) // + 一行距
    expect(anchor!.left).toBe(100)
  })

  it('跨元素选区：取末尾矩形（末元素行），不是整体包围盒左上角', () => {
    const anchor = selectionAnchorRect([
      rectOf(50, 10, 400, 24),
      rectOf(50, 400, 260, 30),
    ])
    expect(anchor!.top).toBe(430)
    expect(anchor!.left).toBe(50)
    expect(anchor!.height).toBe(30)
  })

  it('末矩形退化（零宽零高空壳）= 回落前一非空矩形；全部退化 = null（调用方兜底）', () => {
    const anchor = selectionAnchorRect([
      rectOf(100, 200, 300, 24),
      rectOf(100, 224, 0, 0),
    ])
    expect(anchor!.top).toBe(224)
    expect(anchor!.bottom).toBe(248)
    expect(anchor!.left).toBe(100)
    expect(
      selectionAnchorRect([rectOf(0, 0, 0, 0), rectOf(0, 0, 0, 0)]),
    ).toBeNull()
    expect(selectionAnchorRect([])).toBeNull()
  })
})

describe('resolveSelectionSource（source 语义：doc=相对路径 / sessionMsg=行序）', () => {
  it('文档预览选区：sourceType=doc + sourcePath=data-textpreview-path 投影文本', () => {
    document.body.innerHTML = `
      <div data-dockkit-pane>
        <div data-document-preview="tab-1">
          <div data-textpreview-path="true">docs/dockkit.md</div>
          <p id="dpara">预览正文</p>
        </div>
      </div>`
    const para = document.getElementById('dpara')
    if (para === null) throw new Error('missing #dpara')
    expect(resolveSelectionSource(document, para.firstChild)).toEqual({
      sourceType: 'doc',
      sourcePath: 'docs/dockkit.md',
    })
  })

  it('会话消息选区：sourceType=sessionMsg + sourceSeq=anchor 行在 chat flow 内的序数（1 起）', () => {
    document.body.innerHTML = `
      <div data-chat-flow>
        <div data-chat-anchor-key="a" data-chat-flow-kind="user"><p id="m1">第一条</p></div>
        <div data-chat-anchor-key="b" data-chat-flow-kind="assistant"><p id="m2">第二条</p></div>
      </div>`
    const m2 = document.getElementById('m2')
    if (m2 === null) throw new Error('missing #m2')
    expect(resolveSelectionSource(document, m2.firstChild)).toEqual({
      sourceType: 'sessionMsg',
      sourceSeq: 2,
    })
  })

  it('两者皆非（域外/无 path 投影/无 anchor 行）：undefined——serialize 不出 source 属性', () => {
    document.body.innerHTML = '<div id="bare">裸文本</div>'
    const bare = document.getElementById('bare')
    if (bare === null) throw new Error('missing #bare')
    expect(resolveSelectionSource(document, bare.firstChild)).toBeUndefined()
    expect(resolveSelectionSource(document, null)).toBeUndefined()
  })
})

describe('selection-menu 全链路（mouseup → 菜单 → 落 chip → 聚焦）', () => {
  it('物化→触发→菜单 portal 到 body（单行「添加到对话」）；划选进行中不抢焦点', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    const handle = mount({ services })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    const items = menuItems()
    expect(items).toHaveLength(1)
    expect(items[0]!.textContent).toContain('添加到对话')
    expect(face.focusCalls).toBe(0)
    handle.dispose()
  })

  it('点击落 chip：insertReferenceAtTail 同径（tail span-CAS + bail slash/input-insert-reference）+ 快照入池 + 自动聚焦 + 收菜单', () => {
    const face = makeFaceSpy()
    const { services, bails } = makeServices(face)
    const source = makeSource()
    const handle = mount({ services, source })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    const item = menuItems()[0]
    if (item === undefined) throw new Error('menu did not materialize')
    item.click()
    // bail 同径载荷：官方事件名 + reference + tail span-CAS（draft 尾 + 当前 draftRev）
    expect(bails).toHaveLength(1)
    const payload = bails[0]!
    expect(payload.reference.ref.startsWith(QUOTE_REF_PREFIX)).toBe(true)
    expect(payload.span).toEqual({ start: 0, end: 0, draftRev: 3 })
    // 投影形状：clipboardText = `〔引用：…〕`——uuid 不入明面
    expect(payload.reference.clipboardText).toContain('〔引用：')
    expect(payload.reference.clipboardText).not.toContain(QUOTE_REF_PREFIX)
    // 快照入池（serialize 可取全文块）
    const ref = payload.reference.ref
    expect(codecOf(source).clipboardText(ref)).toBe(
      payload.reference.clipboardText,
    )
    expect(face.focusCalls).toBe(1)
    expect(menuItems()).toHaveLength(0)
    handle.dispose()
  })

  it('菜单自身 mouseup 不参与选区裁定——真实点击序列（mousedown 折叠选区 + menu 上 mouseup）不抢先收层，click 仍落 chip', () => {
    const face = makeFaceSpy()
    const { services, bails } = makeServices(face)
    const handle = mount({ services })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(1)
    // 真实点击序列：mousedown 落在 menu 上折叠选区 → menu 容器内 mouseup 冒泡到 document
    const selection = document.getSelection()
    if (selection === null) throw new Error('missing selection')
    selection.removeAllRanges() // 模拟 mousedown 折叠选区
    const item = menuItems()[0]!
    // 官方 Menu portal 到 body（容器外）——以官方 role="menu" 锚定位弹层自身
    const menuEl = item.closest('[role="menu"]')
    if (menuEl === null) throw new Error('missing menu element')
    menuEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    // 菜单须仍在场（未被收层）——随后 click 才能落到 onSelect
    expect(menuItems()).toHaveLength(1)
    item.click()
    expect(bails).toHaveLength(1)
    expect(face.focusCalls).toBe(1)
    expect(menuItems()).toHaveLength(0)
    handle.dispose()
  })

  it('全屏面：focusFullscreenInput 提供时聚焦替身（对应面聚焦，不落主 face 焦点间谍）', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    let fullscreenFocused = 0
    const handle = mount({
      services,
      focusFullscreenInput: () => {
        fullscreenFocused += 1
        return true
      },
    })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(fullscreenFocused).toBe(1)
    expect(face.focusCalls).toBe(0)
    handle.dispose()
  })

  it('全屏面：focusFullscreenInput 返回 false（替身不在场）= 回落主 composer face 聚焦', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    let attempted = 0
    const handle = mount({
      services,
      focusFullscreenInput: () => {
        attempted += 1
        return false
      },
    })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(attempted).toBe(1)
    expect(face.focusCalls).toBe(1)
    handle.dispose()
  })

  it('过滤：折叠选区 / 编辑域 / scope 域外 = 菜单不物化', () => {
    const handle = mount()
    const selection = document.getSelection()
    if (selection === null) throw new Error('missing selection')
    // 折叠选区
    selection.removeAllRanges()
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(0)
    // 编辑域选区（contenteditable）
    const box = document.getElementById('box')!
    const boxRange = document.createRange()
    boxRange.selectNodeContents(box)
    selection.removeAllRanges()
    selection.addRange(boxRange)
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(0)
    // scope 域外
    const outside = document.getElementById('outside')!
    const range = document.createRange()
    range.selectNodeContents(outside)
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(0)
    handle.dispose()
  })

  it('roots 空清单 = 静默不挂监听（零固定税：合法选区也不弹）', () => {
    const handle = mount({ roots: [] })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(0)
    handle.dispose()
  })

  it('无活跃会话（resolveSessionId → undefined）= fail-soft 收菜单零插入', () => {
    const face = makeFaceSpy()
    const { services, bails } = makeServices(face)
    const handle = mount({ services, resolveSessionId: () => undefined })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(bails).toHaveLength(0)
    expect(face.focusCalls).toBe(0)
    expect(menuItems()).toHaveLength(0)
    handle.dispose()
  })

  it('portal 容器零足迹——body 直挂容器脱流（position:fixed），不撑高文档（全窗竖直滚动条根因）', () => {
    const handle = mount()
    const portalRoot = document.body.querySelector<HTMLElement>(
      '[data-quote-selection-menu-root]',
    )
    expect(portalRoot, 'portal 容器未挂到 body').not.toBeNull()
    // 判据 = 容器 position:fixed（脱离文档流，零滚动贡献；菜单列表在 body 下不受影响）。
    expect(getComputedStyle(portalRoot!).position).toBe('fixed')
    handle.dispose()
  })

  it('dispose：监听摘除 + portal 卸载（mouseup 后不再物化）', () => {
    const handle = mount()
    handle.dispose()
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(menuItems()).toHaveLength(0)
  })
})

describe('菜单项紧凑化（styles + listClassName 挂钩）', () => {
  it('QUOTE_REFERENCE_CSS 收缩规则：命中 dshf-quote-selection-menu——min-width 归零 + max-content（官方 .list min-width 144 下界破除）', () => {
    expect(QUOTE_REFERENCE_CSS).toContain('.dshf-quote-selection-menu')
    expect(QUOTE_REFERENCE_CSS).toMatch(/min-width:\s*0/)
    expect(QUOTE_REFERENCE_CSS).toMatch(/width:\s*max-content/)
  })

  it('注入样式后弹层 list 元素携带紧凑类（portal 到 body 直接命中规则——锚定/可点区不破：行元素随卡收缩）', () => {
    installQuoteReferenceStyles(document)
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    const handle = mount({ services })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    const menu = document.querySelector(
      '[role="menu"].dshf-quote-selection-menu',
    )
    expect(menu, '弹层 list 未携带紧凑类——CSS 规则落不中').not.toBeNull()
    handle.dispose()
  })
})

describe('引用现身反馈缝（surfaceReplacement）', () => {
  it('插入成功 = surfaceReplacement 触发（现身信号——插入径语义零联动：bail 载荷不变）', () => {
    const face = makeFaceSpy()
    const { services, bails } = makeServices(face)
    let surfaced = 0
    const handle = mount({
      services,
      surfaceReplacement: () => {
        surfaced += 1
      },
    })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(bails).toHaveLength(1)
    expect(surfaced).toBe(1)
    handle.dispose()
  })

  it('插入失败（bail false 且复核无变化）= 现身信号不触发', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face, () => undefined)
    let surfaced = 0
    const handle = mount({
      services,
      surfaceReplacement: () => {
        surfaced += 1
      },
    })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(surfaced).toBe(0)
    handle.dispose()
  })

  it('现身缝异常 = best effort 不外溢（插入与聚焦照常）', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    const handle = mount({
      services,
      surfaceReplacement: () => {
        throw new Error('boom')
      },
    })
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(face.focusCalls).toBe(1)
    handle.dispose()
  })
})

/** 生产装配世界（真实 cordis Context）：sessions + conversation + superComposer + scoped bail。 */
function sessionsOf(services: QuoteInsertServices): ISessions {
  return {
    list: {
      getSnapshot: () => ({
        ids: [SESSION_ID],
        byId: {
          [SESSION_ID]: {
            id: SESSION_ID,
            displayTitle: SESSION_ID,
            running: false,
            retainedBy: { mainView: 1 },
            blank: false,
            updatedAt: 0,
          },
        },
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
    retain: unused,
    using: unused,
    retainInfo: unused,
    searchResultLimit: 20,
    create: unused,
    subagentAddress: () => undefined,
    refreshProjections: unused,
    refresh: unused,
    search: unused,
    fork: unused,
    scope: () => undefined,
    scopeOf: () => undefined,
    sessionOf: () => undefined,
    binding: services.sessions.binding,
  }
}

function conversationOf(face: FaceSpy): IConversation {
  const input: SessionInputResolver = {
    for: () => face.face,
    requestDraftInitialization: unused,
  }
  return {
    input,
    blocks: {
      set: () => undefined,
      storeFor: () => ({
        getSnapshot: () => undefined,
        subscribe: () => () => undefined,
        update: unused,
        set: unused,
      }),
      forget: () => undefined,
    },
    send: unused,
    updateQueue: unused,
    cancel: unused,
    loadOlder: unused,
  }
}

function menuWorld(focusImpl?: () => boolean): {
  ctx: ClientContext
  focusCalls: () => number
  faceFocusCalls: () => number
  bails: InsertReferenceRequest[]
  surfaceCalls: () => number
} {
  const face = makeFaceSpy()
  const { services, bails } = makeServices(face)
  let focused = 0
  let surfaced = 0
  const ctx = new Context()
  ctx.provide('sessions', sessionsOf(services))
  ctx.provide('conversation', conversationOf(face))
  ctx.provide('superComposer', {
    focusFullscreenInput: () => {
      focused += 1
      return focusImpl === undefined ? true : focusImpl()
    },
    surfaceOnReference: () => {
      surfaced += 1
    },
  })
  return {
    ctx,
    focusCalls: () => focused,
    faceFocusCalls: () => face.focusCalls,
    bails,
    surfaceCalls: () => surfaced,
  }
}

describe('mountQuoteSelectionMenu 生产装配（superComposer 跨插件可选服务现查）', () => {
  it('ctx superComposer.surfaceOnReference = 插入成功后现身信号触达', () => {
    const { ctx, surfaceCalls, bails } = menuWorld()
    const handle = mountQuoteSelectionMenu(ctx)
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(bails).toHaveLength(1)
    expect(surfaceCalls()).toBe(1)
    handle?.dispose()
  })

  it('ctx superComposer 服务缺席 = 现身信号静默跳过（聚焦回落主 face）', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    const ctx = new Context()
    ctx.provide('sessions', sessionsOf(services))
    ctx.provide('conversation', conversationOf(face))
    const handle = mountQuoteSelectionMenu(ctx)
    expect(handle).toBeInstanceOf(Object)
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(face.focusCalls).toBe(1)
    handle?.dispose()
  })

  it('ctx 读到 superComposer 服务 = 落 chip 聚焦替身输入（不落主 composer face）', () => {
    const { ctx, focusCalls, faceFocusCalls, bails } = menuWorld()
    const handle = mountQuoteSelectionMenu(ctx)
    expect(handle).toBeInstanceOf(Object)
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(bails).toHaveLength(1)
    expect(focusCalls()).toBe(1)
    expect(faceFocusCalls()).toBe(0)
    handle?.dispose()
  })

  it('superComposer 服务在场但替身不在场（focusFullscreenInput → false）= 回落主 composer face 聚焦', () => {
    const { ctx, focusCalls, faceFocusCalls } = menuWorld(() => false)
    const handle = mountQuoteSelectionMenu(ctx)
    selectPara()
    document.dispatchEvent(new MouseEvent('mouseup'))
    menuItems()[0]!.click()
    expect(focusCalls()).toBe(1)
    expect(faceFocusCalls()).toBe(1)
    handle?.dispose()
  })
})

describe('insertReferenceAtTail（同径插入纯编排）', () => {
  it('tail span-CAS 构造：草稿末尾 + 当前 draftRev', () => {
    expect(tailSpanOf({ draft: 'abc', draftRev: 7 })).toEqual({
      start: 3,
      end: 3,
      draftRev: 7,
    })
  })

  it('草稿已含 chip 时 tail span 须用 detect 坐标（官方 span-map selectSpan 边界核销：span.end > detectLength = null → bail 拒绝 → 第二次添加静默 no-op）', () => {
    // 官方守卫镜像：span.end 越界 detectLength（chip 坍缩单字符的 detect 平面）即拒绝。
    const TOKEN = '〔引用：已有〕'
    const face = makeFaceSpy()
    face.snapshot = inputStateOf(`ab${TOKEN} cd`, 5, [
      occurrenceOf(1, 2, TOKEN.length, TOKEN),
    ])
    const detectLength = face.snapshot.draft.length - (TOKEN.length - 1)
    let rejectedSpan: InsertReferenceRequest['span'] | undefined
    const { services, bails } = makeServices(face, (request) => {
      const bound =
        face.snapshot.draft.length -
        face.snapshot.occurrences.reduce(
          (n, o) => n + Math.max(0, o.length - 1),
          0,
        )
      if (request.span.end > bound) {
        rejectedSpan = request.span
        return undefined
      }
      face.snapshot = inputStateOf(
        face.snapshot.draft + '〔引用：新引用〕 ',
        face.snapshot.draftRev + 1,
        [
          ...face.snapshot.occurrences,
          occurrenceOf(
            face.snapshot.occurrences.length + 1,
            bound,
            8,
            '〔引用：新引用〕',
          ),
        ],
      )
      return true
    })
    expect(
      insertReferenceAtTail(services, SESSION_ID, {
        source: 'quote',
        ref: `${QUOTE_REF_PREFIX}u2`,
        label: '新引用',
        clipboardText: '〔引用：新引用〕',
      }),
    ).toBe(true)
    // 修复判据：span 落在 detect 末尾，而非 clipboard 末尾（被官方守卫拒绝）
    expect(rejectedSpan).toBeUndefined()
    expect(bails[0]?.span).toEqual({
      start: detectLength,
      end: detectLength,
      draftRev: 5,
    })
  })

  it('bail true = 已应用', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    expect(
      insertReferenceAtTail(services, SESSION_ID, {
        source: 'quote',
        ref: `${QUOTE_REF_PREFIX}u1`,
        label: '摘要',
        clipboardText: '〔引用：摘要〕',
      }),
    ).toBe(true)
  })

  it('bail 返回值漂移（false）+ 症状级复核命中（occurrences 增长）= 仍判已应用', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face, () => {
      face.snapshot = inputStateOf(
        face.snapshot.draft + '〔引用：摘要〕',
        face.snapshot.draftRev + 1,
        [
          ...face.snapshot.occurrences,
          occurrenceOf(
            face.snapshot.occurrences.length + 1,
            face.snapshot.draft.length,
            7,
            '〔引用：摘要〕',
          ),
        ],
      )
      return undefined
    })
    expect(
      insertReferenceAtTail(services, SESSION_ID, {
        source: 'quote',
        ref: `${QUOTE_REF_PREFIX}u1`,
        label: '摘要',
        clipboardText: '〔引用：摘要〕',
      }),
    ).toBe(true)
  })

  it('bail 未回 true 且复核无变化 = false（调用方 fail-soft）', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face, () => undefined)
    expect(
      insertReferenceAtTail(services, SESSION_ID, {
        source: 'quote',
        ref: `${QUOTE_REF_PREFIX}u1`,
        label: '摘要',
        clipboardText: '〔引用：摘要〕',
      }),
    ).toBe(false)
  })

  it('binding 缺席 = false', () => {
    const face = makeFaceSpy()
    const { services } = makeServices(face)
    expect(
      insertReferenceAtTail(services, 's-other', {
        source: 'quote',
        ref: `${QUOTE_REF_PREFIX}u1`,
        label: '摘要',
        clipboardText: '〔引用：摘要〕',
      }),
    ).toBe(false)
  })

  it('referenceApplied 纯函数：occurrences 增长优先，草稿尾接投影兜底', () => {
    const clipboardText = '〔引用：a〕'
    const before = inputStateOf('', 0, [occurrenceOf(1, 0, 6, clipboardText)])
    const afterGrow = inputStateOf('', 1, [
      occurrenceOf(1, 0, 6, clipboardText),
      occurrenceOf(2, 6, 6, clipboardText),
    ])
    expect(referenceApplied(before, afterGrow, clipboardText)).toBe(true)
    expect(
      referenceApplied(
        inputStateOf('', 0, []),
        inputStateOf('x', 1, [occurrenceOf(1, 0, 1, 'x')]),
        'x',
      ),
    ).toBe(true)
    expect(
      referenceApplied(
        inputStateOf('', 0, []),
        inputStateOf('nope', 1, []),
        'x',
      ),
    ).toBe(false)
  })
})
