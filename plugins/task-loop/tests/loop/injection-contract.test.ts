// loop · 注入模板禁用词契约测试（end-of-loop-instruction 2.10）。
// 契约（spec 场景总表 + 文本纪律）：全部注入模板的渲染产物中——
// ① 不出现驼峰工具名 dispatchTask / addTask / updateTask / stopTaskLoop / queryTask / recordBug；
// ② 不出现参数名 source_task / blockSource / taskDesc；
// ③ 不出现按任务类型表述的措辞（退役词表键全禁——lib/api TASK_TYPES 单源）；
// ④ 不出现尖括号占位符残留；容器名、任务键、提交哈希、路径均为实际值。
// 覆盖面 = 注入模板渲染产物的全集：协作规则 P1、挂起 P3、指引 P9、结束族 renderEndOfLoop
// 四分支（finished-all 双态 expertsAvailable）、AC 对账节、评审材料面节、状态段 renderStateSection
// 全相位（S1 运行中 / S2 阻塞升级 / S2b 暂停 / S3 死锁 / S5 超时 / S6 连续失败 / awaiting 缺省）、
// renderInjection 全链产物。替代身规则：纯渲染面直渲，零进程外依赖，无替身。
import { describe, expect, it } from 'vitest'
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

// ── 实际值夹具（验收条件④——容器名/任务键/提交哈希/路径均为实际值，不用占位符）──

const SLUG = 'injection-contract-demo'
const TASK_KEY = `${SLUG}/2.10`
const LOCAL_ID = '2.10'
const COMMIT_HASH = '3f2a1c9d8e7b6a5f4c3d2e1f0a9b8c7d6e5f4a3b'
const RESUME_DOC = 'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\resume.md'
const INCIDENT_DIR = 'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\_incident\\'
const SPEC_PATH = 'Z:\\project\\demo\\.forge\\specs\\injection-contract-demo\\spec.md'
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
    { label: 'awaiting 缺省段（全部完成）', text: renderStateSection(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', loopEnd: 'finished-all' } as LoopRecord), 'awaiting') },
  ]
  const registry = createLoopRegistry()
  registry.register(recordOf({ id: 'loop-1', ownerSessionId: 'sess-a1', inFlight: inFlightOf() }))
  texts.push({ label: 'renderInjection 全链', text: renderInjection('sess-a1', registry) })
  return texts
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

  it('验收④：实际值在场——容器名/任务键/提交哈希/路径均以真实值渲染（非占位符）', () => {
    const contains = (item: { label: string; text: string }, needle: string): void => {
      expect(item.text.includes(needle), `${item.label} 缺实际值 ${needle}`).toBe(true)
    }
    const p1 = texts.find((item) => item.label === 'P1 协作规则')!
    contains(p1, SLUG)
    const s2 = texts.find((item) => item.label === 'S2 阻塞升级挂起段')!
    contains(s2, SLUG)
    contains(s2, `任务级: ${TASK_KEY}`)
    contains(s2, COMMIT_HASH)
    contains(s2, RESUME_DOC)
    contains(s2, INCIDENT_DIR)
    const s2b = texts.find((item) => item.label === 'S2b 暂停在飞挂起段')!
    contains(s2b, `任务级: ${TASK_KEY}`)
    const s3 = texts.find((item) => item.label === 'S3 死锁疑似挂起段')!
    contains(s3, `任务级: ${SLUG}/2.11`)
    const full = texts.find((item) => item.label === 'renderInjection 全链')!
    contains(full, SLUG)
    const ac = texts.find((item) => item.label === 'AC 对账节')!
    contains(ac, TASK_KEY)
    const materials = texts.find((item) => item.label === '评审材料面节')!
    contains(materials, SPEC_PATH)
    contains(materials, INCIDENT_DIR)
  })
})
