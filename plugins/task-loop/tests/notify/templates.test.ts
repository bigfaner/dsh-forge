// S4 · 结算/挂起两族七场景模板单测（end-of-loop-instruction 骨架重写规格）：
// · 挂起族（⑩ S2 / ⑩b S2b / ⑭ S3）：只含类型行、任务行、「指引见本消息下方」、下一步动作
//   「按本消息下方的状态指引处理」（时间行由 narrator 发射面统一追加）；徽标「已阻塞」「挂起」。
// · 结算族（⑮ S5 / ⑯ S4 / ⑬ S6）：只含类型行、状态行、每任务一行概要、复盘材料清单、
//   下一步动作「按本消息下方的状态指引处理」；徽标「循环结束」。
// · ⑰ S7 用户停止：状态行措辞「已完成 N · 进行中任务 X 已转为已中断」（禁行值专属）。
// 指引块占位（task-loop-status-off-system-prompt 2.5）：挂起族与结算族六模板末尾追加
// GUIDANCE_BLOCK_HEADER 标题行占位——指引全文由 narrator 发送前填充（标题行 + 空行 + 全文，
// 位于时间行之后）；⑰ 用户停止模板一字不动（git 历史原文逐字钉住）。骨架校验对指引块
// 整块豁免（2.6）——本文件对模板全文（含指引块占位行）校验骨架不变式。
// 期望文本逐字对齐（含全角括号/逗号、U+2014 破折号、U+00B7 间隔点、ASCII 引号）；附带
// 骨架不变式（validateNarrative）、通道表（六场景恒 followup）、任务概要与复盘材料段
// （缺席整段省略）、单行摘要（折叠位）。
import { describe, expect, it } from 'vitest'
import { join, sep } from 'node:path'
import {
  findMechanismWords,
  validateNarrative,
} from '../../host/notify/skeleton.js'
import {
  GUIDANCE_BLOCK_HEADER,
  HEADLINE_MAX_CHARS,
  SCENARIOS,
  renderHeadline,
  renderNarrative,
} from '../../host/notify/templates.js'
import type {
  NarrativePayloadMap,
  ScenarioId,
} from '../../host/notify/templates.js'
import { retroMaterialLines } from '../../host/loop/retro-materials.js'
import type { RetroMaterials } from '../../host/loop/retro-materials.js'

/** 摘要部分（指引块标题行之前——2.6 豁免口径：骨架校验只作用于标题行之前的摘要正文） */
function summaryPartOf(text: string): string {
  return text.split(`\n${GUIDANCE_BLOCK_HEADER}`)[0] ?? text
}

interface SampleCase {
  readonly no: string
  readonly id: ScenarioId
  readonly render: () => string
  readonly expected: string
}

// ─────────────────────────── 逐字样例表（⑩⑩b⑬⑭⑮⑯⑰） ───────────────────────────

const SAMPLES: readonly SampleCase[] = [
  {
    no: '⑩',
    id: 'blocked-ask-user',
    render: () =>
      renderNarrative('blocked-ask-user', {
        sourceSlug: 'm2-pipeline',
        taskLabel: '4.2 导出功能',
        reasonSummary: '验收标准与任务约束冲突（原因摘要）',
        incidentPath: 'D:\\forge-tasks\\logs\\m2-pipeline\\4.2\\001-blocked',
      }),
    expected: `[forge·已阻塞] 任务源: m2-pipeline
任务: 4.2 导出功能 — 已阻塞 — 验收标准与任务约束冲突（原因摘要）
系统: 循环挂起，指引见本消息下方
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑩b',
    id: 'task-paused',
    render: () =>
      renderNarrative('task-paused', {
        sourceSlug: 'm2-pipeline',
        taskLabel: 'm2-pipeline/3.2 实现分页接口',
        reasonSummary: '规格被裁决取代，需改写简报重派',
      }),
    expected: `[forge·挂起] 任务源: m2-pipeline
任务: m2-pipeline/3.2 实现分页接口 — 已挂起 — 规格被裁决取代，需改写简报重派
系统: 循环挂起，指引见本消息下方
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑬',
    id: 'spawn-failed-halted',
    render: () =>
      renderNarrative('spawn-failed-halted', {
        sourceSlug: 'm2-pipeline',
        attempts: 3,
        instruction: '环境排查后重新开始 /run-dag-tasks m2-pipeline',
        taskSummaries: ['2.9 诊断弹窗装配 — 中断'],
        retroMaterials: [
          'C:\\rt\\m2-pipeline\\dispatch.jsonl — 事件流',
          'Z:\\project\\dsh\\.forge\\specs\\m2-pipeline\\spec.md — 规格正本',
        ],
      }),
    expected: `[forge·循环结束] 任务源: m2-pipeline — 连续失败
状态: 启动子代理连续失败 3 次
任务概要: 2.9 诊断弹窗装配 — 中断
复盘材料: C:\\rt\\m2-pipeline\\dispatch.jsonl — 事件流
复盘材料: Z:\\project\\dsh\\.forge\\specs\\m2-pipeline\\spec.md — 规格正本
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑭',
    id: 'blocked-pool',
    render: () =>
      renderNarrative('blocked-pool', {
        sourceSlug: 'm2-pipeline',
        blockedItems: [
          { taskKey: '3.1', note: '修复任务也阻塞' },
          { taskKey: '4.1', note: '等待 feature-b' },
        ],
      }),
    expected: `[forge·挂起] 任务源: m2-pipeline
任务: 3.1（修复任务也阻塞）· 4.1（等待 feature-b）
系统: 循环挂起，指引见本消息下方
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑮',
    id: 'finished-timeout',
    render: () =>
      renderNarrative('finished-timeout', {
        sourceSlug: 'm2-pipeline',
        reason: '等待超时',
        completed: 4,
        blocked: 2,
        pending: 1,
        instruction: '稍后重新执行 /run-dag-tasks m2-pipeline',
        taskSummaries: [
          '1.11 P1 修复 — 完成 · 18m',
          '4.2 导出功能 — 阻塞 · 等待 feature-b',
        ],
        retroMaterials: ['C:\\rt\\m2-pipeline\\dispatch.jsonl — 事件流'],
      }),
    expected: `[forge·循环结束] 任务源: m2-pipeline — 超时
状态: 已完成 4 · 已阻塞 2 · 待处理 1
任务概要: 1.11 P1 修复 — 完成 · 18m
任务概要: 4.2 导出功能 — 阻塞 · 等待 feature-b
复盘材料: C:\\rt\\m2-pipeline\\dispatch.jsonl — 事件流
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑯',
    id: 'finished-all',
    render: () =>
      renderNarrative('finished-all', {
        sourceSlug: 'm2-pipeline',
        completed: 8,
        blocked: 0,
        abnormalTasks: 1,
        instruction: '若想派发其它提案或feature的任务，执行 /run-dag-tasks',
        taskSummaries: ['2.8 诊断弹窗装配 — 完成 · 32m'],
        retroMaterials: [
          'C:\\rt\\m2-pipeline\\3.2\\ — 处置 1 轮 · 结果 blocked · 事故文件夹 1 个 · 有 resume.md',
          'Z:\\project\\dsh\\.forge\\specs\\m2-pipeline\\spec.md — 规格正本',
        ],
      }),
    expected: `[forge·循环结束] 任务源: m2-pipeline — 全部完成
状态: 已完成 8 · 已阻塞 0 · 异常任务 1
任务概要: 2.8 诊断弹窗装配 — 完成 · 32m
复盘材料: C:\\rt\\m2-pipeline\\3.2\\ — 处置 1 轮 · 结果 blocked · 事故文件夹 1 个 · 有 resume.md
复盘材料: Z:\\project\\dsh\\.forge\\specs\\m2-pipeline\\spec.md — 规格正本
下一步动作: 按本消息下方的状态指引处理
${GUIDANCE_BLOCK_HEADER}`,
  },
  {
    no: '⑰',
    id: 'stopped-by-command',
    render: () =>
      renderNarrative('stopped-by-command', {
        sourceSlug: 'm2-pipeline',
        completed: 5,
        inFlightTaskKey: '2.9',
        taskSummaries: ['2.7 会话装配 — 完成 · 5m'],
      }),
    expected: `[forge·循环停止] 任务源: m2-pipeline — 已按你的指令停止
状态: 已完成 5 · 进行中任务 2.9 已转为已中断
任务概要: 2.7 会话装配 — 完成 · 5m
下一步动作: 禁止任何行动——不得派发任务、重开循环或执行其它操作`,
  },
]

// ─────────────────────────── AC · 全文逐字断言 ───────────────────────────

describe('骨架重写 · 七场景模板逐字对齐', () => {
  for (const sample of SAMPLES) {
    it(`${sample.no} ${String(sample.id)} 全文一致`, () => {
      expect(sample.render()).toBe(sample.expected)
    })
  }
})

// ─────────────────────────── 骨架 + 封闭族（全场景） ───────────────────────────

describe('骨架重写 · 每条叙述的统一骨架不变式', () => {
  for (const sample of SAMPLES) {
    it(`${sample.no} 骨架合法（key: val 单冒号·值内零冒号·机制词零出现；指引块整块豁免——全文校验）`, () => {
      expect(validateNarrative(sample.render())).toEqual([])
    })

    it(`${sample.no} 「下一步动作:」为摘要部分末行且值取封闭族`, () => {
      const last = summaryPartOf(sample.render()).split('\n').at(-1) ?? ''
      expect(last).toMatch(
        /^下一步动作: (无|禁止任何行动——不得派发任务、重开循环或执行其它操作|按本消息下方的状态指引处理|提示用户"[^"]*"(，并在问询中决定)?)$/,
      )
    })
  }
})

// ─────────────────────────── 指引块占位（task-loop-status-off-system-prompt 2.5） ───────────────────────────

describe('指引块占位 · 挂起族与结算族六模板末尾追加标题行（全文由 narrator 填充）', () => {
  const SIX_IDS = [
    'blocked-ask-user',
    'task-paused',
    'spawn-failed-halted',
    'blocked-pool',
    'finished-timeout',
    'finished-all',
  ] as const

  it('六模板末行为 GUIDANCE_BLOCK_HEADER 标题行占位；⑰ 用户停止模板不变（无占位）', () => {
    for (const id of SIX_IDS) {
      const sample = SAMPLES.find((s) => s.id === id)!
      expect(sample.render().endsWith(`\n${GUIDANCE_BLOCK_HEADER}`)).toBe(true)
    }
    const stopped = SAMPLES.find((s) => s.id === 'stopped-by-command')!
    expect(stopped.render()).not.toContain(GUIDANCE_BLOCK_HEADER)
    expect(
      stopped
        .render()
        .endsWith(
          '下一步动作: 禁止任何行动——不得派发任务、重开循环或执行其它操作',
        ),
    ).toBe(true)
  })

  it('占位标题行逐字节固定（skeleton 2.6 豁免的切分锚）', () => {
    expect(GUIDANCE_BLOCK_HEADER).toBe('──── 状态指引 ────')
  })
})

// ─────────────────────────── 文案指向消息自身（task-loop-status-off-system-prompt 2.6） ───────────────────────────

describe('文案指向消息自身 · 全通知文本不含「系统提示词」四字（用户停止模板除外）', () => {
  const SIX_IDS = [
    'blocked-ask-user',
    'task-paused',
    'spawn-failed-halted',
    'blocked-pool',
    'finished-timeout',
    'finished-all',
  ] as const

  it('六模板全文（含占位标题行）零出现「系统提示词」；下一步动作与指引行均指向消息自身', () => {
    for (const id of SIX_IDS) {
      const sample = SAMPLES.find((s) => s.id === id)!
      const text = sample.render()
      expect(text).not.toContain('系统提示词')
      expect(text).toContain('按本消息下方的状态指引处理')
    }
    const suspended = SAMPLES.find((s) => s.id === 'blocked-ask-user')!.render()
    expect(suspended).toContain('系统: 循环挂起，指引见本消息下方')
  })

  it('⑰ 用户停止模板一字不动（与 git 历史原文逐字对照——add31d40 时点原文钉住）', () => {
    // 原文取自 git show add31d40:plugins/task-loop/host/notify/templates.ts 的 stoppedByCommand 渲染产物
    const gitOriginal = [
      '[forge·循环停止] 任务源: m2-pipeline — 已按你的指令停止',
      '状态: 已完成 5 · 进行中任务 2.9 已转为已中断',
      '任务概要: 2.7 会话装配 — 完成 · 5m',
      '下一步动作: 禁止任何行动——不得派发任务、重开循环或执行其它操作',
    ].join('\n')
    const stopped = SAMPLES.find((s) => s.id === 'stopped-by-command')!
    expect(stopped.render()).toBe(gitOriginal)
    expect(stopped.render()).toBe(stopped.expected) // 样例表期望与渲染同源一字不差
  })
})

// ─────────────────────────── AC · 挂起族内容边界（S2/S2b/S3） ───────────────────────────

describe('骨架重写 · S2/S2b/S3 只含类型行、任务行、指引行、下一步动作', () => {
  const SUSPEND_IDS = [
    'blocked-ask-user',
    'task-paused',
    'blocked-pool',
  ] as const
  const ALLOWED_KEYS = new Set(['任务源', '任务', '系统', '下一步动作'])

  for (const id of SUSPEND_IDS) {
    it(`${id} 行键集合恰为 {任务源, 任务, 系统, 下一步动作}，不含行动指引正文`, () => {
      const sample = SAMPLES.find((s) => s.id === id)!
      const text = summaryPartOf(sample.render())
      const keys = text
        .split('\n')
        .map((raw) => raw.replace(/^\[forge·[^\]]+\] /, '').split(':')[0] ?? '')
      expect(keys.every((key) => ALLOWED_KEYS.has(key))).toBe(true)
      expect(text).toContain('指引见本消息下方')
      expect(text).not.toContain('详情:')
      expect(text).not.toContain('处置入口')
      expect(text).not.toContain('问询')
    })
  }

  it('⑩ 徽标「已阻塞」；⑩b/⑭ 徽标「挂起」（标准场景词）', () => {
    expect(
      SAMPLES.find((s) => s.id === 'blocked-ask-user')!
        .render()
        .startsWith('[forge·已阻塞]'),
    ).toBe(true)
    expect(
      SAMPLES.find((s) => s.id === 'task-paused')!
        .render()
        .startsWith('[forge·挂起]'),
    ).toBe(true)
    expect(
      SAMPLES.find((s) => s.id === 'blocked-pool')!
        .render()
        .startsWith('[forge·挂起]'),
    ).toBe(true)
  })
})

// ─────────────────────────── AC · 结算族内容边界（S4/S5/S6） ───────────────────────────

describe('骨架重写 · S4/S5/S6 只含类型行、状态行、任务概要、复盘材料、下一步动作', () => {
  const SETTLED_IDS = [
    'spawn-failed-halted',
    'finished-timeout',
    'finished-all',
  ] as const
  const ALLOWED_KEYS = new Set([
    '任务源',
    '状态',
    '任务概要',
    '复盘材料',
    '下一步动作',
  ])

  for (const id of SETTLED_IDS) {
    it(`${id} 行键集合恰为 {任务源, 状态, 任务概要, 复盘材料, 下一步动作}`, () => {
      const sample = SAMPLES.find((s) => s.id === id)!
      const keys = summaryPartOf(sample.render())
        .split('\n')
        .map((raw) => raw.replace(/^\[forge·[^\]]+\] /, '').split(':')[0] ?? '')
      expect(keys.every((key) => ALLOWED_KEYS.has(key))).toBe(true)
    })

    it(`${id} 下一步动作 = 按本消息下方的状态指引处理；徽标「循环结束」`, () => {
      const sample = SAMPLES.find((s) => s.id === id)!
      const text = summaryPartOf(sample.render())
      expect(text.endsWith('下一步动作: 按本消息下方的状态指引处理')).toBe(true)
      expect(text.startsWith('[forge·循环结束]')).toBe(true)
      expect(text).not.toContain('提示用户"')
    })
  }

  it('⑮ 状态行含「待处理 N」（标准任务状态词）', () => {
    expect(
      SAMPLES.find((s) => s.id === 'finished-timeout')!.render(),
    ).toContain('状态: 已完成 4 · 已阻塞 2 · 待处理 1')
  })
})

// ─────────────────────────── 结算段降级面 ───────────────────────────

describe('骨架重写 · 任务概要与复盘材料段缺席整段省略', () => {
  it('taskSummaries/retroMaterials 缺席 = 两段整体省略，骨架仍合法', () => {
    const text = renderNarrative('finished-all', {
      sourceSlug: 'm2-pipeline',
      completed: 1,
      blocked: 0,
    })
    expect(text).not.toContain('任务概要')
    expect(text).not.toContain('复盘材料')
    expect(validateNarrative(text)).toEqual([])
  })

  it('⑬ 无任务概要时省略该行（S6 规格）', () => {
    const text = renderNarrative('spawn-failed-halted', {
      sourceSlug: 'm2-pipeline',
      attempts: 3,
    })
    expect(text).not.toContain('任务概要')
    expect(text).toContain('状态: 启动子代理连续失败 3 次')
    expect(validateNarrative(text)).toEqual([])
  })

  it('概要行逐任务一行（标题/终态/耗时），复盘材料值为盘符绝对路径（冒号豁免）', () => {
    const text = renderNarrative('finished-timeout', {
      sourceSlug: 's',
      reason: '等待超时',
      completed: 2,
      blocked: 0,
      pending: 0,
      taskSummaries: ['1.1 a — 完成 · 40s', '1.2 b — 完成'],
      retroMaterials: ['D:\\forge-tasks\\s\\dispatch.jsonl — 事件流'],
    })
    expect(text).toContain('任务概要: 1.1 a — 完成 · 40s')
    expect(text).toContain('任务概要: 1.2 b — 完成')
    expect(text).toContain(
      '复盘材料: D:\\forge-tasks\\s\\dispatch.jsonl — 事件流',
    )
    expect(validateNarrative(text)).toEqual([])
  })
})

// ─────────────────────────── 注入面裁剪 · 场景表收敛 ───────────────────────────

describe('loop-message-consolidation · 场景表收敛为结算/异常两径', () => {
  it('场景表恰 7 场景（⑩⑩b⑬⑭⑮⑯⑰）且恒 followup 唤醒径', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(
      [
        'blocked-ask-user',
        'blocked-pool',
        'finished-all',
        'finished-timeout',
        'spawn-failed-halted',
        'stopped-by-command',
        'task-paused',
      ].sort(),
    )
    for (const id of Object.keys(SCENARIOS) as readonly ScenarioId[]) {
      expect(SCENARIOS[id].channel).toBe('followup')
    }
  })

  it('循环级/任务级 notice 场景零模板（启动①-③/领取④⑤/完成⑥/重试⑪⑫/自愈阻塞⑦⑧⑧b⑨）', () => {
    const retired = [
      'startup-from-scratch',
      'startup-resume-stopped',
      'startup-resume-inflight',
      'claim',
      'claim-interrupted',
      'completed',
      'blocked-with-fix',
      'blocked-auto-fixed',
      'blocked-split',
      'blocked-wait-external',
      'spawn-failed-retry',
      'worker-aborted-retry',
    ]
    for (const id of retired) expect(id in SCENARIOS).toBe(false)
  })
})

// ─────────────────────────── S4 状态行异常任务数 · S7 状态行措辞 ───────────────────────────

describe('S4 状态行含异常任务数 · S7 状态行措辞与场景总表一致', () => {
  it('⑯ 状态行含异常任务数（已完成 · 已阻塞 · 异常任务）', () => {
    expect(SAMPLES.find((s) => s.id === 'finished-all')!.render()).toContain(
      '状态: 已完成 8 · 已阻塞 0 · 异常任务 1',
    )
  })

  it('⑰ 状态行措辞与场景总表一致（已完成 N · 进行中任务 X 已转为已中断）', () => {
    expect(
      SAMPLES.find((s) => s.id === 'stopped-by-command')!.render(),
    ).toContain('状态: 已完成 5 · 进行中任务 2.9 已转为已中断')
  })
})

// ─────────────────────────── 复盘材料行集（retro-materials 扫描结果 → 「复盘材料」行） ───────────────────────────

describe('retroMaterialLines · 绝对路径 + 类别与事实摘要（在场才列）', () => {
  const base: RetroMaterials = {
    slug: 'feat-x',
    runtimeDir: 'C:\\rt\\feat-x',
    totalTasks: 2,
    tasks: [],
    probes: [],
    spikes: [],
  }

  it('异常任务事实摘要：处置轮数/末次结果/事故文件夹数/有 resume.md，缺席项不列；目录路径带尾分隔符', () => {
    const m: RetroMaterials = {
      ...base,
      tasks: [
        {
          localId: '3.2',
          dir: join('C:\\rt\\feat-x', '3.2'),
          incidentDirs: [join('C:\\rt\\feat-x', '3.2', '001-blocked')],
          hasResume: true,
          triageRounds: 1,
          lastOutcome: 'blocked',
        },
        {
          localId: '1.2',
          dir: join('C:\\rt\\feat-x', '1.2'),
          incidentDirs: [],
          hasResume: false,
          triageRounds: 2,
          lastOutcome: 'failed',
        },
      ],
    }
    const lines = retroMaterialLines(m)
    expect(lines).toContain(
      `${join('C:\\rt\\feat-x', '3.2')}${sep} — 处置 1 轮 · 结果 blocked · 事故文件夹 1 个 · 有 resume.md`,
    )
    expect(lines).toContain(
      `${join('C:\\rt\\feat-x', '1.2')}${sep} — 处置 2 轮 · 结果 failed`,
    )
  })

  it('事件流/卷宗/规格正本/探针/Spike 在场才列；异常任务缺席 = 不列', () => {
    const lines = retroMaterialLines({
      ...base,
      dispatchLog: 'C:\\rt\\feat-x\\dispatch.jsonl',
      dossierDir: 'Z:\\ws\\.forge\\specs\\feat-x\\issues',
      specFile: 'Z:\\ws\\.forge\\specs\\feat-x\\spec.md',
      probes: [{ dir: 'Z:\\ws\\.forge\\probes\\ca28efec', mtimeMs: 1 }],
      spikes: [{ dir: 'Z:\\ws\\.forge\\spikes\\demo', mtimeMs: 2 }],
    })
    expect(lines).toEqual([
      'C:\\rt\\feat-x\\dispatch.jsonl — 事件流',
      `Z:\\ws\\.forge\\specs\\feat-x\\issues${sep} — 处置卷宗`,
      'Z:\\ws\\.forge\\specs\\feat-x\\spec.md — 规格正本',
      'Z:\\ws\\.forge\\probes\\ca28efec — 探针',
      'Z:\\ws\\.forge\\spikes\\demo — Spike',
    ])
  })

  it('空材料面 = 空行集', () => {
    expect(retroMaterialLines(base)).toEqual([])
  })
})

// ─────────────────────────── 场景专用单行摘要（折叠位） ───────────────────────────

/** 摘要样例表（载荷与全文样例同源——断言事实短语 + 界界 + 零机制词） */
const HEADLINE_SAMPLES: readonly {
  readonly no: string
  readonly id: ScenarioId
  readonly payload: NarrativePayloadMap[ScenarioId]
  readonly mustContain: readonly string[]
}[] = [
  {
    no: '⑩',
    id: 'blocked-ask-user',
    payload: {
      sourceSlug: 'm2-pipeline',
      taskLabel: '4.2 导出功能',
      reasonSummary: '验收标准冲突',
    },
    mustContain: ['[forge·已阻塞]', '4.2 导出功能 — 已阻塞', '循环挂起'],
  },
  {
    no: '⑩b',
    id: 'task-paused',
    payload: {
      sourceSlug: 'm2-pipeline',
      taskLabel: 'm2-pipeline/3.2 实现分页接口',
      reasonSummary: '规格被裁决取代',
    },
    mustContain: ['[forge·挂起]', '3.2 实现分页接口 — 已挂起', '循环挂起'],
  },
  {
    no: '⑬',
    id: 'spawn-failed-halted',
    payload: { sourceSlug: 'm2-pipeline', attempts: 3 },
    mustContain: [
      '[forge·循环结束]',
      'm2-pipeline — 连续失败',
      '启动子代理连续失败 3 次',
    ],
  },
  {
    no: '⑭',
    id: 'blocked-pool',
    payload: {
      sourceSlug: 'm2-pipeline',
      blockedItems: [
        { taskKey: '3.1', note: 'a' },
        { taskKey: '4.1', note: 'b' },
      ],
    },
    mustContain: ['[forge·挂起]', '阻塞 2 项（3.1、4.1）'],
  },
  {
    no: '⑮',
    id: 'finished-timeout',
    payload: {
      sourceSlug: 'm2-pipeline',
      reason: '等待超时',
      completed: 4,
      blocked: 2,
      pending: 1,
    },
    mustContain: [
      '[forge·循环结束] m2-pipeline — 超时',
      '已完成 4',
      '已阻塞 2',
      '待处理 1',
    ],
  },
  {
    no: '⑯',
    id: 'finished-all',
    payload: { sourceSlug: 'm2-pipeline', completed: 8, blocked: 0 },
    mustContain: ['[forge·循环结束] m2-pipeline — 全部完成', '已完成 8'],
  },
  {
    no: '⑰',
    id: 'stopped-by-command',
    payload: {
      sourceSlug: 'm2-pipeline',
      completed: 5,
      inFlightTaskKey: '2.9',
    },
    mustContain: ['[forge·循环停止] m2-pipeline — 已按你的指令停止', '完成 5'],
  },
]

describe('场景专用单行摘要（折叠位丰富——替代整段前 120 字符截断）', () => {
  for (const sample of HEADLINE_SAMPLES) {
    it(`${sample.no} ${String(sample.id)} 摘要：单行·≤120·含事实短语·零机制词`, () => {
      const headline = renderHeadline(sample.id, sample.payload)
      expect(headline).not.toContain('\n')
      expect(headline.startsWith('[forge·')).toBe(true)
      expect(headline.length).toBeLessThanOrEqual(HEADLINE_MAX_CHARS)
      for (const fact of sample.mustContain) expect(headline).toContain(fact)
      expect(findMechanismWords(headline)).toEqual([])
      // 与整段截断不同源：单行摘要不含骨架 key: val 冒号行
      expect(headline).not.toMatch(/: /)
    })
  }

  it('超界保底：整行越界省略号截断（恰 ≤120）', () => {
    // blocked-pool 阻塞清单片段不钳制——30 项键名必然挤爆整行预算，触发整行截断保底
    const headline = renderHeadline('blocked-pool', {
      sourceSlug: 'm2-pipeline',
      blockedItems: Array.from({ length: 30 }, (_, i) => ({
        taskKey: `9.${i}`,
        note: 'n',
      })),
    })
    expect(headline.length).toBeLessThanOrEqual(HEADLINE_MAX_CHARS)
    expect(headline.endsWith('…')).toBe(true)
  })
})
