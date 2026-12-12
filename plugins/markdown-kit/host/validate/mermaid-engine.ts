// @dsh-forge/markdown-kit/validate —— mermaid 引擎适配器（Node DOM shim + 懒加载 + parse 归一）。
// 校验面专用：securityLevel 'loose'（与渲染面 'strict' 只差标签净化，语法门同一条 parse 抛错路径）。

// Node DOM shim（局限本适配器内、一次性执行）：mermaid 在 Node 下需要最小 DOM 面
// （window=globalThis + Element 桩 + document 桩 + addEventListener 桩）——headless parse 实证。

export type EngineParseResult =
  | { ok: true }
  | { ok: false; line?: number; message: string }

/** mermaid 引擎面（官方 mermaid 包默认导出同型——type-only 引用保持懒加载） */
type MermaidEngine = (typeof import('mermaid'))['default']

interface StubElement {
  readonly style?: Record<string, string>
  setAttribute?(name: string, value: string): void
  getAttribute?(name: string): string | null
  appendChild?(child: StubElement): void
  addEventListener?(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

interface StubDocument {
  readonly nodeType: 9
  createElement(tagName: string): StubElement
  createElementNS(namespace: string, tagName: string): StubElement
  createTextNode(text: string): StubElement
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

interface NodeDomGlobals {
  window?: typeof globalThis
  Element?: new () => StubElement
  addEventListener?: (type: string, listener: () => void) => void
  document?: StubDocument
}

let shimApplied = false

function ensureNodeDomShim(): void {
  if (shimApplied) return
  shimApplied = true
  const g = globalThis as NodeDomGlobals
  if (typeof g.window === 'undefined') g.window = globalThis
  if (typeof g.Element === 'undefined') g.Element = class Element {}
  if (typeof g.addEventListener === 'undefined') g.addEventListener = () => {}
  if (typeof g.document === 'undefined') {
    const stub = (): StubElement => ({
      style: {},
      setAttribute: () => {},
      getAttribute: () => null,
      appendChild: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    g.document = {
      nodeType: 9,
      createElement: stub,
      createElementNS: stub,
      createTextNode: () => ({}),
      addEventListener: () => {},
      removeEventListener: () => {},
    }
  }
}

// ---- 懒加载唯一径：动态 import + 模块级 promise 缓存 + 单次 initialize ----
let enginePromise: Promise<MermaidEngine> | null = null

export function loadMermaidEngine(): Promise<MermaidEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      ensureNodeDomShim()
      const engine = (await import('mermaid')).default
      engine.initialize({ startOnLoad: false, securityLevel: 'loose' })
      return engine
    })()
  }
  return enginePromise
}

// 错误行号提取：jison 解析器错误携带 hash.loc.first_line；退化到 message 内文本。
function extractLine<E>(err: E): number | undefined {
  if (typeof err === 'object' && err !== null && 'hash' in err) {
    const hash = err.hash
    if (typeof hash === 'object' && hash !== null && 'loc' in hash) {
      const loc = hash.loc
      if (typeof loc === 'object' && loc !== null && 'first_line' in loc) {
        const firstLine = loc.first_line
        if (typeof firstLine === 'number' && firstLine > 0) return firstLine
      }
    }
  }
  return undefined
}

/** 错误消息归一（message 在场取 message，其余 String 化） */
function messageOf<E>(err: E): string {
  const message =
    typeof err === 'object' && err !== null && 'message' in err
      ? err.message
      : undefined
  return String(message ?? err)
}

/** parse 归一：合法 → {ok:true}；非法 → {ok:false, line?, message}（永不抛出） */
export async function parseMermaidSource(
  source: string,
): Promise<EngineParseResult> {
  let engine: MermaidEngine
  try {
    engine = await loadMermaidEngine()
  } catch (err) {
    return { ok: false, message: `mermaid 引擎装载失败：${String(err)}` }
  }
  try {
    await engine.parse(source)
    return { ok: true }
  } catch (err) {
    return {
      ok: false,
      line: extractLine(err),
      message: messageOf(err).split('\n')[0] ?? String(err),
    }
  }
}
