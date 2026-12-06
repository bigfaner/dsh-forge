// triage · 决策解析单测（split-remainder 第四态，proposal blocked-salvage-split B）：
// 有效形（title/taskDesc/note 可缺省、acceptanceCriteria 必填）+ 既有三动作不破 + 越权/字段错拒绝路径。
// 类型退役（task-loop-expert-carried-tasks Goal #3）：决策契约 type 键退役——解析面
// 忽略旧输出的 type 键（建卡不再传类型，专家键继承源任务）。
// AC 必填（task-loop-ac-required-on-create）：add-fix / split-remainder 必带非空
// acceptanceCriteria（域层谓词单源判据），不合规抛 TriageDecisionInvalidError 不落卡。
import { describe, expect, it } from 'vitest'
import {
  parseTriageDecision,
  TriageDecisionInvalidError,
  TRIAGE_ESCALATION_POINTER_MAX,
  TRIAGE_ESCALATION_SECTION_MAX,
} from '../../host/triage/decision.js'

describe('split-remainder（封闭四动作枚举的第四态）', () => {
  it('有效形：title/taskDesc/note 全参 + 必填 acceptanceCriteria（围栏 JSON）', () => {
    const decision = parseTriageDecision(
      [
        '分析过程略。',
        '```json',
        '{"action":"split-remainder","title":"Split: 剩余范围","taskDesc":"承接未完成的 C/D 项","note":"已完成 A/B，剩余 C/D","acceptanceCriteria":["C 项完成","D 项完成"]}',
        '```',
      ].join('\n'),
    )
    expect(decision).toEqual({
      action: 'split-remainder',
      title: 'Split: 剩余范围',
      taskDesc: '承接未完成的 C/D 项',
      note: '已完成 A/B，剩余 C/D',
      acceptanceCriteria: ['C 项完成', 'D 项完成'],
    })
  })

  it('有效形：仅必填 acceptanceCriteria（title/taskDesc/note 可缺省）', () => {
    expect(
      parseTriageDecision(
        '前置说明 {"action":"split-remainder","acceptanceCriteria":["AC-1"]} 后置说明',
      ),
    ).toEqual({ action: 'split-remainder', acceptanceCriteria: ['AC-1'] })
  })

  it('AC 缺席 → TriageDecisionInvalidError（建卡门——不落卡）', () => {
    expect(() =>
      parseTriageDecision('{"action":"split-remainder"}'),
    ).toThrowError(/split-remainder\.acceptanceCriteria/)
    expect(() =>
      parseTriageDecision('{"action":"split-remainder"}'),
    ).toThrowError(TriageDecisionInvalidError)
  })

  it('AC 不合规：空数组 / 空白条 / 型错均抛（域层谓词单源判据）', () => {
    expect(() =>
      parseTriageDecision(
        '{"action":"split-remainder","acceptanceCriteria":[]}',
      ),
    ).toThrowError(/缺席或为空数组/)
    expect(() =>
      parseTriageDecision(
        '{"action":"split-remainder","acceptanceCriteria":["  "]}',
      ),
    ).toThrowError(/第 1 条为空白/)
    expect(() =>
      parseTriageDecision(
        '{"action":"split-remainder","acceptanceCriteria":"AC-1"}',
      ),
    ).toThrowError(/字符串数组/)
    expect(() =>
      parseTriageDecision(
        '{"action":"split-remainder","acceptanceCriteria":["ok",42]}',
      ),
    ).toThrowError(/字符串数组/)
  })

  it('越权拒绝：title 型错抛（同 add-fix 形校验）', () => {
    expect(() =>
      parseTriageDecision('{"action":"split-remainder","title":42}'),
    ).toThrowError(/split-remainder\.title/)
    expect(() =>
      parseTriageDecision('{"action":"split-remainder","title":42}'),
    ).toThrowError(TriageDecisionInvalidError)
  })

  it('type 键退役：旧输出的 type 键被忽略不抛、不入决策', () => {
    expect(
      parseTriageDecision(
        '{"action":"split-remainder","type":"not-a-type","acceptanceCriteria":["AC-1"]}',
      ),
    ).toEqual({ action: 'split-remainder', acceptanceCriteria: ['AC-1'] })
    expect(
      parseTriageDecision(
        '{"action":"add-fix","type":"coding-fix","title":"Fix: x","acceptanceCriteria":["AC-1"]}',
      ),
    ).toEqual({
      action: 'add-fix',
      title: 'Fix: x',
      acceptanceCriteria: ['AC-1'],
    })
  })

  it('越权拒绝：note/taskDesc 型错抛', () => {
    expect(() =>
      parseTriageDecision('{"action":"split-remainder","note":true}'),
    ).toThrowError(/split-remainder\.note/)
    expect(() =>
      parseTriageDecision('{"action":"split-remainder","taskDesc":[]}'),
    ).toThrowError(/split-remainder\.taskDesc/)
  })
})

describe('既有三动作不破（escalate 改名后回归）', () => {
  it('add-fix / wait-external / escalate 解析保持原样（add-fix 随契约带必填 AC）', () => {
    expect(
      parseTriageDecision(
        '{"action":"add-fix","title":"Fix: x","acceptanceCriteria":["AC-1"]}',
      ),
    ).toEqual({
      action: 'add-fix',
      title: 'Fix: x',
      acceptanceCriteria: ['AC-1'],
    })
    expect(() =>
      parseTriageDecision('{"action":"add-fix","title":"Fix: x"}'),
    ).toThrowError(/add-fix\.acceptanceCriteria/)
    expect(
      parseTriageDecision(
        '{"action":"wait-external","externalSlug":"feature-b"}',
      ),
    ).toEqual({ action: 'wait-external', externalSlug: 'feature-b' })
    expect(parseTriageDecision('{"action":"escalate"}')).toEqual({
      action: 'escalate',
    })
  })

  it('rawSummary 回灌口径：错误原因 message 在前 + 原始输出（同 hostRejection 形——能指出缺 acceptanceCriteria）', () => {
    expect(() => {
      try {
        parseTriageDecision('{"action":"add-fix"}')
      } catch (cause) {
        const err = cause as TriageDecisionInvalidError
        expect(err.name).toBe('TriageDecisionInvalidError')
        expect(err.rawSummary).toContain('add-fix.acceptanceCriteria')
        expect(err.rawSummary).toContain('原始输出')
        expect(err.rawSummary).toContain('"action":"add-fix"')
        throw cause
      }
    }).toThrowError(TriageDecisionInvalidError)
  })

  it('枚举外动作仍拒绝（错误文案更新为四动作枚举）', () => {
    expect(() =>
      parseTriageDecision('{"action":"dispatch","slug":"x"}'),
    ).toThrowError(/add-fix\/wait-external\/escalate\/split-remainder/)
  })
})

describe('escalate 升级载荷（loop-recurrence-hardening §2.2.1——四节可选 + 限长）', () => {
  it('旧无载荷形态解析零回归：纯动作 = 无 payload 键', () => {
    expect(
      parseTriageDecision('分析略。{"action":"escalate"}'),
    ).not.toHaveProperty('payload')
  })

  it('四节全参：payload 结构化承载（三文本节 + 证据指针数组）', () => {
    const decision = parseTriageDecision(
      '{"action":"escalate","classification":"可形式化形态——状态机无不变式","disposition":"建议建模排查","delegateTarget":"具备形式化建模能力的专家","evidencePointers":["bug-a1","bug-b2"]}',
    )
    expect(decision).toEqual({
      action: 'escalate',
      payload: {
        classification: '可形式化形态——状态机无不变式',
        disposition: '建议建模排查',
        delegateTarget: '具备形式化建模能力的专家',
        evidencePointers: ['bug-a1', 'bug-b2'],
      },
    })
  })

  it('部分节缺省：payload 只携带在场节', () => {
    expect(
      parseTriageDecision(
        '{"action":"escalate","evidencePointers":["logs/x/report.md"]}',
      ),
    ).toEqual({
      action: 'escalate',
      payload: { evidencePointers: ['logs/x/report.md'] },
    })
  })

  it('文本节型错即无效（不静默转写）', () => {
    expect(() =>
      parseTriageDecision('{"action":"escalate","classification":42}'),
    ).toThrowError(/escalate\.classification/)
  })

  it('文本节超限即无效（限长约定——指针化引用不整段搬运）', () => {
    const long = 'x'.repeat(TRIAGE_ESCALATION_SECTION_MAX + 1)
    expect(() =>
      parseTriageDecision(`{"action":"escalate","disposition":"${long}"}`),
    ).toThrowError(/escalate\.disposition 超限/)
  })

  it('证据指针：非字符串数组 / 条数超限 / 单条超限均无效', () => {
    expect(() =>
      parseTriageDecision('{"action":"escalate","evidencePointers":"bug-1"}'),
    ).toThrowError(/字符串数组/)
    expect(() =>
      parseTriageDecision(
        `{"action":"escalate","evidencePointers":[${Array.from({ length: TRIAGE_ESCALATION_POINTER_MAX + 1 }, (_, i) => `"p${i}"`).join(',')}]}`,
      ),
    ).toThrowError(/超限/)
    expect(() =>
      parseTriageDecision(
        `{"action":"escalate","evidencePointers":["${'x'.repeat(TRIAGE_ESCALATION_SECTION_MAX + 1)}"]}`,
      ),
    ).toThrowError(/单条超限/)
  })

  it('ask-user 旧词退役：按越权动作拒绝（不留别名）', () => {
    expect(() => parseTriageDecision('{"action":"ask-user"}')).toThrowError(
      /越权动作.*escalate/,
    )
  })
})
