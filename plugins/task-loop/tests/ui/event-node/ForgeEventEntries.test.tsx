// loop-event-delivery 1.9 · ForgeEventEntries 组件单测（renderToStaticMarkup 静态面——
// ForgeProgressNode.test 同型）：组头摘要 + 逐条行族色 + 他形零残留 + 默认展开语义。
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type {
  ForgeEventGroupData,
  ForgeEventGroupDataInput,
} from '../../../ui/event-node/forge-event-data.js'
import type { ForgeEventNodeFace } from '../../../ui/event-node/ForgeEventEntries.js'
import {
  ForgeEventEntries,
  forgeEventEntryDetail,
  forgeEventGroupSummary,
  forgeProgressDurationLabel,
} from '../../../ui/event-node/ForgeEventEntries.js'

const entryBase = {
  seq: 7,
  time: new Date(2026, 9, 24, 14, 2, 11).getTime(),
  badge: '启动',
  title: 'loop-event-delivery',
  summary: '启动 · 接续执行',
  text: '[forge·启动] 任务源: loop-event-delivery（feature）',
}

const DATA: ForgeEventGroupData = {
  key: 'm1',
  firstSeq: 7,
  lastSeq: 9,
  isLatest: true,
  entries: [
    { ...entryBase, id: 'm1' },
    {
      ...entryBase,
      id: 'm2',
      seq: 8,
      badge: '领取',
      title: '2.3 折叠条目组',
      summary: '领取 · 2.3 折叠条目组',
    },
    {
      ...entryBase,
      id: 'm3',
      seq: 9,
      badge: '阻塞',
      title: '2.3',
      summary: '阻塞 · 2.3 · 已创建修复任务',
    },
  ],
}

function nodeOf(
  data: ForgeEventGroupDataInput | undefined,
  kind = 'forge-event-group',
): ForgeEventNodeFace {
  return { kind, data }
}

describe('forgeEventGroupSummary（组头单行摘要）', () => {
  it('`forge · 任务循环事件（N）· HH:mm–HH:mm`；单条只显一个时点', () => {
    expect(forgeEventGroupSummary(DATA)).toBe(
      'forge · 任务循环事件（3）· 14:02–14:02',
    )
    expect(
      forgeEventGroupSummary({ ...DATA, entries: [DATA.entries[0]!] }),
    ).toBe('forge · 任务循环事件（1）· 14:02')
  })
})

describe('ForgeEventEntries（折叠条目组块）', () => {
  it('组头 = `[forge·调度] {source}` + 右贴计数；展开逐条行（时间/场景章/任务标题/摘要）', () => {
    const html = renderToStaticMarkup(<ForgeEventEntries node={nodeOf(DATA)} />)
    expect(html).toContain('[forge·调度] loop-event-delivery') // 来源标识（任务源行值去修饰）
    expect(html).toContain('dswf-event-entries-count') // 计数右贴位
    expect(html).toContain('3 条 · 今日 14:02–14:02')
    expect(html).not.toContain('（feature）· </b>') // 来源修饰已剥
    expect(html).toContain('14:02:11') // 条目秒级时刻
    expect(html).toContain('2.3 折叠条目组') // 任务标题
    expect(html).toContain('领取') // 剥掉 title 前缀后的徽记词 detail
    expect(html).not.toContain('领取 · 2.3 折叠条目组') // §2.5：summary 同文去重
    expect(html).toContain('data-tone="blk"') // 场景章族色（阻塞琥珀）
    expect(html).toContain('data-tone="run"') // 启动/领取 = 进行蓝
    expect(html).toContain('data-latest') // 最新组标记（默认展开语义锚）
  })
  it('任务源缺席 = 回落旧摘要串（计数并入标题，不叠贴）', () => {
    const noSource: ForgeEventGroupData = {
      ...DATA,
      entries: [{ ...DATA.entries[0]!, text: '[forge·启动] 无任务源行' }],
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(noSource)} />,
    )
    expect(html).toContain('forge · 任务循环事件（1）· 14:02')
    expect(html).not.toContain('dswf-event-entries-count')
  })
  it('loop-card-task-context 1：纯进度组 = 组头回落 `[forge·调度] {progress.sourceSlug}`；全组无来源回落旧摘要', () => {
    const noSource: ForgeEventGroupData = {
      ...DATA,
      entries: [{ ...DATA.entries[0]!, text: '[forge·启动] 无任务源行' }],
      progress: PROGRESS,
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(noSource)} />,
    )
    expect(html).toContain('[forge·调度] feat-x')
    const none: ForgeEventGroupData = { ...noSource, progress: undefined }
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(none)} />),
    ).toContain('forge · 任务循环事件（1）· 14:02')
  })
  it('他形数据 / kind 漂移 = null（官方流零残留）', () => {
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf({ key: 'x' })} />),
    ).toBe('')
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(DATA, 'other')} />),
    ).toBe('')
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(undefined)} />),
    ).toBe('')
  })
})

// ─────────────────── 1.2 循环进度卡形态 ───────────────────

const progAt = (n: number): number => new Date(2026, 9, 24, 14, n, 0).getTime()

const PROGRESS = [
  {
    seq: 3,
    sourceSlug: 'feat-x',
    verb: 'startup',
    status: 'running',
    at: progAt(1),
    note: '从头执行',
  },
  {
    seq: 4,
    sourceSlug: 'feat-x',
    verb: 'claim',
    status: 'running',
    taskKey: 'feat-x/2.3',
    taskTitle: '折叠条目组',
    at: progAt(2),
  },
  {
    seq: 9,
    sourceSlug: 'feat-x',
    verb: 'settle',
    status: 'completed',
    taskKey: 'feat-x/2.3',
    taskTitle: '折叠条目组',
    at: progAt(30), // 28 分钟跨度
  },
]

const PROGRESS_DATA: ForgeEventGroupData = {
  ...DATA,
  lastSeq: 9,
  progress: PROGRESS,
}

describe('ForgeEventEntries 循环进度卡（1.2——任务行原地更新语义的呈现面）', () => {
  it('任务行 = 标题/状态/开始/结束/耗时（事件时戳口径）；同任务键后写覆盖单行', () => {
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(PROGRESS_DATA)} />,
    )
    expect(html).toContain('折叠条目组') // 任务标题（次写 taskTitle 保留）
    expect(html).toContain('data-dswf-progress-status="completed"') // 最新态（后写覆盖）
    expect(html).toContain('14:02:00') // 开始
    expect(html).toContain('14:30:00') // 结束
    expect(html).toContain('28分0秒') // 耗时 = 结束 − 开始
    expect(html).toContain('1 任务 · 今日 14:01–14:30') // 头计数：任务数 + 进度起止范围
  })
  it('loop-card-task-context 2：任务行标题前 `#N` 弱化前缀（N = taskKey 尾段）；循环级行无前缀', () => {
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(PROGRESS_DATA)} />,
    )
    expect(html).toContain('dswf-event-entries-num') // 弱化前缀样式类
    expect(html).toContain('#2.3') // N = taskKey 尾段（feat-x/2.3）
    expect(html).toContain('dswf-event-entries-loop')
    const loopIdx = html.indexOf('dswf-event-entries-loop')
    const loopEnd = html.indexOf('dswf-event-entries-progress')
    expect(html.slice(loopIdx, loopEnd)).not.toContain('dswf-event-entries-num') // 循环级不渲染前缀
  })
  it('loop-card-task-context 3：专家键显示于标题与状态徽标之间；旧事件（无 expertKey）不显示零报错', () => {
    const withExpert: ForgeEventGroupData = {
      ...DATA,
      progress: [{ ...PROGRESS[1]!, expertKey: 'squad/dev' }],
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(withExpert)} />,
    )
    expect(html).toContain('squad/dev')
    const textIdx = html.indexOf('折叠条目组')
    const expertIdx = html.indexOf('squad/dev')
    const badgeIdx = html.indexOf('data-tone="run"')
    expect(expertIdx).toBeGreaterThan(textIdx)
    expect(badgeIdx).toBeGreaterThan(expertIdx)
    const legacy: ForgeEventGroupData = { ...DATA, progress: [PROGRESS[1]!] }
    expect(() =>
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(legacy)} />),
    ).not.toThrow()
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(legacy)} />),
    ).not.toContain('squad/dev')
  })
  it('bug 6a3ccc4d：纯 progress 组计数 = 卡内渲染行数（progress 行计入——（0）不再出现）', () => {
    const pure: ForgeEventGroupData = { ...PROGRESS_DATA, entries: [] }
    expect(forgeEventGroupSummary(pure)).toContain('（2）') // 循环行 1 + 任务行 1（同任务键后写覆盖单行）
    expect(forgeEventGroupSummary(pure)).not.toContain('（0）')
  })
  it('循环级事件收敛单行（最新覆盖——`循环`徽记 + 状态 + 备注），先于任务行', () => {
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(PROGRESS_DATA)} />,
    )
    expect(html).toContain('dswf-event-entries-loop')
    expect(html).toContain('循环')
    expect(html).toContain('14:01:00')
    expect(html.indexOf('dswf-event-entries-loop')).toBeLessThan(
      html.indexOf('dswf-event-entries-progress'),
    )
  })
  it('loop-card-task-context 1.4：running 行耗时位 = 实时计时器（自 startAt 起算，同口径格式）；终态行维持静态耗时', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(progAt(2) + 65_000) // running 行 startAt（14:02）+ 65s
      const running: ForgeEventGroupData = { ...DATA, progress: [PROGRESS[1]!] }
      const html = renderToStaticMarkup(
        <ForgeEventEntries node={nodeOf(running)} />,
      )
      expect(html).toContain('data-dswf-progress-status="running"')
      expect(html).toContain('—') // 结束时刻仍为「—」
      expect(html).toContain('dswf-event-entries-duration') // 耗时槽位有内容
      expect(html).toContain('1分5秒') // 同 dispatchEventDurationLabel 口径
      vi.setSystemTime(progAt(2) + 125_000)
      const html2 = renderToStaticMarkup(
        <ForgeEventEntries node={nodeOf(running)} />,
      )
      expect(html2).toContain('2分5秒') // 逐秒推进随 now 变化
    } finally {
      vi.useRealTimers()
    }
  })
  it('forgeProgressDurationLabel 既有语义不回归：running = undefined；终态 <1s = undefined；终态 ≥1s = 静态耗时', () => {
    const running = {
      entry: PROGRESS[1]!,
      startAt: progAt(2),
      endAt: progAt(2),
    }
    expect(forgeProgressDurationLabel(running)).toBeUndefined()
    const brief = {
      entry: PROGRESS[2]!,
      startAt: progAt(2),
      endAt: progAt(2) + 500,
    }
    expect(forgeProgressDurationLabel(brief)).toBeUndefined()
    const settled = {
      entry: PROGRESS[2]!,
      startAt: progAt(2),
      endAt: progAt(30),
    }
    expect(forgeProgressDurationLabel(settled)).toBe('28分0秒')
  })
  it('重试计数随进度事件持久（任务行渲染 note——组卡从投影/会话日志重建后仍可见，非仅活行瞬态）', () => {
    const retried: ForgeEventGroupData = {
      ...DATA,
      progress: [
        {
          seq: 4,
          sourceSlug: 'feat-x',
          verb: 'claim',
          status: 'running',
          taskKey: 'feat-x/2.3',
          taskTitle: '折叠条目组',
          at: progAt(2),
        },
        {
          seq: 5,
          sourceSlug: 'feat-x',
          verb: 'retry',
          status: 'blocked',
          taskKey: 'feat-x/2.3',
          taskTitle: '折叠条目组',
          note: '第 2/3 次 — worker crashed mid-run',
          at: progAt(4),
        },
      ],
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(retried)} />,
    )
    expect(html).toContain('data-dswf-progress-status="blocked"') // 最新态（后写覆盖）
    expect(html).toContain('第 2/3 次 — worker crashed mid-run') // 重试计数（note）在行内
  })
  it('triage 处置行 `#N [处置]` 紧凑徽标（triage-progress-row——语义归徽记不进文本流，任务行无徽标）', () => {
    const triaged: ForgeEventGroupData = {
      ...DATA,
      progress: [
        {
          seq: 4,
          sourceSlug: 'feat-x',
          verb: 'claim',
          status: 'running',
          taskKey: 'feat-x/2.3',
          taskTitle: '折叠条目组',
          at: progAt(2),
        },
        {
          seq: 5,
          sourceSlug: 'feat-x',
          verb: 'triage',
          status: 'completed',
          taskKey: 'feat-x/2.3',
          taskTitle: '折叠条目组',
          attempt: 1,
          note: '自动处理 · 修复任务已派发',
          at: progAt(4),
        },
      ],
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(triaged)} />,
    )
    expect(html).toContain('dswf-event-entries-triage-flag') // 处置小胶囊（紧凑——10px 字阶）
    expect(html).toContain('>处置</span>')
    expect(html).toContain('#2.3') // 任务归属前缀保留
    // 次序 = `#N` 前缀 → 处置徽标 → 标题
    const numIdx = html.indexOf('#2.3')
    const flagIdx = html.indexOf('dswf-event-entries-triage-flag')
    const titleIdx = html.indexOf('>折叠条目组<', flagIdx)
    expect(flagIdx).toBeGreaterThan(numIdx)
    expect(titleIdx).toBeGreaterThan(flagIdx)
    // 任务行（verb=claim）无处置徽标：徽标只落处置轨
    const taskOnly: ForgeEventGroupData = {
      ...DATA,
      progress: [triaged.progress![0]!],
    }
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(taskOnly)} />),
    ).not.toContain('dswf-event-entries-triage-flag')
  })
  it('bug 35571877：条目行与任务行同构——文本在前、徽标右置、时间入右侧簇（归一类）', () => {
    const html = renderToStaticMarkup(<ForgeEventEntries node={nodeOf(DATA)} />)
    const textIdx = html.indexOf('dswf-event-entries-msg-text')
    const badgeIdx = html.indexOf('data-tone="run"') // 首条目徽标（启动）
    const timeIdx = html.indexOf('14:02:11')
    expect(textIdx).toBeGreaterThan(-1)
    expect(badgeIdx).toBeGreaterThan(textIdx) // 徽标在文本之后（右置，同任务行）
    expect(timeIdx).toBeGreaterThan(badgeIdx) // 时间在徽标之后（右侧簇）
    expect(html).toContain('dswf-event-entries-entry') // 行结构/对齐归一类（同任务行 center）
  })
  it('消息条目保留概要一行（结算/异常卡不重复展开明细）；progress 缺席 = 纯消息列表（旧形态兼容）', () => {
    const html = renderToStaticMarkup(<ForgeEventEntries node={nodeOf(DATA)} />)
    expect(html).not.toContain('领取 · 2.3 折叠条目组') // 消息条目 title/detail 去重（§2.5）
    expect(html).not.toContain('dswf-event-entries-progress')
    expect(html).toContain('3 条 · 今日 14:02–14:02')
  })
  it('循环重开防误导：循环级 running 在场时，上一轮「循环结束」消息条目与组头终态尾饰不呈现', () => {
    const restarted: ForgeEventGroupData = {
      ...DATA,
      entries: [
        {
          ...entryBase,
          id: 'm0',
          seq: 6,
          badge: '循环结束',
          title: 'feat-x',
          summary: 'feat-x — 循环结束 · 完成 3',
          text: '[forge·循环结束] 任务源: feat-x — 循环结束（全部任务已完成）',
        },
        DATA.entries[0]!,
      ],
      progress: [
        {
          seq: 7,
          sourceSlug: 'feat-x',
          verb: 'startup',
          status: 'running',
          at: progAt(1),
          note: '新一轮循环',
        },
      ],
    }
    const html = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf(restarted)} />,
    )
    expect(html).toContain('循环进行中') // 循环行最新态（重开事实）
    expect(html).not.toContain('循环结束') // 陈旧终态行 + 组头尾饰均不呈现
    expect(html).not.toContain('已按你的指令停止')
    expect(html).toContain('[forge·调度] loop-event-delivery') // 组头回落重开轮启动消息任务源行（终态行已滤除）
    // 循环终态组（无 running 循环行）= 上一轮终态消息照常呈现
    const finished: ForgeEventGroupData = {
      ...restarted,
      progress: [{ ...restarted.progress![0]!, status: 'completed' }],
    }
    expect(
      renderToStaticMarkup(<ForgeEventEntries node={nodeOf(finished)} />),
    ).toContain('循环结束')
  })
  it('进度卡默认展开：progress 在场（非最新组）= 挂载即展开（打开会话即见任务轨）；纯消息组前组维持收起', () => {
    const running: ForgeEventGroupData = {
      ...DATA,
      entries: [{ ...DATA.entries[0]! }],
      progress: [
        {
          seq: 7,
          sourceSlug: 'feat-x',
          verb: 'startup',
          status: 'running',
          at: progAt(1),
        },
      ],
    }
    // 进度组（非最新）→ 默认展开，运行胶囊不出现（展开态循环行已示）
    const progressOpen = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf({ ...running, isLatest: false })} />,
    )
    expect(progressOpen).toContain('aria-expanded="true"')
    expect(progressOpen).not.toContain('dswf-event-entries-running-flag')
    // 纯消息组（非最新）→ 默认收起
    const msgCollapsed = renderToStaticMarkup(
      <ForgeEventEntries node={nodeOf({ ...DATA, isLatest: false })} />,
    )
    expect(msgCollapsed).toContain('aria-expanded="false"')
  })
})

// ─────────────────── 2.5 条目行去重并换行 ───────────────────

describe('forgeEventEntryDetail（§2.5——summary 段命中 title 字面剥前缀）', () => {
  it('title 整段命中即剥（taskTitle/slug）；差异信息保留', () => {
    expect(
      forgeEventEntryDetail({
        title: '2.3 折叠条目组',
        summary: '领取 · 2.3 折叠条目组',
      }),
    ).toBe('领取')
    expect(
      forgeEventEntryDetail({
        title: '2.3',
        summary: '阻塞 · 2.3 · 已创建修复任务',
      }),
    ).toBe('阻塞 · 已创建修复任务')
    expect(forgeEventEntryDetail({ title: 'feat-x', summary: 'feat-x' })).toBe(
      '',
    )
  })
  it('未命中 / title 缺席 = summary 原样（数据面不动）', () => {
    expect(
      forgeEventEntryDetail({ title: 'a', summary: '启动 · 接续执行' }),
    ).toBe('启动 · 接续执行')
    expect(forgeEventEntryDetail({ title: '', summary: '启动' })).toBe('启动')
  })
  it('条目行 title 与 detail 分行渲染（msg-text 块级两行，不并一行）', () => {
    const html = renderToStaticMarkup(<ForgeEventEntries node={nodeOf(DATA)} />)
    expect(html).toContain('dswf-event-entries-msg-text')
    expect(html).toContain('dswf-event-entries-msg-detail')
    expect(html).not.toContain(' — ') // 不再同行 em-dash 拼接
  })
})
