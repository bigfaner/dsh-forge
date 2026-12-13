// spec 六动词 tool 单测（plugin-spec 1.4，TDD）——薄封装面：
// create_spec 两分支（成功落库 + 文件写失败回滚零半态——AC 必红两径）+ doc_path 缺省
// 派生（lib/api forge-paths 单源）+ update 族/transition/query/list 六动词 Happy 面 +
// typed 失败面（format 单源失败 DTO）+ AC 投影三态与缺席降级。
import { describe, expect, it } from 'vitest'
import {
  isForgeToolFailure,
  specDocRelPath,
  type ForgeToolFailure,
} from '@dsh-forge/lib-api'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { deriveDirName } from '@dsh-forge/lib-path'
import type { ForgeTasksContainerCardsFace } from '../../host/assembly/task-cards-face.js'
import { SpecRepo } from '../../host/db/repositories/spec-repo.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import {
  createForgeSpecsService,
  SpecError,
  type ForgeSpecsService,
} from '../../host/domain/specs/service.js'
import {
  createForgeToolServices,
  type ForgeToolServices,
} from '../../host/domain/specs/tool-service.js'
import {
  createSpecTools,
  FORGE_SPEC_TOOL_NAMES,
} from '../../host/tools/index.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type {
  AcMatchRow,
  AcSettlementsFace,
} from '../../host/tools/projection.js'
import { execOf, jsonValueOf } from '../support/index.js'

const CWD = 'Z:\\project\\demo'
const PROJECT_KEY = deriveDirName(CWD)

/** 删除守卫缝缺省替身：恒回空卡清单（无任务容器放行形态——任务 33 删除面用例消费）。 */
const emptyCardsFace: ForgeTasksContainerCardsFace = {
  listTasks: () => Promise.resolve([]),
}

/**
 * v3 迁移落库前 DDL CHECK 拒收 discarded 行（update-transition.test.ts 先例）——
 * 测试侧组合根注入覆写 list 的种子 repo：命中 slug 现值改 discarded，其余读法同真 repo
 * （过滤语义忠实：按传入 statusFilter 收窄），触达服务层默认过滤的判定面。
 */
class DiscardedSeededSpecsRepo extends SpecRepo {
  constructor(
    db: SpecDomainDb['db'],
    tables: SpecDomainDb['tables'],
    private readonly seededSlugs: readonly string[],
  ) {
    super(db, tables)
  }

  override list(
    projectKey: string,
    statusFilter?: readonly SpecStatus[],
  ): SpecRow[] {
    const rows = super
      .list(projectKey)
      .map((row) =>
        this.seededSlugs.includes(row.slug)
          ? { ...row, specStatus: 'discarded' as const }
          : row,
      )
    return statusFilter !== undefined && statusFilter.length > 0
      ? rows.filter((row) => statusFilter.includes(row.specStatus))
      : rows
  }
}

function harness(
  opts: {
    failWrite?: boolean
    discardedSlugs?: readonly string[]
    /** 删除守卫缝替身（任务 33——缺省空卡清单；不注入时 fail-closed 会拒删除） */
    taskCardsFace?: ForgeTasksContainerCardsFace
  } = {},
) {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  let failWrite = opts.failWrite ?? false
  const repos =
    opts.discardedSlugs === undefined
      ? domain.repos
      : {
          ...domain.repos,
          specs: new DiscardedSeededSpecsRepo(
            domain.db,
            domain.tables,
            opts.discardedSlugs,
          ),
        }
  const service = createForgeSpecsService({
    db: domain.db,
    repos,
    writeSpecDoc: (relPath, content, projectKey) => {
      if (failWrite) {
        // 装配面写缝真实现形态：文件写失败 → typed 上抛（ERR_SPEC_DOC_WRITE——服务层同事务回滚）
        throw new SpecError('ERR_SPEC_DOC_WRITE', 'fs write failure', {
          relPath,
          projectKey,
        })
      }
      void relPath
      void content
      void projectKey
    },
    // 删除守卫缝（任务 33）：缺省空卡清单——无任务容器放行形态
    taskCardsOf: () => opts.taskCardsFace ?? emptyCardsFace,
  })
  const verbs: ForgeToolServices = createForgeToolServices({
    db: domain.db,
    repos,
    specs: service,
  })
  const tools = createSpecTools({ specs: service, verbs })
  const counts = () => ({
    specs: (
      domain.db.prepare(`SELECT COUNT(*) AS n FROM spec_specs`).get() as {
        n: number
      }
    ).n,
    goals: (
      domain.db.prepare(`SELECT COUNT(*) AS n FROM spec_goals`).get() as {
        n: number
      }
    ).n,
    acs: (
      domain.db.prepare(`SELECT COUNT(*) AS n FROM spec_acs`).get() as {
        n: number
      }
    ).n,
    docs: (
      domain.db.prepare(`SELECT COUNT(*) AS n FROM spec_docs`).get() as {
        n: number
      }
    ).n,
  })
  return {
    service: service as ForgeSpecsService,
    db: domain.db,
    repos: domain.repos,
    verbs,
    tools,
    counts,
    close: () => domain.db.close(),
  }
}

/** 投影缝替身组合根：以显式 seam 重建组合根 + 工具组（AGENTS 1.6——缝每次调用期求值） */
function toolsWithSeam(
  h: ReturnType<typeof harness>,
  rows: readonly AcMatchRow[],
) {
  const seam: AcSettlementsFace = {
    matchAcSettlements: (_projectKey, criteria) => {
      const matches = criteria.map(
        (c) =>
          rows.find((r) => r.criterion === c) ?? { criterion: c, met: false },
      )
      return Promise.resolve({
        matches,
        unmatched: matches
          .filter((m) => m.met !== true)
          .map((m) => m.criterion),
      })
    },
  }
  const verbsWithSeam = createForgeToolServices({
    db: h.db,
    repos: h.repos,
    specs: h.service,
    acSettlementsOf: () => seam,
  })
  return createSpecTools({ specs: h.service, verbs: verbsWithSeam })
}

const validGoals = [
  { title: '目标一', acs: ['判据 A', '判据 B'] },
  { title: '目标二', brief: '简报', acs: ['判据 C'] },
]

async function createDemo(h: ReturnType<typeof harness>): Promise<void> {
  const result = (await h.tools.createSpec.execute(
    { slug: 'demo-spec', title: '演示规格', tiers: ['ui'], goals: validGoals },
    execOf(CWD),
  )) as { spec: { slug: string } }
  expect(result.spec.slug).toBe('demo-spec')
}

describe('create_spec（AC1——单动词全集落库 + 文档写 specs/slug/spec.md + 失败回滚两分支）', () => {
  it('成功分支：goals+acs 全集单动词落库 + doc_path 缺省 = lib/api 单源派生 .forge/specs/{slug}/spec.md', async () => {
    const h = harness()
    try {
      const result = (await h.tools.createSpec.execute(
        { slug: 'demo-spec', title: '演示规格', goals: validGoals },
        execOf(CWD),
      )) as { spec: { specStatus: string }; docPath: string }
      expect(result.spec.specStatus).toBe('draft')
      expect(result.docPath).toBe(specDocRelPath('demo-spec'))
      expect(result.docPath).toBe('.forge/specs/demo-spec/spec.md')
      expect(h.counts()).toEqual({ specs: 1, goals: 2, acs: 3, docs: 1 })
    } finally {
      h.close()
    }
  })

  it('doc_path 随参显式覆盖缺省派生', async () => {
    const h = harness()
    try {
      const result = (await h.tools.createSpec.execute(
        {
          slug: 'demo-spec',
          title: 't',
          goals: validGoals,
          doc_path: '.forge/specs/custom.md',
        },
        execOf(CWD),
      )) as { docPath: string }
      expect(result.docPath).toBe('.forge/specs/custom.md')
    } finally {
      h.close()
    }
  })

  it('失败分支：文件写缝抛错 → 失败 DTO（typed code）+ db 全回滚零行（无半态）', async () => {
    const h = harness({ failWrite: true })
    try {
      const result = (await h.tools.createSpec.execute(
        { slug: 'demo-spec', title: 't', goals: validGoals },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(result)).toBe(true)
      expect(result.ok).toBe(false)
      expect(result.message).toContain('fs write failure')
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.close()
    }
  })
})

describe('22 动词注册名单（薄封装门面——tools.md 总表逐行）', () => {
  it('FORGE_SPEC_TOOL_NAMES 22 员与定义组一一对应', () => {
    const h = harness()
    try {
      expect(FORGE_SPEC_TOOL_NAMES).toHaveLength(22)
      const names = Object.values(h.tools).map((t) => t.name)
      expect(names).toHaveLength(22)
      for (const name of FORGE_SPEC_TOOL_NAMES) expect(names).toContain(name)
    } finally {
      h.close()
    }
  })
})

describe('update_spec / replace_spec_goals / transition_spec（调整族 + 状态流转薄封装）', () => {
  it('update_spec 字段改写 + 归档冻结拒绝走失败面', async () => {
    const h = harness()
    try {
      await createDemo(h)
      const updated = (await h.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '新题' },
        execOf(CWD),
      )) as { spec: { title: string } }
      expect(updated.spec.title).toBe('新题')
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'awaiting_approval' },
        execOf(CWD),
      )
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'approved' },
        execOf(CWD),
      )
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'in_progress' },
        execOf(CWD),
      )
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'awaiting_acceptance' },
        execOf(CWD),
      )
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'completed' },
        execOf(CWD),
      )
      const frozen = (await h.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '再改' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(frozen)).toBe(true)
      expect(frozen.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
    } finally {
      h.close()
    }
  })

  it('replace_spec_goals 全集增改（必含 Goal 不变式——零行拒绝走失败面）', async () => {
    const h = harness()
    try {
      await createDemo(h)
      const replaced = (await h.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [{ title: '唯一目标', acs: ['判据 X'] }] },
        execOf(CWD),
      )) as { spec: { slug: string } }
      expect(replaced.spec.slug).toBe('demo-spec')
      const empty = (await h.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [] },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(empty)).toBe(true)
      expect(empty.code).toBe('ERR_TOOL_ARGS_INVALID')
      expect(empty.message).toContain('goals')
    } finally {
      h.close()
    }
  })

  it('transition_spec 驳回支 note 必填（失败面）+ 合法流转落地', async () => {
    const h = harness()
    try {
      await createDemo(h)
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'awaiting_approval' },
        execOf(CWD),
      )
      const noNote = (await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'draft' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(noNote)).toBe(true)
      expect(noNote.code).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
      const rejected = (await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'draft', note: '理由' },
        execOf(CWD),
      )) as { spec: { specStatus: string } }
      expect(rejected.spec.specStatus).toBe('draft')
    } finally {
      h.close()
    }
  })
})

describe('awaiting_approval 原地修订（送审后可直接改 + 回执重新派评审提示）', () => {
  /** 执行成功后按同一值渲染（回执提示随 render 落文案——纯函数面直接断言）。 */
  function renderOf(
    tool: ToolDefinition,
    args: Parameters<ToolDefinition['output']['render']>[0],
    value: Parameters<ToolDefinition['output']['render']>[1],
  ): string {
    return (tool.output.render(args, value) as readonly { text?: string }[])
      .map((b) => b?.text ?? '')
      .join('\n')
  }

  it('awaiting_approval 态：update_spec 与 replace_spec_goals 直接改成功', async () => {
    const h = harness()
    try {
      await createDemo(h)
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'awaiting_approval' },
        execOf(CWD),
      )
      const updated = (await h.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '送审后改题' },
        execOf(CWD),
      )) as { spec: { title: string; specStatus: string } }
      expect(updated.spec.title).toBe('送审后改题')
      expect(updated.spec.specStatus).toBe('awaiting_approval')
      const replaced = (await h.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [{ title: '修订目标', acs: ['判据 R'] }] },
        execOf(CWD),
      )) as { spec: { slug: string } }
      expect(replaced.spec.slug).toBe('demo-spec')
    } finally {
      h.close()
    }
  })

  it('awaiting_approval 态成功回执附「修订后重新派评审」提示；非 awaiting_approval 不附', async () => {
    const h = harness()
    try {
      await createDemo(h)
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'awaiting_approval' },
        execOf(CWD),
      )
      const updatedValue = await h.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '送审后改题' },
        execOf(CWD),
      )
      const updatedText = renderOf(
        h.tools.updateSpec,
        { slug: 'demo-spec' },
        jsonValueOf(updatedValue),
      )
      expect(updatedText).toContain('修订后重新派评审')
      expect(updatedText).toContain('重新派 spec-reviewer 调 review_goal')
      const replacedValue = await h.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [{ title: '修订目标', acs: ['判据 R'] }] },
        execOf(CWD),
      )
      const replacedText = renderOf(
        h.tools.replaceSpecGoals,
        { slug: 'demo-spec' },
        jsonValueOf(replacedValue),
      )
      expect(replacedText).toContain('修订后重新派评审')
      // 非 awaiting_approval（draft 态新建即改）不附提示
      await h.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'draft', note: '显式驳回指令' },
        execOf(CWD),
      )
      const draftValue = await h.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '草稿改题' },
        execOf(CWD),
      )
      expect(
        renderOf(
          h.tools.updateSpec,
          { slug: 'demo-spec' },
          jsonValueOf(draftValue),
        ),
      ).not.toContain('重新派评审')
    } finally {
      h.close()
    }
  })

  it('completed / discarded 仍被冻结拒绝（update_spec 与 replace_spec_goals 同拒）', async () => {
    const completed = harness()
    try {
      await createDemo(completed)
      for (const to of [
        'awaiting_approval',
        'approved',
        'in_progress',
        'awaiting_acceptance',
        'completed',
      ] as const) {
        await completed.tools.transitionSpec.execute(
          { slug: 'demo-spec', to },
          execOf(CWD),
        )
      }
      const frozenUpdate = (await completed.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '再改' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(frozenUpdate)).toBe(true)
      expect(frozenUpdate.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      const frozenReplace = (await completed.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [{ title: '再改', acs: ['判据 R'] }] },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(frozenReplace)).toBe(true)
      expect(frozenReplace.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
    } finally {
      completed.close()
    }
    const discarded = harness()
    try {
      await createDemo(discarded)
      await discarded.tools.transitionSpec.execute(
        { slug: 'demo-spec', to: 'discarded', note: '用户显式放弃' },
        execOf(CWD),
      )
      const frozenUpdate = (await discarded.tools.updateSpec.execute(
        { slug: 'demo-spec', title: '再改' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(frozenUpdate)).toBe(true)
      expect(frozenUpdate.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      const frozenReplace = (await discarded.tools.replaceSpecGoals.execute(
        { slug: 'demo-spec', goals: [{ title: '再改', acs: ['判据 R'] }] },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(frozenReplace)).toBe(true)
      expect(frozenReplace.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
    } finally {
      discarded.close()
    }
  })
})

describe('query_spec / list_specs（查询族薄封装 + include 封闭枚举）', () => {
  it('缺省 = 快照 + goalCount 概览；include=goals+transitions 展开父链 + 台账；未知 slug → ERR_SPEC_NOT_FOUND 失败面', async () => {
    const h = harness()
    try {
      await createDemo(h)
      const basic = (await h.tools.querySpec.execute(
        { slug: 'demo-spec' },
        execOf(CWD),
      )) as {
        spec: { slug: string }
        goalCount: number
        goals?: readonly {
          title: string
          goalSeq: number
          goalStatus: string
        }[]
        transitions?: readonly { to: SpecStatus }[]
      }
      expect(basic.spec.slug).toBe('demo-spec')
      expect(basic.goalCount).toBe(2)
      expect(basic.goals).toBeUndefined()
      expect(basic.transitions).toBeUndefined()
      const expanded = (await h.tools.querySpec.execute(
        { slug: 'demo-spec', include: ['goals', 'transitions'] },
        execOf(CWD),
      )) as {
        goals: { title: string; goalSeq: number; goalStatus: string }[]
        transitions: readonly { to: SpecStatus }[]
      }
      expect(expanded.goals.map((g) => g.title)).toEqual(['目标一', '目标二'])
      expect(expanded.goals.map((g) => g.goalSeq)).toEqual([1, 2])
      expect(expanded.goals.every((g) => g.goalStatus === 'pending')).toBe(true)
      expect(expanded.transitions).toHaveLength(0)
      const missing = (await h.tools.querySpec.execute(
        { slug: 'nope' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(missing)).toBe(true)
      expect(missing.code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.close()
    }
  })

  it('include=acProjection：缝在场三态映射（met/unmet）；缝缺席 → 全 no-task-data；未知 include 值 typed 拒', async () => {
    const h = harness()
    try {
      await createDemo(h)
      const withSeam = toolsWithSeam(h, [
        {
          criterion: '判据 A',
          met: true,
          evidence: 'e1',
          taskRefs: ['demo/1.1'],
        },
        { criterion: '判据 B', met: false },
        { criterion: '判据 C', met: false },
      ])
      const result = (await withSeam.querySpec.execute(
        { slug: 'demo-spec', include: ['acProjection'] },
        execOf(CWD),
      )) as { goals: { acs: { criterion: string; state: string }[] }[] }
      const flat = result.goals.flatMap((g) => g.acs)
      expect(flat.map((p) => p.state)).toEqual(['met', 'unmet', 'unmet'])
      expect(flat[0]).toEqual({ criterion: '判据 A', state: 'met' })

      // 缺席缝降级（default 工具组零 acSettlementsOf）
      const degraded = (await h.tools.querySpec.execute(
        { slug: 'demo-spec', include: ['acProjection'] },
        execOf(CWD),
      )) as { goals: { acs: { state: string }[] }[] }
      expect(degraded.goals.flatMap((g) => g.acs).map((p) => p.state)).toEqual([
        'no-task-data',
        'no-task-data',
        'no-task-data',
      ])

      // 封闭枚举：未知值 typed Error 拒（AC-3）
      const bogus = (await h.tools.querySpec.execute(
        { slug: 'demo-spec', include: ['bogus'] },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(bogus)).toBe(true)
      expect(bogus.code).toBe('ERR_SPEC_INCLUDE_UNKNOWN')
    } finally {
      h.close()
    }
  })

  it('list_specs 清单 + status_filter 收窄 + 非法词表拒绝', async () => {
    const h = harness()
    try {
      await createDemo(h)
      const all = (await h.tools.listSpecs.execute({}, execOf(CWD))) as {
        specs: { slug: string }[]
      }
      expect(all.specs.map((s) => s.slug)).toEqual(['demo-spec'])
      const none = (await h.tools.listSpecs.execute(
        { status_filter: 'approved' },
        execOf(CWD),
      )) as { specs: readonly { slug: string }[] }
      expect(none.specs).toHaveLength(0)
      try {
        await h.tools.listSpecs.execute({ status_filter: 'bogus' }, execOf(CWD))
        expect.unreachable('bogus status_filter 必须被前置校验拒绝')
      } catch (cause) {
        expect((cause as Error).name).toBe('ToolArgsError')
        expect((cause as Error).message).toContain('status_filter')
      }
    } finally {
      h.close()
    }
  })

  it('list_specs 默认过滤不含 discarded（INV-15——服务层单点）；显式 status_filter=discarded 可达（INV-16）', async () => {
    const h = harness({ discardedSlugs: ['demo-spec'] })
    try {
      await createDemo(h)
      // 并存场景：默认视图只余未废弃的 draft——混合视图下 discarded 被剔除而非整表清空
      const second = (await h.tools.createSpec.execute(
        { slug: 'other-spec', title: '另一规格', goals: validGoals },
        execOf(CWD),
      )) as { spec: { slug: string } }
      expect(second.spec.slug).toBe('other-spec')
      const all = (await h.tools.listSpecs.execute({}, execOf(CWD))) as {
        specs: { slug: string; specStatus: string }[]
      }
      // 默认视图：只含未废弃 spec，discarded 不出现
      expect(all.specs.map((s) => s.slug)).toEqual(['other-spec'])
      const discarded = (await h.tools.listSpecs.execute(
        { status_filter: 'discarded' },
        execOf(CWD),
      )) as { specs: { slug: string; specStatus: string }[] }
      // 显式筛选：只返回废弃 spec
      expect(discarded.specs.map((s) => s.slug)).toEqual(['demo-spec'])
      expect(discarded.specs.every((s) => s.specStatus === 'discarded')).toBe(
        true,
      )
    } finally {
      h.close()
    }
  })
})

describe('删除后三查询面不可达（任务 33，function）', () => {
  it('删除后 list_specs 默认视图与显式全状态筛选均不返回该 slug，query_spec 拒 ERR_SPEC_NOT_FOUND', async () => {
    const h = harness()
    try {
      await createDemo(h)
      await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: 'demo-spec',
        mainRootKey: PROJECT_KEY,
      })

      // list_specs 默认视图：已删 slug 不出现
      const listed = (await h.tools.listSpecs.execute({}, execOf(CWD))) as {
        specs: { slug: string }[]
      }
      expect(listed.specs.map((s) => s.slug)).not.toContain('demo-spec')
      // 最宽可达视图（status_filter=discarded）也不返回——零残留，不是被默认过滤掩盖
      const widest = (await h.tools.listSpecs.execute(
        { status_filter: 'discarded' },
        execOf(CWD),
      )) as { specs: readonly { slug: string }[] }
      expect(widest.specs).toEqual([])

      // query_spec：已删 slug → 失败 DTO ERR_SPEC_NOT_FOUND
      const queried = (await h.tools.querySpec.execute(
        { slug: 'demo-spec' },
        execOf(CWD),
      )) as ForgeToolFailure
      expect(isForgeToolFailure(queried)).toBe(true)
      expect(queried.code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.close()
    }
  })

  // enter_spec 面的删除后不可达断言在 tests/domain-specs/spec-delete-service.test.ts
  //（enter_spec 不在 createSpecTools 组——其存在性校验缝接同一服务读面）。
})
