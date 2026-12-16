// 页面装配场景夹具读面（仅测试目录——替身不进 plugins/forge 产物）：
// 最小三域数据 + 项目跟随面，让 'page' 场景呈现真实块装配与四态降级路径。
// follow 流 = 单帧基线后收束（帧只作失效信号——快照重取共用请求序号守卫）。
import type { WorkbenchHandles } from '../../plugins/forge/ui/workbench/page/data/faces.js'

const SPEC_CARDS = [
  {
    slug: 'forge-workbench-panorama',
    title: '工作台 M2：概览与 Spec 详情',
    specStatus: 'in_progress',
    goalCount: 11,
    acCount: 61,
    updatedAt: '2026-12-16T21:28:35+08:00',
    milestone: {
      title: 'M2 概览与 Spec 详情',
      seq: 2,
      roadmapTitle: 'forge-workbench',
    },
  },
  {
    slug: 'forge-workbench-page-shell',
    title: 'Forge 整页承载骨架',
    specStatus: 'completed',
    goalCount: 4,
    acCount: 12,
    updatedAt: '2026-12-15T10:00:00+08:00',
    milestone: {
      title: 'M1 骨架与布局',
      seq: 1,
      roadmapTitle: 'forge-workbench',
    },
  },
]

export function fixtureHandles(): WorkbenchHandles {
  return {
    diag: (payload) => {
      // 夹具诊断面：经 data-dswf-fixture-diag 锚暴露最近一条（所见即所得）
      if (typeof document !== 'undefined') {
        document
          .querySelectorAll('[data-dswf-fixture-diag]')
          .forEach((el) => el.remove())
        const anchor = document.createElement('div')
        anchor.setAttribute('data-dswf-fixture-diag', payload.event)
        anchor.textContent = `${payload.level}:${payload.event}:${payload.message}`
        document.body.append(anchor)
      }
    },
    projectFollow: {
      current: () => ({ projectId: 'fixture-project' }),
      subscribe: () => () => {},
    },
    projects: {
      list: async () => [{ id: 'fixture-project', name: 'dsh-forge（夹具）' }],
    },
    dirs: {
      facts: async () => [
        { label: '文档位置', path: 'Z:\\fixture\\.forge', reachable: true },
        { label: 'Worktree根目录', path: 'Z:\\fixture\\wt', reachable: true },
        { label: 'forge 根', path: 'Z:\\fixture\\forge', reachable: true },
        { label: '知识库根', path: 'Z:\\missing\\kb', reachable: false },
      ],
    },
    specs: {
      list: async () => SPEC_CARDS,
      roadmaps: async () => [
        {
          slug: 'forge-workbench',
          title: 'Forge 工作台（夹具）',
          roadmapStatus: 'in_progress',
        },
      ],
      roadmapDetail: async (q) => ({
        roadmap: {
          slug: q.slug,
          title: 'Forge 工作台（夹具）',
          brief: '整页工作台：骨架、布局与 M2 全景（夹具）',
          acJson: [
            { id: 'AC-1', criterion: '整页承载骨架（夹具）' },
            { id: 'AC-2', criterion: '四块区位排布（夹具）', address: 'M1' },
          ],
          roadmapStatus: 'in_progress',
        },
        milestones: [
          {
            id: 'fm-1',
            seq: 1,
            title: 'M1 骨架与布局',
            milestoneStatus: 'completed',
          },
          {
            id: 'fm-2',
            seq: 2,
            title: 'M2 概览与 Spec 详情',
            milestoneStatus: 'in_progress',
          },
        ],
      }),
      milestoneDetail: async () => ({
        milestoneId: 'fm-2',
        roadmapSlug: 'forge-workbench',
        milestone: {
          seq: 2,
          title: 'M2 概览与 Spec 详情',
          milestoneStatus: 'in_progress',
        },
        specs: [],
        acAlignment: [
          {
            criterion: '整页承载骨架（夹具）',
            status: 'covered' as const,
            specSlug: 'forge-workbench-panorama',
          },
        ],
      }),
      pendingDecisions: async () => [
        {
          kind: 'roadmap' as const,
          roadmapSlug: 'forge-workbench',
          roadmapTitle: 'Forge 工作台（夹具）',
        },
        {
          kind: 'spec' as const,
          specSlug: 'forge-workbench-milestone-ops',
          specTitle: '里程碑操作（夹具）',
        },
      ],
      docTree: async () => ({
        root: [{ name: 'spec.md', kind: 'file' as const, dangling: false }],
        registered: 1,
        dangling: 0,
        countLabel: '1 篇在册 · 0 篇悬空',
      }),
      detail: async (q) => {
        const card = SPEC_CARDS.find((spec) => spec.slug === q.slug)
        if (card === undefined) throw new Error(`spec 不存在：${q.slug}`)
        return {
          ...card,
          tiers: [] as string[],
          createdAt: '2026-12-14T09:00:00+08:00',
          goals: [
            {
              title: '页面装配',
              acs: [
                { criterion: '四块区位排布（夹具）' },
                { criterion: '服务缺席降级（夹具）' },
              ],
            },
          ],
        }
      },
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield { seq: 0 }
      },
    },
    tasks: {
      list: async () => [],
      graph: async () => [],
      reviewTimeline: async () => ({ entries: [] }),
      checkpointRead: async () => ({
        marks: [],
        metrics: {
          firstPassRate: 0,
          reworkRatio: 0,
          reviewWaves: 0,
          fixDensity: 0,
        },
        counts: { tasks: 0, settled: 0, blocked: 0, bugs: 0 },
      }),
      detail: async () => {
        throw new Error('not used')
      },
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield { seq: 0 }
      },
    },
    bugs: {
      workbenchPage: async () => ({
        total: 0,
        unfilteredTotal: 0,
        rows: [],
        sourceOptions: [],
        stats: {
          recurrenceChains: [],
          pending: {
            unclosed: 0,
            open: 0,
            unresolved: 0,
            recurrenceUnclosed: 0,
          },
          errorTypes: [],
        },
      }),
      list: async () => [],
    },
  }
}
