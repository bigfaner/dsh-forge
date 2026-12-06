// matchAcSettlements 聚合动词测试（plugin-spec/1.6 契约变更）：匹配纯函数四分支
// （归一化命中 / 不命中 / 空集 / 多 AC 混合）+ OR 聚合（fix 补结算不覆写已达成 met）
// + 服务方法接线（每任务最新结算行单源）。
import { beforeEach, describe, expect, it } from 'vitest'
import {
  aggregateAcSettlements,
  normalizeCriterion,
  type AcSettledTask,
} from '../../host/domain/tasks/ac-match.js'
import { createTasksService } from '../../host/domain/tasks/service.js'
import { createTasksHarness, seedTask, type TasksHarness } from './harness.js'

const ref = (slug: string, localId: string) => ({ slug, localId })

const settled = (...items: AcSettledTask[]): AcSettledTask[] => items

describe('normalizeCriterion（trim + 全半角折叠两步归一化）', () => {
  it('全角 ASCII / 表意空格折叠为半角 + 去首尾空白；确定性无子串模糊', () => {
    expect(normalizeCriterion('  ａｐｉ　接口  ')).toBe('api 接口')
    expect(normalizeCriterion('ＡＣ－１：ＵＩ')).toBe('AC-1:UI')
    expect(normalizeCriterion('判据')).toBe(normalizeCriterion(' 判据 '))
    // 折叠只做宽度归一，不删除/合并内部空白——精确相等语义
    expect(normalizeCriterion('a  b')).not.toBe(normalizeCriterion('ab'))
  })
})

describe('aggregateAcSettlements（匹配纯函数四分支 + OR 聚合）', () => {
  it('分支一：归一化命中——全角判据命中半角结算行，met/evidence 回带', () => {
    const r = aggregateAcSettlements(
      ['ａｐｉ 接口'],
      settled({
        taskRef: ref('alpha', '1'),
        acResults: [
          { criterion: 'api 接口', met: true, evidence: 'tests/api.test.ts' },
        ],
      }),
    )
    expect(r.matches).toEqual([
      {
        criterion: 'ａｐｉ 接口',
        met: true,
        evidence: 'tests/api.test.ts',
        taskRefs: [ref('alpha', '1')],
      },
    ])
    expect(r.unmatched).toEqual([])
  })

  it('分支二：不命中——转述漂移（非逐字）判 unmet 并入 unmatched；子串不算命中', () => {
    const r = aggregateAcSettlements(
      ['判据 A'],
      settled({
        taskRef: ref('alpha', '1'),
        acResults: [{ criterion: '判据 A（改写）', met: true }],
      }),
    )
    expect(r.matches[0]).toMatchObject({
      criterion: '判据 A',
      met: false,
      taskRefs: [],
    })
    expect(r.unmatched).toEqual(['判据 A'])
    // 无子串模糊：结算行文本是查询判据的超集，仍不命中
    const r2 = aggregateAcSettlements(
      ['api'],
      settled({
        taskRef: ref('alpha', '1'),
        acResults: [{ criterion: 'api 接口', met: true }],
      }),
    )
    expect(r2.matches[0]).toMatchObject({ met: false })
    expect(r2.unmatched).toEqual(['api'])
  })

  it('分支三：空集——零结算数据全判 unmet，unmatched = 全部判据', () => {
    const r = aggregateAcSettlements(['判据一', '判据二'], settled())
    expect(r.matches).toEqual([
      { criterion: '判据一', met: false, taskRefs: [] },
      { criterion: '判据二', met: false, taskRefs: [] },
    ])
    expect(r.unmatched).toEqual(['判据一', '判据二'])
  })

  it('分支四：多 AC 混合——命中 met / 命中 unmet / 漂移三态并存，matches 与 criteria 等长同序', () => {
    const r = aggregateAcSettlements(
      ['判据一', '判据二', '判据三'],
      settled({
        taskRef: ref('alpha', '1'),
        acResults: [
          { criterion: '判据一', met: true, evidence: 'a.test.ts' },
          { criterion: '判据二', met: false },
        ],
      }),
    )
    expect(r.matches.map((m) => m.criterion)).toEqual([
      '判据一',
      '判据二',
      '判据三',
    ])
    expect(r.matches[0]).toMatchObject({
      met: true,
      evidence: 'a.test.ts',
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.matches[1]).toMatchObject({
      met: false,
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.matches[2]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.unmatched).toEqual(['判据二', '判据三'])
  })

  it('OR 聚合：多 task 同判据任一 met 即 met——fix 补结算 met=false 不覆写其它 task 已达成 met', () => {
    const r = aggregateAcSettlements(
      ['判据一'],
      settled(
        {
          taskRef: ref('alpha', '1'),
          acResults: [
            { criterion: '判据一', met: true, evidence: 'fix 前已达' },
          ],
        },
        {
          taskRef: ref('fix-1', '1'),
          acResults: [{ criterion: '判据一', met: false }],
        },
      ),
    )
    expect(r.matches[0]).toMatchObject({
      criterion: '判据一',
      met: true,
      evidence: 'fix 前已达',
    })
    expect(r.matches[0]!.taskRefs).toEqual([
      ref('alpha', '1'),
      ref('fix-1', '1'),
    ])
    expect(r.unmatched).toEqual([])
  })

  it('criteria 空集 = 空 DTO（零查询语义）', () => {
    expect(
      aggregateAcSettlements(
        [],
        settled({
          taskRef: ref('a', '1'),
          acResults: [{ criterion: 'x', met: true }],
        }),
      ),
    ).toEqual({
      matches: [],
      unmatched: [],
    })
  })
})

/**
 * §2.1 对齐矩阵（t1）：相等优先；前缀 ≥60%（归一化后长度）；最长前缀；
 * 并列取与结算项同下标的判据；空项不可对齐。
 */
describe('对齐规则 §2.1（相等优先 / 前缀 ≥60% / 最长前缀 / 位置仲裁 / 空项）', () => {
  it('相等优先于前缀：结算项归一化后与判据甲相等，即使也是判据乙（更长）的合法前缀，也对齐判据甲', () => {
    const criteria = ['保存配置', '保存配置并重启服务']
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        // 结算项在第 1 位（下标仲裁会偏向判据乙）——相等优先必须压过位置仲裁
        acResults: [
          { criterion: '无关项', met: true },
          { criterion: '保存配置', met: true, evidence: 'eq' },
        ],
      }),
    )
    expect(r.matches[0]).toMatchObject({
      criterion: '保存配置',
      met: true,
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.matches[1]).toMatchObject({
      criterion: '保存配置并重启服务',
      met: false,
      taskRefs: [],
    })
    expect(r.unmatched).toEqual(['保存配置并重启服务'])
  })

  it('句末「。」丢失：结算项是判据去掉句号的真前缀且 ≥60%，可对齐（met）', () => {
    const criteria = ['导出报表为 PDF。']
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [
          { criterion: '导出报表为 PDF', met: true, evidence: 'doc' },
        ],
      }),
    )
    expect(r.matches[0]).toMatchObject({
      met: true,
      evidence: 'doc',
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.unmatched).toEqual([])
  })

  it('前缀恰为 60% 对齐、略低于 60% 不对齐（长度按归一化后计算）', () => {
    const criteria = ['ABCDEFGHIJ', 'KLMNOPQRST']
    const r = aggregateAcSettlements(
      criteria,
      settled(
        {
          taskRef: ref('alpha', '1'),
          definitionCriteria: criteria,
          acResults: [{ criterion: 'ABCDEF', met: true }],
        }, // 6/10 = 60% 含等于
        {
          taskRef: ref('beta', '1'),
          definitionCriteria: criteria,
          acResults: [{ criterion: 'KLMNO', met: true }],
        }, // 5/10 < 60%
      ),
    )
    expect(r.matches[0]).toMatchObject({
      met: true,
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.matches[1]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.unmatched).toEqual(['KLMNOPQRST'])
  })

  it('全角判据折叠后的长度口径：半角结算项折叠后才成前缀，长度按折叠后计算', () => {
    const criteria = ['ＡＢＣＤＥＦＧＨＩＪ'] // 折叠后 "ABCDEFGHIJ"，长 10
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [{ criterion: 'ABCDEF', met: true }],
      }),
    )
    expect(r.matches[0]).toMatchObject({ met: true })
    const r2 = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [{ criterion: 'ABCDE', met: true }],
      }),
    )
    expect(r2.matches[0]).toMatchObject({ met: false })
    expect(r2.unmatched).toEqual(['ＡＢＣＤＥＦＧＨＩＪ'])
  })

  it('多判据同时可前缀命中必构成互为前缀对 → 前缀对齐整体禁用，「最长前缀仲裁」不可达（§2.1 第 4 步覆盖）', () => {
    const criteria = [
      '保存用户设置并重新加载页面',
      '保存用户设置并重新加载页面时提示成功',
    ]
    const item = '保存用户设置并重新加载页面时提示' // 对甲乙均为合法前缀，但甲是乙的真前缀 → 该任务只走相等
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [{ criterion: item, met: true }],
      }),
    )
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.matches[1]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.unmatched).toEqual(criteria)
  })

  it('前缀并列取下标与结算项下标相同的判据：等长前缀双候选，结算项在下标 1 → 对齐判据乙', () => {
    const criteria = ['确认测试通过并生成报告', '确认测试通过并修复缺陷']
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [
          { criterion: '其他事项', met: true },
          { criterion: '确认测试通过并', met: true },
        ], // 结算项下标 1
      }),
    )
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.matches[1]).toMatchObject({
      met: true,
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.unmatched).toEqual(['确认测试通过并生成报告'])
  })

  it('归一化后为空的结算项不可对齐（全角空格 / 纯空白）', () => {
    const criteria = ['判据甲']
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: criteria,
        acResults: [{ criterion: '　', met: true }],
      }),
    )
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.unmatched).toEqual(['判据甲'])
  })
})

/**
 * §2.1 对齐规则 B（t2）：互为前缀禁用（任务级，只走相等）；空项不参与投影。
 */
describe('对齐规则 §2.1（互为前缀禁用 / 空项不参与投影）', () => {
  const pairCriteria = ['保存配置', '保存配置并重启服务']

  it('判据集含互为前缀对：合法前缀结算项（≥60%）判不可对齐——不进任何判据的 taskRefs', () => {
    const r = aggregateAcSettlements(
      pairCriteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: pairCriteria,
        acResults: [{ criterion: '保存配置并', met: true }],
      }), // 5/9 ≥60%，若无禁用会前缀命中
    )
    expect(r.matches[0]).toMatchObject({
      criterion: '保存配置',
      met: false,
      taskRefs: [],
    })
    expect(r.matches[1]).toMatchObject({
      criterion: '保存配置并重启服务',
      met: false,
      taskRefs: [],
    })
    expect(r.unmatched).toEqual(pairCriteria)
  })

  it('互为前缀对只禁前缀对齐，相等仍命中', () => {
    const r = aggregateAcSettlements(
      pairCriteria,
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: pairCriteria,
        acResults: [
          { criterion: '保存配置并', met: false },
          { criterion: '保存配置', met: true, evidence: 'eq' },
        ],
      }),
    )
    expect(r.matches[0]).toMatchObject({
      met: true,
      evidence: 'eq',
      taskRefs: [ref('alpha', '1')],
    })
    // 「保存配置并」前缀被禁不可对齐 → 不进判据乙的 taskRefs
    expect(r.matches[1]).toMatchObject({ met: false, taskRefs: [] })
    expect(r.unmatched).toEqual(['保存配置并重启服务'])
  })

  it('互为前缀对只影响所在任务：无前缀对的另一任务同形态前缀结算项照常对齐', () => {
    const soloCriteria = ['保存配置并重启服务']
    const item = '保存配置并重启' // 对 soloCriteria 是真前缀（6/9 = 66% ≥60%）
    const r = aggregateAcSettlements(
      soloCriteria,
      settled(
        {
          taskRef: ref('alpha', '1'),
          definitionCriteria: pairCriteria,
          acResults: [{ criterion: item, met: true }],
        }, // 所在任务判据集含前缀对 → 禁
        {
          taskRef: ref('beta', '1'),
          definitionCriteria: soloCriteria,
          acResults: [{ criterion: item, met: true }],
        }, // 无前缀对 → 前缀对齐照常
      ),
    )
    expect(r.matches[0]).toMatchObject({
      met: true,
      taskRefs: [ref('beta', '1')],
    }) // alpha 未进 taskRefs
  })

  it('空串与纯标点结算项均不可对齐，不进任何判据的 taskRefs（聚合照常）', () => {
    const r = aggregateAcSettlements(
      ['判据甲'],
      settled({
        taskRef: ref('alpha', '1'),
        definitionCriteria: ['判据甲'],
        acResults: [
          { criterion: '', met: true },
          { criterion: '。。。', met: true },
          { criterion: '判据甲', met: true, evidence: 'ok' },
        ],
      }),
    )
    expect(r.matches[0]).toMatchObject({
      criterion: '判据甲',
      met: true,
      evidence: 'ok',
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.unmatched).toEqual([])
  })
})

describe('service.matchAcSettlements（服务接线——每任务最新结算行单源）', () => {
  let h: TasksHarness
  beforeEach(() => {
    h = createTasksHarness()
  })

  it('按 projectKey 聚合：每 task 取最新一行判 met；跨 project 隔离', async () => {
    const t1 = seedTask(h, 'alpha', '1', { status: 'completed' })
    seedTask(h, 'beta', '1', { status: 'completed' })
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    // 造结算：直接写 task_settlements（harness 无结算种子助手——repo append 最短径）
    const { createSettlementRepo } = await import(
      '../../host/db/repositories/settlement-repo.js'
    )
    const repo = createSettlementRepo(h.db)
    repo.appendSettlement({
      taskId: t1,
      result: 'success',
      acResults: [{ criterion: '判据一', met: true }],
      evidence: { summary: 's' },
      createdAt: '2026-01-01T00:00:00.000Z',
    })

    const r = await svc.matchAcSettlements(h.projectKey, ['判据一', '漂移判据'])
    expect(r.matches[0]).toMatchObject({
      criterion: '判据一',
      met: true,
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.unmatched).toEqual(['漂移判据'])
    // 跨 project 零数据
    const other = await svc.matchAcSettlements('other-project', ['判据一'])
    expect(other.matches[0]).toMatchObject({ met: false, taskRefs: [] })
  })

  it('容器限域（bug 4bbe41e3）：containerSlugs 在场 → 只聚合该容器任务结算，跨容器同文本判据不串 met', async () => {
    const tA = seedTask(h, 'spec-a', '1', { status: 'completed' })
    seedTask(h, 'spec-b', '1', { status: 'completed' }) // 同文本判据但未结算/未做
    const { createSettlementRepo } = await import(
      '../../host/db/repositories/settlement-repo.js'
    )
    createSettlementRepo(h.db).appendSettlement({
      taskId: tA,
      result: 'success',
      acResults: [{ criterion: '同文本判据', met: true }],
      evidence: { summary: 's' },
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    // 限域 spec-b：spec-a 的结算不串入 → unmet
    const scopedB = await svc.matchAcSettlements(
      h.projectKey,
      ['同文本判据'],
      ['spec-b'],
    )
    expect(scopedB.matches[0]).toMatchObject({
      criterion: '同文本判据',
      met: false,
      taskRefs: [],
    })
    expect(scopedB.unmatched).toEqual(['同文本判据'])
    // 限域 spec-a：本容器结算命中 → met
    const scopedA = await svc.matchAcSettlements(
      h.projectKey,
      ['同文本判据'],
      ['spec-a'],
    )
    expect(scopedA.matches[0]).toMatchObject({
      criterion: '同文本判据',
      met: true,
      taskRefs: [ref('spec-a', '1')],
    })
    // 缺省（第三参缺席）= 旧口径全容器聚合（向后兼容）
    const unscoped = await svc.matchAcSettlements(h.projectKey, ['同文本判据'])
    expect(unscoped.matches[0]).toMatchObject({ met: true })
  })
})

/**
 * t3：matchAcSettlements 用任务定义判据（task_tasks.ac_json）+ §2.1 对齐函数聚合；
 * 任务查询 AC 进度读面（latestSettlementsByTask → typert acProgressOf、queryTask
 * latestSettlement.acResults）与 spec 投影走同一对齐函数；前缀命中发 aligned-by-prefix
 * 诊断事件（经注入 onDiag 捕获，投影照常）。
 */
describe('t3 对齐接线（任务定义判据单源 + 进度读面同源 + 前缀诊断）', () => {
  let h: TasksHarness
  beforeEach(() => {
    h = createTasksHarness()
  })

  /** 种带定义判据的任务 + 写一条结算（repo append 最短径） */
  async function seedWithSettlement(
    slug: string,
    localId: string,
    definition: readonly string[],
    acResults: readonly {
      criterion: string
      met: boolean
      evidence?: string
    }[],
  ): Promise<string> {
    const taskId = seedTask(h, slug, localId, {
      status: 'completed',
      acJson: JSON.stringify(definition),
    })
    const { createSettlementRepo } = await import(
      '../../host/db/repositories/settlement-repo.js'
    )
    createSettlementRepo(h.db).appendSettlement({
      taskId,
      result: 'success',
      acResults: acResults.map((r) => ({ ...r })),
      evidence: { summary: 's' },
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    return taskId
  }

  it('matchAcSettlements 用任务定义判据对齐：句末「。」丢失结算项前缀命中投影 met（不依赖聚合入参判据）', async () => {
    await seedWithSettlement(
      'alpha',
      '1',
      ['导出报表为 PDF。'],
      [{ criterion: '导出报表为 PDF', met: true, evidence: 'doc' }],
    )
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    const r = await svc.matchAcSettlements(h.projectKey, [
      '无关判据',
      '导出报表为 PDF。',
    ])
    // 对齐目标 = 任务定义判据（ac_json），命中经 rowKeys 归一化落到聚合判据行
    expect(r.matches[0]).toMatchObject({
      criterion: '无关判据',
      met: false,
      taskRefs: [],
    })
    expect(r.matches[1]).toMatchObject({
      criterion: '导出报表为 PDF。',
      met: true,
      evidence: 'doc',
      taskRefs: [ref('alpha', '1')],
    })
    expect(r.unmatched).toEqual(['无关判据'])
  })

  it('投影与进度读面同源：同一前缀结算项在 latestSettlementsByTask 投影为对齐后逐条状态', async () => {
    await seedWithSettlement(
      'alpha',
      '1',
      ['判据甲。', '判据乙'],
      [
        { criterion: '判据甲', met: true, evidence: 'e1' }, // 前缀命中（句末「。」丢失）
        { criterion: '转述：乙判据照办', met: true }, // 不可对齐——不参与进度
      ],
    )
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    const rows = await svc.latestSettlementsByTask(h.projectKey, ['alpha'])
    expect(rows).toHaveLength(1)
    // 对齐投影：criterion = 任务定义判据原文；不可对齐项不产生行
    expect(rows[0]!.acResults).toEqual([
      { criterion: '判据甲。', met: true, evidence: 'e1' },
      { criterion: '判据乙', met: false },
    ])
  })

  it('queryTask latestSettlement.acResults 与投影同源：前缀命中对齐到定义判据原文', async () => {
    await seedWithSettlement(
      'alpha',
      '1',
      ['保存配置。'],
      [{ criterion: '保存配置', met: true, evidence: 'eq-ok' }],
    )
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    const r = await svc.queryTask({
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: '1' },
    })
    expect(r.latestSettlement?.acResults).toEqual([
      { criterion: '保存配置。', met: true, evidence: 'eq-ok' },
    ])
  })

  it('前缀命中发 aligned-by-prefix 诊断事件（经注入 onDiag 捕获；payload 带 slug/localId/判据与结算项原文）；相等命中零事件', async () => {
    await seedWithSettlement(
      'alpha',
      '1',
      ['判据甲。', '判据乙'],
      [
        { criterion: '判据甲', met: true }, // 前缀命中 → 事件
        { criterion: '判据乙', met: true }, // 相等命中 → 零事件
      ],
    )
    const diags: { level: string; event: string; [k: string]: unknown }[] = []
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
      onDiag: (p) => diags.push(p as { level: string; event: string }),
    })
    await svc.matchAcSettlements(h.projectKey, ['判据甲。', '判据乙'])
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({
      level: 'info',
      event: 'aligned-by-prefix',
      slug: 'alpha',
      localId: '1',
      criterion: '判据甲。',
      settledCriterion: '判据甲',
    })
    // 投影照常：前缀命中的判据仍 met
    const r = await svc.matchAcSettlements(h.projectKey, ['判据甲。'])
    expect(r.matches[0]).toMatchObject({ met: true })
  })

  it('进度读面前缀命中同样发事件且投影照常；onDiag 缺席静默降级不抛', async () => {
    await seedWithSettlement(
      'alpha',
      '1',
      ['判据甲。'],
      [{ criterion: '判据甲', met: true }],
    )
    const diags: { event: string }[] = []
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
      onDiag: (p) => diags.push(p as { event: string }),
    })
    const rows = await svc.latestSettlementsByTask(h.projectKey, ['alpha'])
    expect(rows[0]!.acResults).toEqual([{ criterion: '判据甲。', met: true }])
    expect(diags.map((d) => d.event)).toEqual(['aligned-by-prefix'])
    // onDiag 缺席：投影照常零抛（兜底纪律——无缝静默降级）
    const bare = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    const rows2 = await bare.latestSettlementsByTask(h.projectKey, ['alpha'])
    expect(rows2[0]!.acResults).toEqual([{ criterion: '判据甲。', met: true }])
  })
})

/**
 * t11（ac-projection-alignment-and-review §2.3）：复核记录是该任务最新结算行——spec 投影
 * （matchAcSettlements）与进度读面（latestSettlementsByTask）均按复核追加行计算。
 * 服务面本就取链内最新行（settlement-repo 排序锚末位），无需改动——用例钉住该口径。
 */
describe('t11 复核投影（复核记录 = 该任务最新结算行）', () => {
  let h: TasksHarness
  beforeEach(() => {
    h = createTasksHarness()
  })

  it('review 追加行成为 latestSettlementsByTask/matchAcSettlements 投影源（原行被覆盖）', async () => {
    const taskId = seedTask(h, 'alpha', '1', {
      status: 'completed',
      acJson: JSON.stringify(['判据甲', '判据乙']),
    })
    const { createSettlementRepo } = await import(
      '../../host/db/repositories/settlement-repo.js'
    )
    createSettlementRepo(h.db).appendSettlement({
      taskId,
      result: 'success',
      acResults: [
        { criterion: '判据甲', met: true, evidence: 'w1' },
        { criterion: '判据乙', met: false, evidence: 'w2' },
      ],
      evidence: { summary: 's' },
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    const svc = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '.',
    })
    const review = await svc.reviewTaskAc({
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: '1' },
      results: [
        { criterion: '判据甲', met: true, evidence: 'e1' },
        { criterion: '判据乙', met: true, evidence: 'e2' },
      ],
    })
    expect(review.result).toBe('success')
    // 进度读面按复核行算：acResults = 复核结论、commit_hash 空（review 行）
    const rows = await svc.latestSettlementsByTask(h.projectKey, ['alpha'])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.commitHash).toBeNull()
    expect(rows[0]!.acResults).toEqual([
      { criterion: '判据甲', met: true, evidence: 'e1' },
      { criterion: '判据乙', met: true, evidence: 'e2' },
    ])
    // spec 投影按复核行算：原行 blocked 判据经复核翻绿
    const r = await svc.matchAcSettlements(h.projectKey, ['判据甲', '判据乙'])
    expect(r.matches.map((m) => m.met)).toEqual([true, true])
  })
})
