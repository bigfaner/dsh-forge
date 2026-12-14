// 全量对账（prompt-consolidation f4）：md 正本清单 / 内联常量逐字 / 渲染函数边界三合一结构 pin。
// 对账1 = prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）；
// 对账2 = 每个内联常量与对应 md 文件逐字相同（LF 归一，经 vitest 挂载的 md-inline 同构读取器）；
// 对账3 = 渲染函数只含条件句与拼接——源码字符串字面量不含段正文（字面量扫描结构 pin）。
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as promptsModule from '../../../host/prompt/prompts.js'
import {
  renderLoopGuidance,
  type LoopGuidancePhase,
  type StateSectionExtras,
} from '../../../host/loop/injection.js'
import type { LoopRecord } from '../../../host/loop/registry.js'

const PKG_ROOT = join(import.meta.dirname, '..', '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径；去 BOM） */
const readLf = (rel: string): string =>
  readFileSync(join(PKG_ROOT, rel), 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')

// design.md 第二节 task-loop 清单（task-loop-status-off-system-prompt 1.3 后 9 个：
// loop-running.md 退役——协作规则迁入主会话静态段 loop-static.md；新增 loop-static.md 与
// loop-static-subagent.md 两份静态段）
const EXPECTED_MD = [
  'loop-blocked-single.md',
  'loop-deadlock.md',
  'loop-finished-all.md',
  'loop-halt.md',
  'loop-paused-task.md',
  'loop-static-subagent.md',
  'loop-static.md',
  'loop-timeout.md',
  'test-discipline.md',
]

// 对账3 扫描面：渲染纯函数所在源文件 → 允许的字面量前缀（均设计明载——design.md 第二节/第六节：
// 场景头行与状态词、S2/S3/S5/S6 动态读数行（缺席整行省略）、S4 整行占位符替换行（<评审组>/<复盘行> 等
// ）、专家三值单选、占位符完整性闸门诊断、interpolate 占位符词表键、fail-soft 兜底日志）。
const RENDER_SOURCES: Record<string, string[]> = {
  'host/prompt/test-discipline.ts': ['[task-loop] '],
  'host/loop/injection.ts': [
    '【任务循环·',
    '[forge:task-loop] ',
    '残留占位符 ',
    'reason 全文', // interpolate 占位符词表键（loop-blocked-single.md「- 原因：<reason 全文>」）
    '- 评审：',
    '- 复盘',
    '- 状态：',
    '- 状态: ',
    '- 超出阈值',
    '- 1. spec-reviewer',
    '- 2. architecture-reviewer',
    '- 3. code-reviewer',
    '- 1. 子代理',
    '- 2. 子代理',
    '- 3. 子代理',
  ],
}

/** 字面量扫描（结构 pin 核心）：提取源码字符串字面量，段正文残留即红 */
function scanLiterals(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
  const literals: string[] = []
  const re = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    const content = m[2]
    if (content === undefined) continue
    if (content.length < 8) continue
    literals.push(content.replace(/\\n/g, '\n').replace(/\\(['"`\\])/g, '$1'))
  }
  return literals
}

describe('全量对账（prompt-consolidation f4）：md 正本 / 内联常量 / 渲染函数边界', () => {
  it('对账1：prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）', () => {
    const actual = readdirSync(join(PKG_ROOT, 'prompts'))
      .filter((f) => f.endsWith('.md'))
      .sort()
    expect(actual).toEqual([...EXPECTED_MD].sort())
  })

  it('对账2：每个 md 常量与文件逐字相同（LF 归一，经 md-inline 同构读取器取常量）；常量集与 md 清单一一对应', () => {
    const constants = promptsModule as Record<string, string>
    const covered = new Set<string>()
    for (const file of EXPECTED_MD) {
      const name =
        file.replace(/\.md$/, '').replace(/-/g, '_').toUpperCase() + '_MD'
      const value = constants[name]
      expect(value, `${name} 常量缺失`).toBeTypeOf('string')
      expect(value, `${name} !== prompts/${file}`).toBe(
        readLf(join('prompts', file)),
      )
      covered.add(name)
    }
    const exported = Object.keys(promptsModule).filter((k) => k.endsWith('_MD'))
    expect(exported.sort()).toEqual([...covered].sort())
  })

  it('对账3：渲染函数只含条件句与拼接——渲染源文件字符串字面量不含段正文（结构 pin）', () => {
    const mdText = EXPECTED_MD.map((f) => readLf(join('prompts', f))).join('\n')
    const offenders: string[] = []
    for (const [file, allow] of Object.entries(RENDER_SOURCES)) {
      for (const lit of scanLiterals(readLf(file))) {
        const ok =
          mdText.includes(lit) || // 正文只出自 md 正本
          !/[^\x20-\x7e]/.test(lit) || // ASCII 技术字面量（import/事件名/标识符）
          lit.includes('${') || // 条件句拼接（插值行）
          allow.some((p) => lit.startsWith(p)) // 设计明载的条件行前缀
        if (!ok) offenders.push(`${file}: ${JSON.stringify(lit.slice(0, 80))}`)
      }
    }
    expect(offenders).toEqual([])
  })
})

// ── 共用渲染入口逐字正本（task-loop-status-off-system-prompt 2.9 / spec D 节）：
//    六个场景体（S2/S2b/S3/S5/S6/S4）与两个变体（S3 重建、S4 专家缺席）的 expect.md
//    期望在共用入口 renderLoopGuidance 下逐字成立——expect.md 是共用渲染的逐字正本。

const GSS_SLUG = 'dispatch-loop-hardening'
const GSS_RUNTIME_DIR =
  'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge\\projects\\demo-project\\injection-contract-demo'
const GSS_SPEC_DOC =
  'Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\dispatch-loop-hardening\\spec.md'
const GSS_COUNTS_2 = {
  commitHash: '3f2a1c9',
  resumeDoc: 'C:\\rt\\dispatch-loop-hardening\\2.3\\resume.md',
  fixRound: 2,
  recurrenceCount: 2,
  classification: '同族复发（前驱 bug-a）',
  similarCandidates: 3,
  incidentDir: 'C:\\rt\\dispatch-loop-hardening\\2.3\\_incident\\',
}
const GSS_COUNTS_3_3 = {
  commitHash: '3f2a1c9',
  resumeDoc: 'C:\\rt\\d\\3.3\\resume.md',
  fixRound: 2,
  recurrenceCount: 2,
  classification: '同族复发（前驱 bug-a）',
  similarCandidates: 3,
  incidentDir: 'C:\\rt\\d\\3.3\\_incident\\',
}
const GSS_COUNTS_3_2 = {
  commitHash: '3f2a1c9',
  resumeDoc: 'C:\\rt\\d\\3.2\\resume.md',
  fixRound: 2,
  recurrenceCount: 2,
  classification: '同族复发（前驱 bug-a）',
  similarCandidates: 3,
  incidentDir: 'C:\\rt\\d\\3.2\\_incident\\',
}

type GssOverrideValue =
  | string
  | number
  | boolean
  | null
  | readonly GssOverrideValue[]
  | { readonly [K in string]: GssOverrideValue }

/** 共用入口夹具登记行（与 injection.test.ts 对账夹具同形——overrides 为渲染读数鸭子形状） */
function gssRecordOf(overrides: Record<string, GssOverrideValue>): LoopRecord {
  return {
    source: { slug: GSS_SLUG },
    projectId: 'proj-1',
    ownerSessionId: 'sess-a1',
    takeoverSessions: new Set<string>(),
    ...overrides,
  } as LoopRecord
}

const GSS_GUIDANCE_FIXTURES: readonly {
  readonly expectFile: string
  readonly record: LoopRecord
  readonly phase: LoopGuidancePhase
  readonly extras?: StateSectionExtras
}[] = [
  // S2 单任务阻塞升级（挂起——进度 + 任务级六项齐备）
  {
    expectFile: 'loop-blocked-single.expect.md',
    record: gssRecordOf({
      id: 'loop-s2',
      progress: { completed: 5, pending: 2, blocked: 1 },
      blockedInfo: [
        {
          taskKey: `${GSS_SLUG}/2.3`,
          title: '挂起样例',
          expert: 'feature-builder',
          reason:
            '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
          ...GSS_COUNTS_2,
        },
      ],
      suspended: {
        escalation: {
          kind: 'blocked-ask-user',
          ownerSessionId: 'sess-a1',
          source: { slug: GSS_SLUG },
          task: {
            slug: GSS_SLUG,
            localId: '2.3',
            title: '挂起样例',
            expert: 'feature-builder',
          },
          reason:
            '验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。',
          history: ['第1次处置——建议拆分剩余范围', '第2次处置——分析未得出结论'],
        },
        since: 0,
      },
    }),
    phase: 'suspended',
  },
  // S2b 暂停在飞任务（挂起——任务级只有原因）
  {
    expectFile: 'loop-paused-task.expect.md',
    record: gssRecordOf({
      id: 'loop-s2b',
      progress: { completed: 5, pending: 2, blocked: 0 },
      suspended: {
        escalation: {
          kind: 'task-paused',
          ownerSessionId: 'sess-a1',
          source: { slug: GSS_SLUG },
          taskKey: `${GSS_SLUG}/3.2`,
          reason: '规格被裁决取代，需改写简报重派',
        },
        since: 0,
      },
    }),
    phase: 'suspended',
    extras: { blocked: { commitHash: '3f2a1c9' } },
  },
  // S3 死锁疑似（挂起——逐任务六项：3.2 齐、3.3 只有 reason）
  {
    expectFile: 'loop-deadlock.expect.md',
    record: gssRecordOf({
      id: 'loop-s3',
      progress: { completed: 5, pending: 0, blocked: 3 },
      blockedInfo: [
        {
          taskKey: `${GSS_SLUG}/3.2`,
          reason: '前置任务 3.1 未收口，接口形状未定。',
          ...GSS_COUNTS_3_2,
        },
        { taskKey: `${GSS_SLUG}/3.3`, reason: '依赖 3.2 的接口形状。' },
      ],
      suspended: {
        escalation: {
          kind: 'deadlock',
          ownerSessionId: 'sess-a1',
          source: { slug: GSS_SLUG },
          blockedItems: [
            { taskKey: `${GSS_SLUG}/3.2`, note: '实现分页接口' },
            { taskKey: `${GSS_SLUG}/3.3`, note: '分页样式' },
            { taskKey: `${GSS_SLUG}/4.1`, note: '接口契约测试' },
          ],
        },
        since: 0,
      },
    }),
    phase: 'suspended',
  },
  // 变体：S3 重启重建 suspend（等待处理册——状态行换写「进程重启后循环无法续跑」）
  {
    expectFile: 'loop-deadlock-rebuilt.expect.md',
    record: gssRecordOf({
      id: 'loop-s3-rebuilt',
      progress: { completed: 5, pending: 0, blocked: 1 },
      suspended: {
        escalation: {
          kind: 'deadlock',
          ownerSessionId: 'sess-a1',
          source: { slug: GSS_SLUG },
          blockedItems: [{ taskKey: `${GSS_SLUG}/3.2`, note: '实现分页接口' }],
        },
        since: 0,
      },
      rebuild: {
        lastLoopState: {
          verb: 'suspend',
          scenario: 'loop/blocked-pool',
          status: 'blocked',
        },
        ts: 0,
        leftoverSuspended: [`${GSS_SLUG}/3.3`, `${GSS_SLUG}/4.2`],
      },
    }),
    phase: 'awaiting',
  },
  // S4 全部完成（等待处理——读数齐备：规格/飞轮/越阈/遗留/复盘绝对路径）
  {
    expectFile: 'loop-finished-all.expect.md',
    record: gssRecordOf({
      id: 'loop-s4',
      progress: { completed: 8, pending: 0, blocked: 0 },
      loopEnd: 'finished-all',
      specDoc: GSS_SPEC_DOC,
      runtimeDir: GSS_RUNTIME_DIR,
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
        leftoverSuspended: [`${GSS_SLUG}/3.3`, `${GSS_SLUG}/4.2`],
      },
    }),
    phase: 'awaiting',
  },
  // 变体：S4 专家缺席（子代理措辞；读数缺席行省略）
  {
    expectFile: 'loop-finished-all-experts-absent.expect.md',
    record: gssRecordOf({
      id: 'loop-s4-absent',
      progress: { completed: 3, pending: 0, blocked: 0 },
      loopEnd: 'finished-all',
    }),
    phase: 'awaiting',
    extras: { experts: { present: false } },
  },
  // S5 等待超时（等待处理——遗留 + 逐任务六项 3.3）
  {
    expectFile: 'loop-timeout.expect.md',
    record: gssRecordOf({
      id: 'loop-s5',
      progress: { completed: 6, pending: 1, blocked: 1 },
      loopEnd: 'timeout',
      blockedInfo: [
        {
          taskKey: `${GSS_SLUG}/3.3`,
          reason: '样式令牌缺席，渲染回落默认值。',
          ...GSS_COUNTS_3_3,
        },
      ],
      rebuild: {
        lastLoopState: {
          verb: 'timeout',
          scenario: 'loop/timeout',
          status: 'timeout',
        },
        ts: 0,
        leftoverSuspended: [`${GSS_SLUG}/3.3`, `${GSS_SLUG}/4.2`],
      },
    }),
    phase: 'awaiting',
  },
  // S6 连续派发失败（等待处理——失败次数 + 错误首行 + 遗留）
  {
    expectFile: 'loop-halt.expect.md',
    record: gssRecordOf({
      id: 'loop-s6',
      loopEnd: 'halted',
      halt: {
        failures: 3,
        error:
          'ENOSPC: no space left on device\n    at spawn (node:child_process)',
      },
      rebuild: {
        lastLoopState: {
          verb: 'halt',
          scenario: 'loop/halt',
          status: 'failed',
        },
        ts: 0,
        leftoverSuspended: [`${GSS_SLUG}/3.3`, `${GSS_SLUG}/4.2`],
      },
    }),
    phase: 'awaiting',
  },
]

describe('共用渲染入口逐字正本（2.9——六个场景体与两个变体的期望在 renderLoopGuidance 下逐字成立）', () => {
  it('夹具自检：八个期望文件在场（防清单静默缩空）', () => {
    expect(GSS_GUIDANCE_FIXTURES).toHaveLength(8)
    for (const fixture of GSS_GUIDANCE_FIXTURES) {
      expect(
        readLf(join('tests', 'fixtures', 'prompts', fixture.expectFile)).length,
      ).toBeGreaterThan(0)
    }
  })

  for (const fixture of GSS_GUIDANCE_FIXTURES) {
    it(`${fixture.expectFile}：renderLoopGuidance 逐字成立`, () => {
      const text = renderLoopGuidance(
        fixture.record,
        fixture.phase,
        fixture.extras,
      )
      expect(text).toBe(
        readLf(join('tests', 'fixtures', 'prompts', fixture.expectFile)),
      )
    })
  }
})
