// client apply 接线补测（S4 / bug 6e9639cc）——client 束（安装形态）接线 fix-1 落的
// onRenderFail 诊断缝：渲染失败 emit 可观察信号（与宿主径同缝同语义——MermaidRenderOutcome
// 归一 reason），缺省发射 = client 束 console 豁免面（[dsh-forge/md-mermaid] 前缀）；
// 显式注入直透（测试替身可达）。无 jsdom——最小 DOM 替身按 EnhancerElement/EnhancerDocument 官方窄面构造（enhancer.test 同判例）。
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mdMermaidClient, mountMermaidClient } from '../ui/client.js'
import {
  MD_MERMAID_MOUNT_SENTINEL,
  type EnhancerDocument,
  type EnhancerElement,
  type EnhancerNode,
} from '../ui/enhancer.js'

// ---- 最小 DOM 替身（只覆盖 enhancer 触达面）----

class StubNode implements EnhancerElement {
  readonly children: StubNode[] = []
  parent: StubNode | null = null
  readonly style: { display?: string } = {}
  innerHTML = ''
  textContent = ''
  private readonly attrs = new Map<string, string>()

  constructor(
    readonly tagName: string,
    attrs: Record<string, string> = {},
    text = '',
  ) {
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
    this.textContent = text
  }

  get parentElement(): StubNode | null {
    return this.parent
  }

  get nextElementSibling(): StubNode | null {
    if (!this.parent) return null
    const sibs = this.parent.children
    for (let i = sibs.indexOf(this) + 1; i < sibs.length; i++) {
      const s = sibs[i]
      if (s instanceof StubNode) return s
    }
    return null
  }

  get nextSibling(): EnhancerNode | null {
    if (!this.parent) return null
    const sibs = this.parent.children
    return sibs[sibs.indexOf(this) + 1] ?? null
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name)
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name)
  }

  appendChild(child: StubNode): StubNode {
    child.parent = this
    this.children.push(child)
    return child
  }

  insertBefore(child: StubNode, ref: EnhancerNode | null): StubNode {
    child.parent = this
    const i = ref === null ? -1 : this.children.indexOf(ref as StubNode)
    if (i < 0) this.children.push(child)
    else this.children.splice(i, 0, child)
    return child
  }

  querySelector(sel: string): StubNode | null {
    for (const c of this.children) {
      if (matches(c, sel)) return c
      const d = c.querySelector(sel)
      if (d !== null) return d
    }
    return null
  }

  querySelectorAll(sel: string): StubNode[] {
    const out: StubNode[] = []
    const walk = (el: StubNode): void => {
      for (const c of el.children) {
        if (matches(c, sel)) out.push(c)
        walk(c)
      }
    }
    walk(this)
    return out
  }
}

function matches(el: StubNode, sel: string): boolean {
  if (sel === 'pre') return el.tagName === 'pre'
  if (sel.startsWith('[')) return el.hasAttribute(sel.slice(1, -1))
  if (sel.startsWith('.')) {
    return (el.getAttribute('class') ?? '').split(/\s+/).includes(sel.slice(1))
  }
  return el.tagName === sel
}

class StubDoc implements EnhancerDocument {
  readonly documentElement = new StubNode('html')
  readonly body = this.documentElement

  createElement(tagName: string): StubNode {
    return new StubNode(tagName)
  }

  querySelectorAll(sel: string): StubNode[] {
    return this.documentElement.querySelectorAll(sel)
  }
}

function makeDocWithMermaidBlock(): StubDoc {
  const doc = new StubDoc()
  const root = doc.documentElement
  const block = new StubNode('div', { class: 'md-code-block' })
  const content = new StubNode('div', { 'data-code-block-content': '' })
  const pre = new StubNode(
    'pre',
    { 'data-pre': '1' },
    'flowchart TD\n    A-->B',
  )
  content.appendChild(pre)
  block.appendChild(content)
  root.appendChild(block)
  return doc
}

// 防抖与 observer 替身（start 装配面；扫描经 face.scan 显式触发）
const schedule =
  (fn: () => void): (() => void) =>
  () =>
    void fn
const createObserver = () => ({ observe: vi.fn(), disconnect: vi.fn() })
const failingLoad = (): Promise<never> =>
  Promise.reject(new Error('engine boom'))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('client apply 接线 onRenderFail 诊断缝（bug 6e9639cc——安装形态渲染失败可观察）', () => {
  it('缺省发射：引擎装载失败 → console.error（client 束豁免面）携带 md-mermaid 前缀 + 归一 reason', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const face = mountMermaidClient(undefined, {
      doc: makeDocWithMermaidBlock(),
      load: failingLoad,
      schedule,
      createObserver,
    })

    await face.scan()

    expect(consoleError).toHaveBeenCalledTimes(1)
    const [first, second] = consoleError.mock.calls[0] ?? []
    expect(first).toContain('[dsh-forge/md-mermaid]')
    expect(first).toContain('render fail')
    expect(String(second)).toContain('engine boom')
  })

  it('显式 onRenderFail 直透：缝信号直达注入面（与宿主径同缝同语义），console 零直落', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRenderFail = vi.fn()
    const face = mountMermaidClient(undefined, {
      doc: makeDocWithMermaidBlock(),
      load: failingLoad,
      schedule,
      createObserver,
      onRenderFail,
    })

    await face.scan()

    expect(onRenderFail).toHaveBeenCalledTimes(1)
    expect(onRenderFail.mock.calls[0]?.[0]).toMatchObject({
      reason: expect.stringContaining('engine boom'),
    })
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('apply() 组合面：装配不外溢 + effect 卸载缝注册 + 哨兵随 dispose 释放', () => {
    const doc = makeDocWithMermaidBlock()
    const g = globalThis as { document?: EnhancerDocument }
    const previousDocument = g.document
    g.document = doc
    try {
      const effectCb = vi.fn<(setup: () => void | (() => void)) => void>()
      const face = mountMermaidClient(
        { effect: effectCb },
        {
          doc,
          load: failingLoad,
          schedule,
          createObserver,
        },
      )

      expect(effectCb).toHaveBeenCalledTimes(1)
      expect(
        doc.documentElement.getAttribute(MD_MERMAID_MOUNT_SENTINEL),
      ).not.toBeNull()

      face.dispose()
      expect(
        doc.documentElement.getAttribute(MD_MERMAID_MOUNT_SENTINEL),
      ).toBeNull()
    } finally {
      g.document = previousDocument
    }
  })

  it('mdMermaidClient.apply 与装载器正门 apply 同源（module.exports 顶层 apply 契约）', () => {
    expect(typeof mdMermaidClient.apply).toBe('function')
  })
})
