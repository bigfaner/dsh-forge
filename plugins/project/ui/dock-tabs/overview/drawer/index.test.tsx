// 1.45 随 dock tab 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 任务详情弹窗单测 —— m3.1 D21 弹窗壳（标题栏拖移/左右缘拖宽锚 + 关闭锚）+ 两分块结构 /
// 折叠就地更新（aria + 类位）/ 装载壳（fetch 唯一通道 + 关闭不渲染 + 首帧骨架）。
// 渲染面 = renderToStaticMarkup（仓库形制）；拖拽/键盘/Esc 的 DOM 事件链 = 装配 + e2e 面
// （纯数学面已归 collapse.test——缘侧对侧锚定 + 位置钳制）。
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TASK_TYPES } from '@dsh-forge/lib-api/labels'
import {
  type TaskDetail,
  type TaskDetailQuery,
  type TaskRecordEntry,
} from '@dsh-forge/lib-api/dto/forge'
import { RpcClientError } from '../../rpc-channels.js'
import type { ForgeRpcClient } from '../../rpc-channels.js'
import { detailFixture } from './detail-model.test.js'
import {
  DRAWER_WIDTH_DEFAULT,
  initialDrawerCollapse,
  toggleDrawerSection,
} from './collapse.js'
import {
  TaskDrawer,
  TaskDrawerBody,
  drawerBodySections,
  fetchTaskDetail,
  sessionTitleOfOrId,
  taskFailureInputOf,
} from './index.js'
import { sessionJumpHandler, taskGoalOf } from './detail-model.js'
import { taskFailureDiagToast } from '../task-tab/DiagToast.js'
import { docsRootOf, formatDiagMessage } from '../message-format.js'

const NOOP = (): void => {}
const NOW = Date.parse('2026-10-06T12:00:00.000Z')
/** 起始位样本（装载壳注入面——真实值归 mount 效应 defaultDrawerPosition） */
const POSITION = { left: 740, top: 140 }

/** 基准记录链（add → claim → submit——completed 任务全织入面） */
const RECORDS: readonly TaskRecordEntry[] = [
  { verb: 'add', actor: 'plugin-tool', createdAt: '2026-10-01T09:14:00.000Z' },
  {
    verb: 'claim',
    actor: 'plugin-tool',
    createdAt: '2026-10-04T14:02:00.000Z',
    digest: 'd3f92a71',
    sessionId: 's1',
  },
  {
    verb: 'submit',
    actor: 'plugin-tool',
    createdAt: '2026-10-04T16:00:00.000Z',
    summary: 'gate 全过',
    files: ['a.ts'],
    commitHash: 'a1b2c3d4',
    gate: { compile: true, fmt: true, lint: true, test: true, coverage: 0.61 },
    sessionId: 's1-1',
  },
]

/** 基准 props（completed coding 任务——完整形态[expanded] 两块全展开；D22 简要面独立组覆写） */
function bodyProps(
  overrides: Partial<Parameters<typeof TaskDrawerBody>[0]> = {},
) {
  return {
    detail: detailFixture({ records: [...RECORDS] }),
    width: DRAWER_WIDTH_DEFAULT,
    position: POSITION,
    collapsed: initialDrawerCollapse(),
    expanded: true,
    onToggleForm: NOOP,
    onClose: NOOP,
    onToggleSection: NOOP,
    onOpenDoc: NOOP,
    onResetWidth: NOOP,
    onStepWidth: NOOP,
    onDragStart: NOOP,
    onDragMove: NOOP,
    onDragEnd: NOOP,
    diagResult: undefined,
    onDiagDismiss: NOOP,
    now: NOW,
    ...overrides,
  }
}

describe('TaskDrawerBody · 通用区（AC1）', () => {
  it('结构：✕ 关闭右端 + 任务键 + 中文状态标签 + 标题 + kv 标签行 `{key} : {value}`', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('data-dswf-td-drawer=""')
    expect(html).toContain('data-dswf-td-close') // ✕ 在头部行尾（spacer 之后）
    expect(html).toContain('dswf-td-key">2.4<') // S3：弹窗头 = 编号 chip（去 slug 前缀）
    expect(html).toContain('已完成')
    expect(html).toContain('plugin-forge tool 半身对接')
    expect(html).toContain('data-dswf-td-kv=""')
    // chip 内部格式 {key} : {value}（分隔段在场）
    expect(html).toContain('类别')
    expect(html).toContain('coding-feature')
    expect(html).toContain('优先级')
    expect(html).toContain('P0')
    expect(html).toContain('预估耗时')
    expect(html).toContain('4h')
    expect(html).toContain('实际耗时')
    expect(html).toContain('2h31m')
    expect(html).toContain('复杂度')
    expect(html).toContain('高')
  })

  it('关闭钮在头部最右（✕ 之前有 spacer 推至右缘——DOM 序断言）', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    const spacerAt = html.indexOf('dswf-td-spacer')
    const closeAt = html.indexOf('data-dswf-td-close')
    expect(spacerAt).toBeGreaterThan(0)
    expect(closeAt).toBeGreaterThan(spacerAt)
  })

  it('影响 chip（breaking）：⚠ breaking 红档；非 breaking 不显', () => {
    const breaking = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ detail: detailFixture({ breaking: true }) })),
    )
    expect(breaking).toContain('影响')
    expect(breaking).toContain('⚠ breaking')
    expect(breaking).toContain('dswf-td-kv-breaking')
    const calm = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(calm).not.toContain('影响')
  })

  it('类别 chip 着类别色（族类 class 在场——CSS 令牌映射位）', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('dswf-td-cat-coding')
  })
})

describe('TaskDrawerBody · D22 简要形态（默认 440——键+tag+标题+概要；完整块零渲染）', () => {
  it('概要四行在场：所属（代码体色）/ 类型（类型 · 优先级）/ 前置（键）/ 挂接会话（sessionIds）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          expanded: false,
          detail: detailFixture({
            records: [...RECORDS],
            sessions: [
              {
                taskId: 't-1',
                slug: 'm2-pipeline',
                localId: '2.4',
                title: 'plugin-forge tool 半身对接',
                taskStatus: 'completed',
                sessionId: 's-dispatch',
                source: 'link',
              },
              {
                taskId: 't-1',
                slug: 'm2-pipeline',
                localId: '2.4',
                title: 'plugin-forge tool 半身对接',
                taskStatus: 'completed',
                sessionId: 's-worker',
                source: 'record',
              },
            ],
          }),
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-brief=""')
    expect(html).toContain('所属')
    expect(html).toContain('dswf-td-bv is-code') // 所属值代码体色（原型 t-code 同位）
    expect(html).toContain('类型')
    expect(html).toContain('coding-feature · P0')
    expect(html).toContain('前置')
    expect(html).toContain('data-dswf-td-prereq="2.3"') // S3：前置只显编号
    expect(html).toContain('挂接会话')
    expect(html).toContain('s-dispatch、s-worker')
  })

  it('空值占位：无前置/无挂接 → —（不空行）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ expanded: false })),
    )
    const briefAt = html.indexOf('data-dswf-td-brief')
    const brief = html.slice(briefAt)
    expect(brief).toContain('前置')
    expect(brief).toContain('—')
    expect(brief).toContain('挂接会话')
  })

  it('完整块零渲染（简要 = 无分块/kv 标签行/目标/现状条/事件流——原型「简要形态不含完整块」）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ expanded: false })),
    )
    expect(html).not.toContain('data-dswf-td-sect="content"')
    expect(html).not.toContain('data-dswf-td-sect="timeline"')
    expect(html).not.toContain('data-dswf-td-kv=""')
    expect(html).not.toContain('data-dswf-td-goal=""')
    expect(html).not.toContain('data-dswf-td-now=""')
    expect(html).not.toContain('data-dswf-td-ev-verb')
    expect(html).not.toContain('验收标准')
  })

  it('键+tag+标题+概要共存：头部（键/tag）→ 标题行 → 简要体（DOM 序）+ 脚行转移入口照常在场', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ expanded: false })),
    )
    const keyAt = html.indexOf('dswf-td-key">2.4<')
    const tagAt = html.indexOf('已完成')
    const titleAt = html.indexOf('plugin-forge tool 半身对接')
    const briefAt = html.indexOf('data-dswf-td-brief')
    expect(keyAt).toBeGreaterThan(-1)
    expect(tagAt).toBeGreaterThan(keyAt)
    expect(titleAt).toBeGreaterThan(tagAt)
    expect(briefAt).toBeGreaterThan(titleAt)
    expect(html).toContain('data-dswf-td-trans=""') // 脚行动作区两形态共享
  })

  it('形态值锚：data-dswf-td-form = brief|full（装载壳展开态投影）', () => {
    expect(
      renderToStaticMarkup(TaskDrawerBody(bodyProps({ expanded: false }))),
    ).toContain('data-dswf-td-form="brief"')
    expect(renderToStaticMarkup(TaskDrawerBody(bodyProps()))).toContain(
      'data-dswf-td-form="full"',
    )
  })
})

describe('TaskDrawerBody · D22 ⤢/⤡ 翻转钮（两形态共享头部）', () => {
  it('翻转钮在场（标题栏内 ✕ 之左）+ aria-pressed 随形态翻转 + 零 Tooltip 退役锚（D37 控件自释——原 D30 官方 Tooltip 断言更替非删除）', () => {
    const brief = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ expanded: false })),
    )
    expect(brief).toContain('data-dswf-td-expand=""')
    expect(brief).toContain('aria-pressed="false"')
    expect(brief).not.toContain('title=') // D30 原生 title 反断言保留
    expect(brief).not.toContain('收起为简要信息') // D37：⤢ 翻转钮控件自释零 Tooltip——两态由 aria-pressed 承载（更替非删除）
    expect(brief).not.toContain('关闭（Esc）') // D37：✕ 关闭钮控件自释零 Tooltip——Esc 层序机制自释（更替非删除）
    const expandAt = brief.indexOf('data-dswf-td-expand')
    const closeAt = brief.indexOf('data-dswf-td-close')
    expect(expandAt).toBeGreaterThan(-1)
    expect(closeAt).toBeGreaterThan(expandAt)
    const full = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(full).toContain('aria-pressed="true"')
  })

  it('S3 两图形随态翻转（dockkit PanelChrome 对齐）：简要态 = FullscreenGlyph（填充四角）、完整态 = ExitFullscreenGlyph（描边括弧）；✕ 之左 DOM 序不变', () => {
    // 简要态：填充四角 = fill="currentColor" 单 path（无 stroke path）
    const brief = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ expanded: false })),
    )
    const briefExpand = brief.slice(
      brief.indexOf('data-dswf-td-expand'),
      brief.indexOf('data-dswf-td-close'),
    )
    expect(briefExpand).toContain(
      '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">',
    )
    expect(briefExpand).toContain('fill="currentColor"')
    expect(briefExpand).toContain('M2.33203 10.4054V13.1681') // FullscreenGlyph 填充四角 path 直拷锚
    expect(briefExpand).not.toContain('stroke="currentColor"')
    // 完整态：描边括弧 = 两条 stroke path（fill path 不在场）
    const full = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    const fullExpand = full.slice(
      full.indexOf('data-dswf-td-expand'),
      full.indexOf('data-dswf-td-close'),
    )
    expect(fullExpand).toContain('M9 2.5V6C9 6.26522') // ExitFullscreenGlyph 描边括弧 path 直拷锚
    expect(fullExpand).toContain('M7 13.5V10C7 9.73478')
    expect(fullExpand).toContain('stroke="currentColor"')
    expect(fullExpand).not.toContain('fill="currentColor"')
    // aria-pressed 两态与 ✕ 之左 DOM 序不变（D37 口径零回归）
    expect(fullExpand).toContain('aria-pressed="true"')
    expect(full.indexOf('data-dswf-td-close')).toBeGreaterThan(
      full.indexOf('data-dswf-td-expand'),
    )
  })

  it('完整形态 = 1.2 全量内容平移：现状条 + kv 六项 + 目标/结果 + 类型模板段 + 覆盖率 + 备注 + 时间线', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            records: [...RECORDS],
            vars: {
              note: 'fix-1 记账',
              scope: '["a.ts"]',
              acceptance: '["单测全绿"]',
            },
          }),
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-now=""') // 现状条
    expect(html).toContain('data-dswf-td-kv=""') // kv 标签行（六项承重）
    expect(html).toContain('实际耗时') // 六项之实际耗时（kv 承重项）
    expect(html).toContain('data-dswf-td-goal=""') // 目标（八段）
    expect(html).toContain('改动范围') // 范围（八段——vars.scope）
    expect(html).toContain('验收标准') // 验收（八段——vars.acceptance）
    expect(html).toContain('data-dswf-td-result=""') // 结果
    expect(html).toContain('data-dswf-td-cov=""') // 覆盖率条（预期标记 + 达标判定）
    expect(html).toContain('data-dswf-td-note=""') // 备注（八段置底）
    expect(html).toContain('data-dswf-td-ev-verb="submit"') // verb 分色时间线
  })
})

describe('TaskDrawerBody · 两分块与折叠（AC1/AC2）', () => {
  it('两分块在场：块一 任务内容（目标/结果 + 模板 + 覆盖率 + 备注）、块二 时间线（现状条 + 事件流）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            records: [...RECORDS],
            vars: { note: 'fix-1 记账' },
          }),
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-sect="content"')
    expect(html).toContain('data-dswf-td-sect="timeline"')
    expect(html).toContain('任务内容')
    expect(html).toContain('时间线')
    expect(html).toContain('data-dswf-td-goal=""')
    expect(html).toContain('data-dswf-td-result=""')
    expect(html).toContain('data-dswf-td-cov=""')
    expect(html).toContain('data-dswf-td-note=""')
    expect(html).toContain('data-dswf-td-now=""')
    expect(html).toContain('data-dswf-td-ev-verb="submit"')
    // 时间线块头计数 hint
    expect(html).toContain('3 条')
  })

  it('块标题视觉区分与层次阶梯类位：底色条块头 + 主色加粗 + 子标题/键标签加粗类', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('dswf-td-sect-title') // 块头标题（13/600 主色——CSS 承载）
    expect(html).toContain('dswf-td-tck') // 子标题（目标/结果/参考文档…）
    expect(html).toContain('dswf-td-kv-k') // 键标签（症状/命令…）
  })

  it('折叠就地更新类位：aria-expanded 同步 + grid 0fr/1fr 类切换 + caret 旋转（AC2）', () => {
    const open = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(open).toContain('aria-expanded="true"')
    expect(open).not.toContain('is-collapsed')
    const collapsed = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          collapsed: toggleDrawerSection(initialDrawerCollapse(), 'timeline'),
        }),
      ),
    )
    // 块体常驻 DOM（折叠仅类切换——不卸载内容）
    expect(collapsed).toContain('data-dswf-td-sect-body="timeline"')
    expect(collapsed).toContain('dswf-td-sect-body is-collapsed') // grid 0fr
    expect(collapsed).toContain('dswf-td-caret is-closed')
    // 两块 aria 独立
    const contentOpen = collapsed.indexOf('data-dswf-td-sect="content"')
    const timelineClosed = collapsed.indexOf('data-dswf-td-sect="timeline"')
    expect(collapsed.slice(contentOpen, contentOpen + 80)).toContain(
      'aria-expanded="true"',
    )
    expect(collapsed.slice(timelineClosed, timelineClosed + 80)).toContain(
      'aria-expanded="false"',
    )
  })

  it('块头 = button（Enter/Space 原生可用）；滑入动画类零在场（D21 抽屉形态退役——no-anim/animation 锚零残留）', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('<button type="button" class="dswf-td-sect"')
    expect(html).not.toContain('no-anim') // 滑入动画机零在场（CSS 锚同步退役）
  })

  it('drawerBodySections：两块 id 与标题序（块一 → 块二）', () => {
    expect(drawerBodySections()).toEqual([
      { id: 'content', title: '任务内容' },
      { id: 'timeline', title: '时间线' },
    ])
  })
})

describe('TaskDrawerBody · 目标/结果与备注（AC4 块首对行）', () => {
  it('目标/结果上下展示：标签在上、内容在下（DOM 序——标签先于内容节点）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            records: [...RECORDS],
            vars: { goal: '每工作区 forge.db 七域表落地' },
          }),
        }),
      ),
    )
    const goalLabel = html.indexOf('data-dswf-td-goal=""')
    const goalText = html.indexOf('每工作区 forge.db 七域表落地')
    const resultLabel = html.indexOf('data-dswf-td-result=""')
    const resultText = html.indexOf('gate 全过')
    expect(goalLabel).toBeGreaterThan(-1)
    expect(goalText).toBeGreaterThan(goalLabel)
    expect(resultLabel).toBeGreaterThan(goalText)
    expect(resultText).toBeGreaterThan(resultLabel)
  })
})

describe('TaskDrawerBody · 弹窗壳（D21：标题栏拖移 + 左右缘拖宽 + 关闭）', () => {
  it('宽度/位置经 style 注入（px——起始位 left/top 接管 CSS 兜底）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({ width: 560, position: { left: 200, top: 96 } }),
      ),
    )
    expect(html).toContain('width:560px')
    expect(html).toContain('left:200px')
    expect(html).toContain('top:96px')
  })

  it('左右缘手柄各一 = separator（键盘可聚焦 + 双击复位/步进锚——值 = left|right）', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('data-dswf-td-resize="left"')
    expect(html).toContain('data-dswf-td-resize="right"')
    expect(html.match(/role="separator"/g)).toHaveLength(2)
    expect(html).toContain('aria-orientation="vertical"')
    expect(html).toContain('tabindex="0"')
  })

  it('标题栏拖移锚在场（data-dswf-td-head——全窗拖移手柄）', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(html).toContain('data-dswf-td-head=""')
    const headAt = html.indexOf('data-dswf-td-head')
    const closeAt = html.indexOf('data-dswf-td-close')
    expect(headAt).toBeGreaterThan(-1)
    expect(closeAt).toBeGreaterThan(headAt) // ✕ 在标题栏内（拖移手柄同一行）
  })

  it('底部「转移状态…」入口：props 回调在场可点；缺席禁用（3.8 对话框接线位）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(bodyProps({ onTransition: NOOP })),
    )
    expect(html).toContain('data-dswf-td-trans=""')
    expect(html).toContain('转移状态…')
    const absent = renderToStaticMarkup(TaskDrawerBody(bodyProps()))
    expect(absent).toContain('disabled')
  })

  it('参考文档 chip 点击锚上抛 onOpenDoc（resolved 链接态——AC3；抽屉保持由调用方保证）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            vars: {},
            refs: [
              {
                docRel: 'docs/proposals/p/proposal.md',
                resolved: true,
                title: 'P',
              },
            ],
          }),
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-ref="docs/proposals/p/proposal.md"')
  })
})

describe('fetchTaskDetail（数据面——rpc tasks.detail 唯一通道）', () => {
  function recordingClient(impl: (q: TaskDetailQuery) => Promise<TaskDetail>): {
    client: ForgeRpcClient
    calls: string[]
  } {
    const calls: string[] = []
    const mark =
      (name: string, fn: (arg?: unknown) => Promise<unknown>) =>
      async (arg?: unknown): Promise<unknown> => {
        calls.push(name)
        return fn(arg)
      }
    return {
      calls,
      client: {
        projects: {
          register: mark('projects.register', () => Promise.resolve({})),
          list: mark('projects.list', () => Promise.resolve([])),
          get: mark('projects.get', () => Promise.resolve(null)),
          update: mark('projects.update', () => Promise.resolve({})),
          reconcile: mark('projects.reconcile', () => Promise.resolve({})),
        },
        fs: { listDir: mark('fs.listDir', () => Promise.resolve({})) },
        bugs: {
          list: mark('bugs.list', () => Promise.resolve([])),
          commitFiles: async () => [],
          fileDiff: async () => ({ diff: '' }),
        },
        knowledge: {
          browse: mark('knowledge.browse', () => Promise.resolve([])),
          listEntries: mark('knowledge.listEntries', () => Promise.resolve([])),
          entryDetail: mark('knowledge.entryDetail', () => Promise.resolve({})),
          heat: mark('knowledge.heat', () => Promise.resolve(new Map())),
          sessionRecall: mark('knowledge.sessionRecall', () =>
            Promise.resolve([]),
          ),
          entryAction: mark('knowledge.entryAction', () =>
            Promise.resolve({ results: [] }),
          ),
          recallFeedback: mark('knowledge.recallFeedback', () =>
            Promise.resolve({ results: [] }),
          ),
        },
        tasks: {
          transition: mark('tasks.transition', () => Promise.resolve({})),
          query: mark('tasks.query', () => Promise.resolve({})),
          validateFeatureTasks: mark('tasks.validateFeatureTasks', () =>
            Promise.resolve({}),
          ),
          list: mark('tasks.list', () => Promise.resolve([])),
          stats: mark('tasks.stats', () => Promise.resolve({})),
          graph: mark('tasks.graph', () => Promise.resolve({})),
          detail: mark('tasks.detail', (q) => impl(q as TaskDetailQuery)),
          sessionLinks: mark('tasks.sessionLinks', () => Promise.resolve([])),
        },
        docs: {
          read: mark('docs.read', () => Promise.resolve({})),
          openExternal: mark('docs.openExternal', () =>
            Promise.resolve(undefined),
          ),
        },
        settings: {
          get: mark('settings.get', () => Promise.resolve({})),
          set: mark('settings.set', () => Promise.resolve(undefined)),
        },
        worktree: {} as unknown as ForgeRpcClient['worktree'],
      } as ForgeRpcClient,
    }
  }

  it('唯一通道 = tasks.detail({projectId, taskId})；其余通道零调用', async () => {
    const detail = detailFixture()
    const { client, calls } = recordingClient(() => Promise.resolve(detail))
    const out = await fetchTaskDetail(client, 'p-1', 't-1')
    expect(out).toEqual({ ok: true, detail })
    expect(calls).toEqual(['tasks.detail'])
  })

  it('typed error 归一：RpcClientError → message 原样 + rpcUiState 映射（ERR_TASK_NOT_FOUND → 空态）', async () => {
    const { client } = recordingClient(() =>
      Promise.reject(
        new RpcClientError({
          code: 'ERR_TASK_NOT_FOUND',
          message: '任务未命中',
        }),
      ),
    )
    const out = await fetchTaskDetail(client, 'p-1', 'ghost')
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.error.message).toBe('任务未命中')
      expect(out.error.uiState).toBe('empty-state')
    }
  })
})

describe('TaskDrawer（装载壳——静态首帧）', () => {
  function shellClient(): ForgeRpcClient {
    const fail = (): Promise<never> =>
      Promise.reject(new Error('不应在静态渲染期调用'))
    const stub = (): Promise<never> => fail()
    return {
      projects: {
        register: stub,
        list: stub,
        get: stub,
        update: stub,
        reconcile: stub,
      },
      fs: { listDir: stub },
      knowledge: {
        browse: stub,
        listEntries: stub,
        entryDetail: stub,
        heat: stub,
        sessionRecall: stub,
        entryAction: stub,
      },
      tasks: {
        transition: stub,
        query: stub,
        validateFeatureTasks: stub,
        list: stub,
        stats: stub,
        graph: stub,
        detail: stub,
        sessionLinks: stub,
      },
      docs: { read: stub, openExternal: stub },
    } as unknown as ForgeRpcClient
  }

  it('taskId = null（关闭）→ 不渲染任何弹窗节点', () => {
    expect(
      renderToStaticMarkup(
        createElement(TaskDrawer, {
          projectId: 'p-1',
          taskId: null,
          onClose: NOOP,
          makeClient: shellClient,
        }),
      ),
    ).toBe('')
  })

  it('打开首帧（effect 未跑）= 弹窗壳 + 装载骨架 + 起始位 CSS 兜底（inline left/top 零注入——默认位归 mount 效应）', () => {
    const html = renderToStaticMarkup(
      createElement(TaskDrawer, {
        projectId: 'p-1',
        taskId: 't-1',
        onClose: NOOP,
        makeClient: shellClient,
      }),
    )
    expect(html).toContain('data-dswf-td-drawer=""')
    expect(html).toContain('data-dswf-td-head') // 标题栏拖移锚（装载面同壳）
    expect(html).toContain('data-dswf-td-resize="left"')
    expect(html).toContain('data-dswf-td-resize="right"')
    expect(html).toContain(`width:${DRAWER_WIDTH_DEFAULT}px`) // 默认宽 440（原型刻度）
    expect(html).not.toContain('left:')
    expect(html).toContain('data-dswf-td-skeleton')
    expect(html).not.toContain('data-dswf-td-sect="content"')
  })

  it('全 20类型 × 两块装配不炸（模板路由穷尽冒烟——渲染面稳健性）', () => {
    for (const type of TASK_TYPES) {
      const html = renderToStaticMarkup(
        TaskDrawerBody(
          bodyProps({ detail: detailFixture({ taskType: type }) }),
        ),
      )
      expect(html).toContain('data-dswf-td-sect="content"')
      expect(html).toContain('data-dswf-td-sect="timeline"')
    }
  })
})

// ─────────────────────────── 4.6 任务失败诊断（UF-3 v19–v21 · AC3 诊断第二路） ───────────────────────────

describe('TaskDrawerBody · 诊断失败按钮（AC3——仅 blocked/rejected；无单任务执行入口）', () => {
  it('blocked 任务 + 入口在场 → 「诊断失败」按钮呈现（foot 内、转移钮之左）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            taskStatus: 'blocked',
            blockedReason: 'fix-1 创建（block-source 单事务）',
          }),
          onDiagnoseFailure: NOOP,
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-diag="blocked"')
    expect(html).toContain('诊断失败')
    // 无单任务直接执行入口（v22 ㊳ Hard Rule）——任务行/详情零「执行」动作
    expect(html).not.toContain('>执行<')
    const diagAt = html.indexOf('data-dswf-td-diag=')
    const transAt = html.indexOf('data-dswf-td-trans')
    expect(transAt).toBeGreaterThan(diagAt)
  })

  it('rejected 任务同呈现（data 锚 = rejected）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({ taskStatus: 'rejected' }),
          onDiagnoseFailure: NOOP,
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-diag="rejected"')
  })

  it('非失败任务（completed/pending/in_progress/suspended/skipped）不呈现', () => {
    for (const status of [
      'completed',
      'pending',
      'in_progress',
      'suspended',
      'skipped',
    ] as const) {
      const html = renderToStaticMarkup(
        TaskDrawerBody(
          bodyProps({
            detail: detailFixture({ taskStatus: status }),
            onDiagnoseFailure: NOOP,
          }),
        ),
      )
      expect(html).not.toContain('data-dswf-td-diag')
    }
  })

  it('入口缺席（onStartSession 未接线）→ 按钮不呈现（SSR/非壳载体面）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({ detail: detailFixture({ taskStatus: 'blocked' }) }),
      ),
    )
    expect(html).not.toContain('诊断失败')
  })

  it('diagResult 在场 → DiagToast 渲染于按钮包裹内（fix-3① 改锚：脚行上方·右缘贴抽屉右内缘——CSS 几何面，结构不变）', () => {
    const input = taskFailureInputOf(
      detailFixture({ taskStatus: 'blocked', blockedReason: '原因' }),
    )
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            taskStatus: 'blocked',
            blockedReason: '原因',
          }),
          onDiagnoseFailure: NOOP,
          diagResult: taskFailureDiagToast(input),
        }),
      ),
    )
    expect(html).toContain('data-dswf-td-diagwrap')
    expect(html).toContain('data-dswf-tt-diagtoast="fail"')
    expect(html).not.toContain('title=') // D30：诊断失败说明归官方 Tooltip label（结构 pin tests/structure/d30）
    const toastAt = html.indexOf('data-dswf-tt-diagtoast')
    const btnAt = html.indexOf('data-dswf-td-diag=')
    expect(btnAt).toBeGreaterThan(toastAt) // toast 在钮前（absolute 贴左）
  })
})

describe('taskFailureInputOf（AC3 诊断第二路数据面——容器水化 + 原因优先级 + 记录 ≤3）', () => {
  it('feature 容器：container 水化直映（kind/slug/title/summary/phase）+ blockedReason 优先', () => {
    const detail = detailFixture({
      taskStatus: 'blocked',
      blockedReason: 'fix-1 创建（block-source 单事务）',
      records: [
        {
          verb: 'add',
          actor: 'plugin-tool',
          createdAt: '2026-10-01T09:14:00.000Z',
        },
        {
          verb: 'auto-block',
          actor: 'ui',
          createdAt: '2026-10-02T12:00:00.000Z',
          reason: 'fix-1 创建（block-source 单事务）',
        },
      ],
    })
    const input = taskFailureInputOf(detail)
    expect(input.kind).toBe('task-failure')
    expect(input.container).toEqual({
      kind: 'feature',
      slug: 'm2-pipeline',
      title: 'M2 管线',
      summary: undefined,
      phase: 'in-progress',
    })
    expect(input.taskKey).toBe('m2-pipeline/2.4')
    expect(input.taskStatus).toBe('blocked')
    expect(input.reason).toBe('fix-1 创建（block-source 单事务）')
    expect(input.records).toHaveLength(2) // 记录 ≤3（本例 2 全保）
    expect(input.records.map((record) => record.verb)).toEqual([
      'add',
      'auto-block',
    ])
    expect(input.records[1]?.note).toBe('fix-1 创建（block-source 单事务）')
    expect(input.goal).toBe(taskGoalOf(detail)) // S4：goal/taskDesc 摘要随行 → 「目标：」行
  })

  it('blockedReason 缺席 → 最近失败记录 note 兜底；记录 >3 截尾 3 条；note 缺席行无 note 键', () => {
    const records: readonly TaskRecordEntry[] = [
      {
        verb: 'add',
        actor: 'plugin-tool',
        createdAt: '2026-10-01T09:00:00.000Z',
      },
      {
        verb: 'claim',
        actor: 'plugin-tool',
        createdAt: '2026-10-01T10:00:00.000Z',
      },
      {
        verb: 'submit',
        actor: 'plugin-tool',
        createdAt: '2026-10-01T11:00:00.000Z',
        reason: 'result=blocked：用例集冲突',
      },
      {
        verb: 'auto-block',
        actor: 'ui',
        createdAt: '2026-10-01T12:00:00.000Z',
        summary: 'fix-1 创建',
      },
      {
        verb: 'transition',
        actor: 'ui',
        createdAt: '2026-10-01T13:00:00.000Z',
      },
    ]
    const input = taskFailureInputOf(
      detailFixture({ taskStatus: 'rejected', records: [...records] }),
    )
    expect(input.reason).toBe('fix-1 创建') // 末位带 note 的记录（最近）
    expect(input.records.map((r) => r.verb)).toEqual([
      'submit',
      'auto-block',
      'transition',
    ]) // 尾 3
    expect('note' in (input.records[0] as object)).toBe(true)
    expect('note' in (input.records[2] as object)).toBe(false) // 无 reason/summary → note 键缺席
  })

  it('突击提案容器（kind=proposal·无 phase 行）+ 无因无记录 → reason 兜底 —', () => {
    const detail = detailFixture({
      taskStatus: 'rejected',
      container: {
        kind: 'proposal',
        slug: 'legacy-eval-retire',
        title: '旧线 eval 退役',
      },
    })
    const input = taskFailureInputOf(detail)
    expect(input.container.kind).toBe('proposal')
    expect('phase' in input.container).toBe(false)
    expect(input.reason).toBe('—')
  })

  it('docsRoot 注入（第二参——项目行推导）：container.docsRoot 透传 → formatDiagMessage 首行 `@.forge/docs/...`；缺席 = 键缺席', () => {
    const detail = detailFixture({
      taskStatus: 'blocked',
      blockedReason: '原因',
    })
    const docsRoot = docsRootOf('Z:\\project\\dsh', 'Z:\\project\\dsh\\.forge')
    const input = taskFailureInputOf(detail, docsRoot)
    expect(input.container.docsRoot).toBe('.forge/docs')
    expect(formatDiagMessage(input).split('\n')[0]).toBe(
      '@.forge/docs/features/m2-pipeline/',
    )
    const bare = taskFailureInputOf(detail)
    expect('docsRoot' in bare.container).toBe(false)
    expect(formatDiagMessage(bare).split('\n')[0]).toBe(
      '@docs/features/m2-pipeline/',
    )
  })
})

describe('sessionTitleOfOrId 会话名回退契约（task-ui-info-density-blitz S1/SC6——fail-soft）', () => {
  it('解析器命中 = 标题；账本未命中（undefined）= 回退显示 sessionId', () => {
    const resolver = (sessionId: string): string | undefined =>
      sessionId === 's-hit' ? '登录修复' : undefined
    expect(sessionTitleOfOrId(resolver, 's-hit')).toBe('登录修复') // 命中态
    expect(sessionTitleOfOrId(resolver, 's-miss')).toBe('s-miss') // 缺席态——回退 id
  })

  it('解析器缺席（注入面漂移）= 回退显示 sessionId（fail-soft 不炸）', () => {
    expect(sessionTitleOfOrId(undefined, 's-1')).toBe('s-1')
  })
})

describe('简要形态挂接会话：名称展示 + pill 化跳会话（task-ui-info-density-blitz S1/S2 · SC1/SC2——1.2）', () => {
  const BRIEF_SESSIONS = [
    {
      taskId: 't-1',
      slug: 'm2-pipeline',
      localId: '2.4',
      title: 'plugin-forge tool 半身对接',
      taskStatus: 'completed' as const,
      sessionId: 's-dispatch',
      source: 'link' as const,
    },
    {
      taskId: 't-1',
      slug: 'm2-pipeline',
      localId: '2.4',
      title: 'plugin-forge tool 半身对接',
      taskStatus: 'completed' as const,
      sessionId: 's-worker',
      source: 'record' as const,
    },
  ]
  const RESOLVER = (sessionId: string): string | undefined =>
    sessionId === 's-dispatch' ? '登录修复' : undefined

  function briefHtml(
    overrides: Partial<Parameters<typeof TaskDrawerBody>[0]> = {},
  ): string {
    return renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          expanded: false,
          detail: detailFixture({
            records: [...RECORDS],
            sessions: BRIEF_SESSIONS,
          }),
          ...overrides,
        }),
      ),
    )
  }

  it('SC1 命中态：简要「挂接会话」行显示会话名称（解析器命中 displayTitle，非裸 id）', () => {
    const html = briefHtml({ onOpenSession: NOOP, sessionTitleOf: RESOLVER })
    expect(html).toContain('挂接会话')
    expect(html).toContain('派发⟞ 登录修复')
    expect(html).not.toContain('⟞ s-dispatch')
  })

  it('SC1 缺席态：未命中/解析器缺席 → 行值回退显示 sessionId（fail-soft）', () => {
    const miss = briefHtml({ sessionTitleOf: RESOLVER })
    expect(miss).toContain('登录修复、s-worker') // 命中名称 + 未命中回退 id（行值面）
    const noResolver = briefHtml()
    expect(noResolver).toContain('s-dispatch、s-worker') // 解析器缺席 = 纯 id（现役形制）
  })

  it('SC2 pill 化：onOpenSession 在场 = 挂接会话行 pill 按钮（data-dswf-td-sess 锚，R4 弹性换行容器）；缺席 = 非交互文本（简要区内零按钮）', () => {
    const clickable = briefHtml({
      onOpenSession: NOOP,
      sessionTitleOf: RESOLVER,
    })
    expect(clickable).toContain('data-dswf-td-sess="s-dispatch"')
    expect(clickable).toContain('data-dswf-td-sess="s-worker"')
    expect(clickable).toContain('dswf-td-bv-sess')
    const passive = briefHtml({ sessionTitleOf: RESOLVER })
    const brief = passive.slice(
      passive.indexOf('data-dswf-td-brief'),
      passive.indexOf('dswf-td-foot'),
    )
    expect(brief).not.toContain('<button')
    expect(brief).not.toContain('data-dswf-td-sess')
  })

  it('SC2 跳转语义（sessionJumpHandler——两动作一体）：跳对应会话后关弹窗；worker 子会话附库侧权威父（link 派发源）；普通 link 无父参', () => {
    const detail = detailFixture({
      records: [...RECORDS],
      sessions: BRIEF_SESSIONS,
    })
    const opened: { sessionId: string; parentSessionId?: string }[] = []
    let closes = 0
    sessionJumpHandler(
      detail,
      (sessionId, parentSessionId) => {
        opened.push({
          sessionId,
          ...(parentSessionId !== undefined ? { parentSessionId } : {}),
        })
      },
      () => {
        closes += 1
      },
      's-worker',
    )
    // worker 执行会话：附 link 派发源为权威父 + 关弹窗（先开后台）
    expect(opened).toEqual([
      { sessionId: 's-worker', parentSessionId: 's-dispatch' },
    ])
    expect(closes).toBe(1)
    sessionJumpHandler(
      detail,
      (sessionId) => {
        opened.push({ sessionId })
      },
      () => {
        closes += 1
      },
      's-dispatch',
    )
    // link 派发会话：无父参 + 关弹窗
    expect(opened[1]).toEqual({ sessionId: 's-dispatch' })
    expect(closes).toBe(2)
  })
})

describe('目标/结果多行收起展开（task-ui-visual-copy-blitz S2——收起/展开单源组件复用）', () => {
  const MULTILINE_GOAL =
    'S2 面板文本结构化展示\n第一行实现收起展开单源\n第二行结构化消费'

  it('目标行多行文本：默认收起显首行（折叠锚在场，余行不在静态标记中）', () => {
    const html = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            vars: { goal: MULTILINE_GOAL },
            records: [...RECORDS],
          }),
        }),
      ),
    )
    const goal = html.slice(
      html.indexOf('data-dswf-td-goal'),
      html.indexOf('data-dswf-td-result'),
    )
    expect(goal).toContain('data-dswf-td-fold="collapsed"')
    expect(goal).toContain('S2 面板文本结构化展示')
    expect(goal).not.toContain('第二行结构化消费')
  })

  it('目标行旧格式（taskDesc 回退链）长文本同样收起/展开生效；单行直显零折叠锚', () => {
    const legacy = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            taskDesc: '旧格式长目标第一行\n旧格式第二行',
            records: [...RECORDS],
          }),
        }),
      ),
    )
    expect(legacy).toContain('data-dswf-td-fold="collapsed"')
    expect(legacy).toContain('旧格式长目标第一行')
    const single = renderToStaticMarkup(
      TaskDrawerBody(
        bodyProps({
          detail: detailFixture({
            vars: { goal: '单行目标' },
            records: [...RECORDS],
          }),
        }),
      ),
    )
    expect(single).not.toContain('data-dswf-td-fold')
    expect(single).toContain('单行目标')
  })

  it('结果行 submitted summary 多行：收起显首行；受控展开态全文在场（pre-wrap 保留换行）', () => {
    const detail = detailFixture({
      records: [
        ...RECORDS.slice(0, 2),
        {
          verb: 'submit',
          actor: 'plugin-tool',
          createdAt: '2026-10-04T16:00:00.000Z',
          summary: MULTILINE_GOAL,
          commitHash: 'a1b2c3d4',
        },
      ],
    })
    const html = renderToStaticMarkup(TaskDrawerBody(bodyProps({ detail })))
    const result = html.slice(html.indexOf('data-dswf-td-result'))
    expect(result).toContain('✓ 已提交')
    expect(result).toContain('data-dswf-td-fold="collapsed"')
    expect(result).toContain('S2 面板文本结构化展示')
    expect(result).not.toContain('第二行结构化消费')
  })
})
