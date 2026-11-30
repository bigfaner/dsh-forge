// loop · 注入模板禁用词契约测试（end-of-loop-instruction 2.10 / 2.16）。
// 契约（spec 场景总表 + 文本纪律）：全部注入模板的渲染产物中——
// ① 不出现驼峰工具名 dispatchTask / addTask / updateTask / stopTaskLoop / queryTask / recordBug；
// ② 不出现参数名 source_task / blockSource / taskDesc；
// ③ 不出现按任务类型表述的措辞（退役词表键全禁——lib/api TASK_TYPES 单源）；
// ④ 不出现尖括号占位符残留（含模板占位原文 <slug>/<taskKey> 等）；每个场景以真实值
//    渲染，容器名、任务键、提交哈希、路径均为传入的实际值（非模板占位原文）。
// 覆盖面 = 注入模板渲染产物的全集：协作规则 P1、挂起 P3、指引 P9、结束族 renderEndOfLoop
// 四分支（finished-all 双态 expertsAvailable）、AC 对账节、评审材料面节、状态段 renderStateSection
// 全相位（S1 运行中 / S2 阻塞升级 / S2b 暂停 / S3 死锁 / S5 超时 / S6 连续失败 / awaiting 缺省）、
// renderInjection 全链产物。替代身规则：纯渲染面直渲，零进程外依赖，无替身。
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { TASK_TYPES } from '@dsh-forge/lib-api/labels'
import { createLoopRegistry } from '../../host/loop/registry.js'
import type { LoopRecord } from '../../host/loop/registry.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import {
  detectResidualPlaceholder,
  payloadOf,
  renderAcReconciliation,
  renderEndOfLoop,
  renderInjection,
  renderP1,
  renderP3,
  renderP9,
  renderStateSection,
  type AcReconciliationItem,
  type StateSectionExtras,
} from '../../host/loop/injection.js'

// ── 契约词表（单源常量——断言锚，不写裸字符串散落）────────────────────────────

/** 驼峰工具名禁用词集（验收条件①） */
const BANNED_CAMEL_TOOL_NAMES = ['dispatchTask', 'addTask', 'updateTask', 'stopTaskLoop', 'queryTask', 'recordBug'] as const

/** 参数名禁用词集（验收条件②） */
const BANNED_PARAM_NAMES = ['source_task', 'blockSource', 'taskDesc'] as const

/**
 * 任务类型措辞禁用词集（验收条件③——退役词表键全禁，lib/api TASK_TYPES 单源）。
 * 只取词表键（ASCII 标识符，词边界匹配）：中文标签（如「文档」「重构」）是常用泛义词，
 * 「测试基线文档」这类普通名词并非按任务类型表述的措辞，纳入会产生假阳性——
 * 契约锚 = 退役词表键的在场性（低风险假设，随结算声明）。
 */
const BANNED_TASK_TYPE_WORDS: readonly string[] = [...TASK_TYPES]

/**
 * 模板占位原文禁用集（验收条件④——模板占位符键原文逐一禁在场，与
 * detectResidualPlaceholder 的通用 `<...>` 扫描双保险：通用扫描防未知键残留，
 * 本清单防渲染机制退化为「键名原样透传」时静默漏检）。
 */
const BANNED_PLACEHOLDER_ORIGINALS = ['<slug>', '<taskKey>', '<reason 全文>', '<history>', '<n>', '<m>', '<ownerSessionId>'] as const

// ── 实际值夹具（验收条件④——容器名/任务键/提交哈希/路径均为实际值，不用占位符）──

const SLUG = 'injection-contract-demo'
const TASK_KEY = `${SLUG}/2.10`
const LOCAL_ID = '2.10'
const COMMIT_HASH = '3f2a1c9d8e7b6a5f4c3d2e1f0a9b8c7d6e5f4a3b'
const RESUME_DOC = 'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\resume.md'
const INCIDENT_DIR = 'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\_incident\\'
const SPEC_PATH = 'Z:\\project\\demo\\.forge\\specs\\injection-contract-demo\\spec.md'
/** 运行时目录夹具（S4「无阻塞项后」行真实路径断言——task_loop.runtime_dir 同径实际值） */
const RUNTIME_DIR = 'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo'
const REASON = '验收标准要求「全部测试通过」，但任务范围内既有用例与改动冲突，属规划缺口。'

function inFlightOf(): NonNullable<LoopRecord['inFlight']> {
  return {
    taskRef: { slug: SLUG, localId: LOCAL_ID },
    taskKey: TASK_KEY,
    taskId: 'uuid',
    title: '契约夹具任务',
  }
}

/** 建活登记行（takeoverSessions 必填——registry 同形；结构契约测试只读投影） */
function recordOf(overrides: Partial<LoopRecord> & { id: string; ownerSessionId: string }): LoopRecord {
  return {
    source: { slug: SLUG },
    projectId: 'proj-1',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

const BLOCKED_ESCALATION: LoopEscalation = {
  kind: 'blocked-ask-user',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  task: { slug: SLUG, localId: LOCAL_ID, title: '契约夹具任务' } as TaskSnapshot,
  reason: REASON,
  history: ['第1次处置——建议拆分剩余范围'],
}

const PAUSED_ESCALATION: LoopEscalation = {
  kind: 'task-paused',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  task: { slug: SLUG, localId: LOCAL_ID, title: '契约夹具任务' } as TaskSnapshot,
  reason: '主会话要求暂停：先调整验收标准。',
  history: [],
}

const DEADLOCK_ESCALATION: LoopEscalation = {
  kind: 'deadlock',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  blockedItems: [
    { taskKey: `${SLUG}/2.10`, reason: REASON },
    { taskKey: `${SLUG}/2.11`, reason: '前置任务不可满足。' },
  ],
} as LoopEscalation

/** S2 任务级六项补齐（实际值——提交哈希与绝对路径） */
const BLOCKED_EXTRAS: StateSectionExtras['blocked'] = {
  commitHash: COMMIT_HASH,
  resumeDoc: RESUME_DOC,
  fixRound: 1,
  recurrenceCount: 2,
  classification: '同族复发（前驱 bug-contract-1）',
  similarCandidates: 3,
  incidentDir: INCIDENT_DIR,
}

const PROGRESS_EXTRAS = { progress: { completed: 5, pending: 2, blocked: 1 } }

const AC_ITEMS: readonly AcReconciliationItem[] = [
  { taskKey: TASK_KEY, settledCriterion: '验收用例全绿', definitionCriteria: ['单元测试通过', '结构 pin 在场'] },
]

const MATERIAL_LINES = [
  `- ${INCIDENT_DIR} — 事故文件夹`,
  `- ${SPEC_PATH} — 规格正本`,
]

/** 全部注入模板渲染产物（本测试的契约覆盖面全集——一次收集，全部断言共用） */
function allInjectedTexts(): readonly { readonly label: string; readonly text: string }[] {
  const payload = payloadOf(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf(), suspended: { escalation: BLOCKED_ESCALATION, since: 0 } }))
  const withCounts = { ...payload, completed: 5, blocked: 1 }
  const extrasFull: StateSectionExtras = {
    ...PROGRESS_EXTRAS,
    blocked: BLOCKED_EXTRAS,
    blockedByTask: {
      [`${SLUG}/2.10`]: { reason: REASON, ...BLOCKED_EXTRAS },
      [`${SLUG}/2.11`]: { reason: '前置任务不可满足。' },
    },
  }
  const texts: { label: string; text: string }[] = [
    { label: 'P1 协作规则', text: renderP1(payloadOf(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }))) },
    { label: 'P3 挂起', text: renderP3(payload) },
    { label: 'P9 挂起处理指引', text: renderP9(payload) },
    { label: '结束族 finished-all（专家版）', text: renderEndOfLoop('finished-all', withCounts, { acReconciliation: AC_ITEMS, materials: MATERIAL_LINES }) },
    { label: '结束族 finished-all（回落版）', text: renderEndOfLoop('finished-all', { ...withCounts, expertsAvailable: false }, { acReconciliation: AC_ITEMS, materials: MATERIAL_LINES }) },
    { label: '结束族 blocked-residue', text: renderEndOfLoop('blocked-residue', withCounts) },
    { label: '结束族 spawn-failure', text: renderEndOfLoop('spawn-failure', payload) },
    { label: '结束族 wait-timeout', text: renderEndOfLoop('wait-timeout', payload) },
    { label: 'AC 对账节', text: renderAcReconciliation(AC_ITEMS).join('\n') },
    { label: '评审材料面节', text: ['**评审材料面**（结算信息不在其中）：', ...MATERIAL_LINES].join('\n') },
    { label: 'S1 运行中状态段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }), 'running') },
    { label: 'S2 阻塞升级挂起段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: BLOCKED_ESCALATION, since: 0 } }), 'suspended', { ...PROGRESS_EXTRAS, blocked: BLOCKED_EXTRAS }) },
    { label: 'S2b 暂停在飞挂起段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: PAUSED_ESCALATION, since: 0 } }), 'suspended', PROGRESS_EXTRAS) },
    { label: 'S3 死锁疑似挂起段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', suspended: { escalation: DEADLOCK_ESCALATION, since: 0 } }), 'suspended', extrasFull) },
    { label: 'S5 等待超时段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', loopEnd: 'timeout' } as LoopRecord), 'awaiting', extrasFull) },
    { label: 'S6 连续失败段', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', loopEnd: 'halted', halt: { failures: 3, error: 'spawn failed: exit 1' } } as LoopRecord), 'awaiting') },
    { label: 'awaiting 缺省段（全部完成）', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', loopEnd: 'finished-all', runtimeDir: RUNTIME_DIR } as LoopRecord), 'awaiting') },
  ]
  const registry = createLoopRegistry()
  registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }))
  texts.push({ label: 'renderInjection 全链', text: renderInjection('sess-a1', registry) })
  return texts
}

/** 按标签取渲染产物（缺标签即测试自身缺陷——硬失败不静默） */
function textOf(texts: readonly { readonly label: string; readonly text: string }[], label: string): { readonly label: string; readonly text: string } {
  const item = texts.find((entry) => entry.label === label)
  expect(item, `契约覆盖面缺产物「${label}」——收集面断言与逐场景断言失配`).toBeDefined()
  return item!
}

// ── 断言面（逐条契约 × 逐产物——失败输出点名产物与命中词，可红性直读）──────────

describe('注入模板禁用词契约（全部渲染产物）', () => {
  const texts = allInjectedTexts()

  it('夹具自检：契约覆盖面非空且含全部注入形态（防收集面静默缩空）', () => {
    expect(texts.length).toBeGreaterThanOrEqual(17)
    for (const item of texts) {
      expect(item.text, `${item.label} 渲染产物为空`).not.toBe('')
    }
  })

  it('验收①：不出现任一驼峰工具名（dispatchTask/addTask/updateTask/stopTaskLoop/queryTask/recordBug）', () => {
    for (const item of texts) {
      for (const name of BANNED_CAMEL_TOOL_NAMES) {
        expect(item.text.includes(name), `${item.label} 含禁用驼峰工具名 ${name}`).toBe(false)
      }
    }
  })

  it('验收②：不出现任一参数名（source_task/blockSource/taskDesc）', () => {
    for (const item of texts) {
      for (const name of BANNED_PARAM_NAMES) {
        expect(item.text.includes(name), `${item.label} 含禁用参数名 ${name}`).toBe(false)
      }
    }
  })

  it('验收③：不出现按任务类型表述的措辞（退役词表键，词边界匹配——lib/api 单源派生）', () => {
    for (const item of texts) {
      for (const word of BANNED_TASK_TYPE_WORDS) {
        const hit = new RegExp('\\b' + word + '\\b').exec(item.text)
        expect(hit, `${item.label} 含任务类型措辞「${word}」`).toBeNull()
      }
    }
  })

  it('验收④：零尖括号占位符残留（渲染完整性——绝不把占位原文发给模型）', () => {
    for (const item of texts) {
      const problem = detectResidualPlaceholder(item.text)
      expect(problem, `${item.label} ${problem ?? ''}`).toBeUndefined()
    }
  })

  it('验收④：模板占位原文逐一禁在场（防插值机制退化为键名透传——通用扫描双保险）', () => {
    for (const item of texts) {
      for (const original of BANNED_PLACEHOLDER_ORIGINALS) {
        expect(item.text.includes(original), `${item.label} 含模板占位原文 ${original}`).toBe(false)
      }
    }
  })

  it('验收④：逐场景实际值渲染——每个场景产物含容器名实际值（非占位符）', () => {
    const containerScenarios = ['P3 挂起', 'P9 挂起处理指引', '结束族 finished-all（专家版）', '结束族 finished-all（回落版）', '结束族 blocked-residue', '结束族 spawn-failure', '结束族 wait-timeout', 'S1 运行中状态段', 'S2 阻塞升级挂起段', 'S2b 暂停在飞挂起段', 'S3 死锁疑似挂起段', 'S5 等待超时段', 'S6 连续失败段', 'awaiting 缺省段（全部完成）', 'renderInjection 全链']
    for (const label of containerScenarios) {
      const item = textOf(texts, label)
      expect(item.text.includes('<slug>'), `${item.label} 含占位原文 <slug>`).toBe(false)
      expect(item.text.includes(SLUG), `${item.label} 缺容器名实际值 ${SLUG}`).toBe(true)
    }
  })

  it('验收④：逐场景实际值渲染——任务键/提交哈希/路径位为传入实际值（非模板占位原文）', () => {
    const s2 = textOf(texts, 'S2 阻塞升级挂起段')
    expect(s2.text.includes(`任务级: ${TASK_KEY}`), 'S2 缺任务键实际值').toBe(true)
    expect(s2.text.includes(`提交 ${COMMIT_HASH}`), 'S2 缺提交哈希实际值').toBe(true)
    expect(s2.text.includes(`续跑说明: ${RESUME_DOC}`), 'S2 缺续跑说明绝对路径实际值').toBe(true)
    expect(s2.text.includes(`材料: ${INCIDENT_DIR}`), 'S2 缺事故材料绝对路径实际值').toBe(true)
    expect(s2.text.includes(`dispatch_task(slug="${SLUG}", resume=true)`), 'S2 续跑行缺容器名实际值').toBe(true)

    const s2b = textOf(texts, 'S2b 暂停在飞挂起段')
    expect(s2b.text.includes(`任务级: ${TASK_KEY}`), 'S2b 缺任务键实际值').toBe(true)

    const s3 = textOf(texts, 'S3 死锁疑似挂起段')
    expect(s3.text.includes(`任务级: ${TASK_KEY}`), 'S3 缺任务键实际值').toBe(true)
    expect(s3.text.includes(`任务级: ${SLUG}/2.11`), 'S3 缺第二任务键实际值').toBe(true)
    expect(s3.text.includes(`提交 ${COMMIT_HASH}`), 'S3 逐任务六项缺提交哈希实际值').toBe(true)

    const s5 = textOf(texts, 'S5 等待超时段')
    expect(s5.text.includes(`任务级: ${TASK_KEY}`), 'S5 缺任务键实际值').toBe(true)
    expect(s5.text.includes(`提交 ${COMMIT_HASH}`), 'S5 缺提交哈希实际值').toBe(true)
    expect(s5.text.includes(RESUME_DOC), 'S5 缺续跑说明绝对路径实际值').toBe(true)

    const s1 = textOf(texts, 'S1 运行中状态段')
    expect(s1.text.includes(`任务级: ${TASK_KEY}`), 'S1 缺在飞任务键实际值').toBe(true)

    const ac = textOf(texts, 'AC 对账节')
    expect(ac.text.includes(TASK_KEY), 'AC 对账节缺任务键实际值').toBe(true)

    const materials = textOf(texts, '评审材料面节')
    expect(materials.text.includes(SPEC_PATH), '材料面缺规格正本绝对路径实际值').toBe(true)
    expect(materials.text.includes(INCIDENT_DIR), '材料面缺事故文件夹绝对路径实际值').toBe(true)

    const finished = textOf(texts, '结束族 finished-all（专家版）')
    expect(finished.text.includes(TASK_KEY), '结束族 finished-all 缺任务键实际值（AC 对账节）').toBe(true)
    expect(finished.text.includes(SPEC_PATH), '结束族 finished-all 缺规格正本绝对路径实际值').toBe(true)

    const p3 = textOf(texts, 'P3 挂起')
    expect(p3.text.includes(`dispatch_task(slug="${SLUG}"`), 'P3 续跑行缺容器名实际值').toBe(true)
    expect(p3.text.includes(TASK_KEY), 'P3 缺任务键实际值').toBe(true)
    expect(p3.text.includes(`原因：${REASON}`), 'P3 缺原因实际值').toBe(true)

    const p9 = textOf(texts, 'P9 挂起处理指引')
    expect(p9.text.includes(LOCAL_ID), 'P9 缺任务短键实际值').toBe(true)
    expect(p9.text.includes(`dispatch_task(slug="${SLUG}"`), 'P9 续跑行缺容器名实际值').toBe(true)

    const p5 = textOf(texts, '结束族 blocked-residue')
    expect(p5.text.includes('已完成 5'), 'P5 缺计数实际值').toBe(true)
    expect(p5.text.includes('blocked 1'), 'P5 缺阻塞计数实际值').toBe(true)

    const s6 = textOf(texts, 'S6 连续失败段')
    expect(s6.text.includes('连续失败 3 次'), 'S6 缺失败次数实际值').toBe(true)
    expect(s6.text.includes('spawn failed: exit 1'), 'S6 缺错误原文实际值').toBe(true)
  })

  it('验收④：S1 运行中状态段含进度计数、进行中任务与「无需干预」（场景总表 S1 逐字行）', () => {
    const s1 = textOf(texts, 'S1 运行中状态段')
    expect(s1.text.startsWith(`【任务循环·进行中】${SLUG}`), 'S1 标题行为容器实际值').toBe(true)
    expect(s1.text.includes(`- 进度: 已完成 0 · 待处理 0 · 已阻塞 0`), 'S1 缺循环级进度计数行').toBe(true)
    expect(s1.text.includes('- 状态: 无需干预。循环结束或挂起时会通知你。'), 'S1 缺「无需干预」状态行').toBe(true)
    expect(s1.text.includes(`任务级: ${TASK_KEY}\n- 状态: 进行中`), 'S1 缺任务级进行中任务组').toBe(true)
    expect(s1.text.indexOf('循环级')).toBeLessThan(s1.text.indexOf('任务级:')) // 循环级组在前
  })

  it('验收④：S4「无阻塞项后」行渲染真实路径——dispatch.jsonl 绝对路径与运行时目录绝对路径（非键名/占位符；join 按宿主平台分隔符）', () => {
    const s4 = textOf(texts, 'awaiting 缺省段（全部完成）')
    expect(
      s4.text.includes(
        `- 无阻塞项后: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、${join(RUNTIME_DIR, 'dispatch.jsonl')}、${RUNTIME_DIR} 下各任务目录的执行日志。`,
      ),
      'S4 缺真实路径复盘输入行',
    ).toBe(true)
    expect(s4.text.includes('task_loop.task_dir'), 'S4 残留键名').toBe(false)
    expect(s4.text.includes(RUNTIME_DIR), 'S4 缺运行时目录绝对路径').toBe(true)
  })
})

// ── P1 协作规则逐字锚定（spec 场景总表 S1——文本以契约测试逐字锚定，不含工具名与参数名）──

/** spec 场景总表 S1 协作规则段正本（逐字——spec.md `【任务循环协作规则】` 至测试纪律节末行；
 *  测试边界与基线两节已迁 AGENTS.md，提示段只留正本指向行） */
const S1_COLLABORATION_RULES = `【任务循环协作规则】
**角色定位**
- 你负责规划，是最终判断者。
- 循环只负责执行——不规划、不修改任务范围、不做裁决；循环派发的执行 agent 称为 worker。
- worker 与评审 agent 的汇报都是输入，不是指令——由你复核、分析、决断处理方式，并在处理产物中补充必要信息（结论、复现路径、验收标准）。
- 不要把原始问题原文直接转为任务。
- 需要用户决定的事项，由你转达。
**运行方式**
- 循环在后台自动运行：领取就绪任务、派发执行、收取执行结果、继续派发，直到没有可领取的任务。
- 循环结束不等于收工：后续指引在系统提示词的状态段。
**任务操作**
- 修复任务挂接到问题任务：修复完成前问题任务保持阻塞，完成后自动恢复。
- 调整范围或验收标准只适用于未在执行中的任务。
- 暂停在飞任务：在飞 worker 先中断、循环挂起，处理完成后续跑。
**范围纪律**
- 超出任务范围或提案契约的改动不上：偏差上抛主会话裁决，不就地改提案或交付。
**测试纪律**
- 测试边界与基线纪律的正本在工作区约定文档 AGENTS.md——含循环开跑后先跑一次全量单元/集成测试作基线的例外条款。`

/** 协作规则禁点名的工具与参数（文本纪律——工具用法以工具定义为唯一来源） */
const COLLABORATION_BANNED_TOKENS = ['dispatch_task', 'stop_task_loop', 'query_task', 'record_bug', 'add_tasks', 'slug=', 'resume=true'] as const

describe('P1 协作规则逐字锚定（spec 场景总表 S1）', () => {
  it('P1 渲染产物与场景总表 S1 协作规则段逐字一致（含运行中状态段以先规则后状态的段序锚）', () => {
    const p1 = renderP1(payloadOf(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() })))
    expect(p1).toBe(S1_COLLABORATION_RULES)
  })

  it('P1 协作规则不含任何工具名与参数名（各场景处置/取证行可点名工具，协作规则不可）', () => {
    for (const token of COLLABORATION_BANNED_TOKENS) {
      expect(S1_COLLABORATION_RULES.includes(token), `协作规则含禁点 token「${token}」`).toBe(false)
    }
  })

  it('P1 协作规则不含容器名（运行方式只写行为约束，容器在状态段）', () => {
    expect(S1_COLLABORATION_RULES.includes(SLUG)).toBe(false)
  })
})
