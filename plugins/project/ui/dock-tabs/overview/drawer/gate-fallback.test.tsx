// gate-task-type-retirement 补钉（bug 3fde75bc 覆盖真空）：历史 gate 行（词表外旧值）
// 在 drawer 读面的回落——简要形态类型行直渲原串 `gate` + 壳色族类回落 generic 中性；
// 时间线不含质量门现状条目（kind 'gate' 已退役）、事件流渲染零抛错。
// 渲染面 = renderToStaticMarkup（drawer/index.test.tsx、timeline.test.tsx 同形制）。
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TaskRecordEntry } from '@dsh-forge/lib-api/dto/forge'
import { detailFixture } from './detail-model.test.js'
import { DRAWER_WIDTH_DEFAULT, initialDrawerCollapse } from './collapse.js'
import { TaskDrawerBody } from './index.js'
import { TimelineEvents, TimelineNow, nowBarItems } from './timeline.js'

const NOOP = (): void => {}
const NOW = Date.parse('2026-10-06T12:00:00.000Z')
const OPEN_SESSION = (): void => {}

/** 简要形态基准 props（drawer/index.test.tsx bodyProps 同面——本文件只覆写 detail） */
function briefProps(taskType: string) {
  return {
    detail: detailFixture({ taskType, priority: undefined, records: [] }),
    width: DRAWER_WIDTH_DEFAULT,
    position: null,
    collapsed: initialDrawerCollapse(),
    expanded: false,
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
  }
}

function rec(verb: TaskRecordEntry['verb']): TaskRecordEntry {
  return { verb, actor: 'plugin-tool', createdAt: '2026-10-04T16:05:00.000Z' }
}

describe('历史 gate 行 drawer 简要行读面回落（gate 退役——词表外旧值不抛错）', () => {
  it('简要形态：类型行直渲原串 gate；抽屉壳色族类回落 generic 中性', () => {
    const html = renderToStaticMarkup(TaskDrawerBody(briefProps('gate')))
    expect(html).toContain('data-dswf-td-form="brief"')
    // 类型简要行 = 类型值原串（priority 缺席 → 无 ` · 优先级` 后缀拼接）
    expect(html).toContain('dswf-td-bv">gate</span>')
    expect(html).toContain('dswf-td-cat-generic')
  })
})

describe('历史 gate 行时间线（gate 退役——质量门现状条目已不存在）', () => {
  it('taskType=gate：现状条投影无 gate 条目；渲染不含质量门文案、不抛错', () => {
    const detail = detailFixture({
      taskType: 'gate',
      prerequisites: [],
      sessions: [
        {
          taskId: 't-1',
          slug: 'm2-pipeline',
          localId: '2.4',
          title: 'T',
          taskStatus: 'completed' as const,
          sessionId: 's1',
          source: 'link' as const,
        },
      ],
    })
    // kind 'gate' 已自 NowBarItem 联合退役——投影类型面即不含；渲染面兜底断言文案缺席
    expect(nowBarItems(detail).map((item) => item.kind as string)).toEqual([
      'sessions',
    ])
    const now = renderToStaticMarkup(
      TimelineNow({ detail, onOpenSession: OPEN_SESSION }),
    )
    expect(now).toContain('data-dswf-td-now=""')
    expect(now).not.toContain('质量门')
    const html = renderToStaticMarkup(
      TimelineEvents({
        detail: detailFixture({
          taskType: 'gate',
          records: [rec('add'), rec('submit')],
        }),
        now: NOW,
      }),
    )
    expect(html).toContain('data-dswf-td-ev-verb="submit"')
    expect(html).not.toContain('质量门')
  })
})
