// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec-state 段渲染，spec-stage-handoff 6.1、6.2；
// prompt-consolidation sp2a：未关联/起草/待评审三形态正文正本 prompts/*.md，期望文件 fixtures/prompts/；
// sp2b：已批准/实现中/待验收三形态同上；sp2c：已完成与待验收告知同上，告知 <slug> 行由渲染函数逐行生成。
// 断言一律落在渲染函数返回值上；成文位置的基目录由注入的目录查询缝供给（undefined = 不出成文位置行）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SPEC_STATE_SECTION_NAME,
  makeSpecStageSection,
  renderSpecStageSection,
  renderStageSectionInto,
  renderSpecCollabSection,
  renderPendingAcceptanceNotice,
} from '../../host/collab/sections.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import {
  SPEC_STATES,
  type SpecStatus,
} from '../../host/domain/status-machines.js'
import type { SpecAnchorSnapshot } from '../../host/domain/specs/service.js'
import type { SpecAssembleContext } from '../../host/faces.js'
import { createExecSession, sectionTextOf } from '../support/index.js'

/** LF 归一读文件（md-inline 构建期内联同构口径），相对插件根。 */
const HERE = join(import.meta.dirname, '..', '..')
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n').trimEnd()

/** 告知正文（prompt-sections 第五节逐字）。 */
const PENDING_ACCEPTANCE_BODY =
  '请告知用户。用户明确验收通过后，对相应 spec 调 transition_spec 到 completed；退回须附理由。用户没有指令前不做任何流转；告知过而用户未回应时，不重复催促'

const INACTIVE: ForgeSpecState = { active: false, slug: null }
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null }
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: 'spec-review' }

/** 注入的 Spec 文档基目录（目录查询缝同源的绝对路径）。 */
const SPECS_DIR = 'Z:\\project\\demo\\.forge\\specs'

/** 状态段头原料夹具（挂链 Spec；独立 Spec = milestone:null）。 */
const anchorOf = (
  specStatus: SpecStatus,
  milestone: SpecAnchorSnapshot['milestone'] = {
    title: '登录改造',
    seq: 2,
    roadmapTitle: '账号体系',
  },
): SpecAnchorSnapshot => ({
  specStatus,
  milestone,
  enteredAt: '2026-11-20T09:30:00.000Z',
})

describe('renderSpecStageSection（纯渲染：生效状态 + 状态头原料 + 基目录 → 段文本）', () => {
  it('非协作态 → 空串（锚有无均空）', () => {
    expect(renderSpecStageSection(INACTIVE, anchorOf('draft'))).toBe('')
    expect(renderSpecStageSection(INACTIVE, undefined, SPECS_DIR)).toBe('')
  })

  it('无锚（起步）→ 逐字等于期望文件（fixtures/prompts/spec-state-unlinked.expect.md）', () => {
    const expected = readLf(
      'tests/fixtures/prompts/spec-state-unlinked.expect.md',
    ).replace('<Spec 文档基目录>', `${SPECS_DIR}\\`)
    expect(renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR)).toBe(
      expected,
    )
  })

  it('无锚（起步）→ 旧起步规则词汇零残留', () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR)
    for (const token of ['档位判定', '拆批', '挂链', '{{', '【Spec 阶段】']) {
      expect(text, `起步段命中「${token}」`).not.toContain(token)
    }
  })

  it('无锚（起步）→ 基目录缺席时不出成文位置行，其余行照出', () => {
    const lines = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined).split(
      '\n',
    )
    expect(lines.some((l) => l.startsWith('- 成文位置'))).toBe(false)
    expect(lines[0]).toBe(
      '【Spec 状态】当前未关联 spec。首要任务是澄清用户的真实需求。',
    )
    expect(lines.at(-1)).toBe(
      '接下来可做：就用户的想法探索与追问，直到达成共识；用户点名已有 spec 时锚定它。等待用户指示。',
    )
  })

  it('无锚（起步）→ 文件名部分的分隔符随 md 正本字面（Windows 反斜杠），目录分隔符随基目录写法', () => {
    expect(
      renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, '/repo/.forge/specs'),
    ).toContain('- 成文位置：`/repo/.forge/specs/<slug>\\spec.md`')
  })

  it('有锚 → 起步规则不注入', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('awaiting_approval'),
    )
    expect(text).not.toBe('')
    expect(text).not.toContain('当前未关联 spec')
    expect(text.split('【Spec 阶段】')).toHaveLength(1)
  })

  it('锚在 spec 表查不到 → 段只有「当前锚 <slug> 已失效」一行，不接规则与「接下来可做」', () => {
    expect(renderSpecStageSection(ACTIVE_ANCHOR, undefined, SPECS_DIR)).toBe(
      '【Spec 状态】当前锚 spec-review 已失效（spec 表中查不到）。',
    )
  })

  it('锚的 spec 状态为边表外值 → 仍出段头，阶段行原样呈现库内状态值，不接规则与「接下来可做」', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('retired' as SpecStatus),
      SPECS_DIR,
    )
    expect(text).toContain('当前阶段：retired，自 2026-11-20 17:30 起；')
    expect(text.split('\n')).toHaveLength(3)
  })

  it('draft（草稿）→ 段头后接成文规则（期望文件逐字），成文位置整条路径为真实值', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('draft'),
      SPECS_DIR,
    )
    const lines = text.split('\n')
    expect(lines.slice(0, 3)).toEqual([
      '【Spec 状态】当前锚 spec-review；',
      '属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；',
      '当前阶段：草稿（draft），自 2026-11-20 17:30 起；',
    ])
    expect(lines.slice(3)).toEqual([
      ...readLf('tests/fixtures/prompts/spec-state-draft.expect.md')
        .replace('<Spec 文档路径>', `${SPECS_DIR}\\spec-review\\spec.md`)
        .split('\n'),
      '接下来可做：继续完善文档；用户要求送审后流转到待评审；用户放弃后流转到已废弃（须附理由）。等用户下令。',
    ])
    expect(text).not.toContain('<slug>')
    expect(text).not.toContain('{{')
  })

  it('draft（草稿）→ 基目录缺席时不出成文位置行，其余照出', () => {
    const lines = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('draft'),
    ).split('\n')
    expect(lines[3]).toBe('【成文规则】缺一不成文：')
    expect(lines[4]).toBe('')
    expect(lines.some((l) => l.includes('成文位置'))).toBe(false)
  })

  it('用例图规则只在 draft 成文规则内——其它阶段与无锚起步段不出现', () => {
    expect(
      renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR),
    ).not.toContain('用例图')
    for (const stage of [
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
      'completed',
    ] as const) {
      expect(
        renderSpecStageSection(ACTIVE_ANCHOR, anchorOf(stage), SPECS_DIR),
        stage,
      ).not.toContain('用例图')
    }
  })

  it('validate_mermaid 在场（第五参 true）→ draft 用例图条目尾追加半句，其余行逐字不变', () => {
    const absent = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('draft'),
      SPECS_DIR,
    )
    const present = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('draft'),
      SPECS_DIR,
      [],
      true,
    )
    const absentLines = absent.split('\n')
    const presentLines = present.split('\n')
    expect(presentLines).toHaveLength(absentLines.length)
    const idx = presentLines.findIndex((l) => l.startsWith('- 用例图'))
    expect(idx).toBeGreaterThan(0)
    expect(presentLines[idx]).toBe(
      `${absentLines[idx]}；图写入前先过 validate_mermaid`,
    )
    for (let i = 0; i < presentLines.length; i++) {
      if (i !== idx) expect(presentLines[i], `行 ${i}`).toBe(absentLines[i])
    }
    expect(present.split('validate_mermaid')).toHaveLength(2) // 恰一次
  })

  it('validate_mermaid 缺席（缺省与显式 false）→ 半句不出现', () => {
    for (const flag of [undefined, false] as const) {
      const text = renderSpecStageSection(
        ACTIVE_ANCHOR,
        anchorOf('draft'),
        SPECS_DIR,
        [],
        flag,
      )
      expect(text).not.toContain('validate_mermaid')
      expect(text).not.toContain('图写入前先过')
    }
  })

  it('成文门槛清单只在 draft：无锚起步段不出「缺一不成文」', () => {
    expect(
      renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR),
    ).not.toContain('缺一不成文')
  })

  it('awaiting_approval → 评审规则前提含问询弹框，弹框选择等同明确指令（bug 6996ce2e）', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('awaiting_approval'),
    )
    expect(text).toContain(
      '【评审规则】用户在问询弹框或对话里要求派评审时才执行。问询弹框里的选择，等同用户在消息里的明确指令。',
    )
    expect(text).not.toContain('用户要求派专家评审时')
  })

  it('approved → 设计规则前提含问询弹框，弹框选择等同明确指令（bug 6996ce2e）', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('approved'))
    expect(text).toContain(
      '- 用户在问询弹框或对话里要求做设计时才执行。问询弹框里的选择，等同用户在消息里的明确指令。做设计走 to-design 技能，范围按 spec 内容与档位确定，细节向用户追问',
    )
  })

  it('awaiting_approval → 段头后接评审规则（期望文件逐字）', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('awaiting_approval'),
    )
    const lines = text.split('\n')
    expect(lines.slice(0, 3)).toEqual([
      '【Spec 状态】当前锚 spec-review；',
      '属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；',
      '当前阶段：待评审（awaiting_approval），自 2026-11-20 17:30 起；',
    ])
    expect(lines.slice(3)).toEqual([
      ...readLf(
        'tests/fixtures/prompts/spec-state-awaiting-approval.expect.md',
      ).split('\n'),
      '接下来可做：用户审阅后批准，或显式指令驳回（驳回须附理由）；用户放弃后流转到已废弃（须附理由）；需要时派专家评审，评审发现问题经 update_spec、replace_spec_goals 原地修订后重新派评审（重新派 spec-reviewer 调 review_goal，复核行只追加、读最新文档，不经状态流转）。等用户下令。',
    ])
  })

  it('approved → 设计与拆解规则（期望文件逐字），设计产物路径为 design 子目录绝对路径（prompt-sections 6.4）', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('approved'),
      SPECS_DIR,
    )
    const lines = text.split('\n')
    expect(lines.slice(0, 3)).toEqual([
      '【Spec 状态】当前锚 spec-review；',
      '属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；',
      '当前阶段：已批准（approved），自 2026-11-20 17:30 起；',
    ])
    expect(lines.slice(3)).toEqual([
      ...readLf('tests/fixtures/prompts/spec-state-approved.expect.md')
        .replace('<设计目录>', `${SPECS_DIR}\\spec-review\\design\\`)
        .split('\n'),
      '接下来可做：做设计；首次派发；用户放弃后流转到已废弃（须附理由）；拆解后由用户指示是否执行；首次派发时转入实现中。等用户下令。',
    ])
    expect(text).not.toContain('<设计目录>')
  })

  it('approved → 设计产物按档位：ui 出 ui-usage.md，public-api 出 api-usage.md，其余档位无附加产物', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('approved'),
      SPECS_DIR,
    )
    expect(text).toContain(
      '设计产物按档位：ui 档位出 design/ui-usage.md，public-api 档位出 design/api-usage.md，其余档位无附加产物',
    )
    expect(text).not.toContain('，api 档位出')
  })

  it('approved → 基目录缺席时不出设计产物落点行，不退回相对路径', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('approved'))
    expect(text).not.toContain('设计产物放')
    expect(text).not.toContain('<')
    expect(text).toContain('设计产物按档位：ui 档位出 design/ui-usage.md')
    expect(text).toContain('- 设计收尾按档位逐项核对产物，缺项不算完成')
    expect(text).toContain('- 拆解任务用 to-tasks 技能')
  })

  it('in_progress → 规则只指向任务循环，不含任务循环规则（prompt-sections 6.5）', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('in_progress'))
    expect(text.split('\n').slice(3)).toEqual([
      ...readLf(
        'tests/fixtures/prompts/spec-state-in-progress.expect.md',
      ).split('\n'),
      '接下来可做：继续、暂停或停止任务循环；全部 Goal 完成后进入待验收；用户放弃后流转到已废弃（须附理由）。等用户下令。',
    ])
  })

  it('awaiting_acceptance → 验收规则（期望文件逐字，prompt-sections 6.6）', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('awaiting_acceptance'),
    )
    expect(text.split('\n').slice(3)).toEqual([
      ...readLf(
        'tests/fixtures/prompts/spec-state-awaiting-acceptance.expect.md',
      ).split('\n'),
      '接下来可做：用户验收通过或退回（退回须附理由）；用户放弃后流转到已废弃（须附理由）。等用户下令。',
    ])
  })

  it('completed → 冻结规则（期望文件逐字），无出边即无后续动作（prompt-sections 6.7）', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('completed'))
    expect(text.split('\n').slice(3)).toEqual([
      ...readLf('tests/fixtures/prompts/spec-state-completed.expect.md').split(
        '\n',
      ),
      '接下来可做：无后续动作。等用户下令。',
    ])
  })

  it('discarded（已废弃）→ 段头标明已废弃，正文只有只读留档一行 + 恢复事项，无任何阶段规则', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('discarded'))
    const lines = text.split('\n')
    expect(lines.slice(0, 3)).toEqual([
      '【Spec 状态】当前锚 spec-review；',
      '属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；',
      '当前阶段：已废弃（discarded），自 2026-11-20 17:30 起；',
    ])
    expect(lines.slice(3)).toEqual([
      '【只读留档】本 spec 已废弃、停止推进：不推进 Goal、不派任务、不改文档；想恢复时由用户在 GUI 流转回草稿（须附理由）。',
      '接下来可做：用户要求恢复后流转回草稿（须附理由）。等用户下令。',
    ])
    for (const token of ['成文位置', '用例图', '评审规则', '验收规则', '<']) {
      expect(text, `已废弃段命中「${token}」`).not.toContain(token)
    }
  })
})

describe('「接下来可做」由状态机边表推出（spec-stage-handoff 13）', () => {
  /** 无锚 + 五个 spec 状态。 */
  const stages: ReadonlyArray<
    readonly [ForgeSpecState, SpecAnchorSnapshot | undefined, string]
  > = [
    [ACTIVE_NO_ANCHOR, undefined, '无锚'],
    [ACTIVE_ANCHOR, anchorOf('draft'), 'draft'],
    [ACTIVE_ANCHOR, anchorOf('awaiting_approval'), 'awaiting_approval'],
    [ACTIVE_ANCHOR, anchorOf('approved'), 'approved'],
    [ACTIVE_ANCHOR, anchorOf('in_progress'), 'in_progress'],
    [ACTIVE_ANCHOR, anchorOf('awaiting_acceptance'), 'awaiting_acceptance'],
    [ACTIVE_ANCHOR, anchorOf('completed'), 'completed'],
    [ACTIVE_ANCHOR, anchorOf('discarded'), 'discarded'],
  ]
  const lastLineOf = (
    state: ForgeSpecState,
    anchor: SpecAnchorSnapshot | undefined,
  ): string => {
    const lines = renderSpecStageSection(state, anchor, SPECS_DIR).split('\n')
    return lines[lines.length - 1]!
  }

  it('七阶段均以「接下来可做：…」收尾，且全段恰有一处（无锚 = 等待用户指示，锚定态 = 等用户下令）', () => {
    for (const [state, anchor, label] of stages) {
      const text = renderSpecStageSection(state, anchor, SPECS_DIR)
      const tailRegex =
        label === '无锚'
          ? /^接下来可做：.+。等待用户指示。$/
          : /^接下来可做：.+。等用户下令。$/
      expect(text.split('接下来可做：'), label).toHaveLength(2)
      expect(lastLineOf(state, anchor), label).toMatch(tailRegex)
    }
  })

  it('每条出边在「接下来可做」中都有对应事项（边表 = 唯一真源）', () => {
    /** 出边 → 该边事项中的标志性短语（同一用户决定覆盖的两条边共用短语）。 */
    const markerOfEdge: Record<string, string> = {
      'draft>awaiting_approval': '送审后流转到待评审',
      'awaiting_approval>approved': '用户审阅后批准',
      'awaiting_approval>draft': '显式指令驳回',
      'approved>in_progress': '首次派发',
      'in_progress>awaiting_acceptance': '进入待验收',
      'awaiting_acceptance>completed': '用户验收通过',
      'awaiting_acceptance>in_progress': '退回须附理由',
      'draft>discarded': '放弃后流转到已废弃',
      'awaiting_approval>discarded': '放弃后流转到已废弃',
      'approved>discarded': '放弃后流转到已废弃',
      'in_progress>discarded': '放弃后流转到已废弃',
      'awaiting_acceptance>discarded': '放弃后流转到已废弃',
      'discarded>draft': '恢复后流转回草稿',
    }
    const edges = Object.keys(SPEC_STATES.states).flatMap((from) =>
      SPEC_STATES.states[from as SpecStatus].targets.map(
        (to) => `${from}>${to}` as const,
      ),
    )
    expect(Object.keys(markerOfEdge).sort()).toEqual([...edges].sort())
    for (const edge of edges) {
      const [from, to] = edge.split('>')
      const line = lastLineOf(ACTIVE_ANCHOR, anchorOf(from as SpecStatus))
      expect(line, `${edge} 的事项`).toContain(markerOfEdge[`${from}>${to}`]!)
    }
  })

  it('无出边的 completed：无后续动作', () => {
    expect(lastLineOf(ACTIVE_ANCHOR, anchorOf('completed'))).toBe(
      '接下来可做：无后续动作。等用户下令。',
    )
  })
})

describe('状态段不描述程序自动行为（spec-stage-handoff 13）', () => {
  const banned = ['自动开工', '自动复核', '自动转入', '自动派发'] as const

  it('七阶段状态段均不含「自动开工/复核/转入/派发」', () => {
    const anchored: readonly SpecStatus[] = [
      'draft',
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
      'completed',
      'discarded',
    ]
    const texts = [
      renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR),
      ...anchored.map((status) =>
        renderSpecStageSection(ACTIVE_ANCHOR, anchorOf(status), SPECS_DIR),
      ),
    ]
    for (const text of texts) {
      for (const token of banned) {
        expect(text, `状态段命中「${token}」`).not.toContain(token)
      }
    }
  })

  it('in_progress 段含 forge:task-loop 段指向，不含 run_dag_tasks / review_goal', () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('in_progress'))
    expect(text).toContain('forge:task-loop 段')
    expect(text).not.toContain('run_dag_tasks')
    expect(text).not.toContain('review_goal')
  })

  it('approved 段写明是否执行任务由用户明确指示', () => {
    expect(
      renderSpecStageSection(ACTIVE_ANCHOR, anchorOf('approved')),
    ).toContain('是否执行任务由用户明确指示')
  })

  it('awaiting_approval 段：评审规则前提为弹框或消息中要求；不按 next.review 指令执行', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('awaiting_approval'),
    )
    expect(text).toContain('用户在问询弹框或对话里要求派评审时才执行')
    for (const token of [
      'next.review',
      'next.design',
      'transition_spec',
      'dispatch',
      '【Spec 阶段】',
    ]) {
      expect(text, `待评审段命中「${token}」`).not.toContain(token)
    }
  })
})

describe('forge:spec-state 段的绝对路径与占位纪律（spec-stage-handoff 15）', () => {
  it('有锚 draft：成文位置为绝对路径，输出不含「<」「{{」与相对根记法「.forge/」', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      anchorOf('draft'),
      SPECS_DIR,
    )
    expect(text).toContain(`- 成文位置：${SPECS_DIR}\\spec-review\\spec.md`)
    expect(text).not.toContain('<')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('.forge/')
  })

  it('无锚起步：唯一占位为成文位置的 <slug>，其余输出不含「<」', () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR)
    expect(text.split('<slug>')).toHaveLength(2)
    expect(text.replace('<slug>', '')).not.toContain('<')
    expect(text).not.toContain('{{')
  })

  it('标题、序号、时间取状态头原料（spec 库与台账）的真实值', () => {
    const text = renderSpecStageSection(
      ACTIVE_ANCHOR,
      {
        specStatus: 'draft',
        milestone: { title: '导出改造', seq: 7, roadmapTitle: '运营后台' },
        enteredAt: '2026-12-01T02:20:00.000Z',
      },
      SPECS_DIR,
    )
    expect(text).toContain(
      '属于 roadmap「运营后台」的 milestone「导出改造」（序号 7）；',
    )
    expect(text).toContain('自 2026-12-01 10:20 起')
  })
})

describe('renderStageSectionInto（waterfall 重渲染——按已 await 的目录事实改写已组装段）', () => {
  const depsOf = (
    logged: ForgeSpecState,
  ): Parameters<typeof makeSpecStageSection>[0] => ({
    pending: new PendingSpecIntents(),
    stateOf: () => logged,
    querySpec: () => undefined,
    queryAnchor: () => anchorOf('draft'),
  })
  const context = {
    agent: {
      id: 's1',
      session: createExecSession('spec-sections-stage', {
        cwd: 'Z:\\project\\demo',
      }),
    },
  }

  it('目录查询两次返回不同基目录：两次渲染各含对应值（现查不缓存）', () => {
    const deps = depsOf(ACTIVE_NO_ANCHOR)
    for (const specsDir of ['Z:\\a\\.forge\\specs', 'Z:\\b\\.forge\\specs']) {
      const assembly = {
        sections: [
          {
            name: SPEC_STATE_SECTION_NAME,
            text: sectionTextOf(makeSpecStageSection(deps), context),
          },
        ],
      }
      renderStageSectionInto(assembly, deps, context, specsDir)
      expect(assembly.sections[0]!.text).toContain(
        `- 成文位置：\`${specsDir}\\<slug>\\spec.md\``,
      )
      expect(assembly.sections[0]!.text).not.toContain('{{')
    }
  })

  it('段缺席或为空串（子会话装配过滤）→ 原样不改写', () => {
    const deps = depsOf(ACTIVE_ANCHOR)
    const missing = { sections: [{ name: 'other', text: 'keep' }] }
    renderStageSectionInto(missing, deps, context, SPECS_DIR)
    expect(missing.sections[0]!.text).toBe('keep')
    const empty = { sections: [{ name: SPEC_STATE_SECTION_NAME, text: '' }] }
    renderStageSectionInto(empty, deps, context, SPECS_DIR)
    expect(empty.sections[0]!.text).toBe('')
  })

  it('mermaidToolPresent 缝：求值期现查零缓存——在场 → 缺席 → 在场沿翻转即读当前值；缝抛 = 按缺席', () => {
    let present = true
    let shouldThrow = false
    const deps = {
      ...depsOf(ACTIVE_ANCHOR),
      mermaidToolPresent: () => {
        if (shouldThrow) throw new Error('seam gone')
        return present
      },
    }
    const draftLineOf = (): string => {
      const assembly = {
        sections: [
          {
            name: SPEC_STATE_SECTION_NAME,
            text: sectionTextOf(makeSpecStageSection(deps), context),
          },
        ],
      }
      renderStageSectionInto(assembly, deps, context, SPECS_DIR)
      const materialized = assembly.sections[0]?.text
      if (typeof materialized !== 'string')
        throw new Error('stage section text not materialized')
      return materialized.split('\n').find((l) =>
        l.startsWith('- 用例图'),
      )!
    }
    expect(draftLineOf().endsWith('；图写入前先过 validate_mermaid')).toBe(true)
    present = false
    expect(draftLineOf().endsWith('；图写入前先过 validate_mermaid')).toBe(
      false,
    )
    present = true
    expect(draftLineOf().endsWith('；图写入前先过 validate_mermaid')).toBe(true)
    shouldThrow = true
    expect(draftLineOf().endsWith('；图写入前先过 validate_mermaid')).toBe(
      false,
    )
  })
})

describe('makeSpecStageSection（text(context) 求值体——经 effectiveState 叠加读）', () => {
  const fakeSpecTable = (slug: string): SpecStatus | undefined =>
    slug === 'spec-review' ? 'draft' : undefined
  /** 状态段头替身：spec-review 可查到（draft）；其余查不到（锚失效）。 */
  const fakeAnchorTable = (slug: string): SpecAnchorSnapshot | undefined =>
    slug === 'spec-review' ? anchorOf('draft') : undefined

  function buildSection(overrides?: {
    logged?: ForgeSpecState
    pending?: ForgeSpecState
    /** 目录查询缝替身；缺省 = 不注入（成文位置行缺席）。 */
    specsDirOf?: (cwd: string | undefined) => string | undefined
  }) {
    const pending = new PendingSpecIntents()
    const session = createExecSession('spec-sections-stage-build', {
      cwd: 'Z:\\project\\demo',
    })
    if (overrides?.pending !== undefined)
      pending.set(session, overrides.pending)
    const queried: Array<[string, string | undefined]> = []
    const section = makeSpecStageSection({
      pending,
      stateOf: () => overrides?.logged ?? INACTIVE,
      querySpec: fakeSpecTable,
      queryAnchor: (slug, cwd) => {
        queried.push([slug, cwd])
        return fakeAnchorTable(slug)
      },
      specsDirOf: overrides?.specsDirOf,
    })
    const text = sectionTextOf(section, { agent: { id: 's1', session } })
    return { text, section, queried }
  }

  it('段名 = forge:spec-state（旧名 forge:spec-stage 不再注册），text 为函数形态', () => {
    const { section } = buildSection()
    expect(section.name).toBe('forge:spec-state')
    expect(section.name).toBe(SPEC_STATE_SECTION_NAME)
    expect(typeof section.text).toBe('function')
  })

  it('非协作态 → 空串', () => {
    expect(buildSection({ logged: INACTIVE }).text).toBe('')
  })

  it('无锚协作态 → 注入起步状态段且不查 spec 表；基目录缺席则无成文位置行', () => {
    const { text, queried } = buildSection({ logged: ACTIVE_NO_ANCHOR })
    expect(text).toContain('当前未关联 spec')
    expect(text).toContain('首要任务是澄清用户的真实需求')
    expect(text).not.toContain('成文位置')
    expect(queried).toEqual([])
  })

  it('无锚协作态 → 基目录经目录查询缝按会话 cwd 现查，成文位置写 <slug> 字面', () => {
    const seen: Array<string | undefined> = []
    const { text } = buildSection({
      logged: ACTIVE_NO_ANCHOR,
      specsDirOf: (cwd) => {
        seen.push(cwd)
        return SPECS_DIR
      },
    })
    expect(seen).toEqual(['Z:\\project\\demo'])
    expect(text).toContain(`- 成文位置：\`${SPECS_DIR}\\<slug>\\spec.md\``)
  })

  it('有锚协作态 → 段头先出（首行为当前锚 slug），每步经 queryAnchor 现查并透传会话 cwd', () => {
    const queried: Array<[string, string | undefined]> = []
    const section = makeSpecStageSection({
      pending: new PendingSpecIntents(),
      stateOf: () => ACTIVE_ANCHOR,
      querySpec: fakeSpecTable,
      queryAnchor: (slug, cwd) => {
        queried.push([slug, cwd])
        return fakeAnchorTable(slug)
      },
    })
    const session = createExecSession('spec-sections-stage-anchor', {
      cwd: 'Z:\\project\\demo',
    })
    const [head] = sectionTextOf(section, { agent: { id: 's1', session } }).split('\n')
    expect(head).toBe('【Spec 状态】当前锚 spec-review；')
    expect(queried).toEqual([['spec-review', 'Z:\\project\\demo']])
  })

  it('有锚草稿协作态 → 成文位置整条路径为真实值', () => {
    const { text } = buildSection({
      logged: ACTIVE_ANCHOR,
      specsDirOf: () => SPECS_DIR,
    })
    expect(text).toContain(`- 成文位置：${SPECS_DIR}\\spec-review\\spec.md`)
    expect(text).not.toContain('<slug>')
  })

  it('有锚但查不到 → 求值体只出「已失效」一行', () => {
    const { text, queried } = buildSection({
      logged: { active: true, slug: 'gone' },
    })
    expect(text).toBe('【Spec 状态】当前锚 gone 已失效（spec 表中查不到）。')
    expect(queried).toEqual([['gone', 'Z:\\project\\demo']])
  })

  it('挂起中的退出使段即刻为空（日志仍无锚协作也空）', () => {
    expect(
      buildSection({ logged: ACTIVE_NO_ANCHOR, pending: INACTIVE }).text,
    ).toBe('')
  })

  it('挂起中的无锚进入使段即刻为起步状态段（日志仍非协作）', () => {
    expect(
      buildSection({ logged: INACTIVE, pending: ACTIVE_NO_ANCHOR }).text,
    ).toContain('当前未关联 spec')
  })
})

// ─────────────────────────── 待验收告知（spec-stage-handoff prompt-sections 第五节） ───────────────────────────

describe('renderPendingAcceptanceNotice（纯渲染：待验收 slug 清单 → 告知文本）', () => {
  it('清单为空 → 空串', () => {
    expect(renderPendingAcceptanceNotice([])).toBe('')
  })

  it('单 slug → 逐字等于期望文件（fixtures/prompts/spec-state-pending-notice.expect.md 换 slug）', () => {
    expect(renderPendingAcceptanceNotice(['user-auth-refactor'])).toBe(
      readLf('tests/fixtures/prompts/spec-state-pending-notice.expect.md')
        .replace('1. alpha', '1. user-auth-refactor')
        .replace('\n2. order-export', ''),
    )
  })

  it('清单未按序传入 → 渲染函数按 slug 升序输出（sp2c）', () => {
    const lines = renderPendingAcceptanceNotice([
      'order-export',
      'alpha',
    ]).split('\n')
    expect(lines.slice(1, 3)).toEqual(['1. alpha', '2. order-export'])
  })

  it('清单逐行列出、序号从 1 连续、行尾无句号、无尖括号占位', () => {
    const lines = renderPendingAcceptanceNotice(['alpha', 'beta']).split('\n')
    expect(lines.slice(1, 3)).toEqual(['1. alpha', '2. beta'])
    expect(lines[3]).toBe('')
    expect(lines.at(-1)).not.toMatch(/[a-z]\.$/)
    expect(renderPendingAcceptanceNotice(['alpha', 'beta'])).not.toContain('<')
  })
})

describe('待验收告知与状态段的组合（四象限：激活/未激活 × 有/无待验收）', () => {
  const WITH_NOTICE = ['user-auth-refactor']
  /** 去掉告知块与其后换行后的余文。 */
  const afterNotice = (text: string): string => {
    const noticeWithBreak = `${renderPendingAcceptanceNotice(WITH_NOTICE)}\n`
    expect(text.startsWith(noticeWithBreak)).toBe(true)
    return text.slice(noticeWithBreak.length)
  }

  const QUADRANTS: ReadonlyArray<
    readonly [ForgeSpecState, readonly string[], string]
  > = [
    [{ active: true, slug: 'order-export' }, WITH_NOTICE, '激活 × 有待验收'],
    [INACTIVE, WITH_NOTICE, '未激活 × 有待验收'],
    [{ active: true, slug: 'order-export' }, [], '激活 × 无待验收'],
    [INACTIVE, [], '未激活 × 无待验收'],
  ]

  it('表驱动：有待验收 → 含告知；无待验收 → 不含告知', () => {
    for (const [state, slugs, label] of QUADRANTS) {
      const text = renderSpecStageSection(
        state,
        anchorOf('draft'),
        SPECS_DIR,
        slugs,
      )
      expect(text.includes('【Spec 待验收】'), label).toBe(slugs.length > 0)
    }
  })

  it('未激活 × 有待验收：状态段只有告知；协作总纲段为空', () => {
    const notice = renderPendingAcceptanceNotice(WITH_NOTICE)
    expect(
      renderSpecStageSection(INACTIVE, undefined, SPECS_DIR, WITH_NOTICE),
    ).toBe(notice)
    expect(renderSpecCollabSection(INACTIVE)).toBe('')
  })

  it('未激活 × 无待验收：两段均为空串', () => {
    expect(renderSpecStageSection(INACTIVE, undefined, SPECS_DIR)).toBe('')
    expect(renderSpecCollabSection(INACTIVE)).toBe('')
  })

  it('激活 × 有待验收：告知在前，其后逐字等于不含告知的状态段（告知排在阶段规则之前）', () => {
    const state: ForgeSpecState = { active: true, slug: 'order-export' }
    const stage = renderSpecStageSection(
      state,
      anchorOf('awaiting_acceptance'),
      SPECS_DIR,
      [],
    )
    const text = renderSpecStageSection(
      state,
      anchorOf('awaiting_acceptance'),
      SPECS_DIR,
      WITH_NOTICE,
    )
    expect(text).toBe(`${renderPendingAcceptanceNotice(WITH_NOTICE)}\n${stage}`)
    expect(text.indexOf('【Spec 待验收】')).toBeLessThan(
      text.indexOf('【验收规则】'),
    )
    // 无锚起步与锚失效两种形态同样前置
    for (const [anchor, specsDir] of [
      [undefined, SPECS_DIR],
      [undefined, undefined],
    ] as const) {
      expect(
        afterNotice(
          renderSpecStageSection(
            ACTIVE_NO_ANCHOR,
            anchor,
            specsDir,
            WITH_NOTICE,
          ),
        ),
      ).toBe(renderSpecStageSection(ACTIVE_NO_ANCHOR, anchor, specsDir))
    }
  })

  it('激活 × 无待验收：状态段逐字等于不传清单的形态（默认参数不改变既有输出）', () => {
    const state: ForgeSpecState = { active: true, slug: 'order-export' }
    expect(
      renderSpecStageSection(state, anchorOf('draft'), SPECS_DIR, []),
    ).toBe(renderSpecStageSection(state, anchorOf('draft'), SPECS_DIR))
  })
})

describe('makeSpecStageSection 求值体：交接标记现查 spec 表决定告知', () => {
  const session = createExecSession('spec-sections-stage-handoff', {
    cwd: 'Z:\\project\\demo',
  })
  const context: SpecAssembleContext = { agent: { id: 's1', session } }
  /** spec 表替身：order-export 待验收、alpha 待验收、spec-review 草稿、gone 查不到。 */
  const specTable: Record<string, SpecStatus> = {
    'order-export': 'awaiting_acceptance',
    alpha: 'awaiting_acceptance',
    'spec-review': 'draft',
  }

  function stageText(
    logged: ForgeSpecState,
    ctx: SpecAssembleContext = context,
  ): string {
    const section = makeSpecStageSection({
      pending: new PendingSpecIntents(),
      stateOf: () => logged,
      querySpec: (slug) => specTable[slug],
      queryAnchor: () => anchorOf('draft'),
    })
    return sectionTextOf(section, ctx)
  }

  it('标记中有待验收的 → 注入告知，只列待验收的、按 slug 升序（标记序 alpha 在后也升序）', () => {
    const lines = stageText({
      active: true,
      slug: 'spec-review',
      handoffs: ['order-export', 'gone', 'alpha', 'spec-review'],
    }).split('\n')
    expect(lines.slice(0, 5)).toEqual([
      '【Spec 待验收】本会话处理过的 spec 中，以下已实现完成，等待用户验收：',
      '1. alpha',
      '2. order-export',
      '',
      PENDING_ACCEPTANCE_BODY,
    ])
  })

  it('未激活但标记中有待验收的 → 状态段只有告知', () => {
    expect(
      stageText({
        active: false,
        slug: 'order-export',
        handoffs: ['order-export'],
      }),
    ).toBe(renderPendingAcceptanceNotice(['order-export']))
  })

  it('标记里的 spec 都不是待验收（草稿/查不到）→ 不注入告知', () => {
    expect(
      stageText({
        active: true,
        slug: 'spec-review',
        handoffs: ['spec-review', 'gone'],
      }),
    ).not.toContain('【Spec 待验收】')
    expect(stageText(INACTIVE)).not.toContain('【Spec 待验收】')
  })

  it('交接标记取日志折叠态：挂起意图不携带标记，挂起中的退出不丢告知', () => {
    const pending = new PendingSpecIntents()
    pending.set(session, INACTIVE)
    const section = makeSpecStageSection({
      pending,
      stateOf: () => ({
        active: true,
        slug: 'spec-review',
        handoffs: ['order-export'],
      }),
      querySpec: (slug) => specTable[slug],
      queryAnchor: () => anchorOf('draft'),
    })
    expect(sectionTextOf(section, context)).toBe(
      renderPendingAcceptanceNotice(['order-export']),
    )
  })

  it('每步现查：spec 表流转到 completed 后下一步不再告知', () => {
    const logged: ForgeSpecState = {
      active: false,
      slug: 'order-export',
      handoffs: ['order-export'],
    }
    specTable['order-export'] = 'awaiting_acceptance'
    expect(stageText(logged)).toContain('【Spec 待验收】')
    specTable['order-export'] = 'completed'
    expect(stageText(logged)).toBe('')
  })

  it('子会话装配：有待验收也恒为空串；waterfall 重渲染不恢复', () => {
    const sub: SpecAssembleContext = {
      agent: {
        id: 'child-s',
        session: createExecSession('spec-sections-stage-sub', {
          origin: 'subagent',
        }),
      },
    }
    expect(
      stageText(
        { active: false, slug: 'order-export', handoffs: ['order-export'] },
        sub,
      ),
    ).toBe('')
    const deps = {
      pending: new PendingSpecIntents(),
      stateOf: () => ({
        active: true,
        slug: 'order-export',
        handoffs: ['order-export'] as const,
      }),
      querySpec: (slug: string) => specTable[slug],
      queryAnchor: () => anchorOf('awaiting_acceptance'),
    }
    const assembly = {
      sections: [
        {
          name: SPEC_STATE_SECTION_NAME,
          text: sectionTextOf(makeSpecStageSection(deps), sub),
        },
      ],
    }
    renderStageSectionInto(assembly, deps, sub, SPECS_DIR)
    expect(assembly.sections[0]!.text).toBe('')
  })
})

describe('forge:spec 段不再含「事实自己查，决策才问人」规则（prompt-consolidation：已抽到 forge:tenets）', () => {
  it('该规则条目已退役', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    expect(text).not.toContain('事实自己查')
    expect(text).not.toContain('决策才问人')
  })
})

// ─────────────────────────── 三形态 md 正本与期望文件（prompt-consolidation sp2a） ───────────────────────────

describe('sp2a 三形态：prompts md 正本与期望文件同文（构建期内联产物 === md）', () => {
  /** 三形态：md 文件 ↔ 期望文件同文（占位符原样保留，渲染期替换）。 */
  const FORMS: ReadonlyArray<readonly [string, string]> = [
    ['spec-state-unlinked', '未关联'],
    ['spec-state-draft', '起草'],
    ['spec-state-awaiting-approval', '待评审'],
  ]

  for (const [name, label] of FORMS) {
    it(`${label}（${name}）`, async () => {
      const md = readLf(`prompts/${name}.md`)
      expect(md).toBe(readLf(`tests/fixtures/prompts/${name}.expect.md`))
      const {
        SPEC_STATE_UNLINKED_MD,
        SPEC_STATE_DRAFT_MD,
        SPEC_STATE_AWAITING_APPROVAL_MD,
      } = await import('../../host/prompt/prompts.js')
      const constantOf: Record<string, string> = {
        'spec-state-unlinked': SPEC_STATE_UNLINKED_MD,
        'spec-state-draft': SPEC_STATE_DRAFT_MD,
        'spec-state-awaiting-approval': SPEC_STATE_AWAITING_APPROVAL_MD,
      }
      expect(constantOf[name]!.trim()).toBe(md)
    })
  }
})

// ─────────────────────────── sp2b 三形态 md 正本与期望文件（prompt-consolidation sp2b） ───────────────────────────

describe('sp2b 三形态：prompts md 正本与期望文件同文（构建期内联产物 === md）', () => {
  /** 三形态：md 文件 ↔ 期望文件同文（占位符原样保留，渲染期替换）。 */
  const FORMS: ReadonlyArray<readonly [string, string]> = [
    ['spec-state-approved', '已批准'],
    ['spec-state-in-progress', '实现中'],
    ['spec-state-awaiting-acceptance', '待验收'],
  ]

  for (const [name, label] of FORMS) {
    it(`${label}（${name}）`, async () => {
      const md = readLf(`prompts/${name}.md`)
      expect(md).toBe(readLf(`tests/fixtures/prompts/${name}.expect.md`))
      const {
        SPEC_STATE_APPROVED_MD,
        SPEC_STATE_IN_PROGRESS_MD,
        SPEC_STATE_AWAITING_ACCEPTANCE_MD,
      } = await import('../../host/prompt/prompts.js')
      const constantOf: Record<string, string> = {
        'spec-state-approved': SPEC_STATE_APPROVED_MD,
        'spec-state-in-progress': SPEC_STATE_IN_PROGRESS_MD,
        'spec-state-awaiting-acceptance': SPEC_STATE_AWAITING_ACCEPTANCE_MD,
      }
      expect(constantOf[name]!.trim()).toBe(md)
    })
  }
})

// ─────────────────────────── sp2c：已完成 + 待验收告知 md 正本与期望文件 ───────────────────────────

describe('sp2c 两形态：prompts md 正本与期望文件同文（构建期内联产物 === md）', () => {
  it('已完成（spec-state-completed）', async () => {
    const md = readLf('prompts/spec-state-completed.md')
    expect(md).toBe(
      readLf('tests/fixtures/prompts/spec-state-completed.expect.md'),
    )
    const { SPEC_STATE_COMPLETED_MD } = await import(
      '../../host/prompt/prompts.js'
    )
    expect(SPEC_STATE_COMPLETED_MD.trim()).toBe(md)
  })

  it('待验收告知（spec-state-pending-notice）', async () => {
    const md = readLf('prompts/spec-state-pending-notice.md')
    const { SPEC_STATE_PENDING_NOTICE_MD } = await import(
      '../../host/prompt/prompts.js'
    )
    expect(SPEC_STATE_PENDING_NOTICE_MD.trim()).toBe(md)
    // 渲染结果逐字等于期望文件：<slug> 行由渲染函数逐行生成，清单按 slug 升序
    expect(renderPendingAcceptanceNotice(['order-export', 'alpha'])).toBe(
      readLf('tests/fixtures/prompts/spec-state-pending-notice.expect.md'),
    )
  })

  it('已废弃（spec-state-discarded）', async () => {
    const md = readLf('prompts/spec-state-discarded.md')
    expect(md).toBe(
      readLf('tests/fixtures/prompts/spec-state-discarded.expect.md'),
    )
    const { SPEC_STATE_DISCARDED_MD } = await import(
      '../../host/prompt/prompts.js'
    )
    expect(SPEC_STATE_DISCARDED_MD.trim()).toBe(md)
  })
})
