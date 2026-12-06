// loop · 指引三处同源证明（task-loop-status-off-system-prompt 2.9）：
// ① 源码面 pin——narrator / dispatch-task / task-stats 三处对指引的产出都出自 2.1 共用
//    渲染入口 renderLoopGuidance（narrator 经 NarratorDeps.guidanceOf 装配缝绑定，装配点
//    assembly/tool-family.ts 单点；两个工具壳直 import），且三处与装配点都不 import 任何
//    prompts/loop-*.md 内联常量（import 白名单——场景体模板符号只活在 injection.ts）。
// ② 行为面——同一份登记读数与相位下，narrator 发送函数取到的指引、dispatch_task 挂起/
//    等待处理响应携带的指引、task_stats 循环清单的指引，三者与直接调用共用入口的结果
//    逐字相等（挂起三种升级、等待处理三种结束各验一遍）。
// 替代身规则：通道/驱动器为测试进程内 fake；渲染面直渲，零进程外依赖。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createNarrator } from '../../host/notify/narrator.js'
import { GUIDANCE_BLOCK_HEADER } from '../../host/notify/templates.js'
import { createDispatchTaskTool } from '../../host/tools/dispatch-task.js'
import { createTaskStatsTool } from '../../host/tools/task-stats.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import type { StateSectionExtras } from '../../host/loop/injection.js'
import {
  renderLoopGuidance,
  type ChainHint,
  type LoopGuidancePhase,
} from '../../host/loop/injection.js'
import type { LoopDriver } from '../../host/loop/driver-face.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读源码（源码面 pin 同构口径） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

// ── 源码面 pin（三处同源 + loop-*.md 常量禁入）────────────────────────────────

const SLUG = 'guidance-single-source-demo'

/** prompts/loop-*.md 内联常量符号（场景体模板正本——只允许出现在 injection.ts 与 prompts.ts） */
const LOOP_MD_CONSTANTS = /LOOP_[A-Z_]+_MD/

const GUIDANCE_CONSUMERS = [
  {
    label: 'host/notify/narrator.ts',
    rel: join('host', 'notify', 'narrator.ts'),
  },
  {
    label: 'host/tools/dispatch-task.ts',
    rel: join('host', 'tools', 'dispatch-task.ts'),
  },
  {
    label: 'host/tools/task-stats.ts',
    rel: join('host', 'tools', 'task-stats.ts'),
  },
] as const

describe('源码面 pin：三处指引产出同源（2.9）', () => {
  it('三处消费面全文不含任何 prompts/loop-*.md 内联常量符号（场景体模板不进消费壳）', () => {
    for (const { label, rel } of GUIDANCE_CONSUMERS) {
      const source = readLf(rel)
      const hit = LOOP_MD_CONSTANTS.exec(source)
      expect(hit, `${label} 含 loop-*.md 内联常量「${hit?.[0]}」`).toBeNull()
    }
  })

  it('dispatch-task.ts 与 task-stats.ts 直 import 共用入口 renderLoopGuidance（loop/injection.js）', () => {
    for (const { label, rel } of GUIDANCE_CONSUMERS.slice(1)) {
      const source = readLf(rel)
      expect(
        /import\s*\{[^}]*renderLoopGuidance[^}]*\}\s*from\s*["'][^"']*loop\/injection\.js["']/.test(
          source,
        ),
        `${label} 未直 import 共用入口 renderLoopGuidance`,
      ).toBe(true)
    }
  })

  it('narrator.ts 零 loop/injection import——指引只经 NarratorDeps.guidanceOf 注入缝取文（依赖倒置缝保持）', () => {
    const source = readLf(join('host', 'notify', 'narrator.ts'))
    expect(
      source.includes('loop/injection'),
      'narrator.ts 直接 import loop/injection——注入缝被绕过',
    ).toBe(false)
    expect(
      source.includes('guidanceOf'),
      'narrator.ts 缺 guidanceOf 注入缝',
    ).toBe(true)
  })

  it('装配点 tool-family.ts 的 guidanceOf 绑定 renderLoopGuidance（narrator 读缝的正式装配单点）', () => {
    const source = readLf(join('host', 'assembly', 'tool-family.ts'))
    expect(
      /guidanceOf[\s\S]{0,200}renderLoopGuidance/.test(source),
      'tool-family.ts 的 guidanceOf 装配未绑定 renderLoopGuidance',
    ).toBe(true)
    expect(
      LOOP_MD_CONSTANTS.test(source),
      'tool-family.ts 含 loop-*.md 内联常量符号',
    ).toBe(false)
  })
})

// ── 行为面夹具（六场景——挂起三种升级 + 等待处理三种结束；登记读数全保真）──────

const TASK_KEY = `${SLUG}/2.3`
const REASON =
  '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。'

function recordOf(overrides: Partial<LoopRecord>): LoopRecord {
  return {
    source: { slug: SLUG },
    projectId: 'proj-1',
    ownerSessionId: 'owner',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

const BLOCKED_ESCALATION: LoopEscalation = {
  kind: 'blocked-ask-user',
  ownerSessionId: 'owner',
  source: { slug: SLUG },
  task: {
    slug: SLUG,
    localId: '2.3',
    title: '同源样例',
    expert: 'feature-builder',
  } as TaskSnapshot,
  reason: REASON,
  history: ['第1次处置——建议拆分剩余范围'],
}

/** 六项信息（blockedInfo 形——登记侧单源；三径均按登记读数渲染，不经 extras） */
const SIX_ITEMS = {
  commitHash: '3f2a1c9',
  resumeDoc: 'C:\\rt\\gss\\2.3\\resume.md',
  fixRound: 2,
  recurrenceCount: 2,
  classification: '同族复发（前驱 bug-a）',
  similarCandidates: 3,
  incidentDir: 'C:\\rt\\gss\\2.3\\_incident\\',
}

/** S2 单任务阻塞升级（blocked-ask-user——读数齐备：进度 + 任务级六项） */
function s2Fixture(): GuidanceFixture {
  const record = recordOf({
    id: 'loop-s2',
    progress: { completed: 5, pending: 2, blocked: 1 },
    blockedInfo: [
      {
        taskKey: TASK_KEY,
        title: '同源样例',
        expert: 'feature-builder',
        reason: REASON,
        ...SIX_ITEMS,
      },
    ],
    suspended: { escalation: BLOCKED_ESCALATION, since: 0 },
  })
  return { record, phase: 'suspended' }
}

/** S2b 暂停在飞任务（task-paused） */
function s2bFixture(): GuidanceFixture {
  const record = recordOf({
    id: 'loop-s2b',
    progress: { completed: 5, pending: 2, blocked: 0 },
    suspended: {
      escalation: {
        kind: 'task-paused',
        ownerSessionId: 'owner',
        source: { slug: SLUG },
        taskKey: `${SLUG}/3.2`,
        reason: '规格被裁决取代，需改写简报重派',
      },
      since: 0,
    },
  })
  return { record, phase: 'suspended' }
}

const DEADLOCK_ESCALATION: LoopEscalation = {
  kind: 'deadlock',
  ownerSessionId: 'owner',
  source: { slug: SLUG },
  blockedItems: [
    { taskKey: `${SLUG}/3.2`, note: '实现分页接口' },
    { taskKey: `${SLUG}/3.3`, note: '分页样式' },
    { taskKey: `${SLUG}/4.1`, note: '接口契约测试' },
  ],
} as LoopEscalation

/** S3 死锁疑似（deadlock——逐任务六项读数齐备，全在登记 blockedInfo） */
function s3Fixture(): GuidanceFixture {
  const record = recordOf({
    id: 'loop-s3',
    progress: { completed: 5, pending: 0, blocked: 3 },
    suspended: { escalation: DEADLOCK_ESCALATION, since: 0 },
    blockedInfo: [
      {
        taskKey: `${SLUG}/3.2`,
        reason: '前置任务 3.1 未收口，接口形状未定。',
        ...SIX_ITEMS,
      },
      { taskKey: `${SLUG}/3.3`, reason: '依赖 3.2 的接口形状。' },
    ] as unknown as LoopRecord['blockedInfo'],
  })
  return { record, phase: 'suspended' }
}

/** 等待处理终态读数（settleLoopRecord / haltLoop 写点同形——测试侧构造） */
function awaitingRecordOf(overrides: Record<string, unknown>): LoopRecord {
  return recordOf({ id: 'loop-awaiting', ...overrides } as Partial<LoopRecord>)
}

const RUNTIME_DIR =
  'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\guidance-single-source-demo'
const SPEC_DOC =
  'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\guidance-single-source-demo\\spec.md'

/** S4 全部完成（finished-all——读数齐备：规格/飞轮/越阈/遗留/复盘绝对路径） */
function s4Fixture(): GuidanceFixture {
  const record = awaitingRecordOf({
    progress: { completed: 8, pending: 0, blocked: 0 },
    loopEnd: 'finished-all',
    specDoc: SPEC_DOC,
    runtimeDir: RUNTIME_DIR,
    flywheel: {
      passRate: 0.6,
      reworkRatio: 0.2,
      waveCount: 3,
      fixDensity: 0.25,
      threshold: 6,
      overThreshold: true,
      usedRounds: 2,
    },
    rebuild: {
      lastLoopState: {
        verb: 'finished-all',
        scenario: 'loop/finish-all',
        status: 'finished',
      },
      ts: 0,
      leftoverSuspended: [`${SLUG}/3.3`, `${SLUG}/4.2`],
    },
  })
  return { record, phase: 'awaiting' }
}

/** S5 等待超时（timeout——遗留 + 逐任务六项，全在登记 blockedInfo） */
function s5Fixture(): GuidanceFixture {
  const record = awaitingRecordOf({
    progress: { completed: 6, pending: 1, blocked: 1 },
    loopEnd: 'timeout',
    blockedInfo: [
      {
        taskKey: `${SLUG}/3.3`,
        reason: '样式令牌缺席，渲染回落默认值。',
        ...SIX_ITEMS,
      },
    ],
    rebuild: {
      lastLoopState: {
        verb: 'timeout',
        scenario: 'loop/timeout',
        status: 'timeout',
      },
      ts: 0,
      leftoverSuspended: [`${SLUG}/3.3`, `${SLUG}/4.2`],
    },
  })
  return { record, phase: 'awaiting' }
}

/** S6 连续派发失败（halted——失败次数 + 错误首行 + 遗留） */
function s6Fixture(): GuidanceFixture {
  const record = awaitingRecordOf({
    loopEnd: 'halted',
    halt: {
      failures: 3,
      error:
        'ENOSPC: no space left on device\n    at spawn (node:child_process)',
    },
    rebuild: {
      lastLoopState: { verb: 'halt', scenario: 'loop/halt', status: 'failed' },
      ts: 0,
      leftoverSuspended: [`${SLUG}/3.3`, `${SLUG}/4.2`],
    },
  })
  return { record, phase: 'awaiting' }
}

/** 行为面夹具（同一份登记读数与相位——三径共用，不经 extras：读数全在登记） */
interface GuidanceFixture {
  readonly record: LoopRecord
  readonly phase: LoopGuidancePhase
}

const FIXTURES: readonly {
  readonly label: string
  readonly build: () => GuidanceFixture
}[] = [
  { label: '挂起·S2 单任务阻塞升级', build: s2Fixture },
  { label: '挂起·S2b 暂停在飞任务', build: s2bFixture },
  { label: '挂起·S3 死锁疑似', build: s3Fixture },
  { label: '等待处理·S4 全部完成', build: s4Fixture },
  { label: '等待处理·S5 等待超时', build: s5Fixture },
  { label: '等待处理·S6 连续派发失败', build: s6Fixture },
]

// ── 三径取指引（同一登记读数与相位——各径与直接调用共用入口逐字相等）──────────

/** narrator 发送径：正式装配同款 guidanceOf 绑定（共用入口直绑），fake 通道捕获消息全文 */
async function narratorGuidanceOf(fixture: {
  record: LoopRecord
  phase: LoopGuidancePhase
  extras?: StateSectionExtras
}): Promise<string> {
  let captured = ''
  const narrator = createNarrator({
    channel: {
      send: async (_sessionId: string, text: string) => {
        captured = text
      },
    },
    guidanceOf: (record, phase) =>
      renderLoopGuidance(record as LoopRecord, phase),
  })
  await narrator.followup('sess-1', '同源样例摘要', undefined, undefined, {
    record: fixture.record,
    phase: fixture.phase as 'suspended' | 'awaiting',
  })
  return captured
}

/** dispatch_task 响应径：挂起 = owner 触碰（不带 resume）响应 summary；等待处理 = 非归属首触认领响应 section */
async function dispatchGuidanceOf(
  fixture: { record: LoopRecord; phase: LoopGuidancePhase },
  registry: LoopAwaitingRegistry,
): Promise<string> {
  const driver: LoopDriver = {
    start: async () => ({ ok: true, loopId: 'loop-new' }),
    stop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    stopLoop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    pause: async () => ({ ok: true, paused: true, taskKey: 't' }),
    activeOf: () => undefined,
    activeAll: () => [],
    resume: () => ({ ok: true, loopId: 'loop-1' }),
    dispose: () => {},
  } as unknown as LoopDriver
  const tool = createDispatchTaskTool({
    verbDeps: {} as never,
    resolveProjectKey: () => 'pk',
    loop: { driver, registry },
  })
  const result = (await tool.execute({ slug: SLUG }, {
    sessionId: fixture.phase === 'suspended' ? 'owner' : 'claimer',
  } as TaskToolExecFace)) as {
    kind: string
    summary?: string
    section?: string
  }
  expect(
    result.kind === 'suspended' || result.kind === 'claimed',
    `dispatch_task 响应态意外：${result.kind}`,
  ).toBe(true)
  return (result.summary ?? result.section)!
}

/** task_stats 循环清单径：loops[0].guidance（域读数走真实 domain-tasks 夹具 :memory:） */
let h: TasksHarness
async function taskStatsGuidanceOf(
  record: LoopRecord,
  phase: 'suspended' | 'awaiting',
): Promise<string> {
  const registry = createLoopRegistry()
  if (phase === 'suspended') registry.register(record)
  else registry.awaitHandling(record)
  h ??= createTasksHarness()
  const tool = createTaskStatsTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    registry,
  })
  const result = (await tool.execute({}, {} as TaskToolExecFace)) as {
    loops: { slug: string; phase: string; guidance: string }[]
  }
  expect(result.loops).toHaveLength(1)
  expect(result.loops[0]!.slug).toBe(SLUG)
  expect(result.loops[0]!.phase).toBe(phase)
  return result.loops[0]!.guidance
}

describe('行为面：同一登记读数下三径指引逐字相等（挂起三种升级、等待处理三种结束）', () => {
  for (const { label, build } of FIXTURES) {
    it(`${label}：narrator 消息指引 / dispatch_task 响应指引 / task_stats 清单指引 === 共用入口直调`, async () => {
      const fixture = build()
      const direct = renderLoopGuidance(fixture.record, fixture.phase)
      expect(direct, '共用入口产物为空——夹具读数不足以驱动场景体').not.toBe('')

      // 通知径：指引块在消息尾部（时间行之后），块内全文与共用入口逐字相等
      const message = await narratorGuidanceOf(fixture)
      const suffix = `\n\n${GUIDANCE_BLOCK_HEADER}\n\n${direct}`
      expect(
        message.endsWith(suffix),
        'narrator 消息的指引块与共用入口不同文',
      ).toBe(true)

      // 工具径：dispatch_task 响应（挂起 summary / 等待处理 section）
      const dispatchRegistry = createLoopRegistry()
      if (fixture.phase === 'suspended')
        dispatchRegistry.register(fixture.record)
      else dispatchRegistry.awaitHandling(fixture.record)
      expect(await dispatchGuidanceOf(fixture, dispatchRegistry)).toBe(direct)

      // 只读径：task_stats 循环清单
      expect(
        await taskStatsGuidanceOf(
          fixture.record,
          fixture.phase as 'suspended' | 'awaiting',
        ),
      ).toBe(direct)
    })
  }
})

// ── 编排链读缝对账（bug d9ec555a 收口——等待处理径两支漏传 chainHint extras）──────
// chainHintOf 注入编排链读数后，等待处理登记下通知 / dispatch_task（认领支 + 已归属
// 触碰支）/ task_stats 三径指引均含编排行，且逐字相同（spec.md:70 三处渲染读缝相同）。

const CHAIN_HINT: ChainHint = {
  chainId: 'c1c0ffee-0000-4000-8000-000000000001',
  position: 2,
  nextSlug: 'next-node-slug',
}

/** 各径同款 chainHintOf 读缝（按容器 slug 现查——三径注入同一函数） */
const chainHintOf = (slug: string): ChainHint | undefined =>
  slug === SLUG ? CHAIN_HINT : undefined

/** 通知径（tool-family.ts 装配同款绑定）：guidanceOf 内现查 chainHintOf 再传共用入口 */
async function narratorGuidanceWithChainOf(
  fixture: GuidanceFixture,
): Promise<string> {
  let captured = ''
  const narrator = createNarrator({
    channel: {
      send: async (_sessionId: string, text: string) => {
        captured = text
      },
    },
    guidanceOf: (record, phase) => {
      const loopRecord = record as LoopRecord
      const hint = chainHintOf(loopRecord.source.slug)
      return renderLoopGuidance(
        loopRecord,
        phase,
        hint !== undefined ? { chainHint: hint } : undefined,
      )
    },
  })
  await narrator.followup('sess-1', '同源样例摘要', undefined, undefined, {
    record: fixture.record,
    phase: fixture.phase as 'suspended' | 'awaiting',
  })
  return captured
}

/** dispatch_task 等待处理径：variant = "claim"（非归属首触认领）/ "touch"（已归属不带 resume 触碰） */
async function dispatchAwaitingGuidanceOf(
  record: LoopRecord,
  registry: LoopAwaitingRegistry,
  variant: 'claim' | 'touch',
): Promise<string> {
  const driver = {
    start: async () => ({ ok: true, loopId: 'loop-new' }),
  } as unknown as LoopDriver
  const tool = createDispatchTaskTool({
    verbDeps: {} as never,
    resolveProjectKey: () => 'pk',
    loop: { driver, registry },
    chainHintOf,
  })
  const sessionId = variant === 'claim' ? 'claimer' : 'owner'
  const args = variant === 'claim' ? { slug: SLUG } : { slug: SLUG }
  const result = (await tool.execute(args, {
    sessionId,
  } as TaskToolExecFace)) as { kind: string; section?: string }
  expect(result.kind).toBe('claimed')
  return result.section!
}

/** task_stats 径：chainHintOf 注入同款读缝 */
async function taskStatsGuidanceWithChainOf(
  record: LoopRecord,
): Promise<string> {
  const registry = createLoopRegistry()
  registry.awaitHandling(record)
  h ??= createTasksHarness()
  const tool = createTaskStatsTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    registry,
    chainHintOf,
  })
  const result = (await tool.execute({}, {} as TaskToolExecFace)) as {
    loops: { slug: string; guidance: string }[]
  }
  expect(result.loops).toHaveLength(1)
  return result.loops[0]!.guidance
}

describe('编排链读缝对账（bug d9ec555a）：chainHintOf 注入下等待处理三径指引逐字相等', () => {
  // S4 全部完成体含「编排行」占位（chainHint 在场才追加）；S5/S6 场景体无该占位，
  // chainHint 零追加——对账只在占位在场的场景有意义
  for (const { label, build } of FIXTURES.filter((f) =>
    f.label.includes('S4'),
  )) {
    it(`${label}：编排行在场，认领支 / 已归属触碰支与通知径、task_stats 径逐字相同`, async () => {
      const { record } = build()
      const direct = renderLoopGuidance(record, 'awaiting', {
        chainHint: CHAIN_HINT,
      })
      expect(direct).toContain('- 编排：本容器属于自动编排链')

      // 通知径（tool-family.ts 装配同款 guidanceOf 绑定）
      const message = await narratorGuidanceWithChainOf(build())
      const suffix = `\n\n${GUIDANCE_BLOCK_HEADER}\n\n${direct}`
      expect(
        message.endsWith(suffix),
        'narrator 消息的指引块与编排链直调不同文',
      ).toBe(true)

      // dispatch_task 认领支（非归属首触）
      const claimRegistry = createLoopRegistry()
      claimRegistry.awaitHandling(build().record)
      expect(
        await dispatchAwaitingGuidanceOf(record, claimRegistry, 'claim'),
      ).toBe(direct)

      // dispatch_task 已归属触碰支（owner 不带 resume）
      const touchRegistry = createLoopRegistry()
      touchRegistry.awaitHandling(build().record)
      expect(
        await dispatchAwaitingGuidanceOf(record, touchRegistry, 'touch'),
      ).toBe(direct)

      // task_stats 循环清单径
      expect(await taskStatsGuidanceWithChainOf(build().record)).toBe(direct)
    })
  }
})
