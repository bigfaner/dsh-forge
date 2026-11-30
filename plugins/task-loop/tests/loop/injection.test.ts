// loop · 注入纯投影单测（renderInjection 无影子状态 + 渲染骨架两级分组 + 模板正本 +
// 占位符完整性校验）。投影事实全读自 LoopRegistry 双册：running 仅 owner；
// suspended/awaiting owner∪接管集；无命中空串（零固定税）；残留 <...> 占位符 =
// fail-soft 该段置空 + 告警；同一会话多条登记各渲染一段（运行中在前）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLoopRegistry } from '../../host/loop/registry.js'
import type { LoopRecord } from '../../host/loop/registry.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import { FORGE_PROGRESS_SCENARIOS } from '../../host/progress/index.js'
import {
  FORGE_DISPATCH_LOOP_SECTION_NAME,
  LOOP_REVIEW_EXPERT_KEYS,
  detectResidualPlaceholder,
  loopStateTitleWord,
  reasonSummary,
  renderAcReconciliation,
  renderEndOfLoop,
  renderInjection,
  renderP1,
  renderP3,
  renderP9,
  renderStateSection,
  resetLoopInjectionLog,
  payloadOf,
  type AcReconciliationItem,
  type BlockedTaskExtras,
  type StateSectionExtras,
} from '../../host/loop/injection.js'

/** 建活登记行（takeoverSessions 为必填集合字段——registry 同形） */
function recordOf(overrides: Partial<LoopRecord> & { id: string; ownerSessionId: string }): LoopRecord {
  return {
    source: { slug: 'dispatch-loop-hardening' },
    projectId: 'proj-1',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

/** 在飞行（in-flight 行形状——registry 同形） */
function inFlightOf(taskKey = 'dispatch-loop-hardening/2.3'): NonNullable<LoopRecord['inFlight']> {
  return {
    taskRef: { slug: 'dispatch-loop-hardening', localId: '2.3' },
    taskKey,
    taskId: 'uuid',
    title: '样例',
  }
}

const ESCALATION: LoopEscalation = {
  kind: 'blocked-ask-user',
  ownerSessionId: 'sess-a1',
  source: { slug: 'dispatch-loop-hardening' },
  task: { slug: 'dispatch-loop-hardening', localId: '2.3', title: '挂起样例' } as TaskSnapshot,
  reason: '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
  history: ['第1次处置——建议拆分剩余范围', '第2次处置——分析未得出结论'],
}

afterEach(() => {
  vi.restoreAllMocks()
})

/** 标题行状态词提取（【任务循环·<词>】逐段——标准词断言用） */
function titleWordsOf(text: string): string[] {
  return [...text.matchAll(/【任务循环·(.+?)】/g)].map((match) => match[1]!)
}

describe('renderInjection · 渲染骨架（两级分组与标准状态词）', () => {
  it('running 相位：owner 获协作规则 + 状态段（循环级组在前、任务级组在后，层级标明）；他会话空串', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }))
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环协作规则】')
    expect(owner).toContain('【任务循环·进行中】dispatch-loop-hardening')
    expect(owner.indexOf('【任务循环协作规则】')).toBeLessThan(owner.indexOf('【任务循环·进行中】'))
    // 两级分组：组首行标明层级，循环级在前、任务级在后，组内「- 键: 值」；
    // 循环级 = 进度计数 + 「无需干预」（spec 场景总表 S1 逐字）
    expect(owner).toContain('循环级\n- 进度: 已完成 0 · 待处理 0 · 已阻塞 0\n- 状态: 无需干预。循环结束或挂起时会通知你。')
    expect(owner).toContain('任务级: dispatch-loop-hardening/2.3\n- 状态: 进行中')
    expect(owner.indexOf('循环级')).toBeLessThan(owner.indexOf('任务级:'))
    expect(owner).not.toMatch(/<[^<>\n]+>/)
    expect(renderInjection('sess-b2', registry)).toBe('')
  })

  it('S1 运行中：进度计数取登记写回值（record.progress），无需干预行在场', () => {
    const text = renderStateSection(
      recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf(), progress: { completed: 5, pending: 2, blocked: 0 } }),
      'running',
    )
    expect(text).toContain('【任务循环·进行中】dispatch-loop-hardening')
    expect(text).toContain('- 进度: 已完成 5 · 待处理 2 · 已阻塞 0')
    expect(text).toContain('- 状态: 无需干预。循环结束或挂起时会通知你。')
  })

  it('suspended 相位：owner 与接管集会话获挂起状态段（标题词「挂起」；blocked-ask-user 走 S2 挂起体）；第三会话空串', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: ESCALATION, since: 0 } })
    registry.register(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain('循环级\n- 进度: 已完成 0 · 待处理 0 · 已阻塞 0\n- 状态: 待你裁决。')
    expect(owner).toContain('任务级: dispatch-loop-hardening/2.3\n- 原因: 验收标准要求「全部测试通过」')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(renderInjection('sess-out', registry)).toBe('')
  })

  it('S2b 挂起（task-paused）：走专用体——循环级 进度/状态/续跑 + 任务级原因；不含处置与取证行', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        progress: { completed: 5, pending: 2, blocked: 0 },
        suspended: {
          escalation: {
            kind: 'task-paused',
            ownerSessionId: 'sess-a1',
            source: { slug: 'dispatch-loop-hardening' },
            taskKey: 'dispatch-loop-hardening/3.2',
            reason: '规格被裁决取代，需改写简报重派',
          },
          since: 0,
        },
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    const text = renderStateSection(registry.get('loop-1')!, 'suspended', { blocked: { commitHash: '3f2a1c9' } })
    expect(text.split('\n')).toEqual([
      '【任务循环·挂起】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 5 · 待处理 2 · 已阻塞 0',
      '- 状态: 任务已暂停，循环挂起。',
      '- 续跑: dispatch_task(slug="dispatch-loop-hardening", resume=true)',
      '任务级: dispatch-loop-hardening/3.2',
      '- 原因: 规格被裁决取代，需改写简报重派',
    ])
    // 不含处置与取证行；S2 六项信息（extras.blocked）不泄入 S2b 任务级
    expect(text).not.toContain('- 处置:')
    expect(text).not.toContain('- 取证:')
    expect(text).not.toContain('- 已做:')
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
  })

  it('终局：registry.remove 后投影整体消失——空串零残留（与从未注册逐字节一致）', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.remove('loop-1')
    expect(renderInjection('sess-a1', registry)).toBe('')
  })

  it('空 registry：空串（零固定税——无循环会话提示词零痕迹）', () => {
    expect(renderInjection('sess-a1', createLoopRegistry())).toBe('')
  })

  it('占位符净化：实际值含残留尖括号 → 段保留在场、尖括号净化为全角 + 落盘告警，不整段丢弃', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf('dispatch-loop-hardening/2.<unknown-token>'),
      }),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // 唤醒时注入必须在场（2.12）：段不置空——净化后全文在场，含协作规则段
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain(renderP1(payloadOf(registry.get('loop-1')!)))
    expect(text).toContain('任务级: dispatch-loop-hardening/2.〈unknown-token〉')
    expect(text).not.toMatch(/<[^<>\n]+>/) // 输出不含 ASCII 尖括号占位符形态
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('forge:dispatch-loop')
    expect(warn.mock.calls[0]?.[0]).toContain('占位符')
  })

  it('渲染失败兜底：状态段渲染抛错 → 仍输出标题行（含容器名）与「状态详情不可用，用 query_task 查询」+ 告警事件（loop-injection-fallback）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' })
    Object.defineProperty(record, 'loopEnd', { get() { throw new Error('boom') } })
    registry.register(record)
    registry.awaitHandling(record)
    const diag = vi.fn()
    const text = renderInjection('sess-a1', registry, diag as never)
    expect(text).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(text).toContain('状态详情不可用，用 query_task 查询')
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]?.[0]).toMatchObject({ level: 'warn', event: 'loop-injection-fallback' })
    expect(String(diag.mock.calls[0]?.[0].message)).toContain('dispatch-loop-hardening')
    expect(String(diag.mock.calls[0]?.[0].message)).toContain('boom')
  })

  it('标题状态词只用标准词（循环状态取 forge/progress 场景码界面标签集）', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.register(
      recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1', source: { slug: 'other' }, suspended: { escalation: ESCALATION, since: 1 } }),
    )
    const standard = ['进行中', '挂起', '待你裁决', '循环受阻', '超时', '连续失败', '全部完成', '循环已停止']
    const words = titleWordsOf(renderInjection('sess-a1', registry))
    expect(words.length).toBe(2)
    for (const word of words) expect(standard).toContain(word)
  })
})

describe('renderStateSection · S2 挂起（单任务阻塞升级）', () => {
  const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: ESCALATION, since: 0 } })
  const counts = { completed: 5, pending: 2, blocked: 1 }
  const extras: BlockedTaskExtras = {
    commitHash: '3f2a1c9',
    resumeDoc: 'C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
    fixRound: 2,
    recurrenceCount: 2,
    classification: '同族复发（前驱 bug-a）',
    similarCandidates: 3,
    incidentDir: 'C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
  }

  it('S2 全量：标题【任务循环·挂起】+ 循环级五行（进度/状态/处置/取证/续跑，续跑行含实际容器名）', () => {
    const text = renderStateSection(record, 'suspended', { progress: counts, blocked: extras })
    const expected = [
      '【任务循环·挂起】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 5 · 待处理 2 · 已阻塞 1',
      '- 状态: 待你裁决。',
      '- 处置: 用 rescue-task-loop 技能。同缝复发 ≥2 不再盲试修复。',
      '- 取证: 用 query_task 查已阻塞任务的执行记录与前置；归类所指的前驱缺陷用 get_bug 读；疑似同族候选用 list_bugs 核对；再读材料。深挖根因用 investigate-bug 技能。',
      '- 续跑: dispatch_task(slug="dispatch-loop-hardening", resume=true)',
    ]
    expect(text.split('\n').slice(0, expected.length)).toEqual(expected)
  })

  it('任务级六项：原因取阻塞结算 reason 首行（≤80 字）；已做/续跑说明/修复链/同缝复发/归类/疑似同族候选/材料逐行格式', () => {
    const text = renderStateSection(record, 'suspended', { progress: counts, blocked: extras })
    const taskLines = [
      '任务级: dispatch-loop-hardening/2.3',
      '- 原因: 验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
      '- 已做: 提交 3f2a1c9',
      '- 续跑说明: C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
      '- 修复链: 第 2 次修复后仍已阻塞',
      '- 同缝复发: 2 次',
      '- 归类: 同族复发（前驱 bug-a）',
      '- 疑似同族候选: 3 条',
      '- 材料: C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
    ]
    const lines = text.split('\n')
    const start = lines.indexOf('任务级: dispatch-loop-hardening/2.3')
    expect(lines.slice(start)).toEqual(taskLines)
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('缺席省略：提交哈希与归类（及其余缺席项）整行省略，不输出空值行', () => {
    const text = renderStateSection(record, 'suspended', { progress: counts, blocked: {} })
    expect(text).not.toContain('- 已做:')
    expect(text).not.toContain('- 归类:')
    expect(text).not.toContain('- 续跑说明:')
    expect(text).not.toContain('- 修复链:')
    expect(text).not.toContain('- 同缝复发:')
    expect(text).not.toContain('- 疑似同族候选:')
    expect(text).not.toContain('- 材料:')
    expect(text).toContain('- 原因: 验收标准要求')
  })

  it('原因摘要：多行 reason 取首行；超 80 字截断到 80', () => {
    expect(reasonSummary('首行事实\n第二行')).toBe('首行事实')
    const long = '字'.repeat(120)
    expect(reasonSummary(long)).toHaveLength(80)
    expect(renderStateSection(record, 'suspended', { progress: counts, blocked: {} })).toContain(
      `- 原因: ${reasonSummary(ESCALATION.reason)}`,
    )
  })

  it('进度计数缺席 = 全零投影（纯投影零影子状态——机制侧写回后数值随登记变）', () => {
    const text = renderStateSection(record, 'suspended')
    expect(text).toContain('- 进度: 已完成 0 · 待处理 0 · 已阻塞 0')
  })

  it('S2b 与 S2/S3 互斥单选：task-paused 不走 S2 体，blocked-ask-user 不走 S2b 体', () => {
    const paused = recordOf({
      id: 'loop-2',
      ownerSessionId: 'sess-a1',
      suspended: { escalation: { ...ESCALATION, kind: 'task-paused', taskKey: 'dispatch-loop-hardening/2.3', reason: '需改写简报' }, since: 0 },
    })
    const text = renderStateSection(paused, 'suspended', { progress: counts, blocked: extras })
    expect(text).toContain('- 状态: 任务已暂停，循环挂起。')
    expect(text).not.toContain('- 处置:')
    expect(text).not.toContain('- 取证:')
    expect(text).not.toContain('- 状态: 待你裁决。')
    // S2 体不受影响（blocked-ask-user 仍走处置/取证）
    const s2 = renderStateSection(record, 'suspended', { progress: counts, blocked: extras })
    expect(s2).toContain('- 处置: 用 rescue-task-loop 技能。同缝复发 ≥2 不再盲试修复。')
  })

  it('renderInjection 全链：suspended 登记输出含 S2 处置/取证/续跑行（接管集会话同得）', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: ESCALATION, since: 0 } }))
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 处置: 用 rescue-task-loop 技能。同缝复发 ≥2 不再盲试修复。')
    expect(owner).toContain('- 续跑: dispatch_task(slug="dispatch-loop-hardening", resume=true)')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })
})

describe('renderInjection · 多登记多段与段序', () => {
  it('同一会话两条等待处理登记各渲染一段，均含其容器名（按转册先后排序）', () => {
    const registry = createLoopRegistry()
    const first = recordOf({ id: 'await-1', ownerSessionId: 'sess-a1', source: { slug: 'await-a' } })
    const second = recordOf({ id: 'await-2', ownerSessionId: 'sess-a1', source: { slug: 'await-b' } })
    registry.register(first)
    registry.register(second)
    registry.awaitHandling(first)
    registry.awaitHandling(second)
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain('【任务循环·待你裁决】await-a')
    expect(text).toContain('【任务循环·待你裁决】await-b')
    expect(text.indexOf('await-a')).toBeLessThan(text.indexOf('await-b'))
  })

  it('段序：运行中在前，挂起按进入挂起的先后（since 升序）在后', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'susp-2', ownerSessionId: 'sess-a1', source: { slug: 'susp-b' }, suspended: { escalation: ESCALATION, since: 200 } }))
    registry.register(recordOf({ id: 'run-1', ownerSessionId: 'sess-a1', source: { slug: 'run-a' } }))
    registry.register(recordOf({ id: 'susp-1', ownerSessionId: 'sess-a1', source: { slug: 'susp-a' }, suspended: { escalation: ESCALATION, since: 100 } }))
    const text = renderInjection('sess-a1', registry)
    const order = ['【任务循环·进行中】run-a', '【任务循环·挂起】susp-a', '【任务循环·挂起】susp-b'].map((title) => text.indexOf(title))
    expect(order.every((index) => index >= 0)).toBe(true)
    expect(order[0]).toBeLessThan(order[1]!)
    expect(order[1]).toBeLessThan(order[2]!)
  })
})

describe('renderStateSection · S3 挂起（死锁疑似）', () => {
  const DEADLOCK: LoopEscalation = {
    kind: 'deadlock',
    ownerSessionId: 'sess-a1',
    source: { slug: 'dispatch-loop-hardening' },
    blockedItems: [
      { taskKey: 'dispatch-loop-hardening/3.2', note: '实现分页接口' },
      { taskKey: 'dispatch-loop-hardening/3.3', note: '分页样式' },
      { taskKey: 'dispatch-loop-hardening/4.1', note: '接口契约测试' },
    ],
  }
  const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: DEADLOCK, since: 0 } })
  const counts = { completed: 5, pending: 0, blocked: 3 }
  const extras = (overrides: Record<string, Partial<BlockedTaskExtras>> = {}): StateSectionExtras => ({
    progress: counts,
    blockedByTask: {
      'dispatch-loop-hardening/3.2': {
        reason: '前置任务 3.1 未收口，接口形状未定。', commitHash: '3f2a1c9',
        resumeDoc: 'C:\\rt\\d\\3.2\\resume.md', fixRound: 2, recurrenceCount: 2,
        classification: '同族复发（前驱 bug-a）', similarCandidates: 3, incidentDir: 'C:\\rt\\d\\3.2\\_incident\\',
        ...overrides['dispatch-loop-hardening/3.2'],
      },
      'dispatch-loop-hardening/3.3': { reason: '依赖 3.2 的接口形状。', ...overrides['dispatch-loop-hardening/3.3'] },
    },
  })

  it('循环级组：标题【任务循环·挂起】+ 进度/状态（已阻塞总数）/处置/取证/续跑五行（场景总表 S3 逐字）', () => {
    const text = renderStateSection(record, 'suspended', extras())
    const expected = [
      '【任务循环·挂起】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 5 · 待处理 0 · 已阻塞 3',
      '- 状态: 循环受阻——无可执行任务，已阻塞任务 3 个。',
      '- 处置: 用 rescue-task-loop 技能。逐个处置后重开循环。',
      '- 取证: 逐个任务用 query_task 查执行记录与前置；归类所指的前驱缺陷用 get_bug 读；再读材料。',
      '- 续跑: dispatch_task(slug="dispatch-loop-hardening", resume=true)',
    ]
    expect(text.split('\n').slice(0, expected.length)).toEqual(expected)
  })

  it('任务级组：每个已阻塞任务一组，六项信息格式同 S2（逐任务取 blockedByTask），缺席项整行省略', () => {
    const text = renderStateSection(record, 'suspended', extras())
    const lines = text.split('\n')
    const start32 = lines.indexOf('任务级: dispatch-loop-hardening/3.2')
    const start33 = lines.indexOf('任务级: dispatch-loop-hardening/3.3')
    expect(lines.slice(start32, start33)).toEqual([
      '任务级: dispatch-loop-hardening/3.2',
      '- 原因: 前置任务 3.1 未收口，接口形状未定。',
      '- 已做: 提交 3f2a1c9',
      '- 续跑说明: C:\\rt\\d\\3.2\\resume.md',
      '- 修复链: 第 2 次修复后仍已阻塞',
      '- 同缝复发: 2 次',
      '- 归类: 同族复发（前驱 bug-a）',
      '- 疑似同族候选: 3 条',
      '- 材料: C:\\rt\\d\\3.2\\_incident\\',
    ])
    // 3.3 只有 reason——其余缺席行省略（截到下一组头）
    const start41 = lines.indexOf('任务级: dispatch-loop-hardening/4.1')
    expect(lines.slice(start33, start41)).toEqual(['任务级: dispatch-loop-hardening/3.3', '- 原因: 依赖 3.2 的接口形状。'])
    // 4.1 无 extras——组头在场、零空值行
    expect(lines).toContain('任务级: dispatch-loop-hardening/4.1')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('超过 3 个：任务级组只列前 3 个，状态行写总数「已阻塞任务 N 个，列前 3 个」', () => {
    const many: LoopEscalation = {
      ...DEADLOCK,
      blockedItems: [
        { taskKey: 'd/a', note: '' },
        { taskKey: 'd/b', note: '' },
        { taskKey: 'd/c', note: '' },
        { taskKey: 'd/e', note: '' },
        { taskKey: 'd/f', note: '' },
      ],
    }
    const manyRecord = recordOf({ id: 'loop-9', ownerSessionId: 'sess-a1', source: { slug: 'many' }, suspended: { escalation: many, since: 0 } })
    const text = renderStateSection(manyRecord, 'suspended', { progress: { completed: 0, pending: 0, blocked: 5 } })
    expect(text).toContain('- 状态: 循环受阻——无可执行任务，已阻塞任务 5 个，列前 3 个。')
    expect(text).toContain('任务级: d/a')
    expect(text).toContain('任务级: d/b')
    expect(text).toContain('任务级: d/c')
    expect(text).not.toContain('任务级: d/e')
    expect(text).not.toContain('任务级: d/f')
  })

  it('renderInjection 全链：deadlock 挂起登记输出 S3 处置/取证行（owner 与接管集同得）', () => {
    const registry = createLoopRegistry()
    registry.register(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain('- 处置: 用 rescue-task-loop 技能。逐个处置后重开循环。')
    expect(owner).toContain('- 取证: 逐个任务用 query_task 查执行记录与前置')
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain('- 处置: 用 rescue-task-loop 技能。逐个处置后重开循环。')
  })
})

describe('renderStateSection · 重启重建（end-of-loop-instruction 1.8）', () => {
  /** 重建投影行（default-assembly rebuildAwaiting 写点——测试侧同形构造） */
  function rebuildOf(verb: 'suspend' | 'finish-all' | 'timeout' | 'halt'): NonNullable<LoopRecord['rebuild']> {
    return {
      lastLoopState: { verb, scenario: verb === 'suspend' ? 'loop/blocked-pool' : 'loop/finish-all', status: 'blocked' },
      ts: 0,
      leftoverSuspended: ['dispatch-loop-hardening/3.3', 'dispatch-loop-hardening/4.2'],
    }
  }
  const DEADLOCK: LoopEscalation = {
    kind: 'deadlock',
    ownerSessionId: 'sess-a1',
    source: { slug: 'dispatch-loop-hardening' },
    blockedItems: [{ taskKey: 'dispatch-loop-hardening/3.2', note: '实现分页接口' }],
  }
  const counts = { completed: 5, pending: 0, blocked: 1 }

  /** 重建 suspend 登记行（default-assembly.buildRebuiltRecord 写点同形——deadlock 投影 + rebuild 投影） */
  function rebuiltSuspendRecord(id: string, overrides: Partial<LoopRecord> = {}): LoopRecord {
    return recordOf({
      id,
      ownerSessionId: 'sess-a1',
      suspended: { escalation: DEADLOCK, since: 0 },
      rebuild: rebuildOf('suspend'),
      progress: counts,
      ...overrides,
    })
  }

  it('全链 · 重建 suspend：经 awaitHandling 入等待处理册，renderInjection 输出 S3 体且状态行为「循环受阻——进程重启，循环不可续跑。」（逐字）', () => {
    const registry = createLoopRegistry()
    registry.awaitHandling(rebuiltSuspendRecord('loop-1'))
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain('- 状态: 循环受阻——进程重启，循环不可续跑。')
    expect(owner).not.toContain('已阻塞任务')
  })

  it('全链 · 反例：rebuild 投影缺席的 awaiting 登记（loopEnd=timeout 同径）不输出重启状态行——守卫可红', () => {
    const registry = createLoopRegistry()
    const withoutRebuild = recordOf({ id: 'loop-0', ownerSessionId: 'sess-a1', progress: counts }) as LoopRecord & { loopEnd?: string }
    withoutRebuild.loopEnd = 'timeout'
    registry.awaitHandling(withoutRebuild)
    expect(renderInjection('sess-a1', registry)).not.toContain('循环受阻——进程重启，循环不可续跑。')
  })

  it('全链 · 遗留行：经 awaitHandling 入等待处理册的重建登记，renderInjection 循环级组含「遗留」行（awaiting 相位各场景体）；rebuild.leftoverSuspended 缺席反例不出现', () => {
    const leftoverLine = '- 遗留: dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2'
    // suspend（S3 体）
    const suspendRegistry = createLoopRegistry()
    suspendRegistry.awaitHandling(rebuiltSuspendRecord('loop-2'))
    const suspendText = renderInjection('sess-a1', suspendRegistry)
    expect(suspendText).toContain(leftoverLine)
    // 循环级组内：遗留行在任务级组头之前
    const lines = suspendText.split('\n')
    expect(lines.indexOf(leftoverLine)).toBeLessThan(lines.indexOf('任务级: dispatch-loop-hardening/3.2'))
    // finish-all（S4 体，不同 verb）
    const finishedRegistry = createLoopRegistry()
    finishedRegistry.awaitHandling(recordOf({ id: 'loop-3', ownerSessionId: 'sess-a1', loopEnd: 'finished-all', rebuild: rebuildOf('finish-all') } as Partial<LoopRecord>))
    expect(renderInjection('sess-a1', finishedRegistry)).toContain(leftoverLine)
    // 反例：rebuild 投影缺席 → 「遗留」行不出现
    const bareRegistry = createLoopRegistry()
    bareRegistry.awaitHandling(recordOf({ id: 'loop-4', ownerSessionId: 'sess-a1', loopEnd: 'finished-all' } as Partial<LoopRecord>))
    expect(renderInjection('sess-a1', bareRegistry)).not.toContain('- 遗留:')
  })

  it('全链 · 残缺重建登记（suspended 投影缺席）仍按 S3 骨架渲染重启状态行，渲染不抛错', () => {
    const registry = createLoopRegistry()
    registry.awaitHandling(recordOf({ id: 'loop-5', ownerSessionId: 'sess-a1', rebuild: rebuildOf('suspend') }))
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(text).toContain('- 状态: 循环受阻——进程重启，循环不可续跑。')
  })

  it('零回归：运行径登记无 rebuild 投影 = 无「遗留」行，S3 状态行沿用原逐字文本', () => {
    const record = recordOf({ id: 'loop-6', ownerSessionId: 'sess-a1', suspended: { escalation: DEADLOCK, since: 0 } })
    const text = renderStateSection(record, 'suspended', { progress: counts })
    expect(text).not.toContain('- 遗留:')
    expect(text).toContain('- 状态: 循环受阻——无可执行任务，已阻塞任务 1 个。')
  })
})

describe('renderStateSection · S5 等待超时（awaiting + loopEnd=timeout）', () => {
  /** 带等待处理终态的登记行（settleLoopRecord 写点——测试侧同形构造） */
  function timeoutRecord(): LoopRecord {
    return recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
  }
  const counts = { completed: 6, pending: 1, blocked: 1 }

  it('循环级体：标题【任务循环·超时】+ 进度/处置/取证（场景总表 S5 逐字）', () => {
    const record = timeoutRecord()
    ;(record as { loopEnd?: string }).loopEnd = 'timeout'
    const text = renderStateSection(record, 'awaiting', { progress: counts })
    expect(text.split('\n')).toEqual([
      '【任务循环·超时】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 6 · 待处理 1 · 已阻塞 1',
      '- 处置: 用 rescue-task-loop 技能处置已阻塞任务。确认前置可满足后 dispatch_task 重开循环。',
      '- 取证: 用 query_task 查已阻塞任务的执行记录与前置；归类所指的前驱缺陷用 get_bug 读；再读材料。',
    ])
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('非 timeout 等待处理登记不走 S5 体——待你裁决骨架不变（旧登记零 loopEnd 兼容）', () => {
    const text = renderStateSection(recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1' }), 'awaiting')
    expect(text).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(text).not.toContain('- 处置:')
    expect(text).not.toContain('- 取证:')
  })
})

describe('renderStateSection · S5 等待超时 · 任务级组（已阻塞任务六项信息）', () => {
  /** 带等待处理终态的登记行（settleLoopRecord 写点——测试侧同形构造） */
  function timeoutRecord(): LoopRecord {
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    return record
  }
  const counts = { completed: 6, pending: 1, blocked: 1 }

  it('任务级组：每个已阻塞任务一组，六项信息格式同 S2（取 blockedByTask，缺席项整行省略）', () => {
    const text = renderStateSection(timeoutRecord(), 'awaiting', {
      progress: counts,
      blockedByTask: {
        'dispatch-loop-hardening/3.3': {
          reason: '样式令牌缺席，渲染回落默认值。',
          commitHash: '3f2a1c9',
          resumeDoc: 'C:\\rt\\d\\3.3\\resume.md',
          fixRound: 2,
          recurrenceCount: 2,
          classification: '同族复发（前驱 bug-a）',
          similarCandidates: 3,
          incidentDir: 'C:\\rt\\d\\3.3\\_incident\\',
        },
      },
    })
    expect(text.split('\n')).toEqual([
      '【任务循环·超时】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 6 · 待处理 1 · 已阻塞 1',
      '- 处置: 用 rescue-task-loop 技能处置已阻塞任务。确认前置可满足后 dispatch_task 重开循环。',
      '- 取证: 用 query_task 查已阻塞任务的执行记录与前置；归类所指的前驱缺陷用 get_bug 读；再读材料。',
      '任务级: dispatch-loop-hardening/3.3',
      '- 原因: 样式令牌缺席，渲染回落默认值。',
      '- 已做: 提交 3f2a1c9',
      '- 续跑说明: C:\\rt\\d\\3.3\\resume.md',
      '- 修复链: 第 2 次修复后仍已阻塞',
      '- 同缝复发: 2 次',
      '- 归类: 同族复发（前驱 bug-a）',
      '- 疑似同族候选: 3 条',
      '- 材料: C:\\rt\\d\\3.3\\_incident\\',
    ])
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('多个已阻塞任务各成一组（blockedByTask 键序）；组头零 extras 也保留', () => {
    const text = renderStateSection(timeoutRecord(), 'awaiting', {
      progress: counts,
      blockedByTask: {
        'd/3.3': { reason: '依赖 3.2 接口形状。' },
        'd/4.1': {},
      },
    })
    expect(text).toContain('任务级: d/3.3')
    expect(text).toContain('- 原因: 依赖 3.2 接口形状。')
    expect(text).toContain('任务级: d/4.1')
    expect(text.indexOf('任务级: d/3.3')).toBeLessThan(text.indexOf('任务级: d/4.1'))
  })

  it('renderInjection 全链：awaiting + loopEnd=timeout 登记输出 S5 循环级组（owner 与接管集同得；任务级 extras 管道归写回任务）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·超时】dispatch-loop-hardening')
    expect(owner).toContain('- 处置: 用 rescue-task-loop 技能处置已阻塞任务。确认前置可满足后 dispatch_task 重开循环。')
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain('【任务循环·超时】dispatch-loop-hardening')
  })
})

describe('renderStateSection · S4 全部完成（awaiting + loopEnd=finished-all）', () => {
  /** 带全部完成终态的登记行（settleLoopRecord 写点——测试侧同形构造；数值全部读登记） */
  function finishRecord(input: {
    progress?: { completed: number; pending: number; blocked: number }
    flywheel?: {
      passRate: number
      reworkRatio: number
      waveCount: number
      fixDensity: number
      threshold: number
      overThreshold: boolean
      usedRounds: number
    }
    specDoc?: string
    runtimeDir?: string
  }): LoopRecord {
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & {
      loopEnd?: string
      specDoc?: string
      runtimeDir?: string
    }
    record.loopEnd = 'finished-all'
    if (input.progress !== undefined) record.progress = input.progress
    if (input.flywheel !== undefined) record.flywheel = input.flywheel
    if (input.specDoc !== undefined) record.specDoc = input.specDoc
    if (input.runtimeDir !== undefined) record.runtimeDir = input.runtimeDir
    return record
  }

  it('循环级体：标题【任务循环·全部完成】+ 进度/状态/规格/修复轮次/飞轮（数值全读登记；未越阈无「越阈」行）', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: { passRate: 1, reworkRatio: 0, waveCount: 0, fixDensity: 0, threshold: 6, overThreshold: false, usedRounds: 0 },
        specDoc: 'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md',
      }),
      'awaiting',
    )
    expect(text.split('\n')).toEqual([
      '【任务循环·全部完成】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 8 · 待处理 0 · 已阻塞 0',
      '- 状态: 等待验收。',
      '- 规格: Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md',
      '- 修复轮次: 已用 0 / 上限 1',
      '- 飞轮: 一次通过率 100% · 返工增量比 0% · 修正波次 0 · fix 密度 0% · 未越阈，阈值 6',
      '- 评审: 派 spec-reviewer、architecture-reviewer、code-reviewer 组成评审组，各自评审。',
      '- 决断: 你汇总三份评审结论后决断。阻塞项 = 验收判据未满足、规格目标未达成、破坏架构分层。其余为非阻塞项。',
      '- 非阻塞项: 用 record_bug 逐条登记。不建修复任务。',
      '- 阻塞项: add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），dispatch_task 重开循环。是否继续对照修复轮次。',
      '- 呈报: 验收结论给用户。规格与 Goal 的确认由用户决定。',
      '- 无阻塞项后: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、运行时目录的 dispatch.jsonl、各任务目录的执行日志。',
      '- 沉淀: 委派 knowledge-curator，以复盘结论为输入。',
      '- 收口: 落 retro-done。',
    ])
    expect(text).not.toContain('- 越阈:')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('飞轮实时数值按登记投影（百分数一位小数、整数不带小数位）；越阈时其后出现「越阈」行；轮次上限取 extras.roundLimit', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 5, pending: 0, blocked: 0 },
        flywheel: { passRate: 0.6, reworkRatio: 0.2, waveCount: 3, fixDensity: 0.25, threshold: 6, overThreshold: true, usedRounds: 2 },
        specDoc: 'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md',
      }),
      'awaiting',
      { roundLimit: 6 },
    )
    expect(text).toContain('- 修复轮次: 已用 2 / 上限 6')
    expect(text).toContain('- 飞轮: 一次通过率 60% · 返工增量比 20% · 修正波次 3 · fix 密度 25% · 已越阈，阈值 6')
    const flywheelIndex = text.indexOf('- 飞轮:')
    const overIndex = text.indexOf('- 越阈: 复盘与沉淀照常完成，并登记卷宗。')
    expect(overIndex).toBeGreaterThan(flywheelIndex)
    expect(text.indexOf('\n', flywheelIndex) + 1).toBe(overIndex)
  })

  it('缺席行省略：flywheel 与 specDoc 缺席 = 飞轮/修复轮次/规格行整行省略；进度与状态行恒在（进度读登记 record.progress）', () => {
    const text = renderStateSection(finishRecord({ progress: { completed: 3, pending: 0, blocked: 0 } }), 'awaiting')
    expect(text.split('\n')).toEqual([
      '【任务循环·全部完成】dispatch-loop-hardening',
      '循环级',
      '- 进度: 已完成 3 · 待处理 0 · 已阻塞 0',
      '- 状态: 等待验收。',
      '- 评审: 派 spec-reviewer、architecture-reviewer、code-reviewer 组成评审组，各自评审。',
      '- 决断: 你汇总三份评审结论后决断。阻塞项 = 验收判据未满足、规格目标未达成、破坏架构分层。其余为非阻塞项。',
      '- 非阻塞项: 用 record_bug 逐条登记。不建修复任务。',
      '- 阻塞项: add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），dispatch_task 重开循环。是否继续对照修复轮次。',
      '- 呈报: 验收结论给用户。规格与 Goal 的确认由用户决定。',
      '- 无阻塞项后: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、运行时目录的 dispatch.jsonl、各任务目录的执行日志。',
      '- 沉淀: 委派 knowledge-curator，以复盘结论为输入。',
      '- 收口: 落 retro-done。',
    ])
    expect(text).not.toContain('- 规格:')
    expect(text).not.toContain('- 修复轮次:')
    expect(text).not.toContain('- 飞轮:')
    expect(text).not.toContain('任务概要')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('非 finished-all 等待处理登记不走 S4 体（互斥单选：timeout 仍走 S5；骨架「待你裁决」不变）', () => {
    const skeleton = renderStateSection(recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1' }), 'awaiting')
    expect(skeleton).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(skeleton).not.toContain('- 飞轮:')
    const record = recordOf({ id: 'loop-3', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    expect(renderStateSection(record, 'awaiting')).toContain('【任务循环·超时】')
  })

  it('收尾编排八行：评审/决断/非阻塞项/阻塞项/呈报/无阻塞项后/沉淀/收口，行序与措辞逐字（spec S4）', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: { passRate: 1, reworkRatio: 0, waveCount: 0, fixDensity: 0, threshold: 6, overThreshold: false, usedRounds: 0 },
        specDoc: 'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md',
      }),
      'awaiting',
    )
    const tail = text.split('\n').slice(-8)
    expect(tail).toEqual([
      '- 评审: 派 spec-reviewer、architecture-reviewer、code-reviewer 组成评审组，各自评审。',
      '- 决断: 你汇总三份评审结论后决断。阻塞项 = 验收判据未满足、规格目标未达成、破坏架构分层。其余为非阻塞项。',
      '- 非阻塞项: 用 record_bug 逐条登记。不建修复任务。',
      '- 阻塞项: add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），dispatch_task 重开循环。是否继续对照修复轮次。',
      '- 呈报: 验收结论给用户。规格与 Goal 的确认由用户决定。',
      '- 无阻塞项后: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、运行时目录的 dispatch.jsonl、各任务目录的执行日志。',
      '- 沉淀: 委派 knowledge-curator，以复盘结论为输入。',
      '- 收口: 落 retro-done。',
    ])
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('收尾编排八行恒在（飞轮/规格缺席时仍完整出现）', () => {
    const text = renderStateSection(finishRecord({ progress: { completed: 3, pending: 0, blocked: 0 } }), 'awaiting')
    expect(text).toContain('- 评审: 派 spec-reviewer、architecture-reviewer、code-reviewer 组成评审组，各自评审。')
    expect(text).toContain('- 收口: 落 retro-done。')
  })

  it('runtimeDir 登记：S4「无阻塞项后」行渲染真实路径（dispatch.jsonl 绝对路径与运行时目录绝对路径——join 按宿主平台分隔符；不出现 task_loop.task_dir 键名）', () => {
    const runtimeDir = join('C:', 'Users', 'panda', 'AppData', 'Roaming', 'dsh-desktop', 'harness', 'forge', 'projects', 'demo-project', 'injection-contract-demo')
    const text = renderStateSection(
      finishRecord({ progress: { completed: 8, pending: 0, blocked: 0 }, runtimeDir }),
      'awaiting',
    )
    const expectedLine = `- 无阻塞项后: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、${join(runtimeDir, 'dispatch.jsonl')}、${runtimeDir} 下各任务目录的执行日志。`
    expect(text.split('\n')).toContain(expectedLine)
    expect(text).toContain(join(runtimeDir, 'dispatch.jsonl'))
    expect(text).not.toContain('task_loop.task_dir')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('专家团缺席（extras.expertsAvailable=false）：评审行改派子代理，其余七行不变', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 8, pending: 0, blocked: 0 } }),
      'awaiting',
      { expertsAvailable: false },
    )
    expect(text).toContain('- 评审: 派多个子代理组成评审组，各自评审。')
    expect(text).not.toContain('- 评审: 派 spec-reviewer')
    expect(text).toContain('- 决断: 你汇总三份评审结论后决断。阻塞项 = 验收判据未满足、规格目标未达成、破坏架构分层。其余为非阻塞项。')
    expect(text).toContain('- 收口: 落 retro-done。')
  })

  it('renderInjection 全链：finished-all 等待处理登记输出 S4 循环级组（owner 与接管集同得；零数据库调用——全读登记）', () => {
    const registry = createLoopRegistry()
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: { passRate: 1, reworkRatio: 0, waveCount: 0, fixDensity: 0, threshold: 6, overThreshold: false, usedRounds: 0 },
      specDoc: 'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md',
    })
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·全部完成】dispatch-loop-hardening')
    expect(owner).toContain('- 进度: 已完成 8 · 待处理 0 · 已阻塞 0')
    expect(owner).toContain('- 规格: Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md')
    expect(owner).toContain('- 修复轮次: 已用 0 / 上限 1')
    expect(owner).toContain('- 飞轮: 一次通过率 100% · 返工增量比 0% · 修正波次 0 · fix 密度 0% · 未越阈，阈值 6')
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain('【任务循环·全部完成】')
    expect(renderInjection('sess-out', registry)).toBe('')
  })

  it('renderInjection 读设置（2.17）：轮次上限 = settings flywheel.reviewAutoFixRounds 当前值——改设置后下一回合渲染的上限随之变化', async () => {
    resetLoopInjectionLog()
    try {
      const registry = createLoopRegistry()
      const record = finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: { passRate: 1, reworkRatio: 0, waveCount: 0, fixDensity: 0, threshold: 6, overThreshold: false, usedRounds: 1 },
      })
      registry.register(record)
      registry.awaitHandling(record)
      // settings 后端替身（get 每调现读——core forgeSettings 文件语义同形）
      let rounds: number | undefined
      const settings = {
        get: async () => {
          const value: { flywheel?: { reviewAutoFixRounds: number } } = {}
          if (rounds !== undefined) value.flywheel = { reviewAutoFixRounds: rounds }
          return value
        },
      }
      const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
      // 改设置 6 → 预取落地后的下一回合渲染上限随之变化
      rounds = 6
      renderInjection('sess-a1', registry, undefined, undefined, settings as never)
      await flush()
      expect(renderInjection('sess-a1', registry, undefined, undefined, settings as never)).toContain(
        '- 修复轮次: 已用 1 / 上限 6',
      )
      // 再改 3 → 同径跟随
      rounds = 3
      renderInjection('sess-a1', registry, undefined, undefined, settings as never)
      await flush()
      expect(renderInjection('sess-a1', registry, undefined, undefined, settings as never)).toContain(
        '- 修复轮次: 已用 1 / 上限 3',
      )
    } finally {
      resetLoopInjectionLog()
    }
  })
})

describe('renderStateSection · S6 连续派发失败（awaiting + loopEnd=halted）', () => {
  /** 带连续失败终态读数的登记行（haltLoop 写点——测试侧同形构造） */
  function haltRecord(halt: { failures: number; error: string }): LoopRecord {
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & {
      loopEnd?: string
      halt?: { failures: number; error: string }
    }
    record.loopEnd = 'halted'
    record.halt = halt
    return record
  }

  it('循环级组：标题【任务循环·连续失败】+ 事件/阶段/错误（首行）/处置（场景总表 S6 逐字）', () => {
    const text = renderStateSection(haltRecord({ failures: 3, error: 'ENOSPC: no space left on device\n    at spawn (node:child_process)' }), 'awaiting')
    expect(text.split('\n')).toEqual([
      '【任务循环·连续失败】dispatch-loop-hardening',
      '循环级',
      '- 事件: 启动子代理连续失败 3 次',
      '- 阶段: 启动子代理',
      '- 错误: ENOSPC: no space left on device',
      '- 处置: 先检查环境（进程、内存、磁盘）。排除后 dispatch_task 重开循环。当前实例不会自动恢复。',
    ])
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('错误原文缺席：错误行整行省略（不输出空值行），其余行不变', () => {
    const text = renderStateSection(haltRecord({ failures: 3, error: '' }), 'awaiting')
    expect(text).not.toContain('- 错误:')
    expect(text).toContain('- 事件: 启动子代理连续失败 3 次')
    expect(text).toContain('- 阶段: 启动子代理')
    expect(text).toContain('- 处置: 先检查环境（进程、内存、磁盘）。排除后 dispatch_task 重开循环。当前实例不会自动恢复。')
  })

  it('非 halted 等待处理登记不走 S6 体；halted 不误走 S5 体（互斥单选）', () => {
    const halted = renderStateSection(haltRecord({ failures: 3, error: 'boom' }), 'awaiting')
    expect(halted).toContain('【任务循环·连续失败】')
    expect(halted).not.toContain('- 进度:')
    expect(halted).not.toContain('- 处置: 用 rescue-task-loop 技能')
    const timeout = renderStateSection(
      (() => {
        const record = recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
        record.loopEnd = 'timeout'
        return record
      })(),
      'awaiting',
    )
    expect(timeout).toContain('【任务循环·超时】')
    expect(timeout).not.toContain('- 事件:')
  })

  it('renderInjection 全链：halted 等待处理登记输出连续失败段（owner 与接管集同得）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & {
      loopEnd?: string
      halt?: { failures: number; error: string }
    }
    record.loopEnd = 'halted'
    record.halt = { failures: 3, error: 'spawn ENOENT' }
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·连续失败】dispatch-loop-hardening')
    expect(owner).toContain('- 错误: spawn ENOENT')
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain('【任务循环·连续失败】dispatch-loop-hardening')
  })
})

describe('S7 用户主动停止：无注入', () => {
  it('stop_task_loop 停止 = registry.remove——投影整体消失，不产生【任务循环·循环已停止】段', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.remove('loop-1')
    const text = renderInjection('sess-a1', registry)
    expect(text).toBe('')
    expect(text).not.toContain('循环已停止')
  })

  it('等待处理册恒不含 stop 终态——「循环已停止」标题词不因登记渲染出现（写入时点表 stop 不重建）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'stopped'
    registry.register(record)
    registry.awaitHandling(record)
    const text = renderInjection('sess-a1', registry)
    expect(text).not.toContain('【任务循环·循环已停止】')
    expect(text).not.toContain('- 处置:')
    expect(text).not.toContain('- 取证:')
  })
})

describe('loopStateTitleWord · 场景码 → 循环状态词单源', () => {
  it('写入时点表场景码逐个映射标准词（挂起用徽记「挂起」）', () => {
    expect(loopStateTitleWord('startup/from-scratch')).toBe('进行中')
    expect(loopStateTitleWord('startup/resume-inflight')).toBe('进行中')
    expect(loopStateTitleWord('blocked/ask-user')).toBe('挂起')
    expect(loopStateTitleWord('suspend/task-paused')).toBe('挂起')
    expect(loopStateTitleWord('loop/blocked-pool')).toBe('循环受阻')
    expect(loopStateTitleWord('loop/timeout')).toBe('超时')
    expect(loopStateTitleWord('loop/halt')).toBe('连续失败')
    expect(loopStateTitleWord('loop/finish-all')).toBe('全部完成')
    expect(loopStateTitleWord('loop/stopped')).toBe('循环已停止')
  })

  it('映射值域 ⊆ 标准词集（不出现自造状态词）', () => {
    const standard = ['进行中', '挂起', '待你裁决', '循环受阻', '超时', '连续失败', '全部完成', '循环已停止']
    for (const scenario of FORGE_PROGRESS_SCENARIOS) expect(standard).toContain(loopStateTitleWord(scenario))
  })
})

describe('模板正本（P1–P9 + 结束族）', () => {
  const payload = payloadOf(
    recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      inFlight: {
        taskRef: { slug: 'dispatch-loop-hardening', localId: '2.3' },
        taskKey: 'dispatch-loop-hardening/2.3',
        taskId: 'uuid',
        title: '样例',
      },
      suspended: { escalation: ESCALATION, since: 0 },
    }),
  )

  it('P1 协作规则：标题/分组逐字在场，不含容器名（文本纪律——协作规则只写行为约束，容器在状态段）', () => {
    const text = renderP1(payload)
    expect(text).toContain('**角色定位**')
    expect(text).toContain('**运行方式**')
    expect(text).not.toContain('dispatch-loop-hardening')
    expect(text).not.toMatch(/(add_tasks|dispatch_task|query_task|stop_task_loop|record_bug|get_bug|list_bugs|submit_task|source_task)/)
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('P3 挂起：slug/taskKey/reason 已替换（P2 守卫模板已删——生产拒绝径在 dispatch-task.ts 自建单分支文案）', () => {
    const text = renderP3(payload)
    expect(text).toContain('【任务循环挂起】')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('P9 挂起处理指引：taskKey 呈现键为 slug/localId 短形', () => {
    const text = renderP9(payload)
    expect(text).toContain('- dispatch-loop-hardening 有一个挂起中的任务循环（任务 2.3，原因见上）。')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('结束族 kind 分支互斥单选：finished-all 即 P8 评审指示（无重复结束块）；其余分支不追加', () => {
    const all = renderEndOfLoop('finished-all', payload)
    expect(all).toContain('【代码评审指示】')
    expect(all).not.toContain('【任务循环结束】')
    for (const kind of ['blocked-residue', 'spawn-failure', 'wait-timeout'] as const) {
      expect(renderEndOfLoop(kind, payload)).not.toContain('【代码评审指示】')
    }
    expect(renderEndOfLoop('spawn-failure', payload)).toContain('【任务循环终止·派发失败】')
    expect(renderEndOfLoop('wait-timeout', payload)).toContain('【任务循环终止·等待超时】')
  })

  it('P8 组装期单选（loop-review-experts）：expertsAvailable=true 三路措辞 / 缺席回落 subagent 分域，两态互斥零冗余', () => {
    const withExperts = renderEndOfLoop('finished-all', { ...payload, expertsAvailable: true })
    expect(withExperts).toContain('三路交叉评审：spec-reviewer（目标面')
    expect(withExperts).toContain('architecture-reviewer（结构面')
    expect(withExperts).toContain('code-reviewer（范围面')
    expect(withExperts).toContain('主会话交叉比对后决断')
    expect(withExperts).not.toContain('subagent')
    const fallback = renderEndOfLoop('finished-all', { ...payload, expertsAvailable: false })
    expect(fallback).toContain('派多个 subagent 分域交叉评审，各 agent 独立评审后汇总结论')
    // 回落版零三路实名（防「措辞点名、档案缺席」错位反向残留）
    for (const key of LOOP_REVIEW_EXPERT_KEYS) expect(fallback).not.toContain(key)
    // 缺省（字段缺席）= 回落口径——装配面注入前保守
    expect(renderEndOfLoop('finished-all', payload)).toContain('subagent 分域交叉评审')
  })

  it('expertsAvailable 检测集与三路措辞同源（LOOP_REVIEW_EXPERT_KEYS 三键逐个出现在专家版渲染产物）', () => {
    expect([...LOOP_REVIEW_EXPERT_KEYS]).toEqual(['spec-reviewer', 'code-reviewer', 'architecture-reviewer'])
    const withExperts = renderEndOfLoop('finished-all', { ...payload, expertsAvailable: true })
    for (const key of LOOP_REVIEW_EXPERT_KEYS) expect(withExperts).toContain(key)
  })

  it('结束族 blocked-residue：完成/阻塞计数已替换（counts 载荷驱动）', () => {
    const text = renderEndOfLoop('blocked-residue', { ...payload, completed: 3, blocked: 2 })
    expect(text).toContain('已完成 3，blocked 2。')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('全部模板渲染产物零残留占位符（替换纪律——绝不把占位原文发给模型）', () => {
    const texts = [
      renderP1(payload),
      renderP3(payload),
      renderP9(payload),
      renderEndOfLoop('finished-all', { ...payload, completed: 1, blocked: 0 }),
      renderEndOfLoop('blocked-residue', { ...payload, completed: 0, blocked: 1 }),
      renderEndOfLoop('spawn-failure', payload),
      renderEndOfLoop('wait-timeout', payload),
    ]
    for (const text of texts) expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('P1 渲染产物含范围纪律节与测试纪律节（测试边界/基线两节已迁 AGENTS.md，提示段只留正本指向）', () => {
    const text = renderP1(payload)
    // 范围纪律节（独立短节——契约条款移出测试边界纪律）
    expect(text).toContain('**范围纪律**')
    expect(text).toContain('超出任务范围或提案契约的改动不上')
    expect(text).toContain('偏差上抛主会话裁决，不就地改提案或交付')
    // 测试纪律节（正本指向 AGENTS.md；两节条文不在提示段）
    expect(text).toContain('**测试纪律**')
    expect(text).toContain('AGENTS.md')
    expect(text).toContain('循环开跑后先跑一次全量单元/集成测试作基线的例外条款')
    expect(text).not.toContain('**测试边界纪律**')
    expect(text).not.toContain('**测试基线')
    expect(text).not.toContain('test-baseline.md')
    expect(text).not.toContain('测试替身')
    expect(text).not.toContain('记入测试基线文档')
  })

  it('P1 三节每节非空行 ≤3（按 **节名** 头行切节的纯函数断言）', () => {
    /** 按 **节名** 头行切节，取指定节内非空行数（编写期断言辅助——纯函数零状态） */
    const sectionLines = (text: string, header: string): string[] => {
      const lines = text.split('\n')
      const start = lines.findIndex((line) => line.trim() === header)
      expect(start).toBeGreaterThanOrEqual(0)
      const body: string[] = []
      for (let i = start + 1; i < lines.length; i += 1) {
        if (/^\*\*.+\*\*$/.test(lines[i]!.trim())) break
        if (lines[i]!.trim() !== '') body.push(lines[i]!.trim())
      }
      return body
    }
    const p1 = renderP1(payload)
    expect(sectionLines(p1, '**范围纪律**').length).toBeLessThanOrEqual(3)
    // 测试纪律节只剩指向行（两节条文已迁 AGENTS.md——提示段行数收窄的逐字锚）
    expect(sectionLines(p1, '**测试纪律**')).toEqual(['- 测试边界与基线纪律的正本在工作区约定文档 AGENTS.md——含循环开跑后先跑一次全量单元/集成测试作基线的例外条款。'])
  })

  it('P8_REVIEW_COMMON 含五关口全量测试边界评审条目（提案方案 3 逐点在场——两态共用）', () => {
    for (const mode of [true, false] as const) {
      const text = renderEndOfLoop('finished-all', { ...payload, expertsAvailable: mode })
      expect(text).toContain('正式代码路径是否触达测试替身')
      expect(text).toContain('e2e profile/回放配置替代真实实现的点名形态')
      expect(text).toContain('模拟轨与黑盒轨是否分别发现、执行和统计')
      expect(text).toContain('断言是否可实际失败')
      expect(text).toContain('验收目标/验收标准是否以替身混入为通过条件')
      expect(text).toContain('回放日志不证明真实供应商闭环')
      expect(text).toContain('观察证据不推断后端行为')
      expect(text).toContain('结果经公开接口核对')
      expect(text).toContain('独立出口/外部访问证据')
      expect(text).toContain('静态关键词命中只定位不定罪')
      expect(text).toContain('不连带删除测试侧 fake')
      expect(text).toContain('测试侧组合根')
      expect(text).toContain('正式装配组合根恒不接受测试配置切换')
    }
  })

  it('P8_REVIEW_COMMON 含零测试链复核条目（提案方案 3——两态共用：零测试任务时复核关键改动的测试必要性）', () => {
    for (const mode of [true, false] as const) {
      const text = renderEndOfLoop('finished-all', { ...payload, expertsAvailable: mode })
      expect(text).toContain('零测试链复核')
      expect(text).toContain('本次循环零测试任务时')
      expect(text).toContain('复核关键改动的测试必要性')
      expect(text).toContain('最小单元/契约覆盖而缺席')
    }
  })

  it('detectResidualPlaceholder 对 P1/P8 全部新增行零残留（非占位符尖括号零豁免）', () => {
    const lines = [
      ...renderP1(payload).split('\n').filter((line) => line.startsWith('- ')),
      ...renderEndOfLoop('finished-all', { ...payload, expertsAvailable: true }).split('\n').filter((line) => line.startsWith('- ')),
    ]
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(detectResidualPlaceholder(line)).toBeUndefined()
  })
})

describe('复盘指引边界（end-of-loop-instruction 2.8）：只在 S4 注入收尾编排', () => {
  /** 复盘/沉淀/收口指引词集（S5/S6/S7 注入与消息、finished-all 消息面全禁——收尾编排 S4 注入专属） */
  const RETRO_GUIDANCE_WORDS = ['复盘与知识沉淀指示', '委派 retro-reviewer', '委派 knowledge-curator', 'retro-done'] as const
  /** 结束族载荷（同模板正本 describe 的构造形态） */
  const payload = payloadOf(
    recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      suspended: { escalation: ESCALATION, since: 0 },
    }),
  )

  /** 带等待处理终态的登记行（测试侧同形构造） */
  function endRecord(loopEnd: string): LoopRecord {
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = loopEnd
    return record
  }

  it('S5 超时注入与 wait-timeout 结束族产物不含复盘/沉淀/收口指引', () => {
    const injection = renderStateSection(endRecord('timeout'), 'awaiting', { progress: { completed: 6, pending: 1, blocked: 1 } })
    const message = renderEndOfLoop('wait-timeout', payload)
    for (const text of [injection, message]) {
      for (const word of RETRO_GUIDANCE_WORDS) expect(text).not.toContain(word)
    }
  })

  it('S6 连续失败注入与 spawn-failure/blocked-residue 结束族产物不含复盘/沉淀/收口指引', () => {
    const record = endRecord('halted') as LoopRecord & { halt?: { failures: number; error: string } }
    record.halt = { failures: 3, error: 'spawn ENOENT' }
    const injection = renderStateSection(record, 'awaiting')
    for (const text of [injection, renderEndOfLoop('spawn-failure', payload), renderEndOfLoop('blocked-residue', payload)]) {
      for (const word of RETRO_GUIDANCE_WORDS) expect(text).not.toContain(word)
    }
  })

  it('S7 用户主动停止 = registry.remove——零注入零指引载体', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.remove('loop-1')
    expect(renderInjection('sess-a1', registry)).toBe('')
  })

  it('finished-all 结束族（消息面）不再引用复盘指示段——按系统提示词状态段收尾编排处理', () => {
    const message = renderEndOfLoop('finished-all', payload, { acReconciliation: [], materials: ['- C:\\rt\\dispatch.jsonl — 事件流'] })
    for (const word of RETRO_GUIDANCE_WORDS) expect(message).not.toContain(word)
    expect(message).toContain('按系统提示词')
  })

  it('awaiting 注入只含场景总表内容：超时/连续失败/全部完成注入零总表外键名', () => {
    const timeout = renderStateSection(endRecord('timeout'), 'awaiting', { progress: { completed: 6, pending: 1, blocked: 1 } })
    const halted = renderStateSection(endRecord('halted'), 'awaiting')
    const finished = renderStateSection(endRecord('finished-all'), 'awaiting', {
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: { passRate: 1, reworkRatio: 0, waveCount: 0, fixDensity: 0, threshold: 6, overThreshold: false, usedRounds: 0 },
    })
    for (const [text, keys] of [
      [timeout, ['进度', '处置', '取证']],
      [halted, ['事件', '阶段', '错误', '处置']],
      [finished, ['进度', '状态', '修复轮次', '飞轮', '评审', '决断', '非阻塞项', '阻塞项', '呈报', '无阻塞项后', '沉淀', '收口']],
    ] as const) {
      for (const line of text.split('\n')) {
        if (line.startsWith('- ')) expect(keys.some((key) => line.startsWith(`- ${key}:`)), `总表外键名行：${line}`).toBe(true)
      }
    }
  })
})

describe('AC 对账节与评审材料面（spec §2.2——收口代码评审指示）', () => {
  const payload = payloadOf(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
  const items: AcReconciliationItem[] = [
    {
      taskKey: 'feat-x/t4',
      settledCriterion: '验收标准全部达成，交付可用',
      definitionCriteria: ['全部验收标准逐条核销', '交付物在任务目录可追溯'],
    },
    { taskKey: 'feat-x/t7', settledCriterion: '报告已生成', definitionCriteria: [] },
  ]
  const materials = [
    '零、事实材料（先读后评，结论须能追溯到下列文件）：',
    '- 事件流（整读，残缺行跳过）：C:\\rt\\feat-x\\dispatch.jsonl',
    '  - t1：C:\\rt\\feat-x\\t1\\',
  ]

  it('AC 对账节：逐条列任务号、结算原文、任务定义原文（任务域三列）', () => {
    const text = renderEndOfLoop('finished-all', payload, { acReconciliation: items })
    expect(text).toContain('**AC 对账**')
    expect(text).toContain('- feat-x/t4｜结算原文：验收标准全部达成，交付可用｜任务定义原文：全部验收标准逐条核销；交付物在任务目录可追溯')
    expect(text).toContain('- feat-x/t7｜结算原文：报告已生成｜任务定义原文：（无）')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('无可对账项（缺省或空清单）：AC 对账节注明「无」', () => {
    for (const extras of [undefined, { acReconciliation: [] as AcReconciliationItem[] }]) {
      const text = renderEndOfLoop('finished-all', payload, extras)
      expect(text).toContain('**AC 对账**')
      expect(text).toContain('- 无')
    }
  })

  it('评审材料面：复用 renderRetroMaterials 产物行集（同源路径），并注明结算信息不在其中', () => {
    const withMaterials = renderEndOfLoop('finished-all', payload, { acReconciliation: [], materials })
    expect(withMaterials).toContain('**评审材料面**')
    expect(withMaterials).toContain('结算信息不在其中，须读任务查询')
    expect(withMaterials).toContain('- 事件流（整读，残缺行跳过）：C:\\rt\\feat-x\\dispatch.jsonl')
    expect(withMaterials).toContain('  - t1：C:\\rt\\feat-x\\t1\\')
    // 材料面缺席 = 该节省略
    const withoutMaterials = renderEndOfLoop('finished-all', payload, { acReconciliation: [] })
    expect(withoutMaterials).not.toContain('**评审材料面**')
  })

  it('指示文本含「委派评审时把材料面与 AC 对账节写进简报」一句（材料面缺席仍在场）', () => {
    for (const extras of [undefined, { acReconciliation: [], materials }] as const) {
      expect(renderEndOfLoop('finished-all', payload, extras)).toContain('委派评审时把材料面与 AC 对账节写进简报')
    }
  })

  it('其余结束分支不追加 AC 对账节与材料面（finished-all 专属）', () => {
    for (const kind of ['blocked-residue', 'spawn-failure', 'wait-timeout'] as const) {
      const text = renderEndOfLoop(kind, payload, { acReconciliation: items, materials })
      expect(text).not.toContain('**AC 对账**')
      expect(text).not.toContain('**评审材料面**')
    }
  })

  it('renderAcReconciliation 纯函数：行集直出（对账节单源）', () => {
    const lines = renderAcReconciliation(items)
    expect(lines[0]).toContain('**AC 对账**')
    expect(lines).toContain('- feat-x/t4｜结算原文：验收标准全部达成，交付可用｜任务定义原文：全部验收标准逐条核销；交付物在任务目录可追溯')
    expect(renderAcReconciliation([])).toContain('- 无')
  })
})

describe('section 装配常量', () => {
  it('段名与 order 常量在场（index.ts 注册面同源）', async () => {
    expect(FORGE_DISPATCH_LOOP_SECTION_NAME).toBe('forge:dispatch-loop')
  })
})

describe('renderInjection · loop-injection 状态日志（渲染出口发射缝）', () => {
  beforeEach(() => {
    resetLoopInjectionLog()
  })

  /** 发射缝桩（vi.fn 收事件） */
  function statusLogOf(): { emit: ReturnType<typeof vi.fn> } {
    return { emit: vi.fn() }
  }

  it('文本首现：追加一条 loop-injection——含容器、会话与注入全文（不截断），零诊断日志', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf(), progress: { completed: 1, pending: 2, blocked: 0 } }))
    const statusLog = statusLogOf()
    const text = renderInjection('sess-a1', registry, undefined, statusLog)
    expect(text).not.toBe('')
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    const event = statusLog.emit.mock.calls[0]?.[0]
    expect(event.type).toBe('loop-injection')
    expect(event.sessionId).toBe('sess-a1')
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload).toEqual({ text, sessionId: 'sess-a1', contextSlug: 'dispatch-loop-hardening' })
    expect(event.payload.text).toBe(text) // 全文不截断
  })

  it('文本未变的回合不重复记录；文本一变即记全文', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() })
    registry.register(record)
    const statusLog = statusLogOf()
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    // 未变：重复渲染零追加
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    // 一变：进度计数变化 → 记新全文
    record.progress = { completed: 3, pending: 1, blocked: 0 }
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(2)
    expect(statusLog.emit.mock.calls[1]?.[0].payload.text).toContain('已完成 3')
  })

  it('空注入（无命中登记）不记录；发射缝缺席零影响；渲染失败兜底径同样按最终文本记录', () => {
    const registry = createLoopRegistry()
    const statusLog = statusLogOf()
    // 无命中 → 空串零记录
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    expect(renderInjection('sess-b2', registry, undefined, statusLog)).toBe('')
    expect(statusLog.emit).not.toHaveBeenCalled()
    // 缝缺席：零异常
    expect(() => renderInjection('sess-a1', registry)).not.toThrow()
    // 兜底径：渲染抛错走兜底文本，最终文本变化仍记录
    const record = recordOf({ id: 'loop-2', ownerSessionId: 'sess-x' })
    Object.defineProperty(record, 'loopEnd', { get() { throw new Error('boom') } })
    registry.register(record)
    registry.awaitHandling(record)
    const text = renderInjection('sess-x', registry, undefined, statusLog)
    // 兜底径追加恰一条 loop-injection-fallback + 按最终文本记录一条 loop-injection
    expect(statusLog.emit).toHaveBeenCalledTimes(2)
    expect(statusLog.emit.mock.calls[0]?.[0].type).toBe('loop-injection-fallback')
    expect(statusLog.emit.mock.calls[1]?.[0].payload.text).toBe(text)
  })

  it('渲染走兜底：追加 loop-injection-fallback 状态日志（含容器、会话与错误原文）并发 warn 诊断告警', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' })
    Object.defineProperty(record, 'loopEnd', { get() { throw new Error('boom') } })
    registry.register(record)
    registry.awaitHandling(record)
    const diag = vi.fn()
    const statusLog = statusLogOf()
    renderInjection('sess-a1', registry, diag as never, statusLog)
    const event = statusLog.emit.mock.calls.find(([e]) => e.type === 'loop-injection-fallback')?.[0]
    expect(event).toBeDefined()
    expect(event.sessionId).toBe('sess-a1')
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload).toEqual({ sessionId: 'sess-a1', error: 'boom', contextSlug: 'dispatch-loop-hardening' })
    expect(diag.mock.calls.some(([p]) => p.level === 'warn' && p.event === 'loop-injection-fallback')).toBe(true)
  })

  it('实际值尖括号被净化：追加 loop-injection-sanitize 状态日志（含容器与被净化的行）并发 warn 诊断告警', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf('dispatch-loop-hardening/2.<unknown-token>'),
      }),
    )
    const diag = vi.fn()
    const statusLog = statusLogOf()
    const text = renderInjection('sess-a1', registry, diag as never, statusLog)
    expect(text).toContain('2.〈unknown-token〉')
    const event = statusLog.emit.mock.calls.find(([e]) => e.type === 'loop-injection-sanitize')?.[0]
    expect(event).toBeDefined()
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload.contextSlug).toBe('dispatch-loop-hardening')
    expect(String(event.payload.line)).toContain('unknown-token')
    expect(diag.mock.calls.some(([p]) => p.level === 'warn' && p.event === 'loop-injection-sanitize')).toBe(true)
  })

  it('兜底与净化两类状态日志事件载荷恒带 contextSlug（写者归属判定可识别，不落 _pool 兜底文件）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf('dispatch-loop-hardening/2.<x>') })
    registry.register(record)
    const statusLog = statusLogOf()
    renderInjection('sess-a1', registry, undefined, statusLog)
    for (const call of statusLog.emit.mock.calls) {
      expect(call[0].slug).toBe('dispatch-loop-hardening')
      expect(call[0].payload.contextSlug).toBe('dispatch-loop-hardening')
    }
  })
})

describe('渲染注入零数据库调用（2.11 AC——渲染注入时不查询数据库；仅启动重建读库一次）', () => {
  /** injection.ts 模块源（结构 pin 靶——零数据库依赖断言读取面） */
  const INJECTION_SOURCE = readFileSync(new URL('../../host/loop/injection.ts', import.meta.url), 'utf8')

  it('结构 pin：injection.ts 零数据库依赖——不 import 任务域读面/db 模块，零 queryTask/listTasks/taskStats 消费', () => {
    for (const banned of ['domain/tasks', 'from "../db', 'queryTask', 'listTasks', 'taskStats', 'better-sqlite', 'sqlite']) {
      expect(INJECTION_SOURCE.includes(banned), `injection.ts 含数据库依赖痕迹「${banned}」`).toBe(false)
    }
    // import 面白名单锚：既有相对/包 import 逐字在册（渲染面只依赖 模板/registry/progress/dto/faces/lib 标签）
    for (const allowed of ['@dsh-forge/lib-api/labels', '@dsh-forge/lib-api/dto/forge', '../faces.js', '../progress/index.js', './driver-face.js', './registry.js']) {
      expect(INJECTION_SOURCE.includes(allowed), `injection.ts 缺既有 import「${allowed}」`).toBe(true)
    }
  })

  it('渲染出口全同步：renderStateSection / renderInjection / renderP1..P8 / loopStateTitleWord 均为同步函数（无 await 即零 I/O 缝）', () => {
    for (const [name, fn] of Object.entries({ renderStateSection, renderInjection, renderP1, renderP3, renderP9, renderEndOfLoop, loopStateTitleWord })) {
      expect(fn.constructor.name, `${name} 应为同步函数`).toBe('Function')
    }
  })

  it('全相位渲染只读登记：S1/S2/S2b/S3/S4/S5/S6 各渲染一段非空文本（输入仅 registry 记录——无数据库句柄可触达）', () => {
    const phases: readonly { readonly label: string; readonly text: string }[] = [
      { label: 'S1 running', text: renderStateSection(recordOf({ id: 'r1', ownerSessionId: 'sess-a1', inFlight: inFlightOf(), progress: { completed: 5, pending: 2, blocked: 0 } }), 'running') },
      { label: 'S2 suspended', text: renderStateSection(recordOf({ id: 'r2', ownerSessionId: 'sess-a1', suspended: { escalation: ESCALATION, since: 0 } }), 'suspended', { progress: { completed: 5, pending: 2, blocked: 1 } }) },
      { label: 'S2b suspended', text: renderStateSection(recordOf({ id: 'r3', ownerSessionId: 'sess-a1', suspended: { escalation: { ...ESCALATION, kind: 'task-paused', taskKey: 'dispatch-loop-hardening/2.3', reason: '需改写简报' }, since: 0 } }), 'suspended') },
      { label: 'S3 suspended', text: renderStateSection(recordOf({ id: 'r4', ownerSessionId: 'sess-a1', suspended: { escalation: { kind: 'deadlock', ownerSessionId: 'sess-a1', source: { slug: 'dispatch-loop-hardening' }, blockedItems: [{ taskKey: 'dispatch-loop-hardening/3.2', note: '' }] }, since: 0 } }), 'suspended') },
      { label: 'S4 awaiting', text: renderStateSection(recordOf({ id: 'r5', ownerSessionId: 'sess-a1', loopEnd: 'finished-all', progress: { completed: 8, pending: 0, blocked: 0 } } as LoopRecord), 'awaiting') },
      { label: 'S5 awaiting', text: renderStateSection(recordOf({ id: 'r6', ownerSessionId: 'sess-a1', loopEnd: 'timeout' } as LoopRecord), 'awaiting') },
      { label: 'S6 awaiting', text: renderStateSection(recordOf({ id: 'r7', ownerSessionId: 'sess-a1', loopEnd: 'halted', halt: { failures: 3, error: 'boom' } } as LoopRecord), 'awaiting') },
    ]
    for (const phase of phases) {
      expect(phase.text, `${phase.label} 渲染产物为空`).not.toBe('')
    }
    // renderInjection 全链（registry 双册组装）同样只吃内存登记
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'r1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }))
    registry.register(recordOf({ id: 'r2', ownerSessionId: 'sess-a1', suspended: { escalation: ESCALATION, since: 0 } }))
    const record = recordOf({ id: 'r5', ownerSessionId: 'sess-a1', loopEnd: 'finished-all' } as LoopRecord)
    registry.register(record)
    registry.awaitHandling(record)
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain('【任务循环·进行中】')
    expect(text).toContain('【任务循环·挂起】')
    expect(text).toContain('【任务循环·全部完成】')
  })
})

describe('renderInjection 全链 · 登记写回计数与阻塞信息投影（6.3）', () => {
  const counts = { completed: 5, pending: 2, blocked: 1 }

  /** 登记侧六项阻塞信息行（LoopBlockedTaskInfo——driver blocked 结算写回同形） */
  function blockedInfoOf(taskKey: string, title: string) {
    return {
      taskKey,
      title,
      expert: 'feature-builder',
      commitHash: '3f2a1c9',
      resumeDoc: 'C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
      fixRound: 2,
      recurrenceCount: 2,
      classification: '同族复发（前驱 bug-a）',
      similarCandidates: 3,
      incidentDir: 'C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
    }
  }

  it('S2：登记写入计数与阻塞信息后，renderInjection 渲染实际计数与六项行（不经 extras）', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        progress: counts,
        blockedInfo: [blockedInfoOf('dispatch-loop-hardening/2.3', '挂起样例')],
        suspended: { escalation: ESCALATION, since: 0 },
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 进度: 已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).toContain('任务级: dispatch-loop-hardening/2.3（专家 feature-builder）')
    expect(owner).toContain('- 已做: 提交 3f2a1c9')
    expect(owner).toContain('- 续跑说明: C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md')
    expect(owner).toContain('- 修复链: 第 2 次修复后仍已阻塞')
    expect(owner).toContain('- 同缝复发: 2 次')
    expect(owner).toContain('- 归类: 同族复发（前驱 bug-a）')
    expect(owner).toContain('- 疑似同族候选: 3 条')
    expect(owner).toContain('- 材料: C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })

  it('S3：登记写入计数与逐任务阻塞信息后，renderInjection 渲染实际计数与逐任务六项行', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        progress: { completed: 5, pending: 0, blocked: 2 },
        blockedInfo: [
          blockedInfoOf('dispatch-loop-hardening/3.2', '实现分页接口'),
          blockedInfoOf('dispatch-loop-hardening/3.3', '分页样式'),
        ],
        suspended: {
          escalation: {
            kind: 'deadlock',
            ownerSessionId: 'sess-a1',
            source: { slug: 'dispatch-loop-hardening' },
            blockedItems: [
              { taskKey: 'dispatch-loop-hardening/3.2', note: '' },
              { taskKey: 'dispatch-loop-hardening/3.3', note: '' },
            ],
          },
          since: 0,
        },
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 进度: 已完成 5 · 待处理 0 · 已阻塞 2')
    expect(owner).toContain('任务级: dispatch-loop-hardening/3.2')
    expect(owner).toContain('任务级: dispatch-loop-hardening/3.3')
    expect(owner).toContain('- 已做: 提交 3f2a1c9')
    expect(owner).toContain('- 疑似同族候选: 3 条')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })

  it('S5：登记写入计数与逐任务阻塞信息后，renderInjection 渲染实际计数与逐任务六项行', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      progress: counts,
      blockedInfo: [blockedInfoOf('dispatch-loop-hardening/3.3', '分页样式')],
    }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 进度: 已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).toContain('任务级: dispatch-loop-hardening/3.3')
    expect(owner).toContain('- 已做: 提交 3f2a1c9')
    expect(owner).toContain('- 材料: C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })

  it('登记 blockedInfo 缺席 = 六项行全缺席（写回面缺席省略同语义——骨架行为零回归）', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', progress: counts, suspended: { escalation: ESCALATION, since: 0 } }))
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 进度: 已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).not.toContain('- 已做:')
    expect(owner).not.toContain('- 材料:')
  })
})
