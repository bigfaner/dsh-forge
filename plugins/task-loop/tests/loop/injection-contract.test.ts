// loop · 注入模板禁用词契约测试（end-of-loop-instruction 2.10 / 2.16）。
// 契约（spec 场景总表 + 文本纪律）：全部注入模板的渲染产物中——
// ① 不出现驼峰工具名 dispatchTask / addTask / updateTask / stopTaskLoop / queryTask / recordBug；
// ② 不出现参数名 source_task / blockSource / taskDesc；
// ③ 不出现按任务类型表述的措辞（退役词表键全禁——lib/api TASK_TYPES 单源）；
// ④ 不出现尖括号占位符残留（含模板占位原文 <slug>/<taskKey> 等）；每个场景以真实值
//    渲染，容器名、任务键、提交哈希、路径均为传入的实际值（非模板占位原文）。
// 覆盖面 = 注入模板渲染产物的全集：协作规则 P1（已退役——正本迁主会话静态段常量）、挂起 P3、
// 状态段 renderStateSection 全相位（S1 运行中两行体 / S2 阻塞升级 / S2b 暂停 / S3 死锁 / S5 超时 / S6 连续失败 / awaiting 缺省）、
// 全相位（S1 运行中 / S2 阻塞升级 / S2b 暂停 / S3 死锁 / S5 超时 / S6 连续失败 / awaiting 缺省）、
// renderInjection 全链产物。替代身规则：纯渲染面直渲，零进程外依赖，无替身。
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { TASK_TYPES } from '@dsh-forge/lib-api/labels'
import { createLoopRegistry } from '../../host/loop/registry.js'
import type { LoopRecord } from '../../host/loop/registry.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { AwaitingEndView } from '../../host/loop/injection.js'
import {
  detectResidualPlaceholder,
  renderInjection,
  renderStateSection,
  type StateSectionExtras,
} from '../../host/loop/injection.js'
import { LOOP_STATIC_MD } from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（源码扫描同构口径） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

// ── 契约词表（单源常量——断言锚，不写裸字符串散落）────────────────────────────

/** 驼峰工具名禁用词集（验收条件①） */
const BANNED_CAMEL_TOOL_NAMES = [
  'dispatchTask',
  'addTask',
  'updateTask',
  'stopTaskLoop',
  'queryTask',
  'recordBug',
] as const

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
const BANNED_PLACEHOLDER_ORIGINALS = [
  '<slug>',
  '<taskKey>',
  '<reason 全文>',
  '<history>',
  '<n>',
  '<m>',
  '<ownerSessionId>',
] as const

// ── 实际值夹具（验收条件④——容器名/任务键/提交哈希/路径均为实际值，不用占位符）──

const SLUG = 'injection-contract-demo'
const TASK_KEY = `${SLUG}/2.10`
const LOCAL_ID = '2.10'
const COMMIT_HASH = '3f2a1c9d8e7b6a5f4c3d2e1f0a9b8c7d6e5f4a3b'
const RESUME_DOC =
  'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\resume.md'
const INCIDENT_DIR =
  'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo\\2.10\\_incident\\'
/** 运行时目录夹具（S4 复盘行真实路径断言——task_loop.runtime_dir 同径实际值） */
const RUNTIME_DIR =
  'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo'
const REASON =
  '验收标准要求「全部测试通过」，但任务范围内既有用例与改动冲突，属规划缺口。'

function inFlightOf(): NonNullable<LoopRecord['inFlight']> {
  return {
    taskRef: { slug: SLUG, localId: LOCAL_ID },
    taskKey: TASK_KEY,
    taskId: 'uuid',
    title: '契约夹具任务',
  }
}

/** 建活登记行（loopEnd/halt = awaitingEndOf 读影同形——生产经 markLoopEnd/haltLoop 写点写入） */
function recordOf(
  overrides: Partial<LoopRecord> &
    AwaitingEndView & { id: string; ownerSessionId: string },
): LoopRecord {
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
  task: {
    slug: SLUG,
    localId: LOCAL_ID,
    title: '契约夹具任务',
  } as TaskSnapshot,
  reason: REASON,
  history: ['第1次处置——建议拆分剩余范围'],
}

const PAUSED_ESCALATION: LoopEscalation = {
  kind: 'task-paused',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  taskKey: `${SLUG}/${LOCAL_ID}`,
  reason: '主会话要求暂停：先调整验收标准。',
}

const DEADLOCK_ESCALATION: LoopEscalation = {
  kind: 'deadlock',
  ownerSessionId: 'sess-a1',
  source: { slug: SLUG },
  blockedItems: [
    { taskKey: `${SLUG}/2.10`, note: REASON },
    { taskKey: `${SLUG}/2.11`, note: '前置任务不可满足。' },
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

/** 全部注入模板渲染产物（本测试的契约覆盖面全集——一次收集，全部断言共用） */
function allInjectedTexts(): readonly {
  readonly label: string
  readonly text: string
}[] {
  const extrasFull: StateSectionExtras = {
    ...PROGRESS_EXTRAS,
    blocked: BLOCKED_EXTRAS,
    blockedByTask: {
      [`${SLUG}/2.10`]: { reason: REASON, ...BLOCKED_EXTRAS },
      [`${SLUG}/2.11`]: { reason: '前置任务不可满足。' },
    },
  }
  const texts: { label: string; text: string }[] = [
    {
      label: 'S1 运行中状态段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          inFlight: inFlightOf(),
        }),
        'running',
      ),
    },
    {
      label: 'S2 阻塞升级挂起段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          suspended: { escalation: BLOCKED_ESCALATION, since: 0 },
        }),
        'suspended',
        { ...PROGRESS_EXTRAS, blocked: BLOCKED_EXTRAS },
      ),
    },
    {
      label: 'S2b 暂停在飞挂起段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          suspended: { escalation: PAUSED_ESCALATION, since: 0 },
        }),
        'suspended',
        PROGRESS_EXTRAS,
      ),
    },
    {
      label: 'S3 死锁疑似挂起段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          suspended: { escalation: DEADLOCK_ESCALATION, since: 0 },
        }),
        'suspended',
        extrasFull,
      ),
    },
    {
      label: 'S5 等待超时段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          loopEnd: 'timeout',
        }),
        'awaiting',
        extrasFull,
      ),
    },
    {
      label: 'S6 连续失败段',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          loopEnd: 'halted',
          halt: { failures: 3, error: 'spawn failed: exit 1' },
        }),
        'awaiting',
      ),
    },
    {
      label: 'awaiting 缺省段（全部完成）',
      text: renderStateSection(
        recordOf({
          id: 'loop-1',
          ownerSessionId: 'sess-a1',
          loopEnd: 'finished-all',
          runtimeDir: RUNTIME_DIR,
        }),
        'awaiting',
      ),
    },
  ]
  const registry = createLoopRegistry()
  registry.register(
    recordOf({
      id: 'loop-1',
      ownerSessionId: 'sess-a1',
      inFlight: inFlightOf(),
    }),
  )
  texts.push({
    label: 'renderInjection 全链',
    text: renderInjection('sess-a1', registry),
  })
  return texts
}

/** 按标签取渲染产物（缺标签即测试自身缺陷——硬失败不静默） */
function textOf(
  texts: readonly { readonly label: string; readonly text: string }[],
  label: string,
): { readonly label: string; readonly text: string } {
  const item = texts.find((entry) => entry.label === label)
  expect(
    item,
    `契约覆盖面缺产物「${label}」——收集面断言与逐场景断言失配`,
  ).toBeDefined()
  return item!
}

// ── 断言面（逐条契约 × 逐产物——失败输出点名产物与命中词，可红性直读）──────────

describe('注入模板禁用词契约（全部渲染产物）', () => {
  const texts = allInjectedTexts()

  it('夹具自检：契约覆盖面非空且含全部注入形态（防收集面静默缩空）', () => {
    expect(texts.length).toBeGreaterThanOrEqual(8)
    for (const item of texts) {
      expect(item.text, `${item.label} 渲染产物为空`).not.toBe('')
    }
  })

  it('验收①：不出现任一驼峰工具名（dispatchTask/addTask/updateTask/stopTaskLoop/queryTask/recordBug）', () => {
    for (const item of texts) {
      for (const name of BANNED_CAMEL_TOOL_NAMES) {
        expect(
          item.text.includes(name),
          `${item.label} 含禁用驼峰工具名 ${name}`,
        ).toBe(false)
      }
    }
  })

  it('验收②：不出现任一参数名（source_task/blockSource/taskDesc）', () => {
    for (const item of texts) {
      for (const name of BANNED_PARAM_NAMES) {
        expect(
          item.text.includes(name),
          `${item.label} 含禁用参数名 ${name}`,
        ).toBe(false)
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
        expect(
          item.text.includes(original),
          `${item.label} 含模板占位原文 ${original}`,
        ).toBe(false)
      }
    }
  })

  it('验收④：逐场景实际值渲染——每个场景产物含容器名实际值（非占位符）', () => {
    const containerScenarios = [
      'S1 运行中状态段',
      'S2 阻塞升级挂起段',
      'S2b 暂停在飞挂起段',
      'S3 死锁疑似挂起段',
      'S5 等待超时段',
      'S6 连续失败段',
      'awaiting 缺省段（全部完成）',
      'renderInjection 全链',
    ]
    for (const label of containerScenarios) {
      const item = textOf(texts, label)
      expect(
        item.text.includes('<slug>'),
        `${item.label} 含占位原文 <slug>`,
      ).toBe(false)
      expect(
        item.text.includes(SLUG),
        `${item.label} 缺容器名实际值 ${SLUG}`,
      ).toBe(true)
    }
  })

  it('验收④：逐场景实际值渲染——任务键/提交哈希/路径位为传入实际值（非模板占位原文）', () => {
    const s2 = textOf(texts, 'S2 阻塞升级挂起段')
    expect(s2.text.includes(`任务级：${TASK_KEY}`), 'S2 缺任务键实际值').toBe(
      true,
    )
    expect(s2.text.includes(`提交 ${COMMIT_HASH}`), 'S2 缺提交哈希实际值').toBe(
      true,
    )
    expect(
      s2.text.includes(`续跑说明：\`${RESUME_DOC}\``),
      'S2 缺续跑说明绝对路径实际值',
    ).toBe(true)
    expect(
      s2.text.includes(`材料：\`${INCIDENT_DIR}\``),
      'S2 缺事故材料绝对路径实际值',
    ).toBe(true)
    expect(
      s2.text.includes(`dispatch_task(slug="${SLUG}", resume=true)`),
      'S2 续跑行缺容器名实际值',
    ).toBe(true)

    const s2b = textOf(texts, 'S2b 暂停在飞挂起段')
    expect(s2b.text.includes(`任务级：${TASK_KEY}`), 'S2b 缺任务键实际值').toBe(
      true,
    )

    const s3 = textOf(texts, 'S3 死锁疑似挂起段')
    expect(s3.text.includes(`任务级：${TASK_KEY}`), 'S3 缺任务键实际值').toBe(
      true,
    )
    expect(
      s3.text.includes(`任务级：${SLUG}/2.11`),
      'S3 缺第二任务键实际值',
    ).toBe(true)
    expect(
      s3.text.includes(`提交 ${COMMIT_HASH}`),
      'S3 逐任务六项缺提交哈希实际值',
    ).toBe(true)

    const s5 = textOf(texts, 'S5 等待超时段')
    expect(s5.text.includes(`任务级：${TASK_KEY}`), 'S5 缺任务键实际值').toBe(
      true,
    )
    expect(s5.text.includes(`提交 ${COMMIT_HASH}`), 'S5 缺提交哈希实际值').toBe(
      true,
    )
    expect(s5.text.includes(RESUME_DOC), 'S5 缺续跑说明绝对路径实际值').toBe(
      true,
    )

    const s1 = textOf(texts, 'S1 运行中状态段')
    expect(
      s1.text.includes(`【任务循环·进行中】${SLUG}`),
      'S1 缺容器名实际值',
    ).toBe(true)

    const s6 = textOf(texts, 'S6 连续失败段')
    expect(s6.text.includes('连续失败 3 次'), 'S6 缺失败次数实际值').toBe(true)
    expect(
      s6.text.includes('spawn failed: exit 1'),
      'S6 缺错误原文实际值',
    ).toBe(true)
  })

  it('反向守卫：协作规则旧句退场（旧原文常量 not.toContain——挂主会话静态段常量，失败点名命中词）', () => {
    const OLD_TASK_OP_LINE = '调整范围或验收标准，只适用于未在执行中的任务'
    const OLD_ROLE_LINE = '（结论、复现路径、验收标准）'
    expect(
      LOOP_STATIC_MD.includes(OLD_TASK_OP_LINE),
      `主会话静态段常量 含旧句「${OLD_TASK_OP_LINE}」`,
    ).toBe(false)
    expect(
      LOOP_STATIC_MD.includes(OLD_ROLE_LINE),
      `主会话静态段常量 含旧句「${OLD_ROLE_LINE}」`,
    ).toBe(false)
  })

  it('正向守卫：协作规则「任务操作」新三条在场（任务判据不修改 / 简报只补已核实事实 / 经用户裁决另立任务承载）', () => {
    expect(LOOP_STATIC_MD).toContain('任务判据不修改')
    expect(LOOP_STATIC_MD).toContain(
      '简报只可补充已核实的事实（环境前置、版本下限、复核结论）',
    )
    expect(LOOP_STATIC_MD).toContain('经用户裁决后另立任务承载，不原地改写')
  })

  it('验收④：S4 复盘行渲染真实路径——dispatch.jsonl 绝对路径与运行时目录绝对路径（非键名/占位符；join 按宿主平台分隔符）', () => {
    const s4 = textOf(texts, 'awaiting 缺省段（全部完成）')
    expect(
      s4.text.includes(
        `- 复盘：派 retro-reviewer 一位，逐任务归因。输入：三份评审结论、本段各行、结算消息里的复盘材料、\`${join(RUNTIME_DIR, 'dispatch.jsonl')}\`、\`${RUNTIME_DIR}\` 下各任务目录的执行日志、list_tasks 查到的带源任务及其处置记录、本次循环产出的探针与 Spike`,
      ),
      'S4 缺真实路径复盘输入行',
    ).toBe(true)
    expect(s4.text.includes('task_loop.task_dir'), 'S4 残留键名').toBe(false)
    expect(s4.text.includes(RUNTIME_DIR), 'S4 缺运行时目录绝对路径').toBe(true)
  })
})

// ── S4 派发清单逐字锚定（评审组两版与决断行——spec S4 条件句正本，随实现模板同步）──

/** S4 评审组·专家在场版正本（评审行列出三评审专家键） */
const S4_REVIEW_GROUP_NAMED_ANCHOR = [
  '- 评审：按评审组名单派 3 位',
  '- 1. spec-reviewer：核查全部 Goal，逐个调 review_goal 提交结论（passed 则 Goal 进入 awaiting_confirmation；failed 须带 gap_note，Goal 回到 in_progress）；另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离 spec 正文与 AC',
  '- 2. architecture-reviewer：出书面的架构评审结论',
  '- 3. code-reviewer：出书面的代码评审结论',
].join('\n')

/** S4 评审组·子代理版正本（专家缺席——写明派子代理、承担对应专家职责） */
const S4_REVIEW_GROUP_SUBAGENTS_ANCHOR = [
  '- 评审：派 3 位子代理，职责不变',
  '- 1. 子代理（承担 spec-reviewer 职责）：核查全部 Goal，逐个调 review_goal 提交结论（passed 则 Goal 进入 awaiting_confirmation；failed 须带 gap_note，Goal 回到 in_progress）；另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离 spec 正文与 AC',
  '- 2. 子代理（承担 architecture-reviewer 职责）：出书面的架构评审结论',
  '- 3. 子代理（承担 code-reviewer 职责）：出书面的代码评审结论',
].join('\n')

/** S4 决断行正本（阻塞项清单含动态追加改动兜底项） */
const S4_DECISION_LINE_ANCHOR =
  '- 决断：只分阻塞与非阻塞。review_goal 判 failed，或评审指出验收判据未满足、spec 目标未达成、架构分层被破坏、动态追加的改动超出 spec 正文或 AC，都算阻塞；其余是非阻塞'

/** 渲染 S4 awaiting 收尾段（experts 三值视图——undefined = 未提供按在场处理） */
function renderS4Awaiting(
  experts:
    | undefined
    | { readonly present: true; readonly reviewKeysPresent: boolean }
    | { readonly present: false },
): string {
  return renderStateSection(
    recordOf({
      id: 'loop-s4',
      ownerSessionId: 'sess-s4',
      loopEnd: 'finished-all',
      runtimeDir: RUNTIME_DIR,
    }),
    'awaiting',
    experts === undefined ? {} : { experts },
  )
}

describe('S4 派发清单逐字锚定（评审组两版与决断行——无条件措辞，不随有无动态读数切换）', () => {
  it('S4 评审组（专家在场版）与正本逐字一致——评审行列出 spec-reviewer、architecture-reviewer、code-reviewer', () => {
    expect(renderS4Awaiting(undefined)).toContain(S4_REVIEW_GROUP_NAMED_ANCHOR)
    expect(
      renderS4Awaiting({ present: true, reviewKeysPresent: true }),
    ).toContain(S4_REVIEW_GROUP_NAMED_ANCHOR)
    expect(renderS4Awaiting(undefined)).toContain('spec-reviewer')
    expect(renderS4Awaiting(undefined)).toContain('architecture-reviewer')
    expect(renderS4Awaiting(undefined)).toContain('code-reviewer')
  })

  it('S4 评审组（子代理版）与正本逐字一致——专家缺席不含专家名并写明派子代理；服务在场但三评审键缺席同落子代理态', () => {
    for (const experts of [
      { present: false } as const,
      { present: true, reviewKeysPresent: false } as const,
    ]) {
      const text = renderS4Awaiting(experts)
      expect(text).toContain(S4_REVIEW_GROUP_SUBAGENTS_ANCHOR)
      expect(text).not.toContain(S4_REVIEW_GROUP_NAMED_ANCHOR)
      expect(text).not.toContain('- 1. spec-reviewer：')
    }
  })

  it('S4 决断行与正本逐字一致——阻塞项清单含「动态追加的改动超出 spec 正文或 AC」', () => {
    for (const experts of [
      undefined,
      { present: true, reviewKeysPresent: true },
      { present: true, reviewKeysPresent: false },
      { present: false },
    ] as const) {
      expect(renderS4Awaiting(experts)).toContain(S4_DECISION_LINE_ANCHOR)
    }
  })
})

// ── 协作规则文本纪律（task-loop-status-off-system-prompt 1.3——协作规则正本迁 prompts/loop-static.md）──

/** 协作规则禁点名的工具与参数（文本纪律——工具用法以工具定义为唯一来源） */
const COLLABORATION_BANNED_TOKENS = [
  'dispatch_task',
  'stop_task_loop',
  'query_task',
  'record_bug',
  'add_tasks',
  'slug=',
  'resume=true',
] as const

describe('协作规则文本纪律（loop-static.md 正本）', () => {
  it('协作规则不含任何工具名与参数名（各场景处置/取证行可点名工具，协作规则不可）', () => {
    for (const token of COLLABORATION_BANNED_TOKENS) {
      expect(
        LOOP_STATIC_MD.includes(token),
        `协作规则含禁点 token「${token}」`,
      ).toBe(false)
    }
  })
})

// ── 「在飞」全禁断言（agent 可见文本——注入渲染产物全集；源码注释不做扫描测试）──

describe('注入产物「在飞」全禁（渲染产物全集）', () => {
  it('allInjectedTexts() 每个渲染产物均不含「在飞」', () => {
    for (const item of allInjectedTexts()) {
      expect(
        item.text.includes('在飞'),
        `${item.label} 渲染产物含「在飞」`,
      ).toBe(false)
    }
  })
})

// ── 场景体单源 import 白名单 pin（spec D 节 / 2.1——dispatch-task.ts 与 task-stats.ts
//    不引入场景体模板符号：prompts/loop-*.md 内联常量与 renderStateSection 不得出现在
//    工具壳；对 injection.ts 的 import 只允许白名单内符号）────────────────────────────

/** injection.ts 符号白名单（工具壳允许 import 的全集——场景体渲染只经共用入口 renderLoopGuidance；
 *  P3 模板退役（2.2）——renderP3/payloadOf 已从白名单移除，工具壳 import 即违规） */
const INJECTION_IMPORT_WHITELIST = ['renderLoopGuidance', 'ChainHint'] as const

/** 场景体模板符号禁用集（spec AC：dispatch-task.ts 与 task-stats.ts 不引入场景体模板符号） */
const SCENE_BODY_SYMBOLS = [
  'renderStateSection',
  'renderInjection',
  'LOOP_BLOCKED_SINGLE_MD',
  'LOOP_DEADLOCK_MD',
  'LOOP_FINISHED_ALL_MD',
  'LOOP_HALT_MD',
  'LOOP_PAUSED_TASK_MD',
  'LOOP_TIMEOUT_MD',
] as const

const TOOL_FILES = [
  {
    label: 'host/tools/dispatch-task.ts',
    rel: join('host', 'tools', 'dispatch-task.ts'),
  },
  {
    label: 'host/tools/task-stats.ts',
    rel: join('host', 'tools', 'task-stats.ts'),
  },
] as const

describe('场景体单源 import 白名单 pin（工具壳不引入场景体模板符号）', () => {
  for (const { label, rel } of TOOL_FILES) {
    it(`${label}：对 injection.ts 的 import 全在白名单内，且全文不含场景体模板符号`, () => {
      const source = readLf(rel)
      // 提取全部对 loop/injection.js 的 import 语句中的具名符号
      const importBlock =
        /import\s*\{([^}]*)\}\s*from\s*["'][^"']*loop\/injection\.js["']/g
      let match: RegExpExecArray | null
      while ((match = importBlock.exec(source)) !== null) {
        const names = match[1]!
          .split(',')
          .map((part) => part.trim().replace(/^type\s+/, ''))
          .filter((part) => part !== '')
        for (const name of names) {
          expect(INJECTION_IMPORT_WHITELIST).toContain(name)
        }
      }
      for (const symbol of SCENE_BODY_SYMBOLS) {
        expect(
          source.includes(symbol),
          `${label} 含场景体模板符号「${symbol}」`,
        ).toBe(false)
      }
    })

    it(`${label}：不 import 任何 prompts/loop-*.md 内联常量（2.9 三处同源——场景体模板不进消费壳）`, () => {
      const source = readLf(rel)
      const hit = /LOOP_[A-Z_]+_MD/.exec(source)
      expect(hit, `${label} 含 loop-*.md 内联常量「${hit?.[0]}」`).toBeNull()
    })
  }
})
