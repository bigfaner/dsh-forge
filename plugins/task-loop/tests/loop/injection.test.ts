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
  FORGE_TASK_LOOP_SECTION_NAME,
  loopStateTitleWord,
  reasonSummary,
  renderInjection,
  renderLoopGuidance,
  renderStateSection,
  resetLoopInjectionLog,
  type BlockedTaskExtras,
  type LoopInjectionStatusLog,
  type StateSectionExtras,
} from '../../host/loop/injection.js'
import {
  LOOP_BLOCKED_SINGLE_MD,
  LOOP_DEADLOCK_MD,
  LOOP_FINISHED_ALL_MD,
  LOOP_HALT_MD,
  LOOP_PAUSED_TASK_MD,
  LOOP_TIMEOUT_MD,
} from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

/** 建活登记行（takeoverSessions 为必填集合字段——registry 同形；loopEnd 运行期序列化键） */
function recordOf(
  overrides: Partial<LoopRecord> & {
    id: string
    ownerSessionId: string
    loopEnd?: string
  },
): LoopRecord {
  return {
    source: { slug: 'dispatch-loop-hardening' },
    projectId: 'proj-1',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

/** 在飞行（in-flight 行形状——registry 同形） */
function inFlightOf(
  taskKey = 'dispatch-loop-hardening/2.3',
): NonNullable<LoopRecord['inFlight']> {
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
  task: {
    slug: 'dispatch-loop-hardening',
    localId: '2.3',
    title: '挂起样例',
  } as TaskSnapshot,
  reason:
    '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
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
  it('running 相位：owner 获运行中两行体（标题行 + 状态行——协作规则已迁主会话静态段）；他会话空串', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf(),
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    // 场景体 = 运行中两行体（容器名 + 状态；逐字）
    const expected = [
      '【任务循环·进行中】dispatch-loop-hardening',
      '- 状态: 进行中',
    ].join('\n')
    expect(owner).toBe(expected)
    // 相位内零读数：进度计数行与任务级行已删；协作规则不回潮
    expect(owner).not.toContain('- 进度:')
    expect(owner).not.toContain('任务级:')
    expect(owner).not.toContain('【协作规则】')
    expect(owner).not.toMatch(/<[^<>\n]+>/)
    // AC：子会话装配（非 owner、非接管集）时段文本为空串——登记只认发起会话与接管会话
    expect(renderInjection('subagent-session', registry)).toBe('')
    expect(renderInjection('sess-b2', registry)).toBe('')
  })

  it('S1 运行中：场景体全文 = 两行（标题行含容器名 + 状态行），进度读数与协作规则不出现', () => {
    const text = renderStateSection(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf(),
        progress: { completed: 5, pending: 2, blocked: 0 },
      }),
      'running',
    )
    expect(text).toBe(
      ['【任务循环·进行中】dispatch-loop-hardening', '- 状态: 进行中'].join(
        '\n',
      ),
    )
    expect(text).not.toContain('- 进度:')
    expect(text).not.toContain('任务级:')
    expect(text).not.toContain('【协作规则】')
  })

  it('suspended 相位：owner 与接管集会话获挂起状态段（标题词「挂起」；blocked-ask-user 走 S2 挂起体）；第三会话空串', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      suspended: { escalation: ESCALATION, since: 0 },
    })
    registry.register(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain(
      '- 进度：已完成 0 · 待处理 0 · 已阻塞 0\n- 状态：等待裁决',
    )
    expect(owner).toContain(
      '任务级：dispatch-loop-hardening/2.3\n\n- 原因：验收标准要求「全部测试通过」',
    )
    expect(owner).not.toMatch(/<[^<>\n]+>/)
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain(
      '【任务循环·挂起】dispatch-loop-hardening',
    )
    expect(renderInjection('sess-out', registry)).toBe('')
  })

  it('S2b 挂起（task-paused）：渲染结果逐字等于期望文件；不含处置与取证行；S2 六项不泄入', () => {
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
    const text = renderStateSection(registry.get('loop-1')!, 'suspended', {
      blocked: { commitHash: '3f2a1c9' },
    })
    // 渲染结果逐字等于期望文件（fixtures/prompts/loop-paused-task.expect.md）
    expect(text).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'loop-paused-task.expect.md'),
      ),
    )
    // 内联同构：LOOP_PAUSED_TASK_MD 常量 === prompts/loop-paused-task.md 文件内容（LF 归一）
    expect(LOOP_PAUSED_TASK_MD).toBe(
      readLf(join('prompts', 'loop-paused-task.md')),
    )
    // 不含处置与取证行；S2 六项信息（extras.blocked）不泄入 S2b 任务级
    expect(text).not.toContain('- 处置：')
    expect(text).not.toContain('- 取证：')
    expect(text).not.toContain('- 已做：')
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
        suspended: {
          escalation: {
            kind: 'task-paused',
            ownerSessionId: 'sess-a1',
            source: { slug: 'dispatch-loop-hardening' },
            taskKey: 'dispatch-loop-hardening/2.<unknown-token>',
            reason: '需改写简报',
          },
          since: 0,
        },
      }),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // 唤醒时注入必须在场（2.12）：段不置空——净化后全文在场（挂起场景体任务级行）
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain(
      '任务级：dispatch-loop-hardening/2.〈unknown-token〉',
    )
    expect(text).not.toMatch(/<[^<>\n]+>/) // 输出不含 ASCII 尖括号占位符形态
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('forge:task-loop')
    expect(warn.mock.calls[0]?.[0]).toContain('占位符')
  })

  it('渲染失败兜底：状态段渲染抛错 → 仍输出标题行（含容器名）与「状态详情不可用，用 query_task 查询」+ 告警事件（loop-injection-fallback）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' })
    Object.defineProperty(record, 'loopEnd', {
      get() {
        throw new Error('boom')
      },
    })
    registry.register(record)
    registry.awaitHandling(record)
    const diag = vi.fn()
    const text = renderInjection('sess-a1', registry, diag as never)
    expect(text).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(text).toContain('状态详情不可用，用 query_task 查询')
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]?.[0]).toMatchObject({
      level: 'warn',
      event: 'loop-injection-fallback',
    })
    expect(String(diag.mock.calls[0]?.[0].message)).toContain(
      'dispatch-loop-hardening',
    )
    expect(String(diag.mock.calls[0]?.[0].message)).toContain('boom')
  })

  it('标题状态词只用标准词（循环状态取 forge/progress 场景码界面标签集）', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.register(
      recordOf({
        id: 'loop-2',
        ownerSessionId: 'sess-a1',
        source: { slug: 'other' },
        suspended: { escalation: ESCALATION, since: 1 },
      }),
    )
    const words = titleWordsOf(renderInjection('sess-a1', registry))
    // 运行中场景体与挂起登记都产【…】标题——两段标准词按段序（运行中在前）
    expect(words).toEqual(['进行中', '挂起'])
    expect(renderInjection('sess-a1', registry)).toContain(
      '【任务循环·进行中】dispatch-loop-hardening',
    )
  })
})

describe('renderLoopGuidance · 共用渲染入口（2.1——通知/工具响应三径唯一渲染点）', () => {
  const SUSPENDED_RECORD = recordOf({
    id: 'loop-1',
    ownerSessionId: 'sess-a1',
    suspended: { escalation: ESCALATION, since: 0 },
  })

  it('挂起相位：返回场景体全文（逐字等于 renderStateSection 同径产物；含标题行与处置行）', () => {
    const text = renderLoopGuidance(SUSPENDED_RECORD, 'suspended')
    expect(text).toBe(renderStateSection(SUSPENDED_RECORD, 'suspended'))
    expect(text).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(text).toContain(
      '- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复',
    )
    expect(text).not.toBe('')
  })

  it('等待处理相位：返回场景体全文（awaiting + loopEnd=timeout 走 S5 体，逐字等于 renderStateSection 同径产物）', () => {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    const text = renderLoopGuidance(record, 'awaiting')
    expect(text).toBe(renderStateSection(record, 'awaiting'))
    expect(text).toContain('【任务循环·超时】dispatch-loop-hardening')
    expect(text).not.toBe('')
  })

  it('运行中相位：空串（运行中不携带指引）', () => {
    expect(
      renderLoopGuidance(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          inFlight: inFlightOf(),
        }),
        'running',
      ),
    ).toBe('')
  })

  it('已停止相位：空串（用户停止零指引——S7）', () => {
    expect(
      renderLoopGuidance(
        recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }),
        'stopped',
      ),
    ).toBe('')
  })

  it('渲染抛错：返回兜底文本（标题行 + 「状态详情不可用，用 query_task 查询」）+ loop-injection-fallback warn 告警', () => {
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' })
    Object.defineProperty(record, 'loopEnd', {
      get() {
        throw new Error('boom')
      },
    })
    const diag = vi.fn()
    const text = renderLoopGuidance(
      record,
      'awaiting',
      undefined,
      diag as never,
    )
    expect(text).toBe(
      '【任务循环·待你裁决】dispatch-loop-hardening\n状态详情不可用，用 query_task 查询',
    )
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]?.[0]).toMatchObject({
      level: 'warn',
      event: 'loop-injection-fallback',
    })
    expect(String(diag.mock.calls[0]?.[0].message)).toContain(
      'dispatch-loop-hardening',
    )
    expect(String(diag.mock.calls[0]?.[0].message)).toContain('boom')
  })
})

describe('renderStateSection · S2 挂起（单任务阻塞升级）', () => {
  const record = recordOf({
    id: 'loop-1',
    ownerSessionId: 'sess-a1',
    suspended: { escalation: ESCALATION, since: 0 },
  })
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

  it('S2 全量：渲染结果逐字等于期望文件（fixtures/prompts/loop-blocked-single.expect.md）；内联常量 === md 正本', () => {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      progress: counts,
      blockedInfo: [
        {
          taskKey: 'dispatch-loop-hardening/2.3',
          title: '挂起样例',
          expert: 'feature-builder',
          commitHash: '3f2a1c9',
          resumeDoc: 'C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
          fixRound: 2,
          recurrenceCount: 2,
          classification: '同族复发（前驱 bug-a）',
          similarCandidates: 3,
          incidentDir: 'C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
        },
      ],
      suspended: {
        escalation: {
          ...ESCALATION,
          task: {
            ...ESCALATION.task,
            expert: 'feature-builder',
          } as TaskSnapshot,
        },
        since: 0,
      },
    })
    const text = renderStateSection(record, 'suspended', {
      progress: counts,
      blocked: extras,
    })
    expect(text).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'loop-blocked-single.expect.md'),
      ),
    )
    // 内联同构：LOOP_BLOCKED_SINGLE_MD 常量 === prompts/loop-blocked-single.md 文件内容（LF 归一）
    expect(LOOP_BLOCKED_SINGLE_MD).toBe(
      readLf(join('prompts', 'loop-blocked-single.md')),
    )
    // 循环级组（无「循环级」层级行，md 正本逐字）：标题 + 空行 + 进度/状态/处置/取证/续跑
    const expectedHead = [
      '【任务循环·挂起】dispatch-loop-hardening',
      '',
      '- 进度：已完成 5 · 待处理 2 · 已阻塞 1',
      '- 状态：等待裁决',
      '- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复',
      '- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；疑似同族的候选用 list_bugs 核对；再读材料目录。深挖根因用 investigate-bug 技能',
      '- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)',
    ]
    expect(text.split('\n').slice(0, expectedHead.length)).toEqual(expectedHead)
  })

  it('任务级六项：原因取阻塞结算 reason 首行（≤80 字）；已做/续跑说明/修复轮次/复发/归类/疑似同族候选/材料逐行格式（行同 S2）', () => {
    const text = renderStateSection(record, 'suspended', {
      progress: counts,
      blocked: extras,
    })
    const taskLines = [
      '任务级：dispatch-loop-hardening/2.3',
      '',
      '- 原因：验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
      '- 已做：提交 3f2a1c9',
      '- 续跑说明：`C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md`',
      '- 修复轮次：第 2 次修复后仍阻塞',
      '- 复发：同一处阻塞已复发 2 次',
      '- 归类：同族复发（前驱 bug-a）',
      '- 疑似同族候选：3 条',
      '- 材料：`C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\`',
    ]
    const lines = text.split('\n')
    const start = lines.indexOf('任务级：dispatch-loop-hardening/2.3')
    expect(lines.slice(start)).toEqual(taskLines)
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('缺席省略：提交哈希与归类（及其余缺席项）整行省略，不输出空值行', () => {
    const text = renderStateSection(record, 'suspended', {
      progress: counts,
      blocked: {},
    })
    expect(text).not.toContain('- 已做：')
    expect(text).not.toContain('- 归类：')
    expect(text).not.toContain('- 续跑说明：')
    expect(text).not.toContain('- 修复轮次：')
    expect(text).not.toContain('- 复发：')
    expect(text).not.toContain('- 疑似同族候选：')
    expect(text).not.toContain('- 材料：')
    expect(text).toContain('- 原因：验收标准要求')
  })

  it('原因摘要：多行 reason 取首行；超 80 字截断到 80', () => {
    expect(reasonSummary('首行事实\n第二行')).toBe('首行事实')
    const long = '字'.repeat(120)
    expect(reasonSummary(long)).toHaveLength(80)
    expect(
      renderStateSection(record, 'suspended', {
        progress: counts,
        blocked: {},
      }),
    ).toContain(`- 原因：${reasonSummary(ESCALATION.reason)}`)
  })

  it('进度计数缺席 = 全零投影（纯投影零影子状态——机制侧写回后数值随登记变）', () => {
    const text = renderStateSection(record, 'suspended')
    expect(text).toContain('- 进度：已完成 0 · 待处理 0 · 已阻塞 0')
  })

  it('S2b 与 S2/S3 互斥单选：task-paused 不走 S2 体，blocked-ask-user 不走 S2b 体', () => {
    const paused = recordOf({
      id: 'loop-2',
      ownerSessionId: 'sess-a1',
      suspended: {
        escalation: {
          ...ESCALATION,
          kind: 'task-paused',
          taskKey: 'dispatch-loop-hardening/2.3',
          reason: '需改写简报',
        },
        since: 0,
      },
    })
    const text = renderStateSection(paused, 'suspended', {
      progress: counts,
      blocked: extras,
    })
    expect(text).toContain('- 状态：任务已暂停，循环挂起')
    expect(text).not.toContain('- 处置：')
    expect(text).not.toContain('- 取证：')
    expect(text).not.toContain('- 状态：等待裁决')
    // S2 体不受影响（blocked-ask-user 仍走处置/取证）
    const s2 = renderStateSection(record, 'suspended', {
      progress: counts,
      blocked: extras,
    })
    expect(s2).toContain(
      '- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复',
    )
  })

  it('renderInjection 全链：suspended 登记输出含 S2 处置/取证/续跑行（接管集会话同得）', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        suspended: { escalation: ESCALATION, since: 0 },
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain(
      '- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复',
    )
    expect(owner).toContain(
      '- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)',
    )
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })
})

describe('renderInjection · 多登记多段与段序', () => {
  it('同一会话两条等待处理登记各渲染一段，均含其容器名（按转册先后排序）', () => {
    const registry = createLoopRegistry()
    const first = recordOf({
      id: 'await-1',
      ownerSessionId: 'sess-a1',
      source: { slug: 'await-a' },
    })
    const second = recordOf({
      id: 'await-2',
      ownerSessionId: 'sess-a1',
      source: { slug: 'await-b' },
    })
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
    registry.register(
      recordOf({
        id: 'susp-2',
        ownerSessionId: 'sess-a1',
        source: { slug: 'susp-b' },
        suspended: { escalation: ESCALATION, since: 200 },
      }),
    )
    registry.register(
      recordOf({
        id: 'run-1',
        ownerSessionId: 'sess-a1',
        source: { slug: 'run-a' },
      }),
    )
    registry.register(
      recordOf({
        id: 'susp-1',
        ownerSessionId: 'sess-a1',
        source: { slug: 'susp-a' },
        suspended: { escalation: ESCALATION, since: 100 },
      }),
    )
    const text = renderInjection('sess-a1', registry)
    const order = [
      '【任务循环·进行中】run-a',
      '【任务循环·挂起】susp-a',
      '【任务循环·挂起】susp-b',
    ].map((title) => text.indexOf(title))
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
  const record = recordOf({
    id: 'loop-1',
    ownerSessionId: 'sess-a1',
    suspended: { escalation: DEADLOCK, since: 0 },
  })
  const counts = { completed: 5, pending: 0, blocked: 3 }
  const extras = (
    overrides: Record<string, Partial<BlockedTaskExtras>> = {},
  ): StateSectionExtras => ({
    progress: counts,
    blockedByTask: {
      'dispatch-loop-hardening/3.2': {
        reason: '前置任务 3.1 未收口，接口形状未定。',
        commitHash: '3f2a1c9',
        resumeDoc: 'C:\\rt\\d\\3.2\\resume.md',
        fixRound: 2,
        recurrenceCount: 2,
        classification: '同族复发（前驱 bug-a）',
        similarCandidates: 3,
        incidentDir: 'C:\\rt\\d\\3.2\\_incident\\',
        ...overrides['dispatch-loop-hardening/3.2'],
      },
      'dispatch-loop-hardening/3.3': {
        reason: '依赖 3.2 的接口形状。',
        ...overrides['dispatch-loop-hardening/3.3'],
      },
    },
  })

  it('S3 循环级 + 任务级全量：渲染结果逐字等于期望文件（fixtures/prompts/loop-deadlock.expect.md）；内联常量 === md 正本', () => {
    const text = renderStateSection(record, 'suspended', extras())
    expect(text).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'loop-deadlock.expect.md')),
    )
    expect(LOOP_DEADLOCK_MD).toBe(readLf(join('prompts', 'loop-deadlock.md')))
  })

  it('任务级组：每个已阻塞任务一组，六项信息格式同 S2（逐任务取 blockedByTask），缺席项整行省略', () => {
    const text = renderStateSection(record, 'suspended', extras())
    const lines = text.split('\n')
    const start32 = lines.indexOf('任务级：dispatch-loop-hardening/3.2')
    const start33 = lines.indexOf('任务级：dispatch-loop-hardening/3.3')
    expect(lines.slice(start32, start33)).toEqual([
      '任务级：dispatch-loop-hardening/3.2',
      '',
      '- 原因：前置任务 3.1 未收口，接口形状未定。',
      '- 已做：提交 3f2a1c9',
      '- 续跑说明：`C:\\rt\\d\\3.2\\resume.md`',
      '- 修复轮次：第 2 次修复后仍阻塞',
      '- 复发：同一处阻塞已复发 2 次',
      '- 归类：同族复发（前驱 bug-a）',
      '- 疑似同族候选：3 条',
      '- 材料：`C:\\rt\\d\\3.2\\_incident\\`',
      '',
    ])
    // 3.3 只有 reason——其余缺席行省略（截到下一组头）
    const start41 = lines.indexOf('任务级：dispatch-loop-hardening/4.1')
    expect(lines.slice(start33, start41)).toEqual([
      '任务级：dispatch-loop-hardening/3.3',
      '',
      '- 原因：依赖 3.2 的接口形状。',
      '',
    ])
    // 4.1 无 extras——组头在场、零空值行
    expect(lines).toContain('任务级：dispatch-loop-hardening/4.1')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('超过 3 个：任务级组只列前 3 个，状态行写总数「已阻塞 N 个，列出前 3 个」', () => {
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
    const manyRecord = recordOf({
      id: 'loop-9',
      ownerSessionId: 'sess-a1',
      source: { slug: 'many' },
      suspended: { escalation: many, since: 0 },
    })
    const text = renderStateSection(manyRecord, 'suspended', {
      progress: { completed: 0, pending: 0, blocked: 5 },
    })
    expect(text).toContain(
      '- 状态：循环受阻——没有可执行的任务，已阻塞 5 个，列出前 3 个',
    )
    expect(text).toContain('任务级：d/a')
    expect(text).toContain('任务级：d/b')
    expect(text).toContain('任务级：d/c')
    expect(text).not.toContain('任务级：d/e')
    expect(text).not.toContain('任务级：d/f')
  })

  it('renderInjection 全链：deadlock 挂起登记输出 S3 处置/取证行（owner 与接管集同得）', () => {
    const registry = createLoopRegistry()
    registry.register(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain(
      '- 处置：用 rescue-task-loop 技能逐个处置，处置完后重开循环',
    )
    expect(owner).toContain(
      '- 取证：逐个任务用 query_task 查执行记录与前置任务',
    )
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain(
      '- 处置：用 rescue-task-loop 技能逐个处置，处置完后重开循环',
    )
  })
})

describe('renderStateSection · 重启重建（end-of-loop-instruction 1.8）', () => {
  /** 重建投影行（default-assembly rebuildAwaiting 写点——测试侧同形构造） */
  function rebuildOf(
    verb: 'suspend' | 'finish-all' | 'timeout' | 'halt',
  ): NonNullable<LoopRecord['rebuild']> {
    return {
      lastLoopState: {
        verb,
        scenario: verb === 'suspend' ? 'loop/blocked-pool' : 'loop/finish-all',
        status: 'blocked',
      },
      ts: 0,
      leftoverSuspended: [
        'dispatch-loop-hardening/3.3',
        'dispatch-loop-hardening/4.2',
      ],
    }
  }
  const DEADLOCK: LoopEscalation = {
    kind: 'deadlock',
    ownerSessionId: 'sess-a1',
    source: { slug: 'dispatch-loop-hardening' },
    blockedItems: [
      { taskKey: 'dispatch-loop-hardening/3.2', note: '实现分页接口' },
    ],
  }
  const counts = { completed: 5, pending: 0, blocked: 1 }

  /** 重建 suspend 登记行（default-assembly.buildRebuiltRecord 写点同形——deadlock 投影 + rebuild 投影） */
  function rebuiltSuspendRecord(
    id: string,
    overrides: Partial<LoopRecord> = {},
  ): LoopRecord {
    return recordOf({
      id,
      ownerSessionId: 'sess-a1',
      suspended: { escalation: DEADLOCK, since: 0 },
      rebuild: rebuildOf('suspend'),
      progress: counts,
      ...overrides,
    })
  }

  it('全链 · 重建 suspend：经 awaitHandling 入等待处理册，renderInjection 输出 S3 体且状态行为「循环受阻——进程重启后循环无法续跑」（逐字 = 期望文件）', () => {
    const registry = createLoopRegistry()
    registry.awaitHandling(rebuiltSuspendRecord('loop-1'))
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(owner).toContain('- 状态：循环受阻——进程重启后循环无法续跑')
    expect(owner).not.toContain('没有可执行的任务')
    // 渲染结果逐字等于期望文件（fixtures/prompts/loop-deadlock-rebuilt.expect.md）
    expect(owner).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'loop-deadlock-rebuilt.expect.md'),
      ),
    )
  })

  it('全链 · 反例：rebuild 投影缺席的 awaiting 登记（loopEnd=timeout 同径）不输出重启状态行——守卫可红', () => {
    const registry = createLoopRegistry()
    const withoutRebuild = recordOf({
      id: 'loop-0',
      ownerSessionId: 'sess-a1',
      progress: counts,
    }) as LoopRecord & { loopEnd?: string }
    withoutRebuild.loopEnd = 'timeout'
    registry.awaitHandling(withoutRebuild)
    expect(renderInjection('sess-a1', registry)).not.toContain(
      '循环受阻——进程重启后循环无法续跑',
    )
  })

  it('全链 · 遗留行：经 awaitHandling 入等待处理册的重建登记，renderInjection 循环级组含「遗留」行；rebuild.leftoverSuspended 缺席反例不出现', () => {
    const leftoverLine =
      '- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2'
    // suspend（S3 体——prompt-consolidation 目标文本全角冒号）
    const suspendRegistry = createLoopRegistry()
    suspendRegistry.awaitHandling(rebuiltSuspendRecord('loop-2'))
    const suspendText = renderInjection('sess-a1', suspendRegistry)
    expect(suspendText).toContain(leftoverLine)
    // 循环级组内：遗留行在任务级组头之前
    const lines = suspendText.split('\n')
    expect(lines.indexOf(leftoverLine)).toBeLessThan(
      lines.indexOf('任务级：dispatch-loop-hardening/3.2'),
    )
    // finish-all（S4 体，不同 verb——遗留行同 full-width 冒号目标文本）
    const finishedRegistry = createLoopRegistry()
    finishedRegistry.awaitHandling(
      recordOf({
        id: 'loop-3',
        ownerSessionId: 'sess-a1',
        loopEnd: 'finished-all',
        rebuild: rebuildOf('finish-all'),
      }),
    )
    expect(renderInjection('sess-a1', finishedRegistry)).toContain(
      '- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2',
    )
    // 反例：rebuild 投影缺席 → 「遗留」行不出现
    const bareRegistry = createLoopRegistry()
    bareRegistry.awaitHandling(
      recordOf({
        id: 'loop-4',
        ownerSessionId: 'sess-a1',
        loopEnd: 'finished-all',
      }),
    )
    expect(renderInjection('sess-a1', bareRegistry)).not.toContain('- 遗留')
  })

  it('全链 · 残缺重建登记（suspended 投影缺席）仍按 S3 骨架渲染重启状态行，渲染不抛错', () => {
    const registry = createLoopRegistry()
    registry.awaitHandling(
      recordOf({
        id: 'loop-5',
        ownerSessionId: 'sess-a1',
        rebuild: rebuildOf('suspend'),
      }),
    )
    const text = renderInjection('sess-a1', registry)
    expect(text).toContain('【任务循环·挂起】dispatch-loop-hardening')
    expect(text).toContain('- 状态：循环受阻——进程重启后循环无法续跑')
  })

  it('零回归：运行径登记无 rebuild 投影 = 无「遗留」行，S3 状态行沿用运行径逐字文本', () => {
    const record = recordOf({
      id: 'loop-6',
      ownerSessionId: 'sess-a1',
      suspended: { escalation: DEADLOCK, since: 0 },
    })
    const text = renderStateSection(record, 'suspended', { progress: counts })
    expect(text).not.toContain('- 遗留：')
    expect(text).toContain('- 状态：循环受阻——没有可执行的任务，已阻塞 1 个')
  })
})

describe('renderStateSection · S5 等待超时（awaiting + loopEnd=timeout）', () => {
  /** 带等待处理终态的登记行（settleLoopRecord 写点——测试侧同形构造） */
  function timeoutRecord(): LoopRecord {
    return recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
  }
  const counts = { completed: 6, pending: 1, blocked: 1 }

  it('S5 全量：渲染结果逐字等于期望文件（fixtures/prompts/loop-timeout.expect.md）；内联常量 === md 正本', () => {
    const record = timeoutRecord()
    ;(record as { loopEnd?: string }).loopEnd = 'timeout'
    ;(record as { loopEnd?: string; rebuild?: unknown }).rebuild = {
      lastLoopState: {
        verb: 'timeout',
        scenario: 'loop/timeout',
        status: 'timeout',
      },
      ts: 0,
      leftoverSuspended: [
        'dispatch-loop-hardening/3.3',
        'dispatch-loop-hardening/4.2',
      ],
    }
    const text = renderStateSection(record, 'awaiting', {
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
    expect(text).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'loop-timeout.expect.md')),
    )
    // 内联同构：LOOP_TIMEOUT_MD 常量 === prompts/loop-timeout.md 文件内容（LF 归一）
    expect(LOOP_TIMEOUT_MD).toBe(readLf(join('prompts', 'loop-timeout.md')))
    // 超时不触发复盘：S5 体零复盘/沉淀/收口指引（复盘只在 S4 全部完成）
    expect(text).not.toContain('复盘')
    expect(text).not.toContain('沉淀')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('非 timeout 等待处理登记不走 S5 体——待你裁决骨架不变（旧登记零 loopEnd 兼容）', () => {
    const text = renderStateSection(
      recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1' }),
      'awaiting',
    )
    expect(text).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(text).not.toContain('- 处置:')
    expect(text).not.toContain('- 取证:')
  })
})

describe('renderStateSection · S5 等待超时 · 任务级组（已阻塞任务六项信息）', () => {
  /** 带等待处理终态的登记行（settleLoopRecord 写点——测试侧同形构造） */
  function timeoutRecord(): LoopRecord {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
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
      '',
      '- 进度：已完成 6 · 待处理 1 · 已阻塞 1',
      '- 处置：用 rescue-task-loop 技能处置已阻塞任务；确认前置可满足后调 dispatch_task(resume=true) 重开循环',
      '- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录',
      '',
      '任务级：dispatch-loop-hardening/3.3',
      '',
      '- 原因：样式令牌缺席，渲染回落默认值。',
      '- 已做：提交 3f2a1c9',
      '- 续跑说明：`C:\\rt\\d\\3.3\\resume.md`',
      '- 修复轮次：第 2 次修复后仍阻塞',
      '- 复发：同一处阻塞已复发 2 次',
      '- 归类：同族复发（前驱 bug-a）',
      '- 疑似同族候选：3 条',
      '- 材料：`C:\\rt\\d\\3.3\\_incident\\`',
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
    expect(text).toContain('任务级：d/3.3')
    expect(text).toContain('- 原因：依赖 3.2 接口形状。')
    expect(text).toContain('任务级：d/4.1')
    expect(text.indexOf('任务级：d/3.3')).toBeLessThan(
      text.indexOf('任务级：d/4.1'),
    )
  })

  it('renderInjection 全链：awaiting + loopEnd=timeout 登记输出 S5 循环级组（owner 与接管集同得；任务级 extras 管道归写回任务）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·超时】dispatch-loop-hardening')
    expect(owner).toContain(
      '- 处置：用 rescue-task-loop 技能处置已阻塞任务；确认前置可满足后调 dispatch_task(resume=true) 重开循环',
    )
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain(
      '【任务循环·超时】dispatch-loop-hardening',
    )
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
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & {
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

  const RUNTIME_DIR =
    'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo'
  const SPEC_DOC =
    'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md'
  const FULL_FLYWHEEL = {
    passRate: 0.6,
    reworkRatio: 0.2,
    waveCount: 3,
    fixDensity: 0.25,
    threshold: 6,
    overThreshold: true,
    usedRounds: 2,
  }

  it('S4 全量（专家在场 + 读数齐备）：渲染结果逐字等于期望文件（fixtures/prompts/loop-finished-all.expect.md）；内联常量 === md 正本', () => {
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: FULL_FLYWHEEL,
      specDoc: SPEC_DOC,
      runtimeDir: RUNTIME_DIR,
    })
    ;(record as { rebuild?: unknown }).rebuild = {
      lastLoopState: {
        verb: 'finished-all',
        scenario: 'loop/finish-all',
        status: 'finished',
      },
      ts: 0,
      leftoverSuspended: [
        'dispatch-loop-hardening/3.3',
        'dispatch-loop-hardening/4.2',
      ],
    }
    const text = renderStateSection(record, 'awaiting')
    expect(text).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'loop-finished-all.expect.md'),
      ),
    )
    // 内联同构：LOOP_FINISHED_ALL_MD 常量 === prompts/loop-finished-all.md 文件内容（LF 归一）
    expect(LOOP_FINISHED_ALL_MD).toBe(
      readLf(join('prompts', 'loop-finished-all.md')),
    )
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('S4 全量（专家缺席 + 读数缺席行省略）：渲染结果逐字等于期望文件（fixtures/prompts/loop-finished-all-experts-absent.expect.md）', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 3, pending: 0, blocked: 0 } }),
      'awaiting',
      {
        experts: { present: false },
      },
    )
    expect(text).toBe(
      readLf(
        join(
          'tests',
          'fixtures',
          'prompts',
          'loop-finished-all-experts-absent.expect.md',
        ),
      ),
    )
    expect(text).not.toContain('- 规格：')
    expect(text).not.toContain('- 修复轮次：')
    expect(text).not.toContain('- 飞轮：')
    expect(text).not.toContain('- 超出阈值：')
    expect(text).not.toContain('- 遗留')
    expect(text).not.toContain('spec-reviewer：核查全部 Goal')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('循环级体：标题【任务循环·全部完成】+ 进度/状态/规格/修复轮次/飞轮（数值全读登记；未超出阈值无「超出阈值」行；专家在场性未提供按在场处理）', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: {
          passRate: 1,
          reworkRatio: 0,
          waveCount: 0,
          fixDensity: 0,
          threshold: 6,
          overThreshold: false,
          usedRounds: 0,
        },
        specDoc: SPEC_DOC,
      }),
      'awaiting',
    )
    expect(text.split('\n').slice(0, 7)).toEqual([
      '【任务循环·全部完成】dispatch-loop-hardening',
      '',
      '- 进度：已完成 8 · 待处理 0 · 已阻塞 0',
      '- 状态：循环已结束，待收口',
      `- 规格：\`${SPEC_DOC}\``,
      '- 修复轮次：已用 0',
      '- 飞轮：一次通过率 100%（会话内自修不计返工，跨会话重新派发才计）· 返工增量比 0%（含排队与人工等待裁决时长，偏高）· 修正波次 0 · fix 密度 0% · 未超出阈值，阈值 6',
    ])
    expect(text).not.toContain('- 超出阈值：')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('飞轮实时数值按登记投影（百分数一位小数、整数不带小数位）；超出阈值行紧随飞轮行；修复轮次只计数、不出现上限', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 5, pending: 0, blocked: 0 },
        flywheel: FULL_FLYWHEEL,
        specDoc: SPEC_DOC,
      }),
      'awaiting',
    )
    expect(text).toContain('- 修复轮次：已用 2')
    expect(text).not.toContain('上限')
    expect(text).toContain(
      '- 飞轮：一次通过率 60%（会话内自修不计返工，跨会话重新派发才计）· 返工增量比 20%（含排队与人工等待裁决时长，偏高）· 修正波次 3 · fix 密度 25% · 已超出阈值，阈值 6',
    )
    // 指标说明两句在场（AC：会话内自修不计返工；耗时含排队与人工等待、返工比偏高）
    expect(text).toContain('（会话内自修不计返工，跨会话重新派发才计）')
    expect(text).toContain('（含排队与人工等待裁决时长，偏高）')
    const flywheelIndex = text.indexOf('- 飞轮：')
    const overIndex = text.indexOf('- 超出阈值：复盘与沉淀照常完成，并登记卷宗')
    expect(overIndex).toBeGreaterThan(flywheelIndex)
    expect(text.indexOf('\n', flywheelIndex) + 1).toBe(overIndex)
  })

  it('缺席行省略：flywheel 与 specDoc 缺席 = 飞轮/修复轮次/规格行整行省略；进度与状态行恒在（进度读登记 record.progress）', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 3, pending: 0, blocked: 0 } }),
      'awaiting',
    )
    expect(text.split('\n').slice(0, 6)).toEqual([
      '【任务循环·全部完成】dispatch-loop-hardening',
      '',
      '- 进度：已完成 3 · 待处理 0 · 已阻塞 0',
      '- 状态：循环已结束，待收口',
      '',
      '收口分三段，前一段完成才进下一段。点名专家按 forge:commander 派发，同时不超过 3 位。',
    ])
    expect(text).not.toContain('- 规格：')
    expect(text).not.toContain('- 修复轮次：')
    expect(text).not.toContain('- 飞轮：')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('非 finished-all 等待处理登记不走 S4 体（互斥单选：timeout 仍走 S5；骨架「待你裁决」不变）', () => {
    const skeleton = renderStateSection(
      recordOf({ id: 'loop-2', ownerSessionId: 'sess-a1' }),
      'awaiting',
    )
    expect(skeleton).toContain('【任务循环·待你裁决】dispatch-loop-hardening')
    expect(skeleton).not.toContain('- 飞轮')
    const record = recordOf({
      id: 'loop-3',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = 'timeout'
    expect(renderStateSection(record, 'awaiting')).toContain(
      '【任务循环·超时】',
    )
  })

  it('收尾编排三段（导语+段①评审组/决断/非阻塞项/阻塞项+段②复盘/沉淀/收口+段③呈报），行序与措辞逐字（spec S4）', () => {
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: {
          passRate: 1,
          reworkRatio: 0,
          waveCount: 0,
          fixDensity: 0,
          threshold: 6,
          overThreshold: false,
          usedRounds: 0,
        },
        specDoc: SPEC_DOC,
      }),
      'awaiting',
    )
    const tail = text.split('\n').slice(-22)
    expect(tail).toEqual([
      '收口分三段，前一段完成才进下一段。点名专家按 forge:commander 派发，同时不超过 3 位。',
      '',
      '① 评审与决断',
      '',
      '- 评审：按评审组名单派 3 位',
      '- 1. spec-reviewer：核查全部 Goal，逐个调 review_goal 提交结论（passed 则 Goal 进入 awaiting_confirmation；failed 须带 gap_note，Goal 回到 in_progress）；另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离 spec 正文与 AC',
      '- 2. architecture-reviewer：出书面的架构评审结论',
      '- 3. code-reviewer：出书面的代码评审结论',
      '- 决断：只分阻塞与非阻塞。review_goal 判 failed，或评审指出验收判据未满足、spec 目标未达成、架构分层被破坏、动态追加的改动超出 spec 正文或 AC，都算阻塞；其余是非阻塞',
      '- 非阻塞项：用 record_bug 逐条登记，不建修复任务',
      '- 阻塞项：用 add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），再调 dispatch_task(resume=true) 重开循环；本轮到此为止，不做②③',
      '',
      '② 复盘与沉淀（无阻塞项时）',
      '',
      '- 复盘: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、运行时目录的 dispatch.jsonl、各任务目录的执行日志、list_tasks 查到的带源任务的任务及其处置记录，逐任务归因。',
      '- 沉淀：委派 knowledge-curator，以复盘结论为输入；回填本批 bug 台账的终态',
      '- 收口：复盘、沉淀、台账回填齐备后，用 record_impl_checkpoint 记 retro-done',
      '',
      '③ 呈报',
      '',
      '- 读取：呈报前经 query_spec（include 取 goals 与 latestReviews）读各 Goal 的当前状态与最新复核结论',
      '- 呈报：提交验收材料，含 AC 投影、提交清单、评审结论、复盘要点；逐 Goal 列明已自动确认（retro-done 自动确认为 completed）与未确认的 Goal；不以提问工具等待确认',
    ])
  })

  it('收尾编排三段恒在（飞轮/规格缺席时仍完整出现）', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 3, pending: 0, blocked: 0 } }),
      'awaiting',
    )
    expect(text).toContain('- 评审：按评审组名单派 3 位')
    expect(text).toContain(
      '- 收口：复盘、沉淀、台账回填齐备后，用 record_impl_checkpoint 记 retro-done',
    )
    expect(text).toContain(
      'list_tasks 查到的带源任务的任务及其处置记录，逐任务归因',
    )
  })

  it('runtimeDir 登记：S4 复盘行渲染真实路径（dispatch.jsonl 绝对路径与运行时目录绝对路径——join 按宿主平台分隔符；不出现 task_loop.task_dir 键名）', () => {
    const runtimeDir = join(
      'C:',
      'Users',
      'panda',
      'AppData',
      'Roaming',
      'dsh-desktop',
      'harness',
      'forge',
      'projects',
      'demo-project',
      'injection-contract-demo',
    )
    const text = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        runtimeDir,
      }),
      'awaiting',
    )
    const expectedLine = `- 复盘：派 retro-reviewer 一位，逐任务归因。输入：三份评审结论、本段各行、结算消息里的复盘材料、\`${join(runtimeDir, 'dispatch.jsonl')}\`、\`${runtimeDir}\` 下各任务目录的执行日志、list_tasks 查到的带源任务及其处置记录、本次循环产出的探针与 Spike`
    expect(text.split('\n')).toContain(expectedLine)
    expect(text).toContain(join(runtimeDir, 'dispatch.jsonl'))
    expect(text).not.toContain('task_loop.task_dir')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('渲染确定性（AC2）：同一登记读数下多次调用渲染函数得到逐字相同文本——renderStateSection 与 renderInjection 双径一致；行序显式固定，不依赖对象遍历序', () => {
    const REORDERED_FLYWHEEL = {
      threshold: 6,
      usedRounds: 2,
      reworkRatio: 0.2,
      overThreshold: true,
      waveCount: 3,
      fixDensity: 0.25,
      passRate: 0.6,
    } as typeof FULL_FLYWHEEL
    const baseline = renderStateSection(
      finishRecord({
        progress: { completed: 8, pending: 0, blocked: 0 },
        flywheel: FULL_FLYWHEEL,
        specDoc: SPEC_DOC,
        runtimeDir: RUNTIME_DIR,
      }),
      'awaiting',
    )
    // flywheel 键序打乱的同读数登记——渲染结果逐字相同（行序由占位符对数组显式固定，不依赖对象遍历序）
    expect(
      renderStateSection(
        finishRecord({
          progress: { completed: 8, pending: 0, blocked: 0 },
          flywheel: REORDERED_FLYWHEEL,
          specDoc: SPEC_DOC,
          runtimeDir: RUNTIME_DIR,
        }),
        'awaiting',
      ),
    ).toBe(baseline)
    // 同一登记重复调用逐字相同
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: FULL_FLYWHEEL,
      specDoc: SPEC_DOC,
      runtimeDir: RUNTIME_DIR,
    })
    expect(renderStateSection(record, 'awaiting')).toBe(baseline)
    expect(renderStateSection(record, 'awaiting')).toBe(baseline)
    // renderInjection 双径：同一登记读数重复调用逐字相同（loop-injection 去重记忆不改变输出文本）
    resetLoopInjectionLog()
    try {
      const registry = createLoopRegistry()
      registry.register(record)
      registry.awaitHandling(record)
      const first = renderInjection('sess-a1', registry)
      const second = renderInjection('sess-a1', registry)
      expect(first).toBe(second)
      expect(first).toBe(baseline)
    } finally {
      resetLoopInjectionLog()
    }
  })

  it('无编排组（forge-schedule §8）：chainHint 缺席 = S4 体零编排行', () => {
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: {
        passRate: 1,
        reworkRatio: 0,
        waveCount: 0,
        fixDensity: 0,
        threshold: 6,
        overThreshold: false,
        usedRounds: 0,
      },
    })
    const baseline = renderStateSection(record, 'awaiting')
    expect(baseline).not.toContain('- 编排')
    // extras 在场但无 chainHint 键 = 同样零追加（逐字节等于现状）
    expect(renderStateSection(record, 'awaiting', {})).toBe(baseline)
  })

  it('有编排组·推进形（forge-schedule §8）：编排链说明行 + 编排推进行追加于「- 收口」之后、「③ 呈报」之前（逐字）', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 8, pending: 0, blocked: 0 } }),
      'awaiting',
      {
        chainHint: {
          chainId: '11111111-2222-3333-4444-555555555555',
          position: 2,
          nextSlug: 'next-node',
        },
      },
    )
    const lines = text.split('\n')
    const tailIndex = lines.indexOf(
      '- 收口：复盘、沉淀、台账回填齐备后，用 record_impl_checkpoint 记 retro-done',
    )
    expect(lines.slice(tailIndex + 1, tailIndex + 5)).toEqual([
      '- 编排：本容器属于自动编排链 11111111-2222-3333-4444-555555555555，序位 2',
      '- 编排推进：本容器的收口三段做完后，直接派发下一节点 next-node；未拆解的先拆解再派发，已拆解的直接调 dispatch_task',
      '',
      '③ 呈报',
    ])
    expect(text).not.toContain('- 编排结束')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('有编排组·跳过 done（接力句取数 §6）：hint 为跳过已收口节点后的下一个节点，position 保持原始编排位次（移除后不重排），模板按 nextSlug 原样插值', () => {
    // 场景：slugs [a, b, c, d]，a 已收口、b 已移除；本容器 = c（原始位次 3），接力句指名 d（跳过 done 的 a 与已移除的 b）
    const text = renderStateSection(
      finishRecord({ progress: { completed: 8, pending: 0, blocked: 0 } }),
      'awaiting',
      {
        chainHint: {
          chainId: '11111111-2222-3333-4444-555555555555',
          position: 3,
          nextSlug: 'node-d',
        },
      },
    )
    expect(text).toContain(
      '- 编排：本容器属于自动编排链 11111111-2222-3333-4444-555555555555，序位 3',
    )
    expect(text).toContain(
      '- 编排推进：本容器的收口三段做完后，直接派发下一节点 node-d；未拆解的先拆解再派发，已拆解的直接调 dispatch_task',
    )
  })

  it('有编排组·结束形（forge-schedule §8）：编排链说明行 + 编排结束行（提交编排总结），无推进行', () => {
    const text = renderStateSection(
      finishRecord({ progress: { completed: 8, pending: 0, blocked: 0 } }),
      'awaiting',
      {
        chainHint: {
          chainId: '11111111-2222-3333-4444-555555555555',
          position: 3,
          finished: true,
        },
      },
    )
    const lines = text.split('\n')
    const tailIndex = lines.indexOf(
      '- 收口：复盘、沉淀、台账回填齐备后，用 record_impl_checkpoint 记 retro-done',
    )
    expect(lines.slice(tailIndex + 1, tailIndex + 5)).toEqual([
      '- 编排：本容器属于自动编排链 11111111-2222-3333-4444-555555555555，序位 3',
      '- 编排结束：所有节点已完成，向用户提交编排总结',
      '',
      '③ 呈报',
    ])
    expect(text).not.toContain('- 编排推进')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('renderInjection 全链：chainHintOf 读缝传入 → S4 段含接力句；返回 undefined → 零追加', () => {
    const registry = createLoopRegistry()
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
    })
    registry.register(record)
    registry.awaitHandling(record)
    const withHint = renderInjection(
      'sess-a1',
      registry,
      undefined,
      undefined,
      (slug) =>
        slug === 'dispatch-loop-hardening'
          ? { chainId: 'chain-1', position: 1, nextSlug: 'next-node' }
          : undefined,
    )
    expect(withHint).toContain('- 编排：本容器属于自动编排链 chain-1，序位 1')
    expect(withHint).toContain(
      '- 编排推进：本容器的收口三段做完后，直接派发下一节点 next-node；未拆解的先拆解再派发，已拆解的直接调 dispatch_task',
    )
    const withoutHint = renderInjection('sess-a1', registry)
    expect(withoutHint).not.toContain('- 编排')
  })

  it('评审组三值（spec 条件句 L559 + design 6.2）：专家缺席改派子代理（写明承担职责）；服务在场但三评审键缺席同落子代理态；未提供按在场处理', () => {
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
    })
    // 缺席（experts 服务整体缺席）→ 子代理措辞，不含专家实名评审行
    const absent = renderStateSection(record, 'awaiting', {
      experts: { present: false },
    })
    expect(absent).toContain('- 评审：派 3 位子代理，职责不变')
    expect(absent).toContain('- 1. 子代理（承担 spec-reviewer 职责）：')
    expect(absent).toContain(
      '- 2. 子代理（承担 architecture-reviewer 职责）：出书面的架构评审结论',
    )
    expect(absent).toContain(
      '- 3. 子代理（承担 code-reviewer 职责）：出书面的代码评审结论',
    )
    expect(absent).not.toContain('- 评审：按评审组名单派 3 位')
    // 服务在场但三评审键缺席 → 同落子代理态（渲染文案两态）
    const keysMissing = renderStateSection(record, 'awaiting', {
      experts: { present: true, reviewKeysPresent: false },
    })
    expect(keysMissing).toContain('- 评审：派 3 位子代理，职责不变')
    expect(keysMissing).not.toContain('- 评审：按评审组名单派 3 位')
    // 在场 + 三评审键齐备 → 实名评审组
    const present = renderStateSection(record, 'awaiting', {
      experts: { present: true, reviewKeysPresent: true },
    })
    expect(present).toContain('- 评审：按评审组名单派 3 位')
    expect(present).toContain('- 1. spec-reviewer：')
    expect(present).toContain('- 2. architecture-reviewer：')
    expect(present).toContain('- 3. code-reviewer：')
    expect(present).not.toContain('子代理（承担')
    // 未提供（undefined）→ 按在场处理
    const undefinedView = renderStateSection(record, 'awaiting')
    expect(undefinedView).toContain('- 评审：按评审组名单派 3 位')
  })

  it('renderInjection 全链：finished-all 等待处理登记输出 S4 循环级组（owner 与接管集同得；零数据库调用——全读登记）', () => {
    const registry = createLoopRegistry()
    const record = finishRecord({
      progress: { completed: 8, pending: 0, blocked: 0 },
      flywheel: {
        passRate: 1,
        reworkRatio: 0,
        waveCount: 0,
        fixDensity: 0,
        threshold: 6,
        overThreshold: false,
        usedRounds: 0,
      },
      specDoc: SPEC_DOC,
    })
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·全部完成】dispatch-loop-hardening')
    expect(owner).toContain('- 进度：已完成 8 · 待处理 0 · 已阻塞 0')
    expect(owner).toContain(`- 规格：\`${SPEC_DOC}\``)
    expect(owner).toContain('- 修复轮次：已用 0')
    expect(owner).toContain(
      '- 飞轮：一次通过率 100%（会话内自修不计返工，跨会话重新派发才计）· 返工增量比 0%（含排队与人工等待裁决时长，偏高）· 修正波次 0 · fix 密度 0% · 未超出阈值，阈值 6',
    )
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain(
      '【任务循环·全部完成】',
    )
    expect(renderInjection('sess-out', registry)).toBe('')
  })
})

describe('renderStateSection · S6 连续派发失败（awaiting + loopEnd=halted）', () => {
  /** 带连续失败终态读数的登记行（haltLoop 写点——测试侧同形构造） */
  function haltRecord(halt: { failures: number; error: string }): LoopRecord {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & {
      loopEnd?: string
      halt?: { failures: number; error: string }
    }
    record.loopEnd = 'halted'
    record.halt = halt
    return record
  }

  it('S6 全量：渲染结果逐字等于期望文件（fixtures/prompts/loop-halt.expect.md）；内联常量 === md 正本', () => {
    const record = haltRecord({
      failures: 3,
      error:
        'ENOSPC: no space left on device\n    at spawn (node:child_process)',
    })
    ;(record as { rebuild?: unknown }).rebuild = {
      lastLoopState: { verb: 'halt', scenario: 'loop/halt', status: 'failed' },
      ts: 0,
      leftoverSuspended: [
        'dispatch-loop-hardening/3.3',
        'dispatch-loop-hardening/4.2',
      ],
    }
    const text = renderStateSection(record, 'awaiting')
    expect(text).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'loop-halt.expect.md')),
    )
    // 内联同构：LOOP_HALT_MD 常量 === prompts/loop-halt.md 文件内容（LF 归一）
    expect(LOOP_HALT_MD).toBe(readLf(join('prompts', 'loop-halt.md')))
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('错误原文缺席：「错误」行整行省略（不输出空值行），其余行不变', () => {
    const text = renderStateSection(
      haltRecord({ failures: 3, error: '' }),
      'awaiting',
    )
    expect(text.split('\n')).toEqual([
      '【任务循环·连续失败】dispatch-loop-hardening',
      '',
      '- 事件：启动子代理连续失败 3 次',
      '- 阶段：启动子代理',
      '- 处置：先查环境（进程、内存、磁盘）；排除后调 dispatch_task(resume=true) 重开循环。当前实例不会自动恢复',
    ])
    expect(text).not.toContain('- 错误：')
    expect(text).not.toMatch(/<[^<>\n]+>/)
  })

  it('非 halted 等待处理登记不走 S6 体；halted 不误走 S5 体（互斥单选）', () => {
    const halted = renderStateSection(
      haltRecord({ failures: 3, error: 'boom' }),
      'awaiting',
    )
    expect(halted).toContain('【任务循环·连续失败】')
    expect(halted).not.toContain('- 进度：')
    expect(halted).not.toContain('- 处置：用 rescue-task-loop 技能')
    const timeout = renderStateSection(
      (() => {
        const record = recordOf({
          id: 'loop-2',
          ownerSessionId: 'sess-a1',
        }) as LoopRecord & { loopEnd?: string }
        record.loopEnd = 'timeout'
        return record
      })(),
      'awaiting',
    )
    expect(timeout).toContain('【任务循环·超时】')
    expect(timeout).not.toContain('- 事件：')
  })

  it('renderInjection 全链：halted 等待处理登记输出连续失败段（owner 与接管集同得）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & {
      loopEnd?: string
      halt?: { failures: number; error: string }
    }
    record.loopEnd = 'halted'
    record.halt = { failures: 3, error: 'spawn ENOENT' }
    registry.register(record)
    registry.awaitHandling(record)
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('【任务循环·连续失败】dispatch-loop-hardening')
    expect(owner).toContain('- 错误：spawn ENOENT')
    record.takeoverSessions.add('sess-take')
    expect(renderInjection('sess-take', registry)).toContain(
      '【任务循环·连续失败】dispatch-loop-hardening',
    )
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
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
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
    const standard = [
      '进行中',
      '挂起',
      '待你裁决',
      '循环受阻',
      '超时',
      '连续失败',
      '全部完成',
      '循环已停止',
    ]
    for (const scenario of FORGE_PROGRESS_SCENARIOS)
      expect(standard).toContain(loopStateTitleWord(scenario))
  })
})

describe('P3 挂起模板退役（2.2——挂起工具响应径改走共用渲染入口 renderLoopGuidance）', () => {
  it('renderP3 / payloadOf 符号退场（模块不再导出 P3 挂起模板径）', async () => {
    const mod = (await import('../../host/loop/injection.js')) as Record<
      string,
      unknown
    >
    expect(mod.renderP3).toBeUndefined()
    expect(mod.payloadOf).toBeUndefined()
  })

  it('P3 模板文案退场（源码不再含【任务循环挂起】模板正本——指引改由 S2/S2b/S3 场景体产出）', () => {
    expect(readLf(join('host', 'loop', 'injection.ts'))).not.toContain(
      '【任务循环挂起】',
    )
  })
})

describe('复盘指引边界（end-of-loop-instruction 2.8）：只在 S4 注入收尾编排', () => {
  /** 带等待处理终态的登记行（测试侧同形构造） */
  function endRecord(loopEnd: string): LoopRecord {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
    }) as LoopRecord & { loopEnd?: string }
    record.loopEnd = loopEnd
    return record
  }

  it('S7 用户主动停止 = registry.remove——零注入零指引载体', () => {
    const registry = createLoopRegistry()
    registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' }))
    registry.remove('loop-1')
    expect(renderInjection('sess-a1', registry)).toBe('')
  })

  it('awaiting 注入只含场景总表内容：超时/连续失败/全部完成注入零总表外键名', () => {
    const timeout = renderStateSection(endRecord('timeout'), 'awaiting', {
      progress: { completed: 6, pending: 1, blocked: 1 },
    })
    const halted = renderStateSection(endRecord('halted'), 'awaiting')
    const finishedRecord = endRecord('finished-all')
    // 飞轮数值读登记（record.flywheel）——非 extras
    finishedRecord.flywheel = {
      passRate: 1,
      reworkRatio: 0,
      waveCount: 0,
      fixDensity: 0,
      threshold: 6,
      overThreshold: false,
      usedRounds: 0,
    }
    const finished = renderStateSection(finishedRecord, 'awaiting', {
      progress: { completed: 8, pending: 0, blocked: 0 },
    })
    for (const [text, keys] of [
      [timeout, ['进度', '处置', '取证']],
      [halted, ['事件', '阶段', '错误', '处置']],
      [
        finished,
        [
          '进度',
          '状态',
          '规格',
          '修复轮次',
          '飞轮',
          '超出阈值',
          '遗留',
          '评审',
          '1.',
          '2.',
          '3.',
          '决断',
          '非阻塞项',
          '阻塞项',
          '复盘',
          '沉淀',
          '读取',
          '收口',
          '呈报',
        ],
      ],
    ] as const) {
      for (const line of text.split('\n')) {
        if (line.startsWith('- '))
          expect(
            keys.some((key) => line.startsWith(`- ${key}`)),
            `总表外键名行：${line}`,
          ).toBe(true)
      }
    }
  })
})

describe('section 装配常量', () => {
  it('段名与 order 常量在场（index.ts 注册面同源；prompt-consolidation 改名 forge:task-loop / 650）', async () => {
    expect(FORGE_TASK_LOOP_SECTION_NAME).toBe('forge:task-loop')
  })
})

describe('renderInjection · loop-injection 状态日志（渲染出口发射缝）', () => {
  beforeEach(() => {
    resetLoopInjectionLog()
  })

  /** 发射缝桩（vi.fn 收事件） */
  function statusLogOf(): LoopInjectionStatusLog & {
    emit: ReturnType<typeof vi.fn>
  } {
    // 替身窄面：状态日志发射缝只消费 emit——vi.fn 即替身，交叉类型保 .mock 断言面
    return { emit: vi.fn() } as unknown as LoopInjectionStatusLog & {
      emit: ReturnType<typeof vi.fn>
    }
  }

  it('文本首现：追加一条 loop-injection——含容器、会话与注入全文（不截断），零诊断日志', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf(),
        progress: { completed: 1, pending: 2, blocked: 0 },
      }),
    )
    const statusLog = statusLogOf()
    const text = renderInjection('sess-a1', registry, undefined, statusLog)
    expect(text).not.toBe('')
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    const event = statusLog.emit.mock.calls[0]?.[0]
    expect(event.type).toBe('loop-injection')
    expect(event.sessionId).toBe('sess-a1')
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload).toEqual({
      text,
      sessionId: 'sess-a1',
      contextSlug: 'dispatch-loop-hardening',
    })
    expect(event.payload.text).toBe(text) // 全文不截断
  })

  it('文本未变的回合不重复记录；仅进度变化不新增记录（运行中场景体相位内不变）；文本一变即记全文', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      inFlight: inFlightOf(),
    })
    registry.register(record)
    const statusLog = statusLogOf()
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    // 未变：重复渲染零追加
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    // 仅进度变化：运行中场景体不变 → 零追加
    record.progress = { completed: 3, pending: 1, blocked: 0 }
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(1)
    // 一变：登记转挂起 → 记新全文
    record.suspended = { escalation: ESCALATION, since: 0 }
    renderInjection('sess-a1', registry, undefined, statusLog)
    expect(statusLog.emit).toHaveBeenCalledTimes(2)
    expect(statusLog.emit.mock.calls[1]?.[0].payload.text).toContain(
      '【任务循环·挂起】',
    )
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
    Object.defineProperty(record, 'loopEnd', {
      get() {
        throw new Error('boom')
      },
    })
    registry.register(record)
    registry.awaitHandling(record)
    const text = renderInjection('sess-x', registry, undefined, statusLog)
    // 兜底径追加恰一条 loop-injection-fallback + 按最终文本记录一条 loop-injection
    expect(statusLog.emit).toHaveBeenCalledTimes(2)
    expect(statusLog.emit.mock.calls[0]?.[0].type).toBe(
      'loop-injection-fallback',
    )
    expect(statusLog.emit.mock.calls[1]?.[0].payload.text).toBe(text)
  })

  it('渲染走兜底：追加 loop-injection-fallback 状态日志（含容器、会话与错误原文）并发 warn 诊断告警', () => {
    const registry = createLoopRegistry()
    const record = recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1' })
    Object.defineProperty(record, 'loopEnd', {
      get() {
        throw new Error('boom')
      },
    })
    registry.register(record)
    registry.awaitHandling(record)
    const diag = vi.fn()
    const statusLog = statusLogOf()
    renderInjection('sess-a1', registry, diag as never, statusLog)
    const event = statusLog.emit.mock.calls.find(
      ([e]) => e.type === 'loop-injection-fallback',
    )?.[0]
    expect(event).toBeDefined()
    expect(event.sessionId).toBe('sess-a1')
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload).toEqual({
      sessionId: 'sess-a1',
      error: 'boom',
      contextSlug: 'dispatch-loop-hardening',
    })
    expect(
      diag.mock.calls.some(
        ([p]) => p.level === 'warn' && p.event === 'loop-injection-fallback',
      ),
    ).toBe(true)
  })

  it('实际值尖括号被净化：追加 loop-injection-sanitize 状态日志（含容器与被净化的行）并发 warn 诊断告警', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        suspended: {
          escalation: {
            kind: 'task-paused',
            ownerSessionId: 'sess-a1',
            source: { slug: 'dispatch-loop-hardening' },
            taskKey: 'dispatch-loop-hardening/2.<unknown-token>',
            reason: '需改写简报',
          },
          since: 0,
        },
      }),
    )
    const diag = vi.fn()
    const statusLog = statusLogOf()
    const text = renderInjection('sess-a1', registry, diag as never, statusLog)
    expect(text).toContain('2.〈unknown-token〉')
    const event = statusLog.emit.mock.calls.find(
      ([e]) => e.type === 'loop-injection-sanitize',
    )?.[0]
    expect(event).toBeDefined()
    expect(event.slug).toBe('dispatch-loop-hardening')
    expect(event.payload.contextSlug).toBe('dispatch-loop-hardening')
    expect(String(event.payload.line)).toContain('unknown-token')
    expect(
      diag.mock.calls.some(
        ([p]) => p.level === 'warn' && p.event === 'loop-injection-sanitize',
      ),
    ).toBe(true)
  })

  it('兜底与净化两类状态日志事件载荷恒带 contextSlug（写者归属判定可识别，不落 _pool 兜底文件）', () => {
    const registry = createLoopRegistry()
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      inFlight: inFlightOf('dispatch-loop-hardening/2.<x>'),
    })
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
  const INJECTION_SOURCE = readFileSync(
    new URL('../../host/loop/injection.ts', import.meta.url),
    'utf8',
  )

  it('结构 pin：injection.ts 零数据库依赖——不 import 任务域读面/db 模块，零 queryTask/listTasks/taskStats 消费', () => {
    for (const banned of [
      'domain/tasks',
      'from "../db',
      'queryTask',
      'listTasks',
      'taskStats',
      'better-sqlite',
      'sqlite',
    ]) {
      expect(
        INJECTION_SOURCE.includes(banned),
        `injection.ts 含数据库依赖痕迹「${banned}」`,
      ).toBe(false)
    }
    // import 面白名单锚：既有相对/包 import 逐字在册（渲染面只依赖 模板/registry/progress/dto/faces/lib 标签）
    for (const allowed of [
      '@dsh-forge/lib-api/labels',
      '@dsh-forge/lib-api/dto/forge',
      '../faces.js',
      '../progress/index.js',
      './driver-face.js',
      './registry.js',
    ]) {
      expect(
        INJECTION_SOURCE.includes(allowed),
        `injection.ts 缺既有 import「${allowed}」`,
      ).toBe(true)
    }
  })

  it('全相位渲染只读登记：S1/S2/S2b/S3/S4/S5/S6 各渲染一段非空文本（输入仅 registry 记录——无数据库句柄可触达）', () => {
    const phases: readonly { readonly label: string; readonly text: string }[] =
      [
        {
          label: 'S1 running',
          text: renderStateSection(
            recordOf({
              id: 'r1',
              ownerSessionId: 'sess-a1',
              inFlight: inFlightOf(),
              progress: { completed: 5, pending: 2, blocked: 0 },
            }),
            'running',
          ),
        },
        {
          label: 'S2 suspended',
          text: renderStateSection(
            recordOf({
              id: 'r2',
              ownerSessionId: 'sess-a1',
              suspended: { escalation: ESCALATION, since: 0 },
            }),
            'suspended',
            { progress: { completed: 5, pending: 2, blocked: 1 } },
          ),
        },
        {
          label: 'S2b suspended',
          text: renderStateSection(
            recordOf({
              id: 'r3',
              ownerSessionId: 'sess-a1',
              suspended: {
                escalation: {
                  ...ESCALATION,
                  kind: 'task-paused',
                  taskKey: 'dispatch-loop-hardening/2.3',
                  reason: '需改写简报',
                },
                since: 0,
              },
            }),
            'suspended',
          ),
        },
        {
          label: 'S3 suspended',
          text: renderStateSection(
            recordOf({
              id: 'r4',
              ownerSessionId: 'sess-a1',
              suspended: {
                escalation: {
                  kind: 'deadlock',
                  ownerSessionId: 'sess-a1',
                  source: { slug: 'dispatch-loop-hardening' },
                  blockedItems: [
                    { taskKey: 'dispatch-loop-hardening/3.2', note: '' },
                  ],
                },
                since: 0,
              },
            }),
            'suspended',
          ),
        },
        {
          label: 'S4 awaiting',
          text: renderStateSection(
            recordOf({
              id: 'r5',
              ownerSessionId: 'sess-a1',
              loopEnd: 'finished-all',
              progress: { completed: 8, pending: 0, blocked: 0 },
            } as unknown as LoopRecord),
            'awaiting',
          ),
        },
        {
          label: 'S5 awaiting',
          text: renderStateSection(
            recordOf({
              id: 'r6',
              ownerSessionId: 'sess-a1',
              loopEnd: 'timeout',
            } as unknown as LoopRecord),
            'awaiting',
          ),
        },
        {
          label: 'S6 awaiting',
          text: renderStateSection(
            recordOf({
              id: 'r7',
              ownerSessionId: 'sess-a1',
              loopEnd: 'halted',
              halt: { failures: 3, error: 'boom' },
            } as unknown as LoopRecord),
            'awaiting',
          ),
        },
      ]
    for (const phase of phases) {
      expect(phase.text, `${phase.label} 渲染产物为空`).not.toBe('')
    }
    // renderInjection 全链（registry 双册组装）同样只吃内存登记
    const registry = createLoopRegistry()
    registry.register(
      recordOf({ id: 'r1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }),
    )
    registry.register(
      recordOf({
        id: 'r2',
        ownerSessionId: 'sess-a1',
        suspended: { escalation: ESCALATION, since: 0 },
      }),
    )
    const record = recordOf({
      id: 'r5',
      ownerSessionId: 'sess-a1',
      loopEnd: 'finished-all',
    })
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
    expect(owner).toContain('- 进度：已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).toContain(
      '任务级：dispatch-loop-hardening/2.3（专家 feature-builder）',
    )
    expect(owner).toContain('- 已做：提交 3f2a1c9')
    expect(owner).toContain(
      '- 续跑说明：`C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
    )
    expect(owner).toContain('- 修复轮次：第 2 次修复后仍阻塞')
    expect(owner).toContain('- 复发：同一处阻塞已复发 2 次')
    expect(owner).toContain('- 归类：同族复发（前驱 bug-a）')
    expect(owner).toContain('- 疑似同族候选：3 条')
    expect(owner).toContain(
      '- 材料：`C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
    )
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
    expect(owner).toContain('- 进度：已完成 5 · 待处理 0 · 已阻塞 2')
    expect(owner).toContain('任务级：dispatch-loop-hardening/3.2')
    expect(owner).toContain('任务级：dispatch-loop-hardening/3.3')
    expect(owner).toContain('- 已做：提交 3f2a1c9')
    expect(owner).toContain('- 疑似同族候选：3 条')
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
    expect(owner).toContain('- 进度：已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).toContain('任务级：dispatch-loop-hardening/3.3')
    expect(owner).toContain('- 已做：提交 3f2a1c9')
    expect(owner).toContain(
      '- 材料：`C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
    )
    expect(owner).not.toMatch(/<[^<>\n]+>/)
  })

  it('登记 blockedInfo 缺席 = 六项行全缺席（写回面缺席省略同语义——骨架行为零回归）', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        progress: counts,
        suspended: { escalation: ESCALATION, since: 0 },
      }),
    )
    const owner = renderInjection('sess-a1', registry)
    expect(owner).toContain('- 进度：已完成 5 · 待处理 2 · 已阻塞 1')
    expect(owner).not.toContain('- 已做：')
    expect(owner).not.toContain('- 材料：')
  })
})

describe('renderInjection · 运行中场景体相位内不变（prompt-cache-stability）', () => {
  beforeEach(() => {
    resetLoopInjectionLog()
  })

  it('以一组运行中登记为基线，逐项只改 progress/inFlight/blockedInfo/takeoverSessions/rebuild 之一，renderInjection 输出与基线逐字节相同', () => {
    const registry = createLoopRegistry()
    registry.register(
      recordOf({
        id: 'loop-1',
        ownerSessionId: 'sess-a1',
        inFlight: inFlightOf(),
      }),
    )
    registry.register(
      recordOf({
        id: 'loop-2',
        ownerSessionId: 'sess-b2',
        source: { slug: 'other-loop' },
        inFlight: inFlightOf('other-loop/1.1'),
      }),
    )
    const baseline = renderInjection('sess-a1', registry)
    expect(baseline).not.toBe('')
    const loop1 = (): LoopRecord => registry.get('loop-1')!
    const mutations: readonly (readonly [string, () => void])[] = [
      [
        'progress',
        () => {
          loop1().progress = { completed: 7, pending: 0, blocked: 1 }
        },
      ],
      [
        'inFlight',
        () => {
          loop1().inFlight = inFlightOf('dispatch-loop-hardening/9.9')
        },
      ],
      [
        'blockedInfo',
        () => {
          loop1().blockedInfo = [
            {
              taskKey: 'dispatch-loop-hardening/2.3',
              title: '样例',
              commitHash: 'abc1234',
            },
          ]
        },
      ],
      [
        'takeoverSessions',
        () => {
          loop1().takeoverSessions.add('sess-take')
        },
      ],
      [
        'rebuild',
        () => {
          ;(loop1() as LoopRecord & { rebuild?: unknown }).rebuild = {
            lastLoopState: {
              verb: 'finish-all',
              scenario: 'loop/finish-all',
              status: 'finished',
            },
            ts: 0,
            leftoverSuspended: [],
          }
        },
      ],
    ]
    for (const [name, mutate] of mutations) {
      mutate()
      expect(
        renderInjection('sess-a1', registry),
        `改动 ${name} 后输出偏离基线`,
      ).toBe(baseline)
    }
  })
})

describe('P3 挂起提示退役（2.2——旧 P3 文案随模板退役；挂起指引改由 S2/S2b/S3 场景体产出，其逐字断言在 renderStateSection 各挂起体 describe 内保留）', () => {
  it('挂起指引改走共用渲染入口：S2 场景体含处置/取证/续跑行，旧 P3 文案退场', () => {
    const record = recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      suspended: { escalation: ESCALATION, since: 0 },
    })
    const text = renderLoopGuidance(record, 'suspended')
    expect(text).toContain('- 处置：用 rescue-task-loop 技能')
    expect(text).toContain(
      '- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)',
    )
    expect(text).not.toContain('【任务循环挂起】')
    expect(text).not.toContain('调整范围或验收标准（适用范围同协作规则）')
    expect(text).not.toContain('（任务描述、验收标准）应包含你补充的必要信息')
  })
})
