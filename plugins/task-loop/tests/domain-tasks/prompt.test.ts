// dispatchPrompt 合成（新简报形态）测试（plugin-task-loop——code-design §简报形态
// 渲染确定性约束：行序固定/字母序/省行规则/digest 幂等）。
import { describe, expect, it } from 'vitest'
import {
  composeDispatchPrompt,
  renderTestBaseline,
  RESUME_SECTION,
  RESUME_STALE_SECTION,
} from '../../host/domain/tasks/prompt/compose.js'
import {
  composePersona,
  assertNoBareInterpolation,
  PERSONA_CORE_SECTION,
  ANTI_CHURN_ANCHORS,
  type PersonaComplexity,
} from '../../host/domain/tasks/prompt/persona.js'
import { dispatchDigest } from '../../host/domain/tasks/prompt/digest.js'

const base = {
  slug: 'plugin-task-loop',
  localId: '2.1',
  title: '实现连接工厂',
  brief: '按固定三参数完成设置。',
  taskType: 'coding-feature' as const,
}

describe('元数据表格（行序固定 + 缺省行省）', () => {
  it('行序 TASK_ID → FLAGS → BLOCKERS → CONTEXT → E2E_BASELINE_RED → TEST_BASELINE', () => {
    const doc = composeDispatchPrompt({
      ...base,
      priority: 'P1',
      context: { SKIP_EVAL_GATE: '1' },
      e2eBaselineRedCases: ['b.spec', 'a.spec'],
      testBaseline: {
        present: true,
        path: 'Z:\\base.md',
        recordedAt: '2026-01-01',
      },
      sourceTask: { slug: 'plugin-task-loop', localId: '1.4' },
    })
    const keys = doc
      .split('\n')
      .filter((l) => l.startsWith('| '))
      .map((l) => {
        const key = l.split('|').at(1)
        if (key === undefined) throw new Error(`expected table row: ${l}`)
        return key.trim()
      })
    expect(keys).toEqual([
      '键',
      'TASK_ID',
      'FLAGS',
      'CONTEXT',
      'E2E_BASELINE_RED',
      'TEST_BASELINE',
    ])
    expect(doc).toContain('| FLAGS | P1, fix-of plugin-task-loop/1.4 |')
    expect(doc).toContain('| CONTEXT | SKIP_EVAL_GATE=1 |')
    expect(doc).not.toContain('| COVERAGE') // 覆盖率阈值退役（v2 三列删除）
    expect(doc).not.toContain('breaking') // 破坏性标记退役
    expect(doc).toContain('a.spec; b.spec') // 红灯清单字母序
  })

  it('CONTEXT 键字母序；缺省行省（无 FLAGS/BLOCKERS/CONTEXT 行）', () => {
    const doc = composeDispatchPrompt({ ...base, context: { B: '2', A: '1' } })
    expect(doc).toContain('| CONTEXT | A=1; B=2 |')
    expect(doc).not.toContain('| FLAGS')
    expect(doc).not.toContain('| BLOCKERS')
    expect(doc).not.toContain('SOURCE:')
    expect(doc).not.toContain('PHASE_SUMMARY:')
  })

  it('BLOCKERS 行 = 前置自然键 + 当前状态（字母序）', () => {
    const doc = composeDispatchPrompt({
      ...base,
      blockers: [
        { slug: 's', localId: '2.1', taskStatus: 'blocked' as const },
        { slug: 's', localId: '1.gate', taskStatus: 'blocked' as const },
      ],
    })
    expect(doc).toContain('| BLOCKERS | 1.gate blocked; 2.1 blocked |')
  })
})

describe('正文段（TITLE/任务目标/验收条件/影响范围）', () => {
  it('# 标题首行 + ## 任务目标 + ## 验收条件（逐字判据单行化）', () => {
    const doc = composeDispatchPrompt({
      ...base,
      acceptanceCriteria: ['多行\n判据', '单行判据'],
    })
    expect(doc).toContain('# 实现连接工厂')
    expect(doc).toContain('## 任务目标')
    expect(doc).toContain('按固定三参数完成设置。')
    expect(doc).toContain('- 多行 判据')
    expect(doc).toContain('- 单行判据')
  })

  it('## 影响范围：分组列表（组内字母序、缺组整组省、removed 组省）', () => {
    const doc = composeDispatchPrompt({
      ...base,
      scope: { created: ['b.ts', 'a.ts'], modified: ['m.ts'] },
    })
    expect(doc).toContain('## 影响范围')
    const scopeBody = doc.split('## 影响范围').at(1)
    if (scopeBody === undefined)
      throw new Error('expected 影响范围 section body')
    const lines = scopeBody.trim().split('\n')
    expect(lines).toEqual([
      '- created: a.ts',
      '- created: b.ts',
      '- modified: m.ts',
    ])
    const doc2 = composeDispatchPrompt({ ...base })
    expect(doc2).not.toContain('## 影响范围')
  })
})

describe('<resume> 段与基线行', () => {
  it('evidencePointer 在场 → 尾段注入（fresh/stale 两态）；缺席零段', () => {
    const fresh = composeDispatchPrompt({
      ...base,
      evidencePointer: 'logs/x/resume.md',
    })
    expect(fresh.endsWith(RESUME_SECTION)).toBe(true)
    const stale = composeDispatchPrompt({
      ...base,
      evidencePointer: 'logs/x/resume.md',
      evidenceStale: true,
    })
    expect(stale.endsWith(RESUME_STALE_SECTION)).toBe(true)
    expect(composeDispatchPrompt({ ...base })).not.toContain('<resume>')
  })

  it('TEST_BASELINE 两形态：文档正本指针 / 兜底行；缺席入参省行', () => {
    expect(renderTestBaseline({ present: false })).toBe(
      '无既有失败清单，遇失败默认按新回归上报',
    )
    expect(
      renderTestBaseline({ present: true, path: 'Z:\\base.md' }),
    ).toContain('Z:\\base.md')
    expect(composeDispatchPrompt({ ...base })).not.toContain('TEST_BASELINE')
  })
})

describe('长真机跑前置自查段（bug 61692487-6——真机档位卡注入，机械外项显式列为 worker 自查）', () => {
  it('tiers 含 ui 或 public-api → 注入前置自查段（检出静止/构建新鲜/dsh 代际/取证顺序四项）', () => {
    const ui = composeDispatchPrompt({ ...base, tiers: ['ui'] })
    expect(ui).toContain('## 长真机跑前置自查')
    expect(ui).toContain('检出静止')
    expect(ui).toContain('构建新鲜')
    expect(ui).toContain('被测 dsh 代际与仓内锚一致')
    expect(ui).toContain('取证顺序')
    const api = composeDispatchPrompt({ ...base, tiers: ['public-api'] })
    expect(api).toContain('## 长真机跑前置自查')
  })

  it('机械档位判定：非真机档位（function/chore/docs/internal-api）与未声明档位 → 零段（零固定税）', () => {
    expect(
      composeDispatchPrompt({ ...base, tiers: ['function'] }),
    ).not.toContain('## 长真机跑前置自查')
    expect(
      composeDispatchPrompt({ ...base, tiers: ['internal-api'] }),
    ).not.toContain('## 长真机跑前置自查')
    expect(composeDispatchPrompt({ ...base })).not.toContain(
      '## 长真机跑前置自查',
    )
  })
})

describe('digest 幂等 + 词汇校验 + persona 程序段', () => {
  it('同输入恒同 digest；渲染差异产生新值；digest = sha256 前 12 hex', () => {
    const a = composeDispatchPrompt({ ...base })
    const b = composeDispatchPrompt({ ...base })
    const c = composeDispatchPrompt({ ...base, brief: '另一目标' })
    expect(dispatchDigest(a)).toBe(dispatchDigest(b))
    expect(dispatchDigest(a)).not.toBe(dispatchDigest(c))
    expect(dispatchDigest(a)).toMatch(/^[0-9a-f]{12}$/)
  })

  it('gate 例外（2026-11-30 用户裁决）：历史 gate 行 fail-loud 拒绝，错误含 gate 字样', () => {
    expect(() =>
      composeDispatchPrompt({ ...base, taskType: 'gate' }),
    ).toThrowError(/gate/)
  })

  it('gate 例外不回溯词表校验：空串占位与词表外非 gate 值照常出简报', () => {
    expect(composeDispatchPrompt({ ...base, taskType: '' })).toBe(
      composeDispatchPrompt({ ...base }),
    )
    expect(() =>
      composeDispatchPrompt({ ...base, taskType: 'no-such' }),
    ).not.toThrow()
    expect(composeDispatchPrompt({ ...base, taskType: 'no-such' })).toContain(
      '## 任务目标',
    )
  })

  it('persona 程序段：核心段恒在 + 类型策略段退役（纪律已迁专家档案人设）+ 复杂度保底门 + 禁裸 {{', () => {
    const persona = composePersona('high')
    expect(persona).toContain(PERSONA_CORE_SECTION)
    expect(persona).toContain('受影响包的类型检查/构建，含直接依赖它的包')
    expect(persona).not.toContain('Coding Strategy')
    expect(persona).not.toContain('Testing Strategy')
    expect(persona).toContain('### 8. 代码自说明')
    expect(persona).toContain('代码就是最好的注释，代码可以自说明')
    const low = composePersona('low')
    expect(low).toContain('仅改动包')
    for (const anchor of ANTI_CHURN_ANCHORS) {
      expect(persona).toContain(anchor)
    }
    expect(() => assertNoBareInterpolation('bad {{ x', 't')).toThrow(
      /bare '\{\{'/,
    )
    expect(() =>
      composePersona('ultra' as string as PersonaComplexity),
    ).toThrow(/unknown complexity/)
  })

  it('收尾规则是义务句不是许可句（bug 03e613cb）：回合结束前必须调用 submit_task 结算，文本报告不代替，只读任务同样适用，「不提交」消歧为 git 提交', () => {
    // 旧措辞「才允许 submit_task 结算」把结算定义成被允许的行为——worker 据此判定
    // 「没人要求我结算」并以文本报告收尾；本断言钉住义务句措辞不被改回许可句
    expect(PERSONA_CORE_SECTION).toContain(
      '回合结束前必须调用 submit_task 结算',
    )
    expect(PERSONA_CORE_SECTION).not.toContain('才允许 submit_task 结算')
    expect(PERSONA_CORE_SECTION).toContain('文本报告、对话里的结论都不代替结算')
    expect(PERSONA_CORE_SECTION).toContain('只读/验证类任务')
    expect(PERSONA_CORE_SECTION).toContain('不做 git 提交')
    for (const complexity of ['low', 'high'] as const) {
      expect(composePersona(complexity)).toContain(
        '回合结束前必须调用 submit_task 结算',
      )
    }
  })

  it('执行效率纪律在场：preflight 取骨架 / 门红只复跑失败项 / IO 瞬时错误不睡眠 / 禁 PowerShell 自动变量名 / 开工读 CONVENTIONS', () => {
    const pinned = [
      '带 preflight: true 取本任务结算骨架',
      '再加载 submit-task 技能',
      '复跑只跑失败项',
      '不重试同一文件、不长睡眠等待',
      '不得用自动变量名',
      'CONVENTIONS 上下文指向的工作区约定小节',
    ]
    for (const text of pinned) {
      expect(PERSONA_CORE_SECTION).toContain(text)
      for (const complexity of ['low', 'high'] as const) {
        expect(composePersona(complexity)).toContain(text)
      }
    }
  })
})
