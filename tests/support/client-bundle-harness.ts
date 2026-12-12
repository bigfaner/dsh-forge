import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect } from 'vitest'

/** classic <script> 装载契约夹具：quote-reference 与 super-composer 的 client bundle 测试共享。 */

export interface ClientBundleRegistration {
  id: string
  factory: (require: SeedRequire) => ClientBundleExports
}

export type SeedRequire = (spec: string) => SeedModule

/** primitives 种子位形状桩（ESM 体携带 .css 副产物、Node require 不可达；物化期不触达组件面） */
export interface SeedModule {
  Menu?: undefined
}

export interface ClientPluginFace {
  inject?: readonly string[]
  apply?: () => void
}

export interface ClientBundleExports {
  apply?: () => void
  default?: ClientPluginFace
}

export interface StubElement {
  tagName: string
  attrs: Map<string, string>
  get textContent(): string
  set textContent(value: string)
  setAttribute(name: string, value: string): void
}

export interface StubDocument {
  createElement(tagName: string): StubElement
  querySelectorAll(selectors: string): StubElement[]
  head: { appendChild(node: StubElement): void }
}

interface ModuleLoaderGlobal {
  load(registration: ClientBundleRegistration): void
}

function withBundleGlobals<T>(
  doc: StubDocument | undefined,
  run: (registrations: ClientBundleRegistration[]) => T,
): T {
  const previousLoader = Reflect.get(globalThis, '__ModuleLoader__') as
    | ModuleLoaderGlobal
    | undefined
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const registrations: ClientBundleRegistration[] = []
  Reflect.set(globalThis, 'window', globalThis)
  if (doc !== undefined) Reflect.set(globalThis, 'document', doc)
  Reflect.set(globalThis, '__ModuleLoader__', {
    load: (registration: ClientBundleRegistration) => {
      registrations.push(registration)
    },
  })
  try {
    return run(registrations)
  } finally {
    Reflect.set(globalThis, '__ModuleLoader__', previousLoader)
    Reflect.set(globalThis, 'window', previousWindow)
    Reflect.set(globalThis, 'document', previousDocument)
  }
}

export interface ClientBundleHarness {
  evalBundleAsClassicScript(doc?: StubDocument): ClientBundleRegistration[]
  bundleImportSpecifiers(): string[]
  nonRelativeSpecifiers(): string[]
  seedRequire(trace?: string[]): SeedRequire
  materialize(doc?: StubDocument): ClientBundleExports
  stubDocument(): { doc: StubDocument; head: StubElement[] }
}

export function clientBundleHarness(options: {
  bundlePath: string
  pluginId: string
  platformModules: readonly string[]
}): ClientBundleHarness {
  const { bundlePath, pluginId, platformModules } = options
  const realRequire = createRequire(bundlePath)
  const readBundle = (): string => readFileSync(bundlePath, 'utf8')

  function evalBundleAsClassicScript(
    doc?: StubDocument,
  ): ClientBundleRegistration[] {
    return withBundleGlobals(doc, (registrations) => {
      // eslint-disable-next-line no-eval -- 求值产物本身即测试目的（classic <script> 语义模拟）
      ;(0, eval)(readBundle())
      return registrations
    })
  }

  function bundleImportSpecifiers(): string[] {
    const specifiers: string[] = []
    for (const m of readBundle().matchAll(
      /\brequire\(\s*["']([^"']+)["']\s*\)/g,
    )) {
      specifiers.push(m[1]!)
    }
    return specifiers
  }

  function nonRelativeSpecifiers(): string[] {
    return [...new Set(bundleImportSpecifiers())].filter(
      (spec) => !spec.startsWith('.') && !spec.startsWith('/'),
    )
  }

  function requireReal(spec: string): SeedModule {
    if (spec === '@deepseek-ai/dsh-client-ui-primitives')
      return { Menu: undefined }
    return realRequire(spec)
  }

  function seedRequire(trace?: string[]): SeedRequire {
    return (spec: string) => {
      if (trace !== undefined) trace.push(spec)
      if (platformModules.includes(spec)) return requireReal(spec)
      throw new Error(`种子表之外的 require: ${spec}`)
    }
  }

  function materialize(doc?: StubDocument): ClientBundleExports {
    return withBundleGlobals(doc, (registrations) => {
      // eslint-disable-next-line no-eval -- 求值产物本身即测试目的（classic <script> 语义模拟）
      ;(0, eval)(readBundle())
      const registration = registrations[0]!
      expect(registration.id).toBe(pluginId)
      return registration.factory(seedRequire())
    })
  }

  function stubDocument(): { doc: StubDocument; head: StubElement[] } {
    const head: StubElement[] = []
    const doc: StubDocument = {
      createElement(tagName: string): StubElement {
        const el: StubElement = {
          tagName,
          attrs: new Map(),
          textContent: '',
          setAttribute: (name: string, value: string) => {
            el.attrs.set(name, value)
          },
        }
        return el
      },
      querySelectorAll(selectors: string): StubElement[] {
        const attr = selectors.slice(1, -1)
        return head.filter((el) => el.attrs.has(attr))
      },
      head: {
        appendChild: (node: StubElement) => {
          head.push(node)
        },
      },
    }
    return { doc, head }
  }

  return {
    evalBundleAsClassicScript,
    bundleImportSpecifiers,
    nonRelativeSpecifiers,
    seedRequire,
    materialize,
    stubDocument,
  }
}
