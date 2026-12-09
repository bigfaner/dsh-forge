// G3 spec 子 tab 单测 —— AC 覆盖：七态 chips（中文词汇 + 计数 + 0 计数禁用 + discarded
// 单值互斥服务端筛选）+ 列表行
// （标题/状态 tag/打开新会话降级安全）+ 展开元数据（slug/档位/Goal·AC/更新/文档区）+
// 失败两支分开（typed 拒绝 = 错误条 + emitDiag 面 error 留痕；ok([]) = 静默空态 + info 留痕）。
// 数据路 = makeSpecsClient 注入替身（forgeSpecs 消费切片同型）。
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { act } from 'react'
import { installForgeRemoteFace, RpcClientError } from '../../rpc.js'
import type { ForgeRpcClient, SpecCardDto, SpecDetailDto } from '../../rpc.js'
import type { DirListing } from '@dsh-forge/lib-api/dto/fs'
import {
  SPEC_STATUSES,
  SPEC_STATUS_LABELS,
  SpecStatusChips,
  SpecTab,
  filterSpecsByStatuses,
  specDeleteAvailable,
  specMetaRows,
  specSessionRequest,
  specStatusCounts,
} from './spec-tab.js'
import { overviewSpecsRpcFactory } from './overview-client.js'

/** 目录列举/根锚定消费切片替身（forgeFs.listDir + forgeDirs.facts——ui rpc 消费切片同型）
 * 路径精确应答：spec 根 = entries ?? byPath[dirPath]；子目录 = byPath[dirPath]，缺席 = 空目录 */
function rpcStubOf(opts: {
  root?: string | null
  entries?: DirListing['entries']
  failListDir?: boolean
  byPath?: Record<string, DirListing['entries']>
}): () => Pick<ForgeRpcClient, 'fs' | 'dirs'> {
  return () => ({
    fs: {
      listDir: (dirPath?: string) =>
        opts.failListDir === true
          ? Promise.reject(
              new Error('目录不可达：Z:/ws/.forge/specs/spec-a（ENOENT）'),
            )
          : Promise.resolve<DirListing>({
              path: dirPath ?? '',
              parentPath: null,
              entries:
                (dirPath === 'Z:/ws/.forge/specs/spec-a'
                  ? opts.entries
                  : undefined) ??
                opts.byPath?.[dirPath ?? ''] ??
                [],
            }),
    },
    dirs: {
      facts: () =>
        Promise.resolve([
          {
            dirKey: 'workspaceRoot',
            dir: opts.root === undefined ? 'Z:/ws' : opts.root,
            description: '项目工作区根',
          },
        ]),
    },
  })
}

function card(partial: Partial<SpecCardDto> & { slug: string }): SpecCardDto {
  return {
    title: `标题 ${partial.slug}`,
    specStatus: 'draft',
    tiers: ['ui'],
    goalCount: 2,
    acCount: 5,
    updatedAt: '2026-11-20T10:00:00.000Z',
    ...partial,
  }
}

const CARDS: readonly SpecCardDto[] = [
  card({ slug: 'spec-a', specStatus: 'draft' }),
  card({ slug: 'spec-b', specStatus: 'in_progress', tiers: [] }),
]

/** forgeSpecs 消费切片替身（list/detail——RpcClientError 同型拒绝用 throw Error 简化，语义同径；
 *  list 请求参原样上抛——statusFilter 透传断言消费面） */
function specsClientOf(
  list: (q: {
    readonly projectId: string
    readonly statusFilter?: string
    readonly search?: string
  }) => Promise<readonly SpecCardDto[]>,
  detail: (slug: string) => Promise<SpecDetailDto>,
  transition?: (q: {
    readonly to: string
    readonly note?: string
  }) => Promise<{ readonly slug: string; readonly specStatus: string }>,
  remove?: (q: { readonly slug: string }) => Promise<{
    readonly docRelPaths: readonly string[]
  }>,
): typeof overviewSpecsRpcFactory {
  const defaultTransition = async (q: {
    readonly slug: string
    readonly to: string
  }): Promise<{ readonly slug: string; readonly specStatus: string }> => ({
    slug: q.slug,
    specStatus: q.to,
  })
  const defaultRemove = async (): Promise<{
    readonly docRelPaths: readonly string[]
  }> => ({ docRelPaths: [] })
  return () => ({
    list: (q) => list(q),
    detail: (q) => detail(q.slug),
    transition: (q) => (transition ?? defaultTransition)(q),
    deleteSpec: (q) => (remove ?? defaultRemove)(q),
  })
}

async function renderSpecTab(
  props: Partial<Parameters<typeof SpecTab>[0]> = {},
): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(<SpecTab projectId="p1" {...props} />)
  })
  await act(async () => {
    await Promise.resolve()
  })
  return host
}

describe('specStatusCounts / filterSpecsByStatuses（纯投影）', () => {
  it('七态计数（无参全量行投影）+ 多选并集过滤 + 空激活集 = 全部', () => {
    const counts = specStatusCounts(CARDS)
    expect(counts.draft).toBe(1)
    expect(counts.in_progress).toBe(1)
    expect(counts.completed).toBe(0)
    expect(counts.discarded).toBe(0)
    expect(filterSpecsByStatuses(CARDS, new Set()).length).toBe(2)
    expect(
      filterSpecsByStatuses(CARDS, new Set(['draft'])).map((c) => c.slug),
    ).toEqual(['spec-a'])
    expect(
      filterSpecsByStatuses(CARDS, new Set(['draft', 'in_progress'])).length,
    ).toBe(2)
  })

  it('discarded 计数取自全量卡片投影（不随过滤漂移——已废弃计数误用可见列表恒 0 的回归面）', () => {
    const cards = [CARDS[0]!, card({ slug: 'spec-x', specStatus: 'discarded' })]
    const counts = specStatusCounts(cards)
    expect(counts.discarded).toBe(1)
    expect(counts.draft).toBe(1)
    // 客户端并集过滤不改变计数单源（计数先行于过滤）
    const filtered = filterSpecsByStatuses(cards, new Set(['draft']))
    expect(specStatusCounts(filtered).discarded).toBe(0)
    expect(specStatusCounts(cards).discarded).toBe(1)
  })

  it('specSessionRequest：@ 锚随 doc 目录 + 现状行 + 文档清单；零 mode、不 autosend', () => {
    // doc 缺席（detail 拉取失败降级）= 无 @ 锚/文档区，现状行照常
    const bare = specSessionRequest(CARDS[1]!)
    expect(bare.mode).toBeUndefined()
    expect(bare.autosend).toBeUndefined()
    expect(bare.prefill).not.toContain('@')
    expect(bare.prefill.split('\n')[0]).toBe('/forge-spec')
    expect(bare.prefill).toContain('标识：spec-b')
    expect(bare.prefill).toContain('状态：进行中')
    expect(bare.prefill).toContain('档位：—')
    expect(bare.prefill).toContain('Goal·AC：2 · 5')
    expect(bare.prefill.trimEnd().endsWith('我的意图：')).toBe(true)
    // @ 锚 = doc.relPath 所在目录（项目根相对——会话 @ 引用按工作区根解析）；文档清单 = 本体 + 目录其余
    const full = specSessionRequest(
      CARDS[0]!,
      { relPath: '.forge/specs/spec-a/spec.md', dangling: false },
      ['prototype.html', 'design'],
    )
    expect(full.mode).toBeUndefined()
    expect(full).not.toHaveProperty('autosend')
    expect(full.prefill.split('\n')).toEqual([
      '/forge-spec',
      '@.forge/specs/spec-a/',
      '名称：标题 spec-a',
      '标识：spec-a',
      '状态：草稿',
      '档位：ui',
      'Goal·AC：2 · 5',
      '已生成文档：',
      '· spec.md',
      '· prototype.html',
      '· design',
      '',
      '我的意图：',
    ])
    // 自定义 doc_path（不在 .forge 下）→ @ 锚随真实目录；悬空 = 本体行括注
    const custom = specSessionRequest(CARDS[0]!, {
      relPath: 'docs/custom/spec.md',
      dangling: true,
    })
    expect(custom.prefill.startsWith('/forge-spec\n@docs/custom/\n')).toBe(true)
    expect(custom.prefill).toContain('· spec.md（悬空）')
  })

  it('specMetaRows：标识/档位/Roadmap/Milestone/Goal·AC/更新六行（空档位 = —；未挂链 = Roadmap/Milestone 呈 —）', () => {
    const rows = specMetaRows(CARDS[0]!, 1_800_000_000_000)
    expect(rows.map((r) => r.label)).toEqual([
      '标识',
      '档位',
      'Roadmap',
      'Milestone',
      'Goal·AC',
      '更新',
    ])
    expect(specMetaRows(CARDS[1]!, 1_800_000_000_000)[1]!.value).toBe('—')
    expect(rows[2]!.value).toBe('—')
    expect(rows[3]!.value).toBe('—')
    expect(rows[4]!.value).toBe('2 · 5')
  })

  it('specMetaRows：已挂链 spec 呈所属 roadmap 标题 + milestone 序号/标题', () => {
    const rows = specMetaRows(
      card({
        slug: 'spec-m',
        milestone: { title: '登录改造', seq: 2, roadmapTitle: '账号体系' },
      }),
      1,
    )
    expect(rows.slice(2, 4)).toEqual([
      { label: 'Roadmap', value: '账号体系' },
      { label: 'Milestone', value: '2. 登录改造' },
    ])
  })
})

describe('SpecStatusChips（七态 chips 行）', () => {
  it('七态全呈现（生命周期行序，discarded 居末）+ 中文词汇 + 计数', () => {
    const markup = renderToStatic(
      SpecStatusChips({
        counts: specStatusCounts(CARDS),
        active: new Set(),
        onToggle: () => {},
      }),
    )
    const order = SPEC_STATUSES.map((s) =>
      markup.indexOf(`data-dswf-ov-spchip="${s}"`),
    )
    expect(order.every((p) => p >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(markup).toContain('草稿')
    expect(markup).toContain('送审中')
    expect(markup).toContain('已批准')
    expect(markup).toContain('进行中')
    expect(markup).toContain('已废弃')
    expect(markup).toContain('待验收')
    expect(markup).toContain('已完成')
  })

  it('0 计数 chip disabled + 激活态 aria-pressed + 清过滤/刷新入口', () => {
    const markup = renderToStatic(
      SpecStatusChips({
        counts: specStatusCounts(CARDS),
        active: new Set(['draft']),
        onToggle: () => {},
        onClear: () => {},
        onRefresh: () => {},
        busy: true,
      }),
    )
    const at = markup.indexOf('data-dswf-ov-spchip="completed"')
    const chip = markup.slice(
      markup.lastIndexOf('<button', at),
      markup.indexOf('</button>', at),
    )
    expect(chip).toContain('disabled')
    const draftAt = markup.indexOf('data-dswf-ov-spchip="draft"')
    const draftChip = markup.slice(
      markup.lastIndexOf('<button', draftAt),
      markup.indexOf('</button>', draftAt),
    )
    expect(draftChip).toContain('aria-pressed="true"')
    expect(markup).toContain('data-dswf-ov-spchip-clear')
    expect(markup).toContain('data-dswf-ov-sprefresh')
    expect(markup).toContain('aria-busy="true"')
  })

  it('discarded chip 0 计数不禁用（单值筛选入口——禁用则永远进不了已废弃视图）；激活 = is-on + aria-pressed', () => {
    const markup = renderToStatic(
      SpecStatusChips({
        counts: specStatusCounts(CARDS), // discarded 计数 0
        active: new Set(['discarded']),
        onToggle: () => {},
      }),
    )
    const at = markup.indexOf('data-dswf-ov-spchip="discarded"')
    const chip = markup.slice(
      markup.lastIndexOf('<button', at),
      markup.indexOf('</button>', at),
    )
    expect(chip).not.toContain('disabled')
    expect(chip).toContain('aria-pressed="true"')
    expect(chip).toContain('is-on')
    expect(chip).toContain('已废弃')
    expect(chip).toContain('<span class="dswf-ov-stchip-count">0</span>')
  })
})

function renderToStatic(node: ReactNode): string {
  return renderToStaticMarkup(node)
}

describe('SpecTab（数据路 + 失败两支分开 + 行形态）', () => {
  afterEach(() => {
    document.body.replaceChildren()
    installForgeRemoteFace(
      () => undefined,
      () => {},
    )
  })

  it('ready：chips 行 + 列表行（标题/状态 tag）呈现；打开新会话缺席 = 按钮不呈现（降级安全）', async () => {
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(host.querySelector('[data-dswf-ov-specpage]')).not.toBeNull()
    expect(host.querySelector('[data-dswf-ov-specs]')).not.toBeNull()
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-a"]'),
    ).not.toBeNull()
    expect(host.textContent).toContain('标题 spec-a')
    expect(host.querySelector('[data-dswf-ov-spec-open]')).toBeNull()
    expect(host.querySelector('[data-dswf-ov-spec-error]')).toBeNull()
  })

  it('打开新会话通道在场 → 行头按钮呈现；点击 = spec 预填请求上抛', async () => {
    const onStartSession = vi.fn()
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => ({
          ...CARDS[0]!,
          goals: [],
          doc: { relPath: '.forge/specs/spec-a/spec.md', dangling: false },
        }),
      ),
      makeRpc: rpcStubOf({
        entries: [
          { name: 'spec.md', path: 'Z:/ws/.forge/specs/spec-a/spec.md' },
          { name: 'notes.md', path: 'Z:/ws/.forge/specs/spec-a/notes.md' },
        ],
      }),
      onStartSession,
    })
    const button = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spec-open="spec-a"]',
    )
    expect(button).not.toBeNull()
    await act(async () => {
      button!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    await act(async () => {
      await Promise.resolve()
    })
    // 点击时现查 detail + 目录（收起行 ≠ 空清单）→ @ 锚 + 文档清单
    expect(onStartSession).toHaveBeenCalledTimes(1)
    expect(onStartSession.mock.calls[0]![0].prefill).toContain(
      '@.forge/specs/spec-a/',
    )
    expect(onStartSession.mock.calls[0]![0].prefill).toContain('· spec.md')
    expect(onStartSession.mock.calls[0]![0].prefill).toContain('· notes.md')
  })

  it('typed 拒绝（spec 插件缺席）→ 错误条 + emitDiag 面 error 留痕（非空态）', async () => {
    const diags: string[] = []
    installForgeRemoteFace(
      () => undefined,
      (line) => diags.push(line),
    )
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => {
          throw new Error('forgeSpecs 通道不可达')
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(host.querySelector('[data-dswf-ov-spec-error]')).not.toBeNull()
    expect(host.textContent).toContain('spec 列表装载失败')
    expect(host.querySelector('[data-dswf-ov-specs]')).toBeNull()
    expect(diags.some((line) => line.includes('typed 拒绝'))).toBe(true)
  })

  it('ok([])（host 半身份未解析 ws null 同径）→ 静默空态（零错误条）+ info 留痕', async () => {
    const diags: string[] = []
    installForgeRemoteFace(
      () => undefined,
      (line) => diags.push(line),
    )
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => [],
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(host.querySelector('[data-dswf-ov-spec-error]')).toBeNull()
    expect(host.textContent).toContain('暂无 spec')
    expect(diags.some((line) => line.includes('空态呈现'))).toBe(true)
  })

  it('展开行：detail 按需装载 → 元数据（标识/档位/Goal·AC/更新）+ 文档区行点击上抛 onOpenDoc', async () => {
    const detail: SpecDetailDto = {
      ...CARDS[0]!,
      goals: [{ title: 'g1', acs: [{ criterion: 'c1' }] }],
      doc: { relPath: '.forge/specs/spec-a/spec.md', dangling: false },
    }
    const onOpenDoc = vi.fn()
    const host = await renderSpecTab({
      now: 1_800_000_000_000,
      onOpenDoc,
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => detail,
      ),
    })
    const toggle = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spec-toggle="spec-a"]',
    )
    expect(toggle!.getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      toggle!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    const meta = host.querySelector('[data-dswf-ov-spec-meta="spec-a"]')
    expect(meta).not.toBeNull()
    expect(meta!.textContent).toContain('spec-a')
    expect(meta!.textContent).toContain('ui')
    expect(meta!.textContent).toContain('2 · 5')
    const docOpen = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spec-doc-open]',
    )
    expect(docOpen?.textContent).toContain('spec.md')
    // 两列网格（行主序：标识|档位 / Roadmap|Milestone / Goal·AC|更新）+ 文档区在网格之后
    const grid = meta!.querySelector('.dswf-ov-fmeta-grid')!
    expect(
      [...grid.querySelectorAll('.dswf-ov-meta-k')].map((k) => k.textContent),
    ).toEqual(['标识', '档位', 'Roadmap', 'Milestone', 'Goal·AC', '更新'])
    expect(
      (grid.compareDocumentPosition(meta!.querySelector('.dswf-ov-docs')!) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0,
    ).toBe(true)
    // bug 8196003a：doc.relPath 基准 = 项目根，onOpenDoc 基准 = forgeDir——上抛须剥 `.forge/`
    // 前缀，否则开出路径多拼一层 .forge（文件不存在）；呈现文本仍为原 relPath
    await act(async () => {
      docOpen!.click()
    })
    expect(onOpenDoc.mock.calls.map((call) => call[0])).toEqual([
      'specs/spec-a/spec.md',
    ])
  })

  it('bug 8196003a：doc.relPath 不在 .forge 下（自定义 doc_path）→ 上抛原样不改写', async () => {
    const detail: SpecDetailDto = {
      ...CARDS[0]!,
      goals: [],
      doc: { relPath: 'docs/custom/spec.md', dangling: false },
    }
    const onOpenDoc = vi.fn()
    const host = await renderSpecTab({
      onOpenDoc,
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => detail,
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-toggle="spec-a"]',
        )!
        .click()
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-dswf-ov-spec-doc-open]')!
        .click()
    })
    expect(onOpenDoc.mock.calls.map((call) => call[0])).toEqual([
      'docs/custom/spec.md',
    ])
  })

  it('手动刷新：nonce 重取（list 调用次数递增——无 spec-changed 事件缝的兜底入口）', async () => {
    let calls = 0
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => {
          calls += 1
          return CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(calls).toBe(1)
    const refresh = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-sprefresh]',
    )
    expect(refresh).not.toBeNull()
    await act(async () => {
      refresh!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(calls).toBe(2)
  })

  it('搜索词透传（服务端承载——list 收到 search 参）', async () => {
    const seen: unknown[] = []
    const host = await renderSpecTab({
      search: 'demo',
      makeSpecsClient: () => ({
        list: (q) => {
          seen.push({ ...q })
          return Promise.resolve(CARDS)
        },
        detail: () => Promise.resolve({ ...CARDS[0]!, goals: [] }),
        transition: () => Promise.reject(new Error('unused')),
        deleteSpec: () => Promise.reject(new Error('unused')),
      }),
    })
    expect(host.querySelector('[data-dswf-ov-specs]')).not.toBeNull()
    expect(seen[0]).toMatchObject({ projectId: 'p1', search: 'demo' })
  })

  describe('文档区（本体行与其余文件合一清单——forgeFs.listDir + 查看通道不分流）', () => {
    const DOC_DETAIL: SpecDetailDto = {
      ...CARDS[0]!,
      goals: [],
      doc: { relPath: '.forge/specs/spec-a/spec.md', dangling: false },
    }

    async function renderWithFiles(
      opts: {
        entries?: DirListing['entries']
        root?: string | null
        failListDir?: boolean
      } = {},
    ): Promise<HTMLElement> {
      const host = await renderSpecTab({
        makeSpecsClient: specsClientOf(
          async () => CARDS,
          async () => DOC_DETAIL,
        ),
        makeRpc: rpcStubOf(opts),
        onOpenDoc: () => {},
      })
      const toggle = host.querySelector<HTMLButtonElement>(
        '[data-dswf-ov-spec-toggle="spec-a"]',
      )
      await act(async () => {
        toggle!.click()
      })
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0)
        })
      })
      return host
    }

    it('展开行列举目录其余文件（spec.md 本体过滤）+ 逐行呈现（名称连排图标，无类型 chip）', async () => {
      const host = await renderWithFiles({
        entries: [
          { name: 'spec.md', path: 'Z:/ws/.forge/specs/spec-a/spec.md' },
          {
            name: 'prototype.html',
            path: 'Z:/ws/.forge/specs/spec-a/prototype.html',
          },
          { name: 'notes.txt', path: 'Z:/ws/.forge/specs/spec-a/notes.txt' },
          { name: 'logo.bin', path: 'Z:/ws/.forge/specs/spec-a/logo.bin' },
        ],
      })
      const files = host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')!
      expect(files.textContent).toContain('文档（4 篇）') // 本体 1 + 其余 3
      expect(host.querySelectorAll('[data-dswf-ov-spec-doc-open]').length).toBe(
        1,
      ) // 本体行只出现一次
      const row = host.querySelector(
        '[data-dswf-ov-spec-file=".forge/specs/spec-a/prototype.html"]',
      )!
      expect(row.textContent).toContain('prototype.html')
      // 左对齐连排：图标 → 名称 → 行尾 ›（名称不撑满、无类型 chip）
      expect([...row.children].map((c) => c.className)).toEqual([
        'dswf-ov-doc-icon',
        'dswf-ov-doc-name',
        'dswf-ov-doc-arrow',
      ])
      expect(row.querySelector('.dswf-ov-doc-chip')).toBeNull()
      expect(host.querySelectorAll('[data-dswf-ov-spec-file]').length).toBe(3)
    })
    it('子目录递归列举：行名 = 相对 specs/{slug}/ 的路径，嵌套文件行可点开出同 rel', async () => {
      const onOpenDoc = vi.fn()
      const base = 'Z:/ws/.forge/specs/spec-a'
      const host = await renderSpecTab({
        makeSpecsClient: specsClientOf(
          async () => CARDS,
          async () => DOC_DETAIL,
        ),
        makeRpc: rpcStubOf({
          byPath: {
            'Z:/ws/.forge/specs/spec-a': [
              { name: 'review', path: `${base}/review`, kind: 'dir' },
              { name: 'walkthrough', path: `${base}/walkthrough`, kind: 'dir' },
            ],
            [`${base}/review`]: [
              {
                name: 'report.md',
                path: `${base}/review/report.md`,
                kind: 'file',
              },
            ],
            [`${base}/walkthrough`]: [
              {
                name: 'record.md',
                path: `${base}/walkthrough/record.md`,
                kind: 'file',
              },
            ],
          },
        }),
        onOpenDoc,
      })
      const toggle = host.querySelector<HTMLButtonElement>(
        '[data-dswf-ov-spec-toggle="spec-a"]',
      )
      await act(async () => {
        toggle!.click()
      })
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0)
        })
      })
      const docs = host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')!
      expect(docs.textContent).toContain('文档（3 篇）') // 本体 1 + 2 嵌套文件；目录行不入列
      expect(
        docs.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/review"]',
        ),
      ).toBeNull()
      expect(
        docs.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/walkthrough"]',
        ),
      ).toBeNull()
      expect(
        docs.querySelector(
          '[data-dswf-ov-spec-file-open=".forge/specs/spec-a/review/report.md"]',
        )!.textContent,
      ).toContain('review/report.md')
      const nested = docs.querySelector<HTMLButtonElement>(
        '[data-dswf-ov-spec-file-open=".forge/specs/spec-a/walkthrough/record.md"]',
      )!
      expect(nested.textContent).toContain('walkthrough/record.md')
      await act(async () => {
        nested.click()
      })
      expect(onOpenDoc).toHaveBeenCalledWith(
        'specs/spec-a/walkthrough/record.md',
      )
    })

    it('目录空支（entries: [] → 仅本体行——清单计数 1）', async () => {
      const host = await renderWithFiles({})
      const files = host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')!
      expect(files.textContent).toContain('文档（1 篇）')
      expect(host.querySelector('[data-dswf-ov-spec-file]')).toBeNull()
    })

    it('混合目录形态：只呈文档行，子目录不入列（空子目录不产生任何行）', async () => {
      const host = await renderWithFiles({
        entries: [
          {
            name: 'design',
            path: 'Z:/ws/.forge/specs/spec-a/design',
            kind: 'dir',
          },
          {
            name: 'notes.md',
            path: 'Z:/ws/.forge/specs/spec-a/notes.md',
            kind: 'file',
          },
        ],
      })
      const docs = host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')!
      expect(docs.textContent).toContain('文档（2 篇）') // 本体 1 + notes.md
      expect(
        host.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/design"]',
        ),
      ).toBeNull()
      const fileRow = host.querySelector(
        '[data-dswf-ov-spec-file=".forge/specs/spec-a/notes.md"]',
      )
      expect(fileRow).not.toBeNull()
      expect(fileRow!.textContent).toContain('notes.md')
      expect(fileRow!.hasAttribute('data-dswf-ov-spec-file-open')).toBe(true)
    })

    // 读取路径闭环锚（评审 D 观察②）：文件 rel 由 listDir 所列同一 dirRel 派生
    //（joinSpecFileRel），onOpenDoc 收到的 rel 与 spec-tab 文档行 doc.relPath 同一
    // relPath 空间——docs.read 按该 rel 解析（canonical(forge_dir) 派生同源，见 spec-tab.tsx 判定留痕）。
    it('查看通道不分流：html/图片/无扩展名文件全部 → onOpenDoc（官方渠道按后缀选渲染器）；零 openExternal 入口', async () => {
      const onOpenDoc = vi.fn()
      const host = await renderSpecTab({
        makeSpecsClient: specsClientOf(
          async () => CARDS,
          async () => DOC_DETAIL,
        ),
        makeRpc: rpcStubOf({
          entries: [
            {
              name: 'prototype.html',
              path: 'Z:/ws/.forge/specs/spec-a/prototype.html',
            },
            { name: 'logo.png', path: 'Z:/ws/.forge/specs/spec-a/logo.png' },
            { name: 'data.bin', path: 'Z:/ws/.forge/specs/spec-a/data.bin' },
          ],
        }),
        onOpenDoc,
      })
      const toggle = host.querySelector<HTMLButtonElement>(
        '[data-dswf-ov-spec-toggle="spec-a"]',
      )
      await act(async () => {
        toggle!.click()
      })
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0)
        })
      })
      expect(
        host.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/logo.png"]',
        )?.textContent,
      ).toContain('logo.png')
      expect(
        host.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/data.bin"]',
        )?.textContent,
      ).toContain('data.bin')
      // 每个文件行都是「查看」→ onOpenDoc；不存在另一路入口
      expect(host.querySelector('[data-dswf-ov-spec-file-external]')).toBeNull()
      expect(
        host.querySelector(
          '[data-dswf-ov-spec-file=".forge/specs/spec-a/logo.png"]',
        )?.textContent,
      ).not.toContain('在编辑器中打开')
      for (const rel of ['prototype.html', 'logo.png', 'data.bin']) {
        await act(async () => {
          host
            .querySelector<HTMLButtonElement>(
              `[data-dswf-ov-spec-file-open=".forge/specs/spec-a/${rel}"]`,
            )!
            .click()
        })
      }
      // bug 8196003a：上抛 forgeDir 基准 rel（剥 `.forge/` 前缀）
      expect(onOpenDoc.mock.calls.map((call) => call[0])).toEqual([
        'specs/spec-a/prototype.html',
        'specs/spec-a/logo.png',
        'specs/spec-a/data.bin',
      ])
    })

    it('源码零 forge:docs/openExternal 依赖（官方宿主无此通道——原回退触发即忘 = 点击无反应）', () => {
      const src = readFileSync(
        join(import.meta.dirname, 'spec-tab.tsx'),
        'utf8',
      )
      expect(src).not.toMatch(/openExternal/)
    })

    it('目录列举失败 = fail-soft 单行降级 + diag 留痕（元数据区不阻断）', async () => {
      const diags: string[] = []
      installForgeRemoteFace(
        () => undefined,
        (line) => diags.push(line),
      )
      const host = await renderWithFiles({ failListDir: true })
      expect(
        host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')?.textContent,
      ).toContain('目录列举失败')
      expect(
        host.querySelector('[data-dswf-ov-spec-meta="spec-a"]'),
      ).not.toBeNull() // 元数据区照常
      expect(diags.some((line) => line.includes('spec 目录列举失败'))).toBe(
        true,
      )
    })

    it('workspaceRoot 解析缺席（facts null）= 同 fail-soft 单行降级', async () => {
      const host = await renderWithFiles({ root: null })
      expect(
        host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')?.textContent,
      ).toContain('目录列举失败')
    })

    it('悬空 doc = 零目录列举（本体行悬空态现状不动）', async () => {
      const DANGLING: SpecDetailDto = {
        ...CARDS[0]!,
        goals: [],
        doc: { relPath: '.forge/specs/spec-a/spec.md', dangling: true },
      }
      let listDirCalls = 0
      const host = await renderSpecTab({
        makeSpecsClient: specsClientOf(
          async () => CARDS,
          async () => DANGLING,
        ),
        makeRpc: () => ({
          fs: {
            listDir: () => {
              listDirCalls += 1
              return Promise.resolve({
                path: '',
                parentPath: null,
                entries: [],
              })
            },
          },
          dirs: {
            facts: () =>
              Promise.resolve([
                { dirKey: 'workspaceRoot', dir: 'Z:/ws', description: '' },
              ]),
          },
        }),
        onOpenDoc: () => {},
      })
      const toggle = host.querySelector<HTMLButtonElement>(
        '[data-dswf-ov-spec-toggle="spec-a"]',
      )
      await act(async () => {
        toggle!.click()
      })
      await act(async () => {
        await Promise.resolve()
      })
      expect(
        host.querySelector('[data-dswf-ov-spec-docs="spec-a"]')!.textContent,
      ).toContain('文档（1 篇）')
      expect(
        host.querySelector('[data-dswf-ov-spec-doc-open]')!.textContent,
      ).toContain('悬空')
      expect(listDirCalls).toBe(0)
    })
  })

  it('状态流转钮：有出边行呈现 / 终态（completed）不呈现；点击开对话框（官方 Modal）', async () => {
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => [
          ...CARDS,
          card({ slug: 'spec-done', specStatus: 'completed' }),
        ],
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(
      host.querySelector('[data-dswf-ov-spec-advance="spec-a"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-dswf-ov-spec-advance="spec-done"]'),
    ).toBeNull()
    expect(host.querySelector('[data-dswf-ov-std]')).toBeNull()
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-advance="spec-a"]',
        )!
        .click()
    })
    const dialog = document.body.querySelector('[data-dswf-ov-std]')
    expect(dialog).not.toBeNull()
    // draft 仅一条出边 → 目标态 = 送审中；无 note 必填（官方 Menu 锚钮直出当前目标态）
    expect(
      document.body
        .querySelector('[data-dswf-ov-std-to]')
        ?.getAttribute('data-dswf-ov-std-to'),
    ).toBe('awaiting_approval')
  })

  it('状态流转：确认 = forgeSpecs.transition（actor 归 host 缺省 ui）→ 关闭对话框 + 清单重拉', async () => {
    const calls: unknown[] = []
    let lists = 0
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => {
          lists += 1
          return CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
        async (q) => {
          calls.push(q)
          return { slug: q.slug, specStatus: q.to }
        },
      ),
    })
    expect(lists).toBe(1)
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-advance="spec-a"]',
        )!
        .click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(calls).toEqual([
      { projectId: 'p1', slug: 'spec-a', to: 'awaiting_approval' },
    ])
    expect(document.body.querySelector('[data-dswf-ov-std]')).toBeNull()
    expect(lists).toBe(2)
  })

  it('驳回/退回边 note 必填：空因拒绝留场（零 transition 调用）；填写后放行并携带 note', async () => {
    const calls: unknown[] = []
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => [
          card({ slug: 'spec-r', specStatus: 'awaiting_acceptance' }),
        ],
        async () => ({ ...CARDS[0]!, goals: [] }),
        async (q) => {
          calls.push(q)
          return { slug: q.slug, specStatus: q.to }
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-advance="spec-r"]',
        )!
        .click()
    })
    // 缺省目标 = 首项 completed（human-only 验收边）；展开官方下拉切到退回边 in_progress → note 必填
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-to]')!
        .click()
    })
    const inProgressRow = [
      ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((el) => el.textContent?.includes('进行中'))
    await act(async () => {
      inProgressRow!.click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    expect(calls).toEqual([])
    expect(
      document.body
        .querySelector('[data-dswf-ov-std-error]')
        ?.getAttribute('data-dswf-ov-std-error'),
    ).toBe('note-required')
    const note = document.body.querySelector(
      '[data-dswf-ov-std-note]',
    ) as HTMLTextAreaElement
    // 受控输入模拟：取原型链上的原生 value setter（跳过实例上 React 值追踪器的同名描述符）再派发事件
    const valueSetterOf = (el: Element): ((v: string) => void) => {
      let proto: object | null = Object.getPrototypeOf(el) as object | null
      while (proto !== null) {
        const desc = Object.getOwnPropertyDescriptor(proto, 'value')
        if (desc?.set !== undefined) return (v) => desc.set!.call(el, v)
        proto = Object.getPrototypeOf(proto) as object | null
      }
      throw new Error('value setter 缺席')
    }
    await act(async () => {
      valueSetterOf(note)('  AC-2 证据不足  ')
      note.dispatchEvent(new Event('input', { bubbles: true }))
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    expect(calls).toEqual([
      {
        projectId: 'p1',
        slug: 'spec-r',
        to: 'in_progress',
        note: 'AC-2 证据不足',
      },
    ])
  })

  it('transition 失败 = 对话框留场 rpc 错误 + diag 留痕', async () => {
    const diags: string[] = []
    installForgeRemoteFace(
      () => undefined,
      (line) => diags.push(line),
    )
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => ({ ...CARDS[0]!, goals: [] }),
        async () => {
          throw new Error('状态机拒绝')
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-advance="spec-a"]',
        )!
        .click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(
      document.body
        .querySelector('[data-dswf-ov-std-error]')
        ?.getAttribute('data-dswf-ov-std-error'),
    ).toBe('rpc')
    expect(
      diags.some((line) => line.includes('forgeSpecs/transition 失败')),
    ).toBe(true)
  })

  it('删除钮可见性（AC-1/AC-2）：draft/discarded 呈现且位于「流转」之后；其余态不渲染', async () => {
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => [
          card({ slug: 'spec-draft', specStatus: 'draft' }),
          card({ slug: 'spec-discarded', specStatus: 'discarded' }),
          card({ slug: 'spec-appr', specStatus: 'awaiting_approval' }),
          card({ slug: 'spec-prog', specStatus: 'in_progress' }),
          card({ slug: 'spec-acc', specStatus: 'awaiting_acceptance' }),
          card({ slug: 'spec-done', specStatus: 'completed' }),
        ],
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(
      host.querySelector('[data-dswf-ov-spec-delete="spec-draft"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-dswf-ov-spec-delete="spec-discarded"]'),
    ).not.toBeNull()
    for (const slug of ['spec-appr', 'spec-prog', 'spec-acc', 'spec-done']) {
      expect(
        host.querySelector(`[data-dswf-ov-spec-delete="${slug}"]`),
      ).toBeNull()
    }
    // 同族文字钮（不混排图标钮）+ 官方 Tooltip 文案 + 位置在「流转」之后
    const del = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spec-delete="spec-draft"]',
    )!
    expect(del.textContent).toBe('删除')
    expect(del.className).toContain('dswf-ov-act')
    const siblings = [...del.closest('.dswf-ov-parent')!.children]
    expect(siblings.findIndex((el) => el.contains(del))).toBeGreaterThan(
      siblings.findIndex((el) =>
        el.contains(
          host.querySelector('[data-dswf-ov-spec-advance="spec-draft"]')!,
        ),
      ),
    )
  })

  it('纯投影 specDeleteAvailable：draft/discarded 放行、其余态封闭拒绝', () => {
    expect(specDeleteAvailable('draft')).toBe(true)
    expect(specDeleteAvailable('discarded')).toBe(true)
    for (const status of [
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
      'completed',
    ]) {
      expect(specDeleteAvailable(status)).toBe(false)
    }
  })

  it('点击删除先弹确认框（AC-3）：标题/正文含标题与 slug；取消 → 零删除调用、清单不重拉、弹框关', async () => {
    const calls: unknown[] = []
    let lists = 0
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => {
          lists += 1
          return CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
        undefined,
        async (q) => {
          calls.push(q)
          return { docRelPaths: [] }
        },
      ),
    })
    expect(lists).toBe(1)
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).toBeNull()
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-delete="spec-a"]',
        )!
        .click()
    })
    const dialog = document.body.querySelector('[data-dswf-ov-sdel]')
    expect(dialog).not.toBeNull()
    expect(document.body.textContent).toContain('删除 spec')
    expect(dialog!.textContent).toContain('标题 spec-a')
    expect(dialog!.textContent).toContain('spec-a')
    expect(dialog!.textContent).toContain('不可恢复')
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-sdel-cancel]')!
        .click()
    })
    // 取消 = 零删除 + 清单不重拉 + spec 行不变
    expect(calls).toEqual([])
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).toBeNull()
    expect(lists).toBe(1)
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-a"]'),
    ).not.toBeNull()
  })

  it('确认删除：forgeSpecs.deleteSpec（projectId+slug）→ 弹框关 + 清单重拉 + 行消失', async () => {
    const calls: unknown[] = []
    let lists = 0
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => {
          lists += 1
          return lists === 1 ? CARDS : [CARDS[1]!]
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
        undefined,
        async (q) => {
          calls.push(q)
          return { docRelPaths: ['.forge/specs/spec-a/spec.md'] }
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-delete="spec-a"]',
        )!
        .click()
    })
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).not.toBeNull()
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-sdel-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(calls).toEqual([{ projectId: 'p1', slug: 'spec-a' }])
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).toBeNull()
    expect(lists).toBe(2)
    expect(host.querySelector('[data-dswf-ov-spec-parent="spec-a"]')).toBeNull()
  })

  it('任务卡守卫拒绝（ERR_SPEC_TASK_CARDS_PRESENT）→ 弹框留场 + 错误条 + diag 留痕', async () => {
    const diags: string[] = []
    installForgeRemoteFace(
      () => undefined,
      (line) => diags.push(line),
    )
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => ({ ...CARDS[0]!, goals: [] }),
        undefined,
        async () => {
          throw new RpcClientError({
            code: 'ERR_SPEC_TASK_CARDS_PRESENT',
            message: '该 spec 容器下仍有任务卡',
            details: { cardCount: 3 },
          })
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-delete="spec-a"]',
        )!
        .click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-sdel-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    // 确认框留场（不关闭）+ 错误条
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).not.toBeNull()
    expect(
      document.body
        .querySelector('[data-dswf-ov-sdel-error]')
        ?.getAttribute('data-dswf-ov-sdel-error'),
    ).toBe('task-cards')
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('删除被拒绝')
    expect(
      diags.some((line) => line.includes('forgeSpecs/deleteSpec 失败')),
    ).toBe(true)
  })

  it('其余 rpc 失败 → 同口径弹框留场 + 通用错误条', async () => {
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async () => CARDS,
        async () => ({ ...CARDS[0]!, goals: [] }),
        undefined,
        async () => {
          throw new Error('通道断裂')
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-delete="spec-a"]',
        )!
        .click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-sdel-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).not.toBeNull()
    expect(
      document.body
        .querySelector('[data-dswf-ov-sdel-error]')
        ?.getAttribute('data-dswf-ov-sdel-error'),
    ).toBe('rpc')
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('删除失败')
  })

  it('子 tab 显示名（1.2）：OVERVIEW_SUBTABS spec 位 label = “Spec”（键与锚不变）', async () => {
    const { OVERVIEW_SUBTABS } = await import('./overview-model.js')
    expect(OVERVIEW_SUBTABS.find((t) => t.value === 'spec')?.label).toBe('Spec')
  })

  // ── 已废弃筛选视图（spec-discard-and-delete 24——单值互斥、服务端承载）──

  const DISCARDED: readonly SpecCardDto[] = [
    card({ slug: 'spec-gone', specStatus: 'discarded' }),
  ]

  it('AC-1 默认视图：list 请求不带 statusFilter（服务端默认不含 discarded），返回无 discarded 行即不呈现', async () => {
    const requests: unknown[] = []
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async (q) => {
          requests.push(q)
          // 服务端默认过滤形态：只回非 discarded 行（含 discarded 也属服务端违约——UI 不额外滤）
          return CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    expect(requests).toEqual([{ projectId: 'p1' }])
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-a"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-gone"]'),
    ).toBeNull()
    const chip = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spchip="discarded"]',
    )
    expect(chip?.getAttribute('aria-pressed')).toBe('false')
  })

  it('AC-2 点「已废弃」chip → 重取带 statusFilter=discarded + chip 高亮 + 行 Tag 已废弃；再点回默认', async () => {
    const requests: unknown[] = []
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async (q) => {
          requests.push(q)
          return q.statusFilter === 'discarded' ? DISCARDED : CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-dswf-ov-spchip="discarded"]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    // 重取请求带 statusFilter=discarded（服务端承载）；默认视图行不在
    expect(requests[1]).toEqual({ projectId: 'p1', statusFilter: 'discarded' })
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-gone"]'),
    ).not.toBeNull()
    expect(host.querySelector('[data-dswf-ov-spec-parent="spec-a"]')).toBeNull()
    // chip 高亮 + 重置入口呈现
    const chip = host.querySelector<HTMLButtonElement>(
      '[data-dswf-ov-spchip="discarded"]',
    )
    expect(chip?.getAttribute('aria-pressed')).toBe('true')
    expect(chip?.className).toContain('is-on')
    expect(host.querySelector('[data-dswf-ov-spchip-clear]')).not.toBeNull()
    // 行状态 Tag = 已废弃（quiet tone——ui.md §5；tone 形由 SPEC_STATUS_TAG_TONE 单源）
    const tag = host
      .querySelector('[data-dswf-ov-spec-parent="spec-gone"]')!
      .querySelector('.dswf-ov-parent-chip')!
    expect(tag.textContent).toBe('已废弃')
    // 再点 = 回默认视图（单值互斥 toggle）
    await act(async () => {
      chip!.click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(requests[2]).toEqual({ projectId: 'p1' })
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-a"]'),
    ).not.toBeNull()
  })

  it('已废弃视图点「✕ 重置」回默认请求；空态命中「暂无已废弃的 spec」文案（ui.md §4.3）', async () => {
    const requests: unknown[] = []
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async (q) => {
          requests.push(q)
          return q.statusFilter === 'discarded' ? [] : CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-dswf-ov-spchip="discarded"]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(host.textContent).toContain('暂无已废弃的 spec')
    expect(host.textContent).toContain(
      '在默认视图选中 spec 点「流转」→「已废弃」可将其移入此处',
    )
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-dswf-ov-spchip-clear]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(requests[2]).toEqual({ projectId: 'p1' })
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-a"]'),
    ).not.toBeNull()
  })

  it('AC-3 已废弃视图确认删除 → 重取仍带 statusFilter=discarded + 行消失（清单重取联动）', async () => {
    const requests: unknown[] = []
    let deleted = false
    const host = await renderSpecTab({
      makeSpecsClient: specsClientOf(
        async (q) => {
          requests.push(q)
          return q.statusFilter === 'discarded'
            ? deleted
              ? []
              : DISCARDED
            : CARDS
        },
        async () => ({ ...CARDS[0]!, goals: [] }),
        undefined,
        async () => {
          deleted = true
          return { docRelPaths: [] }
        },
      ),
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-dswf-ov-spchip="discarded"]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-dswf-ov-spec-delete="spec-gone"]',
        )!
        .click()
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-sdel-confirm]')!
        .click()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.body.querySelector('[data-dswf-ov-sdel]')).toBeNull()
    // 重取保持已废弃视图（statusFilter=discarded 不被删除重置）
    expect(requests[requests.length - 1]).toEqual({
      projectId: 'p1',
      statusFilter: 'discarded',
    })
    expect(
      host.querySelector('[data-dswf-ov-spec-parent="spec-gone"]'),
    ).toBeNull()
    expect(host.textContent).toContain('暂无已废弃的 spec')
  })
})

describe('SPEC_STATUS_LABELS（七态封闭）', () => {
  it('七键封闭 + 中文词汇逐键', () => {
    expect(Object.keys(SPEC_STATUS_LABELS).sort()).toEqual(
      [...SPEC_STATUSES].sort(),
    )
    expect(SPEC_STATUS_LABELS.awaiting_approval).toBe('送审中')
    expect(SPEC_STATUS_LABELS.awaiting_acceptance).toBe('待验收')
    expect(SPEC_STATUS_LABELS.discarded).toBe('已废弃')
  })
})
