declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { onOpenDocOf } from './index.js'
import type { WorkbenchHandles } from './data/faces.js'
import { DocTree } from '../blocks/spec/doc-tree.js'
import type { DocTreeDocsDto } from '../blocks/spec/doc-tree-model.js'
import type { OpenDocumentRequest } from '../ports/open-document.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): void {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

interface OpenDocFixture {
  readonly requests: OpenDocumentRequest[]
  readonly factsCalls: string[]
}

function handlesWithFixture(fixture: OpenDocFixture): WorkbenchHandles {
  return {
    diag: () => undefined,
    projectFollow: {
      current: () => ({ projectId: 'proj-1' }),
      subscribe: () => () => undefined,
    },
    projects: { list: async () => [] },
    dirs: {
      facts: async (projectId) => {
        fixture.factsCalls.push(projectId)
        return [
          {
            dirKey: 'forgeDir',
            label: 'forge',
            path: 'Z:/proj/.forge',
            reachable: true,
          },
        ]
      },
    },
    tasks: {
      list: async () => [],
      graph: async () => [],
      reviewTimeline: async () => ({ entries: [] }),
      checkpointRead: async () => ({
        marks: [],
        metrics: {
          firstPassRate: 0,
          reworkRatio: 0,
          reviewWaves: 0,
          fixDensity: 0,
        },
        counts: { tasks: 0, settled: 0, blocked: 0, bugs: 0 },
      }),
      detail: async () => {
        throw new Error('not used')
      },
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield {}
      },
    },
    bugs: {
      workbenchPage: async () => ({
        total: 0,
        unfilteredTotal: 0,
        rows: [],
        sourceOptions: [],
        stats: {
          recurrenceChains: [],
          pending: {
            unclosed: 0,
            open: 0,
            unresolved: 0,
            recurrenceUnclosed: 0,
          },
          errorTypes: [],
        },
      }),
      list: async () => [],
    },
    specs: {
      list: async () => [],
      roadmaps: async () => [],
      roadmapDetail: async () => {
        throw new Error('not used')
      },
      milestoneDetail: async () => {
        throw new Error('not used')
      },
      pendingDecisions: async () => [],
      docTree: async () => ({
        root: [],
        registered: 0,
        dangling: 0,
        countLabel: '0 篇在册 · 0 篇悬空',
      }),
      detail: async () => {
        throw new Error('not used')
      },
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield {}
      },
    },
    sessionSummary: { summaryOf: () => undefined },
    openDocument: {
      openDocument: (request) => {
        fixture.requests.push(request)
      },
    },
  }
}

const REAL_SPEC_MD_PATH =
  'Z:/proj/.forge/specs/forge-workbench-panorama/spec.md'
const REAL_MISSING_PATH =
  'Z:/proj/.forge/specs/forge-workbench-panorama/missing.md'

const DOCS: DocTreeDocsDto = {
  root: [
    {
      name: 'spec.md',
      kind: 'file',
      dangling: false,
      absPath: REAL_SPEC_MD_PATH,
    },
    {
      name: 'missing.md',
      kind: 'file',
      dangling: true,
      absPath: REAL_MISSING_PATH,
    },
  ],
  registered: 2,
  dangling: 1,
  countLabel: '1 篇在册 · 1 篇悬空',
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

describe('关联文档打开：宿主真实绝对路径直用（disc-43）', () => {
  it('点击 spec.md 文件行：openDocument 收到登记的真实绝对路径（含 specs/<slug>/ 段），零 forgeDirs.facts 读', async () => {
    const fixture: OpenDocFixture = { requests: [], factsCalls: [] }
    const handles = handlesWithFixture(fixture)
    const onOpenDoc = onOpenDocOf(handles, 'proj-1', () => undefined)
    expect(onOpenDoc).not.toBeUndefined()
    mount(<DocTree docs={DOCS} onOpenFile={(absPath) => onOpenDoc!(absPath)} />)
    await flushMicrotasks()
    document
      .querySelector<HTMLElement>("[data-dswf-doc-row='spec.md']")
      ?.click()
    await flushMicrotasks()
    expect(fixture.requests).toEqual([
      { sessionId: '', path: REAL_SPEC_MD_PATH },
    ])
    expect(fixture.factsCalls, '打开文档不得再读 forgeDirs.facts').toEqual([])
  })

  it('悬空文件行（宿主标 dangling）：点击不发出打开请求', async () => {
    const fixture: OpenDocFixture = { requests: [], factsCalls: [] }
    const handles = handlesWithFixture(fixture)
    const onOpenDoc = onOpenDocOf(handles, 'proj-1', () => undefined)
    mount(<DocTree docs={DOCS} onOpenFile={(absPath) => onOpenDoc!(absPath)} />)
    await flushMicrotasks()
    document
      .querySelector<HTMLElement>("[data-dswf-doc-row='missing.md']")
      ?.click()
    await flushMicrotasks()
    expect(fixture.requests).toEqual([])
  })
})
