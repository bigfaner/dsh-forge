// spec 插件工具返回标题行中文化（spec-stage-handoff 23）：全部 formatOk 标题逐条钉住
// 中文句式——状态以「中文（英文）」呈现、标题不再出现方括号包裹的裸状态；正文条目语言不变。
// 纯标题用例直接以值调 render（渲染为纯函数）；流转类「从 A 到 B」经真实服务走一遍
// （流转前状态随返回值 from_status 传递，渲染期只读）。
import { describe, expect, it } from 'vitest'
import { openSpecDb } from '../../host/db/connection.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import { createForgeToolServices } from '../../host/domain/specs/tool-service.js'
import { createSpecTools } from '../../host/tools/index.js'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import {
  createEnterSpecTool,
  type EnterSpecDeps,
} from '../../host/tools/enter-spec.js'
import {
  createExitSpecTool,
  type ExitSpecDeps,
} from '../../host/tools/exit-spec.js'
import { execOf as supportExecOf, jsonValueOf } from '../support/index.js'

const CWD = 'Z:\\project\\demo'
const execOf = (): ToolRunContext => supportExecOf(CWD)

type RenderArgs = Parameters<ToolDefinition['output']['render']>[0]
type RenderValue = Parameters<ToolDefinition['output']['render']>[1]
type RenderResult = ReturnType<ToolDefinition['output']['render']>

function harness() {
  const domain = openSpecDb('.', { file: ':memory:' })
  const specs = createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
  })
  const verbs = createForgeToolServices({
    db: domain.db,
    repos: domain.repos,
    specs,
  })
  const tools = createSpecTools({ specs, verbs })
  const run = async (
    tool: ToolDefinition,
    args: Parameters<ToolDefinition['execute']>[0],
  ) => {
    return render(tool, args, jsonValueOf(await tool.execute(args, execOf())))
  }
  const render = (tool: ToolDefinition, args: RenderArgs, value: RenderValue) =>
    (tool.output.render(args, value) as readonly { text?: string }[])
      .map((b) => b?.text ?? '')
      .join('\n')
  return { tools, run, render, close: () => domain.db.close() }
}

const row = (slug: string, specStatus: string) => ({
  id: 'sp-1',
  slug,
  title: '演示规格',
  specStatus,
  tiers: [],
  projectKey: 'pk',
  createdAt: 't',
  updatedAt: 't',
})
const goal = (goalStatus: string) => ({
  goalId: 'g-1',
  goalSeq: 1,
  title: '目标一',
  goalStatus,
})
const roadmapRow = (roadmapStatus: string) => ({
  id: 'rm-1',
  projectKey: 'pk',
  slug: 'rm',
  title: '路线图',
  brief: null,
  acJson: [],
  roadmapStatus,
  createdAt: 't',
  updatedAt: 't',
})
const milestoneRow = (milestoneStatus: string) => ({
  id: 'ms-1',
  roadmapId: 'rm-1',
  seq: 1,
  title: '一程',
  brief: null,
  acJson: [],
  milestoneStatus,
  createdAt: 't',
  updatedAt: 't',
})
const review = (entityKind: string, verdict: string) => ({
  id: 'rv-1',
  entityKind,
  entityId: 'x',
  verdict,
  content: '报告',
  gapNote: null,
  actor: 'plugin-tool' as const,
  createdAt: 't',
})

describe('Spec 族标题', () => {
  it('create_spec / update_spec / replace_spec_goals：中文动词开头 + ［中文（英文）］', () => {
    const h = harness()
    try {
      expect(
        h
          .render(
            h.tools.createSpec,
            {},
            {
              spec: row('demo-spec', 'draft'),
              docPath: '.forge/specs/demo-spec/spec.md',
            },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 已创建：demo-spec［草稿（draft）］')
      expect(
        h
          .render(
            h.tools.updateSpec,
            {},
            { spec: row('demo-spec', 'in_progress') },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 已更新：demo-spec［实现中（in_progress）］')
      expect(
        h
          .render(
            h.tools.replaceSpecGoals,
            {},
            { spec: row('demo-spec', 'approved') },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 的 Goal 已整体替换：demo-spec［已批准（approved）］')
    } finally {
      h.close()
    }
  })

  it('正文条目语言不变（键值行照旧）', () => {
    const h = harness()
    try {
      const text = h.render(
        h.tools.createSpec,
        {},
        {
          spec: { ...row('demo-spec', 'draft'), tiers: ['ui'] },
          docPath: '.forge/specs/demo-spec/spec.md',
        },
      )
      expect(text).toContain('- slug: demo-spec')
      expect(text).toContain('- status: draft')
    } finally {
      h.close()
    }
  })

  it('transition_spec：从「A」流转到「B」；驳回/退回边写「退回到」', async () => {
    const h = harness()
    try {
      await h.tools.createSpec.execute(
        {
          slug: 'demo-spec',
          title: '演示',
          goals: [{ title: '目标一', acs: ['判据 A'] }],
        },
        execOf(),
      )
      expect(
        (
          await h.run(h.tools.transitionSpec, {
            slug: 'demo-spec',
            to: 'awaiting_approval',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Spec demo-spec：从「草稿（draft）」流转到「待评审（awaiting_approval）」',
      )
      expect(
        (
          await h.run(h.tools.transitionSpec, {
            slug: 'demo-spec',
            to: 'draft',
            note: '退回',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Spec demo-spec：从「待评审（awaiting_approval）」退回到「草稿（draft）」',
      )
      // 废弃（spec-discard-and-delete）：draft → discarded 与恢复 discarded → draft
      expect(
        (
          await h.run(h.tools.transitionSpec, {
            slug: 'demo-spec',
            to: 'discarded',
            note: '不再推进',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Spec demo-spec：从「草稿（draft）」流转到「已废弃（discarded）」',
      )
      expect(
        (
          await h.run(h.tools.transitionSpec, {
            slug: 'demo-spec',
            to: 'draft',
            note: '重新做',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Spec demo-spec：从「已废弃（discarded）」流转到「草稿（draft）」',
      )
    } finally {
      h.close()
    }
  })

  it('transition_spec 未流转：写明停在哪个状态、未到哪个状态', () => {
    const h = harness()
    try {
      // 目标状态随返回值 unreached_target 传递（不再依赖执行期侧表）
      const text = h.render(
        h.tools.transitionSpec,
        {},
        {
          spec: row('probe', 'draft'),
          next: null,
          notice: '用户未作答',
          unreached_target: 'awaiting_approval',
        },
      )
      expect(text.split('\n')[0]).toBe(
        '✓ Spec probe 未流转：停在「草稿（draft）」，未到「待评审（awaiting_approval）」',
      )
      expect(text.split('\n')[1]).toBe('用户未作答')
    } finally {
      h.close()
    }
  })

  it('accept_spec / finalize_goal / review_objective', () => {
    const h = harness()
    try {
      expect(
        h
          .render(
            h.tools.acceptSpec,
            {},
            { spec: row('demo-spec', 'completed') },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 验收通过：demo-spec［已完成（completed）］')
      // 退回边：回执首行必须写「已退回」，不能与通过共用一个标题
      expect(
        h
          .render(
            h.tools.acceptSpec,
            {},
            { spec: row('demo-spec', 'in_progress') },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 已退回：demo-spec［实现中（in_progress）］')
      expect(
        h
          .render(h.tools.finalizeGoal, {}, { goal: goal('completed') })
          .split('\n')[0],
      ).toBe('✓ Goal 已确认达成：#1 目标一［已完成（completed）］')
      expect(
        h
          .render(h.tools.finalizeGoal, {}, { goal: goal('in_progress') })
          .split('\n')[0],
      ).toBe('✓ Goal 已退回：#1 目标一［进行中（in_progress）］')
      // 描述口径：人工专属只保留给 rejected；completed 改述「retro-done 后自动确认」
      expect(h.tools.finalizeGoal.description).toContain(
        "decision='rejected' sends back",
      )
      expect(h.tools.finalizeGoal.description).toContain(
        'rejected is human-only',
      )
      expect(h.tools.finalizeGoal.description).not.toContain(
        'agent sessions must never auto-complete',
      )
      expect(h.tools.finalizeGoal.description).toMatch(/retro-done/)
      // accept_spec 描述一字不改（快照 pin 伴随锚——快照段不含描述文本，此处直 pin）
      expect(h.tools.acceptSpec.description).toContain(
        'Human-only spec acceptance',
      )
      expect(
        h
          .render(
            h.tools.reviewObjective,
            {},
            { review: review('milestone', 'passed') },
          )
          .split('\n')[0],
      ).toBe('✓ 评审报告已记录：里程碑，结论=passed')
      expect(
        h
          .render(
            h.tools.reviewObjective,
            {},
            { review: review('roadmap', 'failed') },
          )
          .split('\n')[0],
      ).toBe('✓ 评审报告已记录：路线图，结论=failed')
    } finally {
      h.close()
    }
  })

  it('query_spec / list_specs：中文标题，正文行不变', () => {
    const h = harness()
    try {
      const q = h
        .render(
          h.tools.querySpec,
          { slug: 'demo-spec' },
          { spec: row('demo-spec', 'draft'), goalCount: 1 },
        )
        .split('\n')
      expect(q[0]).toBe('✓ 已查询 Spec：demo-spec［草稿（draft）］')
      expect(q[1]).toBe('- goals: 1')
      const l = h
        .render(h.tools.listSpecs, {}, { specs: [row('demo-spec', 'draft')] })
        .split('\n')
      expect(l[0]).toBe('✓ Spec 清单：共 1 个')
      expect(l[1]).toContain('- demo-spec [draft] 演示规格')
    } finally {
      h.close()
    }
  })
})

describe('真机形态：渲染前返回值被结构化克隆（bug 93873154）', () => {
  // 真机上执行与渲染之间返回值跨边界被复制——流转前状态与未达目标必须随值传递
  const runCloned = async (
    h: ReturnType<typeof harness>,
    tool: ToolDefinition,
    args: Parameters<ToolDefinition['execute']>[0],
  ) => {
    const value = jsonValueOf(
      structuredClone(await tool.execute(args, execOf())),
    )
    return h.render(tool, args, value).split('\n')[0]
  }

  it('transition_spec：从「A」流转到「B」', async () => {
    const h = harness()
    try {
      await h.tools.createSpec.execute(
        {
          slug: 'demo-spec',
          title: '演示',
          goals: [{ title: '目标一', acs: ['判据 A'] }],
        },
        execOf(),
      )
      expect(
        await runCloned(h, h.tools.transitionSpec, {
          slug: 'demo-spec',
          to: 'awaiting_approval',
        }),
      ).toBe(
        '✓ Spec demo-spec：从「草稿（draft）」流转到「待评审（awaiting_approval）」',
      )
      expect(
        await runCloned(h, h.tools.transitionSpec, {
          slug: 'demo-spec',
          to: 'draft',
          note: '退回',
        }),
      ).toBe(
        '✓ Spec demo-spec：从「待评审（awaiting_approval）」退回到「草稿（draft）」',
      )
    } finally {
      h.close()
    }
  })

  it('transition_roadmap / transition_milestone：从「A」流转到「B」', async () => {
    const h = harness()
    try {
      await h.tools.createRoadmap.execute(
        { slug: 'rm', title: '路线图' },
        execOf(),
      )
      await h.tools.createMilestone.execute(
        { roadmap_slug: 'rm', title: '一程' },
        execOf(),
      )
      const ms = (
        (await h.tools.listMilestones.execute(
          { roadmap_slug: 'rm' },
          execOf(),
        )) as { milestones: { id: string }[] }
      ).milestones[0]!
      expect(
        await runCloned(h, h.tools.transitionMilestone, {
          roadmap_slug: 'rm',
          milestone_id: ms.id,
          to: 'awaiting_acceptance',
        }),
      ).toBe(
        '✓ Milestone #1 一程：从「进行中（in_progress）」流转到「待验收（awaiting_acceptance）」',
      )
      expect(
        await runCloned(h, h.tools.transitionRoadmap, {
          roadmap_slug: 'rm',
          to: 'awaiting_acceptance',
        }),
      ).toBe(
        '✓ Roadmap rm：从「进行中（in_progress）」流转到「待验收（awaiting_acceptance）」',
      )
    } finally {
      h.close()
    }
  })

  it('未流转回执：停在「A」，未到「B」（目标随值传递）', () => {
    const h = harness()
    try {
      const value = structuredClone({
        spec: row('probe', 'draft'),
        next: null,
        notice: '用户未作答',
        unreached_target: 'awaiting_approval',
      })
      expect(h.render(h.tools.transitionSpec, {}, value).split('\n')[0]).toBe(
        '✓ Spec probe 未流转：停在「草稿（draft）」，未到「待评审（awaiting_approval）」',
      )
    } finally {
      h.close()
    }
  })
})

describe('Goal 族其余标题', () => {
  it('review_goal / spec_stats：中文标题', () => {
    const h = harness()
    try {
      expect(
        h
          .render(
            h.tools.reviewGoal,
            {},
            {
              review: review('goal', 'passed'),
              goal: goal('awaiting_confirmation'),
            },
          )
          .split('\n')[0],
      ).toBe(
        '✓ Goal 已复核：#1 目标一，结论=passed，现为「待确认（awaiting_confirmation）」',
      )
      expect(
        h
          .render(
            h.tools.specStats,
            {},
            {
              projectKey: 'pk',
              specCount: 1,
              discardedCount: 0,
              goalCount: 2,
              acCount: 3,
              goalStatusCounts: {},
              projectionStateCounts: {},
            },
          )
          .split('\n')[0],
      ).toBe('✓ Spec 统计：1 个 Spec（其中废弃 0） / 2 个 Goal / 3 条 AC')
    } finally {
      h.close()
    }
  })
})

describe('Roadmap / Milestone 族标题', () => {
  it('创建 / 更新 / 移动 / 查询 / 清单', () => {
    const h = harness()
    try {
      expect(
        h
          .render(h.tools.createRoadmap, {}, { roadmap: roadmapRow('pending') })
          .split('\n')[0],
      ).toBe('✓ Roadmap 已创建：rm［待开始（pending）］')
      expect(
        h
          .render(
            h.tools.updateRoadmap,
            {},
            { roadmap: roadmapRow('in_progress') },
          )
          .split('\n')[0],
      ).toBe('✓ Roadmap 已更新：rm［进行中（in_progress）］')
      const q = h
        .render(
          h.tools.queryRoadmap,
          { slug: 'rm' },
          {
            roadmap: roadmapRow('in_progress'),
            milestones: [milestoneRow('pending')],
          },
        )
        .split('\n')
      expect(q[0]).toBe('✓ 已查询 Roadmap：rm［进行中（in_progress）］')
      expect(q[1]).toBe('- milestones: 1')
      expect(
        h
          .render(
            h.tools.listRoadmaps,
            {},
            { roadmaps: [roadmapRow('pending')] },
          )
          .split('\n')[0],
      ).toBe('✓ Roadmap 清单：共 1 个')
      expect(
        h
          .render(
            h.tools.createMilestone,
            {},
            { milestone: milestoneRow('in_progress') },
          )
          .split('\n')[0],
      ).toBe('✓ Milestone 已创建：#1 一程［进行中（in_progress）］')
      expect(
        h
          .render(
            h.tools.updateMilestone,
            {},
            { milestone: milestoneRow('completed') },
          )
          .split('\n')[0],
      ).toBe('✓ Milestone 已更新：#1 一程［已完成（completed）］')
      expect(
        h
          .render(
            h.tools.moveMilestone,
            {},
            { order: [{ id: 'ms-1', seq: 1 }] },
          )
          .split('\n')[0],
      ).toBe('✓ Milestone 已移动（Roadmap 内共 1 个）')
      expect(
        h
          .render(
            h.tools.queryMilestone,
            { roadmap_slug: 'rm' },
            { milestone: milestoneRow('pending') },
          )
          .split('\n')[0],
      ).toBe('✓ 已查询 Milestone：#1 一程［待开始（pending）］')
      expect(
        h
          .render(
            h.tools.listMilestones,
            {},
            { milestones: [milestoneRow('pending')] },
          )
          .split('\n')[0],
      ).toBe('✓ Milestone 清单：共 1 个')
    } finally {
      h.close()
    }
  })

  it('流转：从「A」流转到「B」（真实服务取流转前状态）', async () => {
    const h = harness()
    try {
      await h.tools.createRoadmap.execute(
        { slug: 'rm', title: '路线图' },
        execOf(),
      )
      await h.tools.createMilestone.execute(
        { roadmap_slug: 'rm', title: '一程' },
        execOf(),
      )
      const ms = (
        (await h.tools.listMilestones.execute(
          { roadmap_slug: 'rm' },
          execOf(),
        )) as { milestones: { id: string }[] }
      ).milestones[0]!
      expect(
        (
          await h.run(h.tools.transitionMilestone, {
            roadmap_slug: 'rm',
            milestone_id: ms.id,
            to: 'awaiting_acceptance',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Milestone #1 一程：从「进行中（in_progress）」流转到「待验收（awaiting_acceptance）」',
      )
      expect(
        (
          await h.run(h.tools.transitionMilestone, {
            roadmap_slug: 'rm',
            milestone_id: ms.id,
            to: 'in_progress',
            note: '退回',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Milestone #1 一程：从「待验收（awaiting_acceptance）」退回到「进行中（in_progress）」',
      )
      expect(
        (
          await h.run(h.tools.transitionRoadmap, {
            roadmap_slug: 'rm',
            to: 'awaiting_acceptance',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Roadmap rm：从「进行中（in_progress）」流转到「待验收（awaiting_acceptance）」',
      )
      expect(
        (
          await h.run(h.tools.transitionRoadmap, {
            roadmap_slug: 'rm',
            to: 'in_progress',
            note: '退回',
          })
        ).split('\n')[0],
      ).toBe(
        '✓ Roadmap rm：从「待验收（awaiting_acceptance）」退回到「进行中（in_progress）」',
      )
    } finally {
      h.close()
    }
  })
})

describe('协作状态标题', () => {
  const deps = {} as EnterSpecDeps
  const text = (r: RenderResult) =>
    (r as readonly { text?: string }[]).map((b) => b?.text ?? '').join('\n')

  it('enter_spec：有锚 / 无锚', () => {
    const tool = createEnterSpecTool(deps)
    const base = {
      ok: true,
      active: true,
      changed: true,
      applies: 'now',
      sections: [] as string[],
    }
    expect(
      text(tool.output.render({}, { ...base, slug: 'demo-spec' })).split(
        '\n',
      )[0],
    ).toBe('✓ 已进入 Spec 状态（锚：demo-spec）')
    expect(
      text(tool.output.render({}, { ...base, slug: null })).split('\n')[0],
    ).toBe('✓ 已进入 Spec 状态（无锚）')
    // 重复进入同一锚（changed=false）：标题写「已处于」，不谎称刚进入
    expect(
      text(
        tool.output.render({}, { ...base, slug: 'demo-spec', changed: false }),
      ).split('\n')[0],
    ).toBe('✓ 已处于 Spec 状态（锚：demo-spec）')
  })

  it('exit_spec 三处', () => {
    const tool = createExitSpecTool({} as ExitSpecDeps)
    const out = (v: RenderValue) =>
      text(tool.output.render({}, v)).split('\n')[0]
    expect(out({ ok: true, active: false, exited: true })).toBe(
      '✓ 已退出 Spec 状态',
    )
    expect(out({ ok: true, active: true, exited: false, notice: '原话' })).toBe(
      '✓ 退出确认未作答，仍处于 Spec 状态',
    )
    expect(out({ ok: true, active: true, exited: false })).toBe(
      '✓ 用户关闭了退出确认，仍处于 Spec 状态',
    )
  })
})
