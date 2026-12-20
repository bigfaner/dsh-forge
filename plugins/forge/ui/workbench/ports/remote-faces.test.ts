import { describe, expect, it } from 'vitest'
import type {
  TaskCard,
  TasksChannelRequests,
} from '@dsh-forge/lib-api/dto/forge'
import type { ListBugsQuery } from '@dsh-forge/lib-api/dto/bugs'
import type { DirFactsQuery } from '@dsh-forge/lib-api/dto/project'
import type { SpecDetailQuery } from '@dsh-forge/lib-api/dto/spec-remote'
import type { WorktreeResolveRequest } from '@dsh-forge/lib-api/dto/worktree'
import type {
  ForgeNamespaceFaceLike,
  ForgeRemoteMethodFn,
  ForgeRemoteRaw,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import { forgePageScopeOf } from '@dsh-forge/lib-ui/rpc-core'
import {
  WORKBENCH_REMOTE_FACE_ANCHOR_KEY,
  createWorkbenchReadFaces,
  installWorkbenchRemoteFace,
  resolveProjectByPath,
  workbenchFaceOf,
  type WorkbenchRemoteFace,
} from './remote-faces.js'

type Envelope = { ok: boolean; value?: ForgeRemoteRaw }

function nsFace(
  methods: Record<string, ForgeRemoteMethodFn>,
): ForgeNamespaceFaceLike {
  return methods
}

function installFace(face: WorkbenchRemoteFace | undefined): void {
  installWorkbenchRemoteFace(() => face)
}

function envelopeOk(value: ForgeRemoteRaw): Envelope {
  return { ok: true, value }
}

describe('workbenchFaceOf（remote 形态归一）', () => {
  it('namespaces 对象形态 → 归一面；空面 = undefined', () => {
    const service = nsFace({ list: async () => undefined })
    const mapped = workbenchFaceOf({
      remote: { namespaces: { forgeSpecs: service } },
    })
    expect(mapped?.forgeSpecs?.list).toBeTypeOf('function')
    expect(workbenchFaceOf({ remote: { namespaces: {} } })).toBeUndefined()
    expect(workbenchFaceOf({})).toBeUndefined()
  })
})

describe('createWorkbenchReadFaces（信封解包 + 映射）', () => {
  it('specs.list 解包 value 直投', async () => {
    const rows = [{ slug: 's1', title: 'T', specStatus: 'draft' }]
    installFace({
      forgeSpecs: nsFace({
        list: async (): Promise<Envelope> => envelopeOk(rows),
      }),
    })
    const faces = createWorkbenchReadFaces()
    await expect(faces.specs.list({ projectId: 'p1' })).resolves.toEqual(rows)
  })

  it('错误信封 = 抛 RpcClientError（诚实失败非静默空态）', async () => {
    installFace({
      forgeSpecs: nsFace({
        list: async (): Promise<Envelope> => ({
          ok: false,
          error: { code: 'internal', message: 'boom' },
        }),
      }),
    })
    const faces = createWorkbenchReadFaces()
    await expect(faces.specs.list({ projectId: 'p1' })).rejects.toThrow('boom')
  })

  it('tasks.graph / reviewTimeline 按宿主出参映射（edges / entries）', async () => {
    installFace({
      forgeTasks: nsFace({
        graph: async (): Promise<Envelope> =>
          envelopeOk({ tasks: [], edges: [{ from: 'a', to: 'b' }] }),
        reviewTimeline: async (): Promise<Envelope> =>
          envelopeOk({ entries: [{ kind: 'task' }] }),
      }),
    })
    const faces = createWorkbenchReadFaces()
    await expect(
      faces.tasks.graph({ projectId: 'p1', slug: 's' }),
    ).resolves.toEqual([{ from: 'a', to: 'b' }])
    await expect(
      faces.tasks.reviewTimeline({ projectId: 'p1', slug: 's' }),
    ).resolves.toEqual({ entries: [{ kind: 'task' }] })
  })

  it('tasks.graph 入参按宿主 wire 形态映射 slug → source{kind:feature,slug}（直投 {projectId,slug} 会被 gateway 边界校验拒绝）', async () => {
    interface GraphWireQuery {
      projectId: string
      source: { kind: 'feature'; slug: string }
    }
    let captured: GraphWireQuery | undefined
    installFace({
      forgeTasks: nsFace({
        graph: async (q: GraphWireQuery): Promise<Envelope> => {
          captured = q
          return envelopeOk({ tasks: [], edges: [] })
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.tasks.graph({ projectId: 'p1', slug: 'my-spec' })
    expect(captured).toEqual({
      projectId: 'p1',
      source: { kind: 'feature', slug: 'my-spec' },
    })
  })
  it('tasks.list 入参按宿主 wire 形态映射 slug → source{kind:feature,slug}（slug 直投被宿主边界剥离——真实登记册 1053 任务全量回，详情装配逐任务 detail 风暴致详情页整页空白）', async () => {
    interface ListWireQuery {
      projectId: string
      source?: { kind: 'feature'; slug: string }
    }
    const realCard: TaskCard = {
      taskId: 't1',
      slug: 'code-clean-m10-spec',
      localId: '1',
      title: '规格任务',
      taskType: 'impl',
      taskStatus: 'pending',
      prerequisites: [],
      sessionCount: 0,
      containerSlug: 'code-clean-m10-spec',
    }
    let captured: ListWireQuery | undefined
    installFace({
      forgeTasks: nsFace({
        list: async (q: ListWireQuery): Promise<Envelope> => {
          captured = q
          return envelopeOk(
            q.source === undefined ? [realCard, realCard] : [realCard],
          )
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    const rows = await faces.tasks.list({
      projectId: 'p1',
      slug: 'code-clean-m10-spec',
    })
    expect(captured).toEqual({
      projectId: 'p1',
      source: { kind: 'feature', slug: 'code-clean-m10-spec' },
    })
    expect(rows).toHaveLength(1)
  })
  it('follow 流逐帧透传（tick 形态——宿主半 Envelope 帧 seq 直投）', async () => {
    installFace({
      forgeSpecs: nsFace({
        follow: (): AsyncIterable<ForgeRemoteRaw> =>
          (async function* () {
            yield { seq: 1, snapshot: { cards: [] } }
          })(),
      }),
    })
    const faces = createWorkbenchReadFaces()
    const ticks: Array<number | undefined> = []
    for await (const tick of faces.specs.follow({ projectId: 'p1' })) {
      ticks.push(tick.seq)
      break
    }
    expect(ticks).toEqual([1])
  })

  it('follow 流帧缺 seq = tick 无 seq 键（帧到即重取语义不变）', async () => {
    installFace({
      forgeSpecs: nsFace({
        follow: (): AsyncIterable<ForgeRemoteRaw> =>
          (async function* () {
            yield { snapshot: { cards: [] } }
          })(),
      }),
    })
    const faces = createWorkbenchReadFaces()
    for await (const tick of faces.specs.follow({ projectId: 'p1' })) {
      expect(tick).toEqual({})
      break
    }
  })

  it('face 缺席 = 调用期抛错（诚实降级，静默空态禁止）', async () => {
    installFace(undefined)
    delete forgePageScopeOf()[WORKBENCH_REMOTE_FACE_ANCHOR_KEY]
    const faces = createWorkbenchReadFaces()
    await expect(faces.specs.list({ projectId: 'p1' })).rejects.toThrow()
    await expect(faces.projects.list()).rejects.toThrow()
  })
})

describe('wire 入参契约镜像（客户端映射产出 ↔ 宿主 @Remote 入参类型同源钉住）', () => {
  it('forgeTasks.list wire = TasksChannelRequests[list] 契约逐字段（source{kind:feature,slug}——bug 家族 553ec45a 客户端对端）', async () => {
    const contract: TasksChannelRequests['list'] = {
      projectId: 'p1',
      source: { kind: 'feature', slug: 'spec-a' },
    }
    let captured: TasksChannelRequests['list'] | undefined
    installFace({
      forgeTasks: nsFace({
        list: async (q: TasksChannelRequests['list']): Promise<Envelope> => {
          captured = q
          return envelopeOk([])
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.tasks.list({ projectId: 'p1', slug: 'spec-a' })
    expect(captured?.projectId).toBe(contract.projectId)
    expect(captured?.source?.kind).toBe(contract.source?.kind)
    expect(captured?.source?.slug).toBe(contract.source?.slug)
    expect(captured).toEqual(contract)
  })

  it('forgeTasks.graph wire satisfies TaskGraphQuery（source 必填 ContainerRef）；slug 缺席 fail-loud 不再传空串', async () => {
    let captured: TasksChannelRequests['graph'] | undefined
    installFace({
      forgeTasks: nsFace({
        graph: async (q: TasksChannelRequests['graph']): Promise<Envelope> => {
          captured = q
          return envelopeOk({ tasks: [], edges: [] })
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.tasks.graph({ projectId: 'p1', slug: 'spec-a' })
    expect(captured).toEqual({
      projectId: 'p1',
      source: { kind: 'feature', slug: 'spec-a' },
    })
    await expect(faces.tasks.graph({ projectId: 'p1' })).rejects.toThrow(
      '容器 slug 缺席',
    )
  })

  it('forgeTasks.detail wire = TaskDetailQuery {projectId, taskId}——冗余 slug 键去除（dto/forge.ts TaskDetailQuery 对照）', async () => {
    let captured: TasksChannelRequests['detail'] | undefined
    installFace({
      forgeTasks: nsFace({
        detail: async (
          q: TasksChannelRequests['detail'],
        ): Promise<Envelope> => {
          captured = q
          return envelopeOk({ taskId: 't1', slug: 'spec-a' })
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.tasks.detail({ projectId: 'p1', slug: 'spec-a', taskId: 't1' })
    expect(captured).toEqual({ projectId: 'p1', taskId: 't1' })
    expect('slug' in (captured ?? {})).toBe(false)
  })

  it('forgeSpecs.detail wire satisfies SpecDetailQuery（契约单源 = lib-api dto/spec-remote）', async () => {
    let captured: SpecDetailQuery | undefined
    installFace({
      forgeSpecs: nsFace({
        detail: async (q: SpecDetailQuery): Promise<Envelope> => {
          captured = q
          return envelopeOk({ slug: 'spec-a' })
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.specs.detail({ projectId: 'p1', slug: 'spec-a' })
    expect(captured).toEqual({ projectId: 'p1', slug: 'spec-a' })
  })

  it('forgeBugs.list wire satisfies ListBugsQuery', async () => {
    let captured: ListBugsQuery | undefined
    installFace({
      forgeBugs: nsFace({
        list: async (q: ListBugsQuery): Promise<Envelope> => {
          captured = q
          return envelopeOk([])
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.bugs.list({ projectId: 'p1' })
    expect(captured).toEqual({ projectId: 'p1' })
  })

  it('forgeDirs.facts wire satisfies DirFactsQuery', async () => {
    let captured: DirFactsQuery | undefined
    installFace({
      forgeDirs: nsFace({
        facts: async (q: DirFactsQuery): Promise<Envelope> => {
          captured = q
          return envelopeOk([])
        },
      }),
    })
    const faces = createWorkbenchReadFaces()
    await faces.dirs.facts('p1')
    expect(captured).toEqual({ projectId: 'p1' })
  })

  it('forgeWorktree.resolve wire satisfies WorktreeResolveRequest', async () => {
    let captured: WorktreeResolveRequest | undefined
    installFace({
      forgeWorktree: nsFace({
        resolve: async (q: WorktreeResolveRequest): Promise<Envelope> => {
          captured = q
          return envelopeOk({ resolved: [] })
        },
      }),
    })
    await expect(resolveProjectByPath('C:\\w')).resolves.toBeUndefined()
    expect(captured).toEqual({ paths: ['C:\\w'] })
  })
})
