// assembly · forge:task-loop 段装配注册（会话级门控——用户裁决 2026-12-08，反转
// task-loop-status-off-system-prompt 1.3 的主会话无条件常驻）：
// 装配期经 taskLoopPlugin 本体注册到官方 systemPrompt.section 通道。断言：
// ① inject 名单、段注册（name/order 650）；
// ② text 回调按 context.agent.session.header.origin 二选一——子会话（origin='subagent'）
//    恒等于 LOOP_STATIC_SUBAGENT_MD；主会话受会话触达门控：该会话触达过循环
//    （registry.isEngaged）才等于 LOOP_STATIC_MD，否则空串（无 agent / origin 缺席且未触达亦同）；
// ③ 门只翻一次：触达后循环终态注销，段文本不回摆；他人循环不感染本会话；
// ④ 段回调不触达设置、编排链、循环清单读数（all/awaitingAll）——桩调用计数零增量。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import taskLoopPlugin from '../../host/index.js'
import type {
  ForgeAssembleContext,
  ForgePromptSection,
} from '../../host/faces.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import {
  FORGE_TASK_LOOP_SECTION_NAME,
  FORGE_TASK_LOOP_SECTION_ORDER,
} from '../../host/loop/injection.js'
import {
  LOOP_STATIC_MD,
  LOOP_STATIC_SUBAGENT_MD,
} from '../../host/prompt/prompts.js'

const SLUG = 'dispatch-loop-hardening'

/** 登记行构造（tests/loop/injection.test.ts 同形——只喂内存登记，零进程外依赖） */
function recordOf(
  overrides: Partial<LoopRecord> & { id: string; ownerSessionId: string },
): LoopRecord {
  return {
    source: { slug: SLUG },
    projectId: 'proj-1',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

const ESCALATION: LoopEscalation = {
  kind: 'blocked-ask-user',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  task: { slug: SLUG, localId: '2.3', title: '挂起样例' } as TaskSnapshot,
  reason: '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突。',
  history: ['第1次处置——建议拆分剩余范围'],
}

/** 带等待处理终态读数的登记行（settleLoopRecord/haltLoop 写点同形） */
function awaitingRecordOf(
  loopEnd: string,
  readings: Record<string, unknown> = {},
): LoopRecord {
  return {
    ...recordOf({ id: `await-${loopEnd}`, ownerSessionId: 'sess-a1' }),
    loopEnd,
    ...readings,
  } as LoopRecord
}

/** 剖面桩（call-counting——段回调触达即计数 > 0，红） */
function spyingRegistry(): LoopAwaitingRegistry & {
  allCalls: () => number
  awaitingAllCalls: () => number
} {
  const inner = createLoopRegistry()
  let allCount = 0
  let awaitingAllCount = 0
  return {
    ...inner,
    all: () => {
      allCount++
      return inner.all()
    },
    awaitingAll: () => {
      awaitingAllCount++
      return inner.awaitingAll()
    },
    allCalls: () => allCount,
    awaitingAllCalls: () => awaitingAllCount,
  }
}

interface Harness {
  readonly dispose: () => void
  readonly registry: LoopAwaitingRegistry
  readonly settingsCalls: () => number
  readonly chainHintCalls: () => number
  readonly sections: readonly ForgePromptSection[]
}

/** 经 taskLoopPlugin 本体装配（生产 wiring 唯一被测物——systemPrompt 缝桩捕获注册面） */
function apply(registry: LoopAwaitingRegistry = createLoopRegistry()): Harness {
  const sections: ForgePromptSection[] = []
  let settingsCount = 0
  let chainHintCount = 0
  const ctx = {
    reflect: {
      provide() {},
      get(name: string) {
        if (name === 'forgeSettings') settingsCount++
        if (name === 'forgeSchedule') chainHintCount++
        return undefined
      },
    },
    plugin() {},
    emit() {},
    inject() {},
    systemPrompt: {
      section: (s: ForgePromptSection) => {
        sections.push(s)
        return () => {}
      },
    },
    // 必要依赖硬声明替身缝（依赖声明清账——bare 回落径已退役）
    sessionProjections: { register: () => undefined },
    tools: { register: () => () => {} },
  }
  const dispose = taskLoopPlugin(ctx, {
    home: mkdtempSync(join(tmpdir(), 'tl-section-home-')),
    dbFile: ':memory:',
    tasksHome: mkdtempSync(join(tmpdir(), 'tl-section-')),
    registry,
    diag: () => {},
  })
  return {
    dispose,
    registry,
    settingsCalls: () => settingsCount,
    chainHintCalls: () => chainHintCount,
    sections,
  }
}

/** task-loop 段选取（按名选取不靠序——装面段集随迁移批变化，按名只认本段） */
function dispatchSectionOf(
  h: Harness,
): ForgePromptSection & { text: (context: ForgeAssembleContext) => string } {
  const section = h.sections.find(
    (s) => s.name === FORGE_TASK_LOOP_SECTION_NAME,
  )
  if (section === undefined || typeof section.text !== 'function')
    throw new Error('expected forge:task-loop section with text fn')
  return section as ForgePromptSection & {
    text: (context: ForgeAssembleContext) => string
  }
}

/** 相位 × 登记读数格（有限反向锚矩阵——任一格产物含容器名/读数即红） */
function phaseGrids(): readonly {
  readonly label: string
  readonly registry: LoopAwaitingRegistry
}[] {
  const grids: { label: string; registry: LoopAwaitingRegistry }[] = []
  // 无登记
  grids.push({ label: '无登记', registry: createLoopRegistry() })
  // 运行中（全读数 / 全缺省 / 混合）
  grids.push({
    label: '运行中·全读数',
    registry: assign(
      registerRunning({
        progress: { completed: 5, pending: 2, blocked: 1 },
        blockedInfo: [
          { taskKey: `${SLUG}/2.3`, title: '样例', commitHash: '3f2a1c9' },
        ],
      }),
    ),
  })
  grids.push({ label: '运行中·全缺省', registry: assign(registerRunning({})) })
  grids.push({
    label: '运行中·混合',
    registry: assign(
      registerRunning({ progress: { completed: 1, pending: 0, blocked: 0 } }),
    ),
  })
  // 挂起 blocked-ask-user（全读数）
  grids.push({
    label: '挂起·blocked-ask-user',
    registry: assign(
      registerSuspended({ progress: { completed: 5, pending: 2, blocked: 1 } }),
    ),
  })
  // 等待处理 finished-all（飞轮+specDoc+runtimeDir 全读数 / 全缺省）
  grids.push({
    label: '等待处理·finished-all 全读数',
    registry: assign(
      registerAwaiting(
        awaitingRecordOf('finished-all', {
          progress: { completed: 8, pending: 0, blocked: 0 },
          flywheel: {
            passRate: 0.6,
            reworkRatio: 0.2,
            waveCount: 3,
            fixDensity: 0.25,
            threshold: 6,
            overThreshold: true,
            usedRounds: 2,
          },
          specDoc: `Z:\\proj\\${SLUG}\\spec.md`,
          runtimeDir: `C:\\rt\\${SLUG}`,
        }),
      ),
    ),
  })
  grids.push({
    label: '等待处理·finished-all 全缺省',
    registry: assign(registerAwaiting(awaitingRecordOf('finished-all'))),
  })
  // 等待处理 timeout / halted
  grids.push({
    label: '等待处理·timeout',
    registry: assign(
      registerAwaiting(
        awaitingRecordOf('timeout', {
          progress: { completed: 6, pending: 1, blocked: 1 },
        }),
      ),
    ),
  })
  grids.push({
    label: '等待处理·halted',
    registry: assign(
      registerAwaiting(
        awaitingRecordOf('halted', {
          halt: { failures: 3, error: 'spawn failed: exit 1' },
        }),
      ),
    ),
  })
  // 重建 suspend（等待处理格并入）
  grids.push({
    label: '等待处理·重建 suspend',
    registry: assign(
      registerAwaiting({
        ...recordOf({
          id: 'await-rebuilt',
          ownerSessionId: 'sess-a1',
          suspended: {
            escalation: { ...ESCALATION, kind: 'deadlock' } as LoopEscalation,
            since: 0,
          },
          progress: { completed: 5, pending: 0, blocked: 1 },
        }),
        rebuild: {
          lastLoopState: {
            verb: 'suspend',
            scenario: 'loop/blocked-pool',
            status: 'blocked',
          },
          ts: 0,
          leftoverSuspended: [`${SLUG}/3.3`],
        },
      } as LoopRecord),
    ),
  })
  return grids
}

/** registry 组装辅助（register→awaitHandling 双册写点同形） */
function assign(record: LoopRecord): LoopAwaitingRegistry {
  const registry = createLoopRegistry()
  if ((record as { loopEnd?: string }).loopEnd !== undefined) {
    registry.register(record)
    registry.awaitHandling(record)
    return registry
  }
  registry.register(record)
  return registry
}

function registerRunning(readings: Partial<LoopRecord>): LoopRecord {
  return recordOf({
    id: 'run-1',
    ownerSessionId: 'sess-a1',
    inFlight: {
      taskRef: { slug: SLUG, localId: '2.3' },
      taskKey: `${SLUG}/2.3`,
      taskId: 'uuid',
      title: '样例',
    },
    ...readings,
  })
}

function registerSuspended(readings: Partial<LoopRecord>): LoopRecord {
  return recordOf({
    id: 'susp-1',
    ownerSessionId: 'sess-a1',
    suspended: { escalation: ESCALATION, since: 0 },
    ...readings,
  })
}

function registerAwaiting(record: LoopRecord): LoopRecord {
  return record
}

const MAIN_CONTEXT: ForgeAssembleContext = {
  agent: { id: 'sess-a1', session: { header: { origin: 'main' } } },
}
const SUB_CONTEXT: ForgeAssembleContext = {
  agent: { id: 'sess-sub', session: { header: { origin: 'subagent' } } },
}

describe('forge:task-loop 段装配注册（task-loop-status-off-system-prompt 1.3——段回调静态化）', () => {
  it('task-loop 插件的 inject 名单含 systemPrompt', () => {
    expect(taskLoopPlugin.inject).toContain('systemPrompt')
  })

  it('经本体装配：forge:task-loop 段注册到 systemPrompt.section，order = FORGE_TASK_LOOP_SECTION_ORDER（650）', () => {
    const h = apply()
    try {
      const section = dispatchSectionOf(h)
      expect(section.name).toBe('forge:task-loop')
      expect(section.order).toBe(FORGE_TASK_LOOP_SECTION_ORDER)
      expect(section.order).toBe(650)
    } finally {
      h.dispose()
    }
  })

  it('主会话装配：触达过循环的会话（owner），任意相位 × 任意登记读数下段文本逐字节等于主会话常量', () => {
    for (const grid of phaseGrids()) {
      const h = apply(grid.registry)
      try {
        expect(
          dispatchSectionOf(h).text(MAIN_CONTEXT),
          `相位格「${grid.label}」偏离主会话常量`,
        ).toBe(grid.label === '无登记' ? '' : LOOP_STATIC_MD)
      } finally {
        h.dispose()
      }
    }
  })

  it('主会话门控：未触达会话空串；他人循环不感染本会话；接管会话成员放行', () => {
    const engaged = apply(assign(registerRunning({})))
    try {
      const text = dispatchSectionOf(engaged).text
      expect(
        text({
          agent: {
            id: 'sess-bystander',
            session: { header: { origin: 'main' } },
          },
        }),
      ).toBe('')
      expect(
        text({
          agent: { id: 'sess-a1', session: { header: { origin: 'main' } } },
        }),
      ).toBe(LOOP_STATIC_MD)
      engaged.registry.register({
        ...registerRunning({ id: 'run-2', ownerSessionId: 'sess-other' }),
        takeoverSessions: new Set(['sess-bystander']),
      })
      expect(
        text({
          agent: {
            id: 'sess-bystander',
            session: { header: { origin: 'main' } },
          },
        }),
      ).toBe(LOOP_STATIC_MD)
    } finally {
      engaged.dispose()
    }
  })

  it('门只翻一次：循环启动即粘性，终态注销后段文本不回摆', () => {
    const h = apply()
    try {
      const text = dispatchSectionOf(h).text
      const ctx = {
        agent: { id: 'sess-a1', session: { header: { origin: 'main' } } },
      }
      expect(text(ctx)).toBe('')
      h.registry.engage('sess-a1') // driver start 写点
      expect(text(ctx)).toBe(LOOP_STATIC_MD)
      h.registry.remove('absent') // 用户停止径注销（幂等）
      expect(text(ctx)).toBe(LOOP_STATIC_MD)
    } finally {
      h.dispose()
    }
  })

  it('子会话装配（header.origin=subagent）：任意相位 × 任意登记读数下，段文本逐字节等于子会话常量', () => {
    for (const grid of phaseGrids()) {
      const h = apply(grid.registry)
      try {
        expect(
          dispatchSectionOf(h).text(SUB_CONTEXT),
          `相位格「${grid.label}」偏离子会话常量`,
        ).toBe(LOOP_STATIC_SUBAGENT_MD)
      } finally {
        h.dispose()
      }
    }
  })

  it('origin 缺席（无 session 子面 / 无 agent）：门控同主会话——未触达空串、触达出常量；两次求值恒等（不在注册时捕获）', () => {
    const h = apply(assign(registerRunning({})))
    try {
      const text = dispatchSectionOf(h).text
      expect(text({ agent: { id: 'sess-a1' } })).toBe(LOOP_STATIC_MD)
      expect(text({})).toBe('')
      expect(text(MAIN_CONTEXT)).toBe(text(MAIN_CONTEXT))
    } finally {
      h.dispose()
    }
  })

  it('段回调不触达循环清单读数、设置、编排链——桩调用计数零增量（基线取装配后现值，排除装配期读取）', () => {
    const registry = spyingRegistry()
    const h = apply(registry)
    try {
      const text = dispatchSectionOf(h).text
      const baseAll = registry.allCalls()
      const baseAwaiting = registry.awaitingAllCalls()
      const baseSettings = h.settingsCalls()
      const baseChain = h.chainHintCalls()
      text(MAIN_CONTEXT)
      text(SUB_CONTEXT)
      text({})
      expect(registry.allCalls()).toBe(baseAll)
      expect(registry.awaitingAllCalls()).toBe(baseAwaiting)
      expect(h.settingsCalls()).toBe(baseSettings)
      expect(h.chainHintCalls()).toBe(baseChain)
    } finally {
      h.dispose()
    }
  })
})
