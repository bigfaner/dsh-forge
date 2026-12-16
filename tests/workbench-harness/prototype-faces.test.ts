// 原型对照投影逐字段相等测试（disc-10）：prototype-faces 时间线 / checkpointRead 投影
// 必须从 fixtures/prototype-dataset.ts 结构化推导（禁对时间线文本做正则反推），
// 且投影内容与 design/prototype/index.html renderSecRetro 的渲染文本一致。
// 期望值全部为字面量（按原型 renderSecRetro 规则逐行抄录），禁从被测实现派生。
import { describe, expect, it } from 'vitest'
import {
  checkpointLabelOf,
  retroEntryKindOf,
  retroEntryTextOf,
} from '../../plugins/forge/ui/workbench/blocks/task-loop/retro-card.js'
import {
  PROTO_CHECKPOINTS,
  SPEC_META,
  TASKS,
} from './fixtures/prototype-dataset.js'
import { prototypeHandles } from './prototype-faces.js'

const handles = prototypeHandles()
const tasksFace = handles.tasks
if (tasksFace === undefined) throw new Error('原型读面必有任务读面')

const timeline = async () =>
  (
    await tasksFace.reviewTimeline({
      projectId: 'prototype-forge',
      slug: SPEC_META.slug,
    })
  ).entries

// ── 期望值：原型 renderSecRetro 渲染数据（index.html L2842-2853 的字面等价物）──

const CKPT_COUNT_FIELDS = {
  baseCommitHash: '',
  tasksTotal: TASKS.length,
  commitsTotal: TASKS.filter((t) => t.status === 'completed').length,
  fixesTotal: TASKS.filter((t) => t.fix === true).length,
  evidenceDebtsTotal: 0,
} as const

const settlementOf = (
  at: string,
  localId: string,
  title: string,
  summary: string,
) =>
  ({
    kind: 'settlement',
    at,
    taskId: localId,
    slug: SPEC_META.slug,
    localId,
    title,
    result: 'success',
    summary,
  }) as const

const bugOf = (
  at: string,
  bugId: string,
  summary: string,
  status: string,
  errorType: string,
) => ({ kind: 'bug', at, bugId, summary, status, errorType }) as const

const createdOf = (at: string, tasks: readonly (readonly [string, string])[]) =>
  ({
    kind: 'task-created',
    at,
    tasks: tasks.map(([localId, title]) => ({
      taskId: localId,
      slug: SPEC_META.slug,
      localId,
      title,
    })),
  }) as const

describe('时间线投影：逐字段相等（字面量期望 = 原型渲染数据）', () => {
  it('全部条目按时间正序逐字段相等（29 条）', async () => {
    expect(await timeline()).toEqual([
      createdOf('2026-12-05T09:30:00+08:00', [
        ['1.1', '骨架：注册与守卫式访问'],
        ['1.3', '骨架：生命周期与守卫次序'],
        ['1.4', '骨架：根组件装配单一入口'],
        ['1.5', '骨架：诊断 emit 点'],
        ['3.1', '布局：顶栏唯一性与回退'],
        ['3.2', '布局：主区占位与页内视图位'],
        ['3.3', '布局：会话位定宽板'],
        ['3.4', '布局：容器宽度响应式判定'],
        ['3.5', '布局：令牌约束落实'],
      ]),
      settlementOf(
        '2026-12-07T10:01:17+08:00',
        '1.1',
        '骨架：注册与守卫式访问',
        '结算：3/3 判据通过，首过通过',
      ),
      settlementOf(
        '2026-12-07T10:05:25+08:00',
        '1.4',
        '骨架：根组件装配单一入口',
        '结算：2/2 判据通过',
      ),
      settlementOf(
        '2026-12-07T10:06:42+08:00',
        '1.5',
        '骨架：诊断 emit 点',
        '结算：判据全部通过',
      ),
      bugOf(
        '2026-12-08T10:05:00+08:00',
        'BUG-0105',
        '复制按钮在无剪贴板环境静默失败',
        'fixed',
        'ui-state',
      ),
      settlementOf(
        '2026-12-08T10:10:50+08:00',
        '3.3',
        '布局：会话位定宽板',
        '结算：判据全部通过',
      ),
      settlementOf(
        '2026-12-08T10:11:07+08:00',
        '3.4',
        '布局：容器宽度响应式判定',
        '结算：2/3 判据对齐并通过；第 1 条结算文本未对齐任何 AC → 计入不可对齐',
      ),
      settlementOf(
        '2026-12-08T10:12:24+08:00',
        '3.5',
        '布局：令牌约束落实',
        '首次结算未通过：发现 2 处样式裸值',
      ),
      bugOf(
        '2026-12-08T16:40:00+08:00',
        'BUG-0106',
        'Roadmap 展开态在页内切换后丢失',
        'fixed',
        'ui-state',
      ),
      {
        kind: 'checkpoint',
        at: '2026-12-08T16:42:10+08:00',
        mark: 'first-pass-complete',
        ...CKPT_COUNT_FIELDS,
      },
      createdOf('2026-12-09T10:02:34+08:00', [['1.2', '骨架：注册链真机复核']]),
      settlementOf(
        '2026-12-09T10:07:59+08:00',
        '3.1',
        '布局：顶栏唯一性与回退',
        '首次结算 0/3 判据通过',
      ),
      settlementOf(
        '2026-12-09T10:13:41+08:00',
        '3.5',
        '布局：令牌约束落实',
        '执行会话已结束（后续修复由 fix-1 承接）',
      ),
      settlementOf(
        '2026-12-09T10:14:58+08:00',
        'fix-1',
        '修复：清除样式裸值（对 3.5 的 fix）',
        '创建修复任务',
      ),
      settlementOf(
        '2026-12-09T10:15:15+08:00',
        'fix-1',
        '修复：清除样式裸值（对 3.5 的 fix）',
        '结算通过——AC 3.12 达成；3.5 的未通过按「或」聚合不翻回',
      ),
      bugOf(
        '2026-12-09T17:03:00+08:00',
        'BUG-0109',
        '浮层关闭后焦点未归还触发行',
        'open',
        'a11y',
      ),
      bugOf(
        '2026-12-10T09:41:00+08:00',
        'BUG-0110',
        '缺陷列表筛选后计数徽标未刷新',
        'open',
        'ui-state',
      ),
      settlementOf(
        '2026-12-10T10:03:51+08:00',
        '1.2',
        '骨架：注册链真机复核',
        '进入执行',
      ),
      settlementOf(
        '2026-12-10T10:04:08+08:00',
        '1.3',
        '骨架：生命周期与守卫次序',
        '进行中 · 注销函数已接 ctx.effect',
      ),
      {
        kind: 'settlement',
        at: '2026-12-10T10:08:16+08:00',
        taskId: '3.1',
        slug: SPEC_META.slug,
        localId: '3.1',
        title: '布局：顶栏唯一性与回退',
        result: 'blocked',
        blockedReason:
          '顶栏重复标记的宿主回退形态只能在真机 Desktop 复现，当前 Desktop 不可中断，缺可用的测试位',
        rootCause: '新问题',
      },
      settlementOf(
        '2026-12-10T10:09:33+08:00',
        '3.2',
        '布局：主区占位与页内视图位',
        '进行中 · 占位已具四态骨架',
      ),
      {
        kind: 'checkpoint',
        at: '2026-12-10T11:20:05+08:00',
        mark: 'retro-done',
        ...CKPT_COUNT_FIELDS,
      },
      bugOf(
        '2026-12-10T14:22:00+08:00',
        'BUG-0112',
        '热身清单展开后滚动位置跳顶',
        'open',
        'ui-interaction',
      ),
      bugOf(
        '2026-12-11T09:12:00+08:00',
        'BUG-0111',
        '键盘 Tab 顺序在四块网格中跳乱',
        'open',
        'a11y',
      ),
      bugOf(
        '2026-12-11T15:37:00+08:00',
        'BUG-0114',
        '热身清单在窄屏下重复渲染两次',
        'open',
        'ui-state',
      ),
      bugOf(
        '2026-12-11T16:02:00+08:00',
        'BUG-0115',
        '热身清单计数与节点数不一致',
        'unresolved',
        'a11y',
      ),
      bugOf(
        '2026-12-12T09:40:00+08:00',
        'BUG-0116',
        '换触发源后浮层关闭焦点再次丢失',
        'open',
        'a11y',
      ),
      {
        kind: 'checkpoint',
        at: '2026-12-12T15:03:48+08:00',
        mark: 'review-wave-1',
        waveSeq: 1,
        ...CKPT_COUNT_FIELDS,
      },
      {
        kind: 'checkpoint',
        at: '2026-12-14T10:26:31+08:00',
        mark: 'review-wave-2',
        waveSeq: 2,
        ...CKPT_COUNT_FIELDS,
      },
    ])
  })
})

// 原型渲染行文本（index.html：检查点 `${t} · ${desc}`、任务行 `${id} ${text}`、
// 批量创建 `创建 N 个任务（ids）`、缺陷 `${id} ${summary}`；阻塞行文本 = tl 文本）
const PROTO_ROW_TEXTS: readonly {
  readonly kind: 'checkpoint' | 'blocked' | 'row'
  readonly text: string
}[] = [
  {
    kind: 'row',
    text: '创建 9 个任务（1.1、1.3、1.4、1.5、3.1、3.2、3.3、3.4、3.5）',
  },
  { kind: 'row', text: '1.1 结算：3/3 判据通过，首过通过' },
  { kind: 'row', text: '1.4 结算：2/2 判据通过' },
  { kind: 'row', text: '1.5 结算：判据全部通过' },
  { kind: 'row', text: 'BUG-0105 复制按钮在无剪贴板环境静默失败' },
  { kind: 'row', text: '3.3 结算：判据全部通过' },
  {
    kind: 'row',
    text: '3.4 结算：2/3 判据对齐并通过；第 1 条结算文本未对齐任何 AC → 计入不可对齐',
  },
  { kind: 'row', text: '3.5 首次结算未通过：发现 2 处样式裸值' },
  { kind: 'row', text: 'BUG-0106 Roadmap 展开态在页内切换后丢失' },
  { kind: 'checkpoint', text: '首过完成 · 首轮结算完成' },
  { kind: 'row', text: '创建 1 个任务（1.2）' },
  { kind: 'row', text: '3.1 首次结算 0/3 判据通过' },
  { kind: 'row', text: '3.5 执行会话已结束（后续修复由 fix-1 承接）' },
  { kind: 'row', text: 'fix-1 创建修复任务' },
  {
    kind: 'row',
    text: 'fix-1 结算通过——AC 3.12 达成；3.5 的未通过按「或」聚合不翻回',
  },
  { kind: 'row', text: 'BUG-0109 浮层关闭后焦点未归还触发行' },
  { kind: 'row', text: 'BUG-0110 缺陷列表筛选后计数徽标未刷新' },
  { kind: 'row', text: '1.2 进入执行' },
  { kind: 'row', text: '1.3 进行中 · 注销函数已接 ctx.effect' },
  { kind: 'blocked', text: '3.1 标记为已阻塞：等待宿主复现环境' },
  { kind: 'row', text: '3.2 进行中 · 占位已具四态骨架' },
  { kind: 'checkpoint', text: '复盘完成 · 复盘产出修复任务 fix-1' },
  { kind: 'row', text: 'BUG-0112 热身清单展开后滚动位置跳顶' },
  { kind: 'row', text: 'BUG-0111 键盘 Tab 顺序在四块网格中跳乱' },
  { kind: 'row', text: 'BUG-0114 热身清单在窄屏下重复渲染两次' },
  { kind: 'row', text: 'BUG-0115 热身清单计数与节点数不一致' },
  { kind: 'row', text: 'BUG-0116 换触发源后浮层关闭焦点再次丢失' },
  { kind: 'checkpoint', text: '评审波 1 · 边界禁令与契约测试过评' },
  { kind: 'checkpoint', text: '评审波 2 · 顶栏唯一性问项复核通过' },
]

describe('壳侧行文本 vs 原型渲染文本', () => {
  it('任务事件 / 批量创建 / 缺陷行逐行相等', async () => {
    const entries = await timeline()
    const representable = entries.filter(
      (e) =>
        e.kind !== 'checkpoint' &&
        !(e.kind === 'settlement' && e.result === 'blocked'),
    )
    expect(representable.map((e) => retroEntryTextOf(e))).toEqual(
      PROTO_ROW_TEXTS.filter((r) => r.kind === 'row').map((r) => r.text),
    )
  })

  it('fix-1 创建行是任务事件（原正则把它猜成 blocked——回归位）', async () => {
    const entries = await timeline()
    const fixCreate = entries.find(
      (e) =>
        e.kind === 'settlement' &&
        e.localId === 'fix-1' &&
        e.summary === '创建修复任务',
    )
    expect(fixCreate !== undefined).toBe(true)
    if (fixCreate === undefined || fixCreate.kind !== 'settlement')
      throw new Error('unreachable')
    expect(fixCreate.result).toBe('success')
    expect(retroEntryKindOf(fixCreate)).toBe('other')
    expect(retroEntryTextOf(fixCreate)).toBe('fix-1 创建修复任务')
  })

  it('阻塞行台账文本经 blockedReason/rootCause 投影（与原型 sub 行同源）；行文本模板差为壳实现偏（台账 673ce378）', async () => {
    const entries = await timeline()
    const blocked = entries.find(
      (e) => e.kind === 'settlement' && e.result === 'blocked',
    )
    expect(blocked !== undefined).toBe(true)
    if (
      blocked === undefined ||
      blocked.kind !== 'settlement' ||
      blocked.result !== 'blocked'
    )
      throw new Error('unreachable')
    expect(blocked.blockedReason).toBe(
      '顶栏重复标记的宿主回退形态只能在真机 Desktop 复现，当前 Desktop 不可中断，缺可用的测试位',
    )
    expect(blocked.rootCause).toBe('新问题')
    // 壳模板固定「{id} 结算被阻塞」+ 原因/根因归类 sub 行；原型行文本为数据集 tl 文本——
    // 台账文本本体一致（sub 行承载），行首模板差属壳渲染偏，非夹具噪声
    expect(retroEntryTextOf(blocked)).toBe('3.1 结算被阻塞')
    expect(PROTO_ROW_TEXTS.find((r) => r.kind === 'blocked')?.text).toBe(
      '3.1 标记为已阻塞：等待宿主复现环境',
    )
  })

  it('检查点行：标识/标题段与原型一致；desc 无 lib DTO 字段（原型渲染偏，台账 673ce378），壳模板为「{标识词} · 提交 —」', async () => {
    const entries = await timeline()
    const checkpts = entries.filter((e) => e.kind === 'checkpoint')
    const reached = PROTO_CHECKPOINTS.filter((c) => c.ok && c.d !== '')
    expect(
      checkpts.map((e) => (e.kind === 'checkpoint' ? e.mark : '')),
    ).toEqual(reached.map((c) => c.k))
    expect(
      checkpts.map((e) =>
        checkpointLabelOf(e.kind === 'checkpoint' ? e.mark : ''),
      ),
    ).toEqual(reached.map((c) => c.t))
    // 数据集 desc 在场但 DTO 无承载字段——投影不丢可承载字段，模板差如实钉住
    expect(PROTO_CHECKPOINTS[0]!.desc).toBe('首轮结算完成')
    expect(checkpts.map((e) => retroEntryTextOf(e))).toEqual([
      '首过完成 · 提交 —',
      '复盘完成 · 提交 —',
      '评审波 1 · 提交 —',
      '评审波 2 · 提交 —',
    ])
  })
})

describe('checkpointRead 投影：逐字段相等', () => {
  it('marks / metrics / counts 与原型复盘卡数据一致', async () => {
    const read = await tasksFace.checkpointRead({
      projectId: 'prototype-forge',
      slug: SPEC_META.slug,
    })
    expect(read.marks).toEqual(
      PROTO_CHECKPOINTS.filter((c) => c.ok && c.d !== '').map((c) => ({
        mark: c.k,
        ...(c.k === 'review-wave-1' ? { waveSeq: 1 } : {}),
        ...(c.k === 'review-wave-2' ? { waveSeq: 2 } : {}),
        createdAt: `${c.d.replace(' ', 'T')}+08:00`,
        baseCommitHash: '',
        tasksTotal: TASKS.length,
        commitsTotal: TASKS.filter((t) => t.status === 'completed').length,
        fixesTotal: TASKS.filter((t) => t.fix === true).length,
        evidenceDebtsTotal: 0,
      })),
    )
    expect(read.metrics).toEqual({
      firstPassRate: 0.71,
      reworkRatio: 0.4,
      reviewWaves: 2,
      fixDensity: 0.14,
    })
    expect(read.counts).toEqual({
      tasks: TASKS.length,
      settled: TASKS.filter((t) => t.status === 'completed').length,
      blocked: TASKS.filter((t) => t.blocked !== undefined).length,
      bugs: 9,
    })
  })

  it('非 M1 Spec 无时间线与检查点读面（投影范围 = M1 容器）', async () => {
    expect(
      (
        await tasksFace.reviewTimeline({
          projectId: 'p',
          slug: 'other',
        })
      ).entries,
    ).toEqual([])
    const read = await tasksFace.checkpointRead({
      projectId: 'p',
      slug: 'other',
    })
    expect(read.marks).toEqual([])
    expect(read.counts).toEqual({
      tasks: 0,
      settled: 0,
      blocked: 0,
      bugs: 0,
    })
  })
})
