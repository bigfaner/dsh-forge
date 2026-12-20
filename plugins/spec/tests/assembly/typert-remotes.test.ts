// typert-remotes 单测（forgeSpecs host 半 Typert namespace）：
// ① marker 端点表 pin（remoteMethods 快照 = gateway SRC 发现面的端点真源）；
// ② 根 ctx plugin 注册三态可观测（registered/degraded/pending + absentWhen 就绪门）；
// ③ typed unavailable 降级分层（族缺席 / projectId 未解析——快照族空集、detail·write 族
//    诚实拒绝）；④ 端点族 DTO 形状契约快照（真 in-memory db 服务端到端水化）。
import { afterAll, describe, expect, it, vi } from 'vitest'
import { remoteErrorOf, remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { Context } from '@deepseek-ai/cordis'
import { WorkspaceId, type Workspace } from '@deepseek-ai/dsh-workspace'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SPEC_FOLLOW_INTERVAL_MS,
  ForgeSpecsRemote,
  forgeProjectsIdentityOf,
  registerSpecTypertRemotes,
  unavailableMessage,
  type ForgeProjectsIdentityCtxFace,
  type ForgeSpecRemoteDeps,
  type ForgeWorktreesFamilyFace,
  type TypertAssemblyCtxFace,
} from '../../host/assembly/typert-remotes.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import { SpecRepo } from '../../host/db/repositories/spec-repo.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import {
  projectKeyOf as deriveProjectKey,
  resolveProjectKey,
} from '@dsh-forge/lib-path'
import {
  createForgeToolServices,
  type ForgeToolServices,
} from '../../host/domain/specs/tool-service.js'
import type { ForgeTasksContainerCardsFace } from '../../host/assembly/task-cards-face.js'
import { stubSpecsService, stubTaskCard } from '../support/index.js'

type FollowFrameOf<T> = T extends AsyncIterable<infer F> ? F : never
type FollowFrame = FollowFrameOf<ReturnType<ForgeSpecsRemote['follow']>>

/** lazy() 就绪依赖面（tools/uiTools 种子恒注入——非可选窄面供调用点直取） */
type ReadyDeps = ForgeSpecRemoteDeps & {
  tools: () => ForgeToolServices
  uiTools: () => ForgeToolServices
}

interface ProjectsPortFace {
  getProject(id: string): Promise<{ wsPath: string } | null>
}
type ProjectsPortSeam = ProjectsPortFace | (() => ProjectsPortFace)

/** 接口级替身：恒回空卡清单的任务卡守卫缝（无任务容器放行形态——域删除测试同径） */
function emptyCardsFace(): ForgeTasksContainerCardsFace {
  return { listTasks: () => Promise.resolve([]) }
}

/** marker 端点表投影（method/exportName/mode 快照——gateway SRC 端点真源） */
function endpointsOf(service: ForgeSpecsRemote): string[] {
  return remoteMethods(service).map(
    (m) =>
      `${m.method}${m.exportName !== undefined ? `>${m.exportName}` : ''}${m.mode !== undefined ? `:${m.mode}` : ''}`,
  )
}

/**
 * typed 失败断言（官方 remoteErrorOf 结构判据钉——isDSHRemoteError === true + code string，
 * 与 gateway rpcFailure 折叠判据同源）。typedFailure 退化为普通 Error 带 code 属性时在此必红
 * （真机 gateway 只对标记命中折叠 code，其余折 gateway/internal——结构标记不可再失守）。
 */
async function failureOf<T>(
  run: () => Promise<T>,
): Promise<{ code: string; message?: string }> {
  try {
    await run()
  } catch (cause) {
    const failure = remoteErrorOf(cause)
    if (failure === undefined) {
      throw new Error(
        `期望官方 isDSHRemoteError 结构标记的 RemoteError，实得：${String(cause)}`,
      )
    }
    return { code: failure.code, message: failure.message }
  }
  throw new Error('期望 typed 失败抛出，实得成功返回')
}

function fakeCtx(): Context {
  // 真实 cordis ctx（TypertRemoteService 构造期 super(ctx, key) 走 reflect.provide）
  return new Context()
}

/**
 * v3 迁移落库前 DDL CHECK 拒收 discarded 行（update-transition.test.ts 先例）——
 * 测试侧组合根注入覆写 list 的种子 repo：命中 slug 现值改 discarded，其余读法同真 repo
 * （过滤语义忠实：按传入 statusFilter 收窄），触达服务层默认过滤的判定面。
 */
class DiscardedSeededSpecsRepo extends SpecRepo {
  constructor(
    db: SpecAssembly['db']['db'],
    tables: SpecAssembly['db']['tables'],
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

/** 根 ctx plugin 捕获替身（plugin 挂载记录——注册门 = absentWhen） */
function captureFace(): {
  face: TypertAssemblyCtxFace
  mounted: { name: string; scope: Context }[]
} {
  const mounted: { name: string; scope: Context }[] = []
  const face: TypertAssemblyCtxFace = {
    plugin(options: { name: string; apply: (scope: Context) => void }) {
      const scope = new Context()
      mounted.push({ name: options.name, scope })
      options.apply(scope)
      return scope
    },
  }
  return { face, mounted }
}

describe('端点面 pin（forgeSpecs host 半——gateway SRC 端点真源）', () => {
  it('十五端点：M3 六端点零改 + deleteSpec 删除端点（架构 §8.1）+ M4a 五端点 + M2 工作台读面三端点（milestoneDetail/docTree/pendingDecisions）+ follow mode:stream', () => {
    const svc = new ForgeSpecsRemote(fakeCtx(), {})
    expect(endpointsOf(svc)).toEqual([
      'list',
      'detail',
      'query',
      'projection',
      'transition',
      'deleteSpec',
      'roadmaps',
      'roadmapDetail',
      'milestoneDetail',
      'pendingDecisions',
      'docTree',
      'roadmapMutate',
      'goalBoard',
      'goalReviewMutate',
      'follow:stream',
    ])
  })

  it('follow 重估间隔常量 pin（轮询节拍单源）', () => {
    expect(SPEC_FOLLOW_INTERVAL_MS).toBe(3_000)
  })

  it('typed unavailable message 模板 pin（实现与测试同引单源）', () => {
    expect(unavailableMessage('list', 'specs')).toBe(
      'forge.specs list unavailable（本宿主缺 specs 域服务面）',
    )
  })
})

describe('registerSpecTypertRemotes（根 ctx plugin 注册三态可观测）', () => {
  it('注册态：specs 服务在场 → plugin 挂根 ctx（registered=[forgeSpecs]，name 带 spec- 前缀）', () => {
    const { face, mounted } = captureFace()
    const result = registerSpecTypertRemotes(face, {
      specs: () => stubSpecsService(),
    })
    expect(result.registered).toEqual(['forgeSpecs'])
    expect(result.degraded).toEqual([])
    expect(result.pending).toEqual([])
    expect(mounted.map((m) => m.name)).toEqual(['spec-typert-forgeSpecs'])
  })

  it('缺席降级态：specs 域服务缺席（absentWhen 命中）→ degraded=[forgeSpecs]，零挂载', () => {
    const { face, mounted } = captureFace()
    const diag = vi.fn()
    const result = registerSpecTypertRemotes(face, { diag })
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['forgeSpecs'])
    expect(mounted).toHaveLength(0)
    expect(diag).toHaveBeenCalledWith(expect.stringContaining('注册完成'))
  })

  it('根 ctx 取法走符号键（Symbol.for("cordis.root")）——ctx 属性取根在 cordis 1.1.0 inject 门控下抛错（bug 2801eeeb 同族复发）', () => {
    const mounted: { name: string; scope: Context }[] = []
    const rootFace: TypertAssemblyCtxFace = {
      plugin(options: { name: string; apply: (scope: Context) => void }) {
        const scope = new Context()
        mounted.push({ name: options.name, scope })
        options.apply(scope)
        return scope
      },
    } as TypertAssemblyCtxFace
    const face = { [Symbol.for('cordis.root')]: rootFace }
    const result = registerSpecTypertRemotes(face as TypertAssemblyCtxFace, {
      specs: () => stubSpecsService(),
    })
    expect(result.registered).toEqual(['forgeSpecs'])
    expect(mounted.map((m) => m.name)).toEqual(['spec-typert-forgeSpecs'])
  })

  it('ctx.plugin 缺席（非 cordis 宿主）→ assembly 降级 + 诊断留痕', () => {
    const diag = vi.fn()
    const result = registerSpecTypertRemotes({}, { diag })
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['assembly'])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('ctx.plugin 缺席'),
    )
  })

  it('注册门 = absentWhen（specs 域服务就绪判定）——域服务未就绪零注册、pending 恒空、inject 缝退役后自身服务键零引用', () => {
    const { face, mounted } = captureFace()
    const result = registerSpecTypertRemotes(face, {})
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['forgeSpecs'])
    expect(result.pending).toEqual([])
    expect(mounted).toHaveLength(0)
  })

  it('域服务就绪 → host.plugin 注册一次，apply 回调可触发（控制器 mount 落 scope）', () => {
    const pluginCalls: string[] = []
    const appliedScopes: Context[] = []
    const face = {
      plugin(options: { name: string; apply: (scope: Context) => void }) {
        pluginCalls.push(options.name)
        const scope = new Context()
        appliedScopes.push(scope)
        options.apply(scope)
        return scope
      },
    } as TypertAssemblyCtxFace
    const result = registerSpecTypertRemotes(face, {
      specs: () => stubSpecsService(),
    })
    expect(result.registered).toEqual(['forgeSpecs'])
    expect(pluginCalls).toEqual(['spec-typert-forgeSpecs'])
    expect(appliedScopes).toHaveLength(1) // 注册回调被触发一次
  })

  it('注册后自探针：selfProbe 在场 + registered → 直探 forgeSpecs/list 一次（ok/失败各落诊断）', async () => {
    const diag = vi.fn()
    const selfProbe = vi.fn<(ns: string, method: string) => Promise<void>>()
    selfProbe.mockResolvedValueOnce(undefined)
    const cap = captureFace()
    registerSpecTypertRemotes(cap.face, {
      specs: () => stubSpecsService(),
      selfProbe,
      diag,
    })
    await vi.waitFor(() => {
      expect(selfProbe).toHaveBeenCalledWith('forgeSpecs', 'list')
      expect(diag).toHaveBeenCalledWith(
        expect.stringContaining('注册后自探针 ok'),
      )
    })
    const selfProbe2 = vi.fn<(ns: string, method: string) => Promise<void>>()
    selfProbe2.mockRejectedValueOnce(new Error('typertGateway 服务缺席'))
    const diag2 = vi.fn()
    registerSpecTypertRemotes(captureFace().face, {
      specs: () => stubSpecsService(),
      selfProbe: selfProbe2,
      diag: diag2,
    })
    await vi.waitFor(() => {
      expect(diag2).toHaveBeenCalledWith(
        expect.stringContaining('注册后自探针失败'),
      )
    })
  })

  it('自探针缺席缝 / forgeSpecs 降级 → 不触发直探（零调用）', async () => {
    const selfProbe = vi.fn<(ns: string, method: string) => Promise<void>>()
    // 降级腿：specs 域服务缺席（absentWhen 命中）→ degraded，零直探
    registerSpecTypertRemotes(captureFace().face, { selfProbe })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(selfProbe).not.toHaveBeenCalled()
  })
})

// ── 端到端契约快照（真 in-memory db 服务 → host 半 DTO 单点水化）──
// fixture 提升模块级（六端点 + 五端点两共用——同一 db 种子面）

let tempRoot: string
let services: SpecAssembly

const lazy = (() => {
  let ready: { cwd: string; deps: ReadyDeps } | undefined
  return () => {
    if (ready === undefined) {
      tempRoot = mkdtempSync(join(tmpdir(), 'spec-typert-'))
      const ws = join(tempRoot, 'ws-demo')
      mkdirSync(ws, { recursive: true })
      services = assembleSpecServices({
        home: tempRoot,
        dbFile: ':memory:',
        resolveWsPath: () => ws,
      })!
      services.specs.createSpec({
        cwd: ws,
        slug: 'alpha',
        title: 'Alpha Spec',
        tiers: ['api'],
        goals: [
          { title: 'G1', brief: '首个目标', acs: ['AC one', 'AC two'] },
          { title: 'G2', acs: ['AC three'] },
        ],
        docRelPath: '.forge/specs/alpha/spec.md',
        docContent: '# alpha\n',
      })
      writeFileSync(
        join(ws, '.forge', 'specs', 'alpha', 'spec.md'),
        '# alpha\n',
      )
      services.specs.createSpec({
        cwd: ws,
        slug: 'beta',
        title: 'Beta Spec',
        tiers: [],
        goals: [{ title: 'B1', acs: ['AC b1'] }],
        docRelPath: '.forge/specs/beta/spec.md',
      })
      // 悬空态：登记在库后移除文档文件（db 行在文件缺失——只读降级语义）
      rmSync(join(ws, '.forge', 'specs', 'beta', 'spec.md'))
      // 清单序锚（状态序 + updatedAt 降序）：钉定 updated_at 使 beta（新）在 alpha（旧）前，与种子写入的真实时钟解耦
      const pinUpdatedAt = services.db.db.prepare(
        `UPDATE spec_specs SET updated_at = ? WHERE slug = ?`,
      )
      pinUpdatedAt.run('2026-01-01T00:00:00.000Z', 'alpha')
      pinUpdatedAt.run('2026-01-02T00:00:00.000Z', 'beta')
      // 目标域种子（五端点族取材）：roadmap + milestone + goal 复核报告
      const makeVerbs = (actor?: 'plugin-tool' | 'ui') =>
        createForgeToolServices({
          db: services.db.db,
          repos: services.db.repos,
          specs: services.specs,
          ...(actor !== undefined ? { actor } : {}),
        })
      const seedVerbs = makeVerbs()
      seedVerbs.createRoadmap({
        cwd: ws,
        slug: 'rm-1',
        title: 'Roadmap One',
        acEntries: [{ criterion: 'RM AC one' }],
      })
      const rmRow = seedVerbs.queryRoadmap({ cwd: ws, slug: 'rm-1' }).roadmap
      const rmAcId = rmRow.acJson[0]!.id
      seedVerbs.createMilestone({
        cwd: ws,
        roadmapSlug: 'rm-1',
        title: 'M1',
        acEntries: [{ criterion: 'M1 AC', address: rmAcId }],
      })
      const alphaSpec = services.db.repos.specs.getBySlug(
        deriveProjectKey(ws),
        'alpha',
      )!
      const alphaGoals = services.db.repos.specs.listGoalsBySpec(alphaSpec.id)
      services.db.repos.reviews.appendReview({
        id: 'rev-seed-1',
        entityKind: 'goal',
        entityId: alphaGoals[0]!.id,
        verdict: 'passed',
        content: '复核通过',
        gapNote: null,
        actor: 'ui',
        createdAt: '2026-01-01T00:00:00.000Z',
      })
      const identity = async (projectId: string) =>
        projectId === 'proj-1'
          ? { projectKey: deriveProjectKey(ws), wsPath: ws }
          : null
      ready = {
        cwd: ws,
        deps: {
          specs: () => services.specs,
          tools: () => makeVerbs(),
          uiTools: () => makeVerbs('ui'),
          repos: () => services.db.repos,
          identity,
        },
      }
    }
    return ready
  }
})()

afterAll(() => {
  if (tempRoot !== undefined) rmSync(tempRoot, { recursive: true, force: true })
  services?.dispose()
})

/** 六端点共用 remote 构造（fixture 模块级后全 describe 共用） */
function remote(): ForgeSpecsRemote {
  return new ForgeSpecsRemote(fakeCtx(), lazy().deps)
}

describe('forgeSpecs 端点族契约快照（M3 六端点——真服务 + 假 identity）', () => {
  it('list：卡片清单（状态序 + updatedAt 降序 + goalCount/acCount host 半水化）——形状契约快照', async () => {
    const cards = await remote().list({ projectId: 'proj-1' })
    expect(cards.map((c) => c.slug)).toEqual(['beta', 'alpha'])
    expect(normalize(cards)).toMatchSnapshot()
  })

  it('list search/statusFilter 过滤', async () => {
    const bySearch = await remote().list({ projectId: 'proj-1', search: 'alp' })
    expect(bySearch.map((c) => c.slug)).toEqual(['alpha'])
    const byStatus = await remote().list({
      projectId: 'proj-1',
      statusFilter: 'approved',
    })
    expect(byStatus).toEqual([])
  })

  it('list 排序：先状态序，同状态 updatedAt 降序（与工具面 listSpecs 同口径；独立 db 不污染共用种子）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-order-'))
    const ws = join(root, 'ws-order')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      const setRow = (slug: string, status: string, updatedAt: string) =>
        own.db.db
          .prepare(
            `UPDATE spec_specs SET spec_status = ?, updated_at = ? WHERE slug = ?`,
          )
          .run(status, updatedAt, slug)
      const seed = (slug: string) =>
        own.specs.createSpec({
          cwd: ws,
          slug,
          title: slug,
          tiers: [],
          goals: [{ title: 'G', acs: ['AC'] }],
          docRelPath: `.forge/specs/${slug}/spec.md`,
          docContent: `# ${slug}\n`,
        })
      seed('alpha')
      seed('beta')
      // beta 流转到 awaiting_approval（后位状态）且更新时间最新——状态序优先于时间序
      setRow('beta', 'awaiting_approval', '2026-06-03T00:00:00.000Z')
      // alpha 留 draft 且比 gamma 旧——同状态内新的 gamma 在前
      setRow('alpha', 'draft', '2026-01-01T00:00:00.000Z')
      seed('gamma')
      setRow('gamma', 'draft', '2026-06-01T00:00:00.000Z')
      const expected = ['gamma', 'alpha', 'beta']
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => own.db.repos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      expect(
        (await isolated.list({ projectId: 'proj-1' })).map((c) => c.slug),
      ).toEqual(expected)
      expect(own.specs.listSpecs({ cwd: ws }).map((s) => s.slug)).toEqual(
        expected,
      )
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('list / follow 默认过滤不含 discarded（INV-15——服务层单点，GUI 两端点同源）；显式 statusFilter=discarded 可达（INV-16）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-discard-'))
    const ws = join(root, 'ws-discard')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      const seed = (slug: string) =>
        own.specs.createSpec({
          cwd: ws,
          slug,
          title: slug,
          tiers: [],
          goals: [{ title: 'G', acs: ['AC'] }],
          docRelPath: `.forge/specs/${slug}/spec.md`,
          docContent: `# ${slug}\n`,
        })
      seed('alive')
      seed('gone')
      // v3 迁移落库前 DDL CHECK 拒收 discarded 行——测试侧组合根注入种子 repo（见 helper 注释），list 读面以替身 repo 直读：'gone' 现值 discarded 触达默认过滤判定面，其余行为同真服务。
      const seededRepos = {
        ...own.db.repos,
        specs: new DiscardedSeededSpecsRepo(own.db.db, own.db.tables, ['gone']),
      }
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => seededRepos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      // list 端点：默认不含 discarded；显式 statusFilter=discarded 可达
      expect(
        (await isolated.list({ projectId: 'proj-1' })).map((c) => c.slug),
      ).toEqual(['alive'])
      expect(
        (
          await isolated.list({
            projectId: 'proj-1',
            statusFilter: 'discarded',
          })
        ).map((c) => c.slug),
      ).toEqual(['gone'])
      // follow 端点：baseline 帧卡片清单（与看板统计）不含 discarded
      const controller = new AbortController()
      const frames: string[][] = []
      for await (const frame of isolated.follow(
        { projectId: 'proj-1' },
        controller.signal,
      )) {
        frames.push(frame.snapshot.cards.map((c) => c.slug))
        controller.abort()
      }
      expect(frames).toEqual([['alive']])
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('卡片挂链水化：已挂链 spec 的 milestone（标题/序号/所属 roadmap 标题）随 list/detail 出参；未挂链 = 键缺席', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-link-'))
    const ws = join(root, 'ws-link')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      const verbs = createForgeToolServices({
        db: own.db.db,
        repos: own.db.repos,
        specs: own.specs,
      })
      verbs.createRoadmap({ cwd: ws, slug: 'rm-1', title: 'Roadmap One' })
      const milestone = verbs.createMilestone({
        cwd: ws,
        roadmapSlug: 'rm-1',
        title: 'M1',
      })
      const seed = (slug: string, milestoneId?: string) =>
        own.specs.createSpec({
          cwd: ws,
          slug,
          title: slug,
          tiers: [],
          goals: [{ title: 'G', acs: ['AC'] }],
          docRelPath: `.forge/specs/${slug}/spec.md`,
          docContent: `# ${slug}\n`,
          ...(milestoneId !== undefined ? { milestoneId } : {}),
        })
      seed('linked', milestone.id)
      seed('standalone')
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        repos: () => own.db.repos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      const expected = { title: 'M1', seq: 1, roadmapTitle: 'Roadmap One' }
      const cards = await isolated.list({ projectId: 'proj-1' })
      expect(cards.find((c) => c.slug === 'linked')?.milestone).toEqual(
        expected,
      )
      expect(cards.find((c) => c.slug === 'standalone')).not.toHaveProperty(
        'milestone',
      )
      expect(
        (await isolated.detail({ projectId: 'proj-1', slug: 'linked' }))
          .milestone,
      ).toEqual(expected)
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('detail：父链全量 + transitions 台账 + doc 悬空态现算——形状契约快照', async () => {
    const alpha = await remote().detail({ projectId: 'proj-1', slug: 'alpha' })
    expect(normalize([alpha])).toMatchSnapshot()
    expect(alpha.doc).toEqual({
      relPath: '.forge/specs/alpha/spec.md',
      dangling: false,
    })
    const beta = await remote().detail({ projectId: 'proj-1', slug: 'beta' })
    expect(beta.doc?.dangling).toBe(true)
  })

  it('detail 未命中 → typed NOT_FOUND（RemoteError 抛出，code 保真）', async () => {
    const failure = await failureOf(() =>
      remote().detail({ projectId: 'proj-1', slug: 'missing' }),
    )
    expect(failure.code).toBe('ERR_SPEC_NOT_FOUND')
  })

  it('query：include 四节门控（默认全节；projection 关 = 零投影节）——形状契约快照', async () => {
    const full = await remote().query({ projectId: 'proj-1', slug: 'alpha' })
    expect(Object.keys(full).sort()).toEqual([
      'acProjection',
      'doc',
      'goals',
      'spec',
      'transitions',
    ])
    expect(normalize([full])).toMatchSnapshot()
    const gated = await remote().query({
      projectId: 'proj-1',
      slug: 'alpha',
      include: { goals: false, projection: false },
    })
    expect(Object.keys(gated).sort()).toEqual(['doc', 'spec', 'transitions'])
  })

  it('projection：缺席缝 → 全 AC no-task-data——形状契约快照', async () => {
    const value = await remote().projection({
      projectId: 'proj-1',
      slug: 'alpha',
    })
    expect(normalize([value])).toMatchSnapshot()
    expect(value.goals.flatMap((g) => g.acs.map((a) => a.state))).toEqual([
      'no-task-data',
      'no-task-data',
      'no-task-data',
    ])
  })

  it('transition：写面透传（actor 缺省 ui）+ 台账 append；非法边 → typed code', async () => {
    const row = await remote().transition({
      projectId: 'proj-1',
      slug: 'alpha',
      to: 'awaiting_approval',
    })
    expect(row.specStatus).toBe('awaiting_approval')
    // 驳回支：note 必填（域状态机守卫 typed code 直透）
    const rejectNoNote = await failureOf(() =>
      remote().transition({
        projectId: 'proj-1',
        slug: 'alpha',
        to: 'draft',
        actor: 'ui',
      }),
    )
    expect(rejectNoNote.code).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
    // 非法跳级边：draft → approved 拒（typed code 直透）
    const illegal = await failureOf(() =>
      remote().transition({
        projectId: 'proj-1',
        slug: 'beta',
        to: 'approved',
        actor: 'ui',
      }),
    )
    expect(illegal.code).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
    const ledger = await remote().detail({ projectId: 'proj-1', slug: 'alpha' })
    expect(ledger.transitions).toHaveLength(1)
  })

  it('deleteSpec：事务删除 + docRelPaths 返回 + 文档文件移除；开放态直删、其余态 typed 拒绝（架构 §8.1）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-delete-'))
    const ws = join(root, 'ws-delete')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      own.specs.createSpec({
        cwd: ws,
        slug: 'deletable',
        title: 'Deletable',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: '.forge/specs/deletable/spec.md',
        docContent: '# deletable\n',
      })
      own.specs.createSpec({
        cwd: ws,
        slug: 'frozen',
        title: 'Frozen',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: '.forge/specs/frozen/spec.md',
      })
      own.db.db
        .prepare(
          `UPDATE spec_specs SET spec_status = 'approved' WHERE slug = ?`,
        )
        .run('frozen')
      // 任务卡守卫缝注空卡清单接口级替身（spec-delete-service.test.ts 同径——本测试
      // 进程不组装真实 task-loop；守卫 fail-closed 场景归域测试覆盖）
      const stubSvc = createForgeSpecsService({
        db: own.db.db,
        repos: own.db.repos,
        writeSpecDoc: () => {},
        taskCardsOf: emptyCardsFace,
      })
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => stubSvc,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => own.db.repos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      // 开放态（draft）直删：返回登记路径，DB 行清 + 文档文件移除
      const result = await isolated.deleteSpec({
        projectId: 'proj-1',
        slug: 'deletable',
      })
      expect(result.docRelPaths).toEqual(['.forge/specs/deletable/spec.md'])
      expect(own.specs.getSpec({ cwd: ws, slug: 'deletable' })).toBeUndefined()
      // 盘上文档移除由服务层后续任务接线（架构 §6.4 插入位）——本端点只核销登记路径返回
      // 非开放态（approved）：状态守卫 typed 拒绝，零写
      const frozen = await failureOf(() =>
        isolated.deleteSpec({ projectId: 'proj-1', slug: 'frozen' }),
      )
      expect(frozen.code).toBe('ERR_SPEC_DELETE_NOT_ALLOWED')
      expect(own.specs.getSpec({ cwd: ws, slug: 'frozen' })?.spec.slug).toBe(
        'frozen',
      )
      // missing：键族全键未命中 → NOT_FOUND 同码
      const missing = await failureOf(() =>
        isolated.deleteSpec({ projectId: 'proj-1', slug: 'absent' }),
      )
      expect(missing.code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('deleteSpec：生产缺省装配（不注 resolveWsPath）端点透传 cwd → 盘上登记文档移除', async () => {
    // GUI 删除端点径（缺陷修复回归）：缺省装配的 cwdWsResolver 只认调用 cwd——端点
    // 不透传 cwd 时恒抛「缺席检出根解析」，孤儿 spec 文档留盘。本例生产形态装配
    // （resolveWsPath 不注入），替身只在测试侧组合根注入（任务卡守卫缝）。
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-delete-cwd-'))
    const ws = join(root, 'ws-cwd')
    mkdirSync(ws, { recursive: true })
    const docAbs = join(ws, '.forge', 'specs', 'cwd-removable', 'spec.md')
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      taskCardsOf: emptyCardsFace,
    })!
    try {
      own.specs.createSpec({
        cwd: ws,
        slug: 'cwd-removable',
        title: 'Cwd Removable',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: '.forge/specs/cwd-removable/spec.md',
        docContent: '# cwd-removable\n',
      })
      expect(existsSync(docAbs)).toBe(true)
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => own.db.repos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      const result = await isolated.deleteSpec({
        projectId: 'proj-1',
        slug: 'cwd-removable',
      })
      expect(result.docRelPaths).toEqual(['.forge/specs/cwd-removable/spec.md'])
      expect(
        own.specs.getSpec({ cwd: ws, slug: 'cwd-removable' }),
      ).toBeUndefined()
      expect(existsSync(docAbs)).toBe(false)
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('follow：首帧 seq=1 全量快照（cards + stats）+ abort 出循环', async () => {
    const controller = new AbortController()
    const frames: FollowFrame[] = []
    for await (const frame of remote().follow(
      { projectId: 'proj-1' },
      controller.signal,
    )) {
      frames.push(frame)
      controller.abort()
    }
    expect(frames).toHaveLength(1)
    const first = frames[0]!
    expect(first.seq).toBe(1)
    expect(first.snapshot.stats.total).toBe(2)
    expect(first.snapshot.cards).toHaveLength(2)
  })

  it('follow：数据未变 tick 指纹命中零全量水化（getSpec 零增量）；变化 tick 恢复水化 + 帧推送', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-fp-'))
    const ws = join(root, 'ws-fp')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      own.specs.createSpec({
        cwd: ws,
        slug: 'fp-spec',
        title: '指纹 Spec',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: `.forge/specs/fp-spec/spec.md`,
        docContent: `# fp-spec\n`,
      })
      const counts = { digestReads: 0 }
      class CountingDigestSpecRepo extends SpecRepo {
        override digestGoalStatusBySpec(
          projectKey: Parameters<SpecRepo['digestGoalStatusBySpec']>[0],
        ) {
          counts.digestReads += 1
          return super.digestGoalStatusBySpec(projectKey)
        }
      }
      const countingRepos = {
        ...own.db.repos,
        specs: new CountingDigestSpecRepo(own.db.db, own.db.tables),
      }
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => countingRepos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
        followIntervalMs: 20,
      })
      const controller = new AbortController()
      const frames: FollowFrame[] = []
      const pump = (async (): Promise<void> => {
        for await (const frame of isolated.follow(
          { projectId: 'proj-1' },
          controller.signal,
        )) {
          frames.push(frame)
        }
      })()
      // ≥5 tick：baseline 全量水化一次，未变 tick 指纹命中零水化（修前每 tick 逐 spec 全量水化）
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
      expect(frames.length).toBeGreaterThanOrEqual(1)
      expect(counts.digestReads).toBe(1)
      // 数据变化 → 指纹失配 → 恢复全量水化 + 帧推送（行为不变：块仍实时刷新）
      own.specs.updateSpec({ cwd: ws, slug: 'fp-spec', title: '改名后' })
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
      expect(frames.length).toBeGreaterThanOrEqual(2)
      expect(counts.digestReads).toBe(2)
      expect(frames.at(-1)?.snapshot.cards[0]?.title).toBe('改名后')
      controller.abort()
      await pump
    } catch (cause) {
      controller.abort()
      await pump.catch(() => undefined)
      throw cause
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('follow 指纹 tick 零逐成员 git spawn（复用批量派生 projectKey——修前每 tick 逐成员 listSpecFingerprints → keyOf porcelain spawn；identity 为普通检出根，族解析归拢零 git，tick 内 git 调用须为 0）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-fp-git-'))
    const ws = join(root, 'ws-fp-git')
    const wt = join(ws, '.forge', 'worktrees', 'wt')
    mkdirSync(wt, { recursive: true })
    const porcelainText = [
      `worktree ${ws.replaceAll('\\', '/')}`,
      'HEAD abc',
      'branch refs/heads/main',
      '',
      `worktree ${wt.replaceAll('\\', '/')}`,
      'HEAD def',
      'branch refs/heads/b1',
      '',
    ].join('\n')
    let gitCalls = 0
    const countingPorcelain = (): string => {
      gitCalls += 1
      return porcelainText
    }
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      own.specs.createSpec({
        cwd: ws,
        slug: 'fp-spec',
        title: '指纹 Spec',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: `.forge/specs/fp-spec/spec.md`,
        docContent: `# fp-spec\n`,
      })
      const legacySvcGitFailSoft = createForgeSpecsService({
        db: own.db.db,
        repos: own.db.repos,
        writeSpecDoc: () => {},
        gitPorcelain: () => {
          throw new Error('git not found')
        },
      })
      legacySvcGitFailSoft.createSpec({
        cwd: wt,
        slug: 'fp-wt',
        title: 'Worktree 指纹 Spec',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: '.forge/specs/fp-wt/spec.md',
      })
      const rolledSvc = createForgeSpecsService({
        db: own.db.db,
        repos: own.db.repos,
        writeSpecDoc: () => {},
        gitPorcelain: countingPorcelain,
      })
      const counts = { digestReads: 0 }
      class DigestCountingSpecRepo extends SpecRepo {
        override digestGoalStatusBySpec(
          projectKey: Parameters<SpecRepo['digestGoalStatusBySpec']>[0],
        ) {
          counts.digestReads += 1
          return super.digestGoalStatusBySpec(projectKey)
        }
      }
      const countingRepos = {
        ...own.db.repos,
        specs: new DigestCountingSpecRepo(own.db.db, own.db.tables),
      }
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => rolledSvc,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => countingRepos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
        worktrees: () => ({
          list: async () => ({ entries: [{ path: wt }] }),
        }),
        gitPorcelain: countingPorcelain,
        followIntervalMs: 20,
      })
      const controller = new AbortController()
      const frames: FollowFrame[] = []
      const pump = (async (): Promise<void> => {
        for await (const frame of isolated.follow(
          { projectId: 'proj-1' },
          controller.signal,
        )) {
          frames.push(frame)
        }
      })()
      try {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
        expect(frames.length).toBeGreaterThanOrEqual(1)
        expect(gitCalls).toBe(0)
        expect(counts.digestReads).toBe(1)
      } finally {
        controller.abort()
        await pump
      }
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('挂链水化：milestone 行 project_key 与 spec 行不一致（库内数据不一致）时回退全局 findById，不静默省略 milestone 字段', async () => {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-ms-'))
    const ws = join(root, 'ws-ms')
    const wsOther = join(root, 'ws-other')
    mkdirSync(ws, { recursive: true })
    mkdirSync(wsOther, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    try {
      own.specs.createSpec({
        cwd: ws,
        slug: 'linked',
        title: 'Linked Spec',
        tiers: [],
        goals: [{ title: 'G', acs: ['AC'] }],
        docRelPath: `.forge/specs/linked/spec.md`,
        docContent: `# linked\n`,
      })
      const verbs = createForgeToolServices({
        db: own.db.db,
        repos: own.db.repos,
        specs: own.specs,
      })
      verbs.createRoadmap({ cwd: wsOther, slug: 'rm-x', title: 'Roadmap X' })
      verbs.createMilestone({ cwd: wsOther, roadmapSlug: 'rm-x', title: 'MX' })
      const milestone = own.db.repos.milestones.listByProject(
        deriveProjectKey(wsOther),
      )[0]!
      own.db.db
        .prepare(`UPDATE spec_specs SET milestone_id = ? WHERE slug = ?`)
        .run(milestone.id, 'linked')
      const isolated = new ForgeSpecsRemote(fakeCtx(), {
        specs: () => own.specs,
        tools: () => lazy().deps.tools(),
        uiTools: () => lazy().deps.uiTools(),
        repos: () => own.db.repos,
        identity: async () => ({
          projectKey: deriveProjectKey(ws),
          wsPath: ws,
        }),
      })
      const card = (await isolated.list({ projectId: 'proj-1' })).find(
        (c) => c.slug === 'linked',
      )
      expect(card?.milestone).toEqual({
        title: 'MX',
        seq: 1,
        roadmapTitle: 'Roadmap X',
      })
    } finally {
      own.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('projectId 未解析分层：list 空集裸值 / detail·query·projection·transition·deleteSpec typed 诚实拒绝', async () => {
    const r = remote()
    const listing = await r.list({ projectId: 'unknown' })
    expect(listing).toEqual([])
    for (const call of [
      () => r.detail({ projectId: 'unknown', slug: 'alpha' }),
      () => r.query({ projectId: 'unknown', slug: 'alpha' }),
      () => r.projection({ projectId: 'unknown', slug: 'alpha' }),
      () =>
        r.transition({
          projectId: 'unknown',
          slug: 'alpha',
          to: 'awaiting_approval',
        }),
      () => r.deleteSpec({ projectId: 'unknown', slug: 'alpha' }),
    ]) {
      const failure = await failureOf(async () => call())
      expect(failure.code).toBe('ERR_SPEC_IDENTITY_UNRESOLVED')
    }
  })
})

describe('族缺席降级（specs 服务缝 typed unavailable）', () => {
  const svc = new ForgeSpecsRemote(fakeCtx(), {})
  it('五读写端点 RemoteError 抛出（typed unavailable，code+message 保真）', async () => {
    await expect(svc.list({ projectId: 'p' })).rejects.toMatchObject({
      code: 'ERR_SPEC_UNAVAILABLE',
      message: unavailableMessage('list', 'specs'),
    })
    // detail/query/projection：身份未解析先行（旧 Result 形态同码——行为不回归）；
    // transition：specs 窄取先行缺席 → 旧形态同码 ERR_SPEC_REMOTE_FAILED 归一
    await expect(
      svc.detail({ projectId: 'p', slug: 's' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_IDENTITY_UNRESOLVED' })
    await expect(
      svc.query({ projectId: 'p', slug: 's' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_IDENTITY_UNRESOLVED' })
    await expect(
      svc.projection({ projectId: 'p', slug: 's' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_IDENTITY_UNRESOLVED' })
    await expect(
      svc.transition({ projectId: 'p', slug: 's', to: 'draft' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_REMOTE_FAILED' })
  })

  it('族缺席降级：M4a 五端点 RemoteError 抛出（typed unavailable）', async () => {
    await expect(svc.roadmaps({ projectId: 'p' })).rejects.toMatchObject({
      code: 'ERR_SPEC_UNAVAILABLE',
      message: unavailableMessage('roadmaps', 'specs'),
    })
    // deleteSpec：specs 缺席 → typed unavailable（与 list 同判型——specs 窄取先行）
    await expect(
      svc.deleteSpec({ projectId: 'p', slug: 's' }),
    ).rejects.toMatchObject({
      code: 'ERR_SPEC_UNAVAILABLE',
      message: unavailableMessage('deleteSpec', 'specs'),
    })
    await expect(svc.roadmaps({ projectId: 'p' })).rejects.toMatchObject({
      code: 'ERR_SPEC_UNAVAILABLE',
      message: unavailableMessage('roadmaps', 'specs'),
    })
    for (const call of [
      () => svc.roadmapDetail({ projectId: 'p', slug: 's' }),
      () =>
        svc.roadmapMutate({
          projectId: 'p',
          action: 'create',
          slug: 's',
          title: 't',
        }),
      () => svc.goalBoard({ projectId: 'p', specSlug: 's' }),
      () =>
        svc.goalReviewMutate({
          projectId: 'p',
          specSlug: 's',
          goalSeq: 1,
          action: 'finalize',
        }),
    ]) {
      const failure = await failureOf(async () => call())
      expect(failure.code).toBe('ERR_SPEC_UNAVAILABLE')
    }
  })

  it('follow 族缺席 → 调用期 typed unavailable 抛（AsyncIterable 启动期 RemoteError）', async () => {
    await expect(async () => {
      for await (const frame of svc.follow({ projectId: 'p' })) void frame
    }).rejects.toMatchObject({
      code: 'ERR_SPEC_UNAVAILABLE',
      message: unavailableMessage('follow', 'specs'),
    })
  })
})

describe('forgeProjectsIdentityOf（identity 双源缝：forge.projects 点分缝正源 + workspaceRegistry 回落——bug ac27ab1a / recurrence b990aa94）', () => {
  /** 官方 Workspace 行替身（identity 消费位只读 path——实体方法位零写桩） */
  const wsRow = (path: string): Workspace => ({
    id: WorkspaceId(path),
    path,
    title: path,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sessionIds: [],
    setTitle: async () => {},
    attachSession: async () => {},
    insertSessionBefore: async () => {},
    detachSession: async () => {},
    status: async () => 'ok',
  })

  /** 官方 workspaceRegistry 消费窄面替身（get 官方同步窄面——可注入命中/缺席/抛错三态） */
  function registryFace(
    rows: Record<string, Workspace> = {},
    opts: { throwOnGet?: boolean } = {},
  ): {
    get: (id: string) => Workspace | undefined
    list: () => Workspace[]
    getCalls: () => number
  } {
    let calls = 0
    return {
      get: (id: string) => {
        calls += 1
        if (opts.throwOnGet === true) throw new Error('registry boom')
        return rows[id]
      },
      list: () => Object.values(rows),
      getCalls: () => calls,
    }
  }

  /** forge.projects 端口替身（project-ports 查询应答快照 'forge.projects' 端口，
   *  getProject 行真值） */
  function forgeProjectsSeam(rows: Record<string, { wsPath: string }>): {
    face: ProjectsPortSeam
    calls: () => number
  } {
    let calls = 0
    const face = {
      getProject: async (id: string) => {
        calls += 1
        return rows[id] ?? null
      },
    }
    return { face, calls: () => calls }
  }

  function ctxWithSeam(
    face: ProjectsPortSeam | undefined,
    registry?: ForgeProjectsIdentityCtxFace['workspaceRegistry'],
  ): ForgeProjectsIdentityCtxFace {
    // workspaceRegistry 为 inject 硬声明——ctx 恒携带（缺席语义由 registry.get 抛错/空
    // 返回承载，ctx 形不再表达缺省）
    const ctx: ForgeProjectsIdentityCtxFace = {
      serial: (event: string) =>
        event === FORGE_PROJECT_PORTS_QUERY
          ? Promise.resolve(
              face === undefined ? {} : { 'forge.projects': face },
            )
          : Promise.resolve(undefined),
      workspaceRegistry: registry ?? registryFace({}),
    }
    return ctx
  }

  function identityOf(ctx: ForgeProjectsIdentityCtxFace) {
    const diag: string[] = []
    const face = forgeProjectsIdentityOf(ctx, (line: string) => diag.push(line))
    return { face, diag }
  }

  it('缝正源命中 → wsPath + deriveProjectKey 派生（factory 调用产 face；registry 同 id 在座也不消费——projectId 是 forge 签发 ID ≠ workspaceId）', async () => {
    const seam = forgeProjectsSeam({ f940767b: { wsPath: 'Z:\\ws\\forge' } })
    const reg = registryFace({ f940767b: wsRow('Z:\\ws\\wrong') })
    const { face, diag } = identityOf(ctxWithSeam(seam.face, reg))
    expect(await face('f940767b')).toEqual({
      wsPath: 'Z:\\ws\\forge',
      projectKey: deriveProjectKey('Z:\\ws\\forge'),
    })
    expect(seam.calls()).toBe(1)
    expect(reg.getCalls()).toBe(0)
    expect(diag).toEqual([])
  })

  it('身份正源 = forge/project-ports-query 查询事件（M2 五缝退役——lib 常量经 serial 现发，零服务键反射）', async () => {
    const seen: string[] = []
    const ctx = {
      serial: (event: string) => {
        seen.push(event)
        return Promise.resolve(undefined)
      },
      workspaceRegistry: registryFace({}),
    }
    const { face } = identityOf(ctx)
    await face('p-1')
    expect(seen).toContain(FORGE_PROJECT_PORTS_QUERY)
  })

  it('identity projectKey 口径（bug 3467e146）：wsPath 拼写与磁盘大小写不同 → key = resolveProjectKey 规范化后同键', async () => {
    const real = mkdtempSync(join(tmpdir(), 'spec-identity-case-'))
    try {
      const base = real.split(/[\\/]/).pop()!
      const flipped =
        base === base.toLowerCase() ? base.toUpperCase() : base.toLowerCase()
      const spelled = join(real.slice(0, real.length - base.length), flipped)
      expect(realpathSync.native(spelled)).not.toBe(spelled)
      const seam = forgeProjectsSeam({ 'p-case': { wsPath: spelled } })
      const { face } = identityOf(ctxWithSeam(seam.face))
      const identity = await face('p-case')
      expect(identity).not.toBeNull()
      const consumed = resolveProjectKey(spelled, {
        registryQuery: () => spelled,
      }).key
      expect(identity!.projectKey).toBe(consumed)
    } finally {
      rmSync(real, { recursive: true, force: true })
    }
  })

  it('缝缺席 → 回落 workspaceRegistry（纯官方 workspaceId 语境——registry.get(id).path 命中）', async () => {
    const reg = registryFace({ 'ws-1': wsRow('Z:\\ws\\official') })
    const ctx = ctxWithSeam(undefined, reg)
    const { face, diag } = identityOf(ctx)
    expect(await face('ws-1')).toEqual({
      wsPath: 'Z:\\ws\\official',
      projectKey: deriveProjectKey('Z:\\ws\\official'),
    })
    expect(reg.getCalls()).toBe(1)
    expect(diag).toEqual([])
  })

  it('缝 getProject miss → 回落 workspaceRegistry（行空不截断回落）', async () => {
    const seam = forgeProjectsSeam({})
    const reg = registryFace({ 'ws-1': wsRow('Z:\\ws\\official') })
    const { face } = identityOf(ctxWithSeam(seam.face, reg))
    expect(await face('ws-1')).toEqual({
      wsPath: 'Z:\\ws\\official',
      projectKey: deriveProjectKey('Z:\\ws\\official'),
    })
  })

  it('缝 getProject 抛错 → 回落 workspaceRegistry（抛错 fail-soft 非截断）', async () => {
    const factory = () => ({
      getProject: async () => {
        throw new Error('seam boom')
      },
    })
    const reg = registryFace({ 'ws-1': wsRow('Z:\\ws\\official') })
    const { face } = identityOf(ctxWithSeam(factory, reg))
    expect(await face('ws-1')).toEqual({
      wsPath: 'Z:\\ws\\official',
      projectKey: deriveProjectKey('Z:\\ws\\official'),
    })
  })

  it('registry 缺席/抛错 → 缝正源独立承担（双源互不前置依赖）', async () => {
    const seam = forgeProjectsSeam({ 'p-1': { wsPath: 'Z:\\ws\\forge' } })
    const throwingReg = registryFace({}, { throwOnGet: true })
    const { face } = identityOf(ctxWithSeam(seam.face, throwingReg))
    expect(await face('p-1')).toEqual({
      wsPath: 'Z:\\ws\\forge',
      projectKey: deriveProjectKey('Z:\\ws\\forge'),
    })
  })

  it('双源全缺 → null + diag warn 留痕（不静默 null——identity 解析失败路径可观测）', async () => {
    const ctx = {
      workspaceRegistry: registryFace({}),
      serial: () => Promise.resolve(undefined),
    }
    const { face, diag } = identityOf(ctx)
    expect(await face('p-none')).toBeNull()
    expect(diag.length).toBeGreaterThan(0)
    expect(diag[0]).toContain('p-none')
  })

  it('每调用现查零缓存（AGENTS 1.6——同 id 两次调用缝 factory 与 registry 各现查两次）', async () => {
    const seam = forgeProjectsSeam({})
    const reg = registryFace({ 'ws-1': wsRow('Z:\\ws\\official') })
    const { face } = identityOf(ctxWithSeam(seam.face, reg))
    await face('ws-1')
    await face('ws-1')
    expect(seam.calls()).toBe(2)
    expect(reg.getCalls()).toBe(2)
  })
})

// ── 目标域五端点契约快照（roadmaps/roadmapDetail/roadmapMutate/goalBoard/goalReviewMutate）──

describe('M4a 目标域五端点契约快照（真服务 + 工具面动词复用）', () => {
  function remote(): ForgeSpecsRemote {
    return new ForgeSpecsRemote(fakeCtx(), lazy().deps)
  }
  function verbs() {
    lazy()
    return createForgeToolServices({
      db: services.db.db,
      repos: services.db.repos,
      specs: services.specs,
    })
  }

  it('roadmaps：roadmap 清单（listing 序）——形状契约快照', async () => {
    const rows = await remote().roadmaps({ projectId: 'proj-1' })
    expect(rows.map((r) => r.slug)).toEqual(['rm-1'])
    expect(normalizeIds(rows)).toMatchSnapshot()
  })

  it('roadmaps：清单行水化 milestones（一次批量查询——装配零逐行 roadmapDetail）', async () => {
    const rows = await remote().roadmaps({ projectId: 'proj-1' })
    expect(rows[0]!.milestones).toEqual([
      {
        id: expect.any(String),
        seq: 1,
        title: 'M1',
        milestoneStatus: 'in_progress',
      },
    ])
  })

  it('roadmaps：projectId 未解析 → 空集诚实降级（清单族同 list 判型）', async () => {
    const rows = await remote().roadmaps({ projectId: 'unknown' })
    expect(rows).toEqual([])
  })

  it('roadmapDetail：本体 + milestones 下钻 + 达成派生——形状契约快照', async () => {
    const value = await remote().roadmapDetail({
      projectId: 'proj-1',
      slug: 'rm-1',
    })
    expect(value.milestones.map((m) => m.title)).toEqual(['M1'])
    expect(value.achievement.completed).toBe(false)
    expect(value.achievement.perMilestone).toHaveLength(1)
    expect(normalizeIds(value)).toMatchSnapshot()
  })

  it('roadmapDetail 未命中 → typed NOT_FOUND', async () => {
    const failure = await failureOf(() =>
      remote().roadmapDetail({ projectId: 'proj-1', slug: 'missing' }),
    )
    expect(failure.code).toBe('ERR_SPEC_ROADMAP_UNKNOWN')
  })

  it('roadmapDetail：真实形态里程碑条目（无 address、判据文本对齐）→ 出参补全承载指向', async () => {
    const seed = verbs()
    seed.createRoadmap({
      cwd: lazy().cwd,
      slug: 'rm-uuid',
      title: 'Forge 工作台',
      acEntries: [
        {
          criterion:
            '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
        },
      ],
    })
    const rmAcId = seed.queryRoadmap({ cwd: lazy().cwd, slug: 'rm-uuid' })
      .roadmap.acJson[0]!.id
    seed.createMilestone({
      cwd: lazy().cwd,
      roadmapSlug: 'rm-uuid',
      title: 'M2 全景与下钻',
      acEntries: [
        {
          id: '09f0c9fa-bfa0-4f4c-888a-65c950ed593d',
          criterion:
            '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
        },
      ],
    })
    const value = await remote().roadmapDetail({
      projectId: 'proj-1',
      slug: 'rm-uuid',
    })
    expect(value.milestones[0]!.acJson[0]!.address).toBe(rmAcId)
  })

  it('roadmapMutate create/update：快照直投——形状契约快照', async () => {
    const created = await remote().roadmapMutate({
      projectId: 'proj-1',
      action: 'create',
      slug: 'rm-2',
      title: 'Roadmap Two',
      acEntries: [{ criterion: 'RM2 AC' }],
    })
    if ('slug' in created) {
      expect(created.slug).toBe('rm-2')
      expect(normalizeIds([created])).toMatchSnapshot()
    }
    const updated = await remote().roadmapMutate({
      projectId: 'proj-1',
      action: 'update',
      slug: 'rm-2',
      title: 'Roadmap Two Renamed',
    })
    expect(!('assignments' in updated) && updated.title).toBe(
      'Roadmap Two Renamed',
    )
  })

  it('roadmapMutate moveMilestone：全量新序透传——形状契约快照', async () => {
    const seed = verbs()
    const m2 = seed.createMilestone({
      cwd: lazy().cwd,
      roadmapSlug: 'rm-1',
      title: 'M2',
      acEntries: [
        {
          criterion: 'M2 AC',
          address: seed.queryRoadmap({ cwd: lazy().cwd, slug: 'rm-1' }).roadmap
            .acJson[0]!.id,
        },
      ],
    })
    const moved = await remote().roadmapMutate({
      projectId: 'proj-1',
      action: 'moveMilestone',
      slug: 'rm-1',
      milestoneId: m2.id,
      before: seed.listMilestones({ cwd: lazy().cwd, roadmapSlug: 'rm-1' })[0]!
        .id,
    })
    if ('assignments' in moved) {
      expect(moved.assignments.map((a) => a.seq).sort()).toEqual([1, 2])
      expect(normalizeIds([moved])).toMatchSnapshot()
    }
    // 互斥违例 → typed INVALID_INPUT
    const bad = await failureOf(() =>
      remote().roadmapMutate({
        projectId: 'proj-1',
        action: 'moveMilestone',
        slug: 'rm-1',
        milestoneId: m2.id,
      }),
    )
    expect(bad.code).toBe('ERR_SPEC_REMOTE_INVALID_INPUT')
  })

  it("roadmapMutate confirm：human-only 边走 actor='ui' 实例——非待验收现值 typed 拒", async () => {
    const failure = await failureOf(() =>
      remote().roadmapMutate({
        projectId: 'proj-1',
        action: 'confirm',
        slug: 'rm-1',
      }),
    )
    // rm-1 现值 pending：pending→completed 非法边（typed code 直透——域状态机守卫）
    expect(failure.code).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
  })

  it('goalBoard：徽标面（isTerminal/availableTransitions）+ 最新复核 + 台账尾帧——形状契约快照', async () => {
    const value = await remote().goalBoard({
      projectId: 'proj-1',
      specSlug: 'alpha',
    })
    expect(value.goals.map((g) => g.goalSeq)).toEqual([1, 2])
    for (const entry of value.goals) {
      expect(entry.badge.isTerminal).toBe(false)
      expect(entry.badge.availableTransitions).toEqual(['in_progress'])
    }
    expect(value.goals[0]!.latestReview).toEqual({
      verdict: 'passed',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    expect(normalizeIds(value)).toMatchSnapshot()
  })

  it('goalBoard 未命中 → typed NOT_FOUND；projectId 未解析 → typed 拒', async () => {
    const miss = await failureOf(() =>
      remote().goalBoard({ projectId: 'proj-1', specSlug: 'missing' }),
    )
    expect(miss.code).toBe('ERR_SPEC_NOT_FOUND')
    const unresolved = await failureOf(() =>
      remote().goalBoard({ projectId: 'unknown', specSlug: 'alpha' }),
    )
    expect(unresolved.code).toBe('ERR_SPEC_IDENTITY_UNRESOLVED')
  })

  it("goalReviewMutate：驳回 note 必填守卫 + finalize 终审确认（actor='ui'）——形状契约快照", async () => {
    const seed = verbs()
    const alphaSpec = services.db.repos.specs.getBySlug(
      deriveProjectKey(lazy().cwd),
      'alpha',
    )!
    const goal = services.db.repos.specs.listGoalsBySpec(alphaSpec.id)[1]!
    // 现值推至 awaiting_confirmation（写面直设——终审边前置态）
    services.db.repos.specs.updateGoalStatus(
      goal.id,
      'awaiting_confirmation',
      '2026-01-02T00:00:00.000Z',
    )
    const rejectNoNote = await failureOf(() =>
      remote().goalReviewMutate({
        projectId: 'proj-1',
        specSlug: 'alpha',
        goalSeq: goal.sortKey,
        action: 'reject',
      }),
    )
    expect(rejectNoNote.code).toBe('ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED')
    const goalRow = await remote().goalReviewMutate({
      projectId: 'proj-1',
      specSlug: 'alpha',
      goalSeq: goal.sortKey,
      action: 'finalize',
    })
    expect(goalRow.goalStatus).toBe('completed')
    expect(normalizeIds([goalRow])).toMatchSnapshot()
    // 台账 actor 审计锚 = ui
    const ledger = services.db.repos.transitions.listByEntity('goal', goal.id)
    expect(ledger.at(-1)?.actor).toBe('ui')
    void seed
  })

  it('goalReviewMutate：projectId 未解析 → typed 拒', async () => {
    const failure = await failureOf(() =>
      remote().goalReviewMutate({
        projectId: 'unknown',
        specSlug: 'alpha',
        goalSeq: 1,
        action: 'finalize',
      }),
    )
    expect(failure.code).toBe('ERR_SPEC_IDENTITY_UNRESOLVED')
  })
})

/** 快照归一（id/时间戳/actor 审计面——形状 pin 与易变值解耦） */
function normalize<T>(value: T): ReturnType<typeof JSON.parse> {
  return JSON.parse(
    JSON.stringify(value, (key, v) =>
      key === 'id' ||
      key === 'createdAt' ||
      key === 'updatedAt' ||
      key === 'projectKey'
        ? `<${key === 'projectKey' ? 'projectKey' : key}>`
        : key === 'note' && v === null
          ? undefined
          : v,
    ),
  )
}

/** 五端点快照归一（在 normalize 基础上追加 UUID 锚族——goalId/entityId/挂链 id 族） */
function normalizeIds<T>(value: T): ReturnType<typeof JSON.parse> {
  return JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (
        [
          'id',
          'goalId',
          'entityId',
          'milestoneId',
          'roadmapId',
          'specId',
          'address',
        ].includes(key) &&
        typeof v === 'string'
      ) {
        return `<${key}>`
      }
      if (key === 'createdAt' || key === 'updatedAt') return `<${key}>`
      if (key === 'projectKey') return '<projectKey>'
      if (key === 'note' && v === null) return undefined
      return v
    }),
  )
}

// ── 键族聚合（f5——worktree spec 主根概览可见：list/follow 快照族按键族合并） ──

/** worktree 检出种子（tempRoot 下 sibling 目录——主根身份 + worktree 键 spec 各一行） */
function worktreeFixture(): {
  wt: string
  worktrees: ForgeWorktreesFamilyFace
} {
  const { cwd } = lazy()
  const wt = join(cwd, '..', 'ws-wt')
  mkdirSync(wt, { recursive: true })
  if (
    services.db.repos.specs.getBySlug(deriveProjectKey(wt), 'wt-spec') ===
    undefined
  ) {
    services.specs.createSpec({
      cwd: wt,
      slug: 'wt-spec',
      title: 'Worktree Spec',
      tiers: ['ui'],
      goals: [{ title: 'G1', acs: ['AC wt one'] }],
      docRelPath: '.forge/specs/wt-spec/spec.md',
      docContent: '# wt-spec\n',
    })
  }
  return {
    wt,
    worktrees: {
      list: async ({ projectRoot }) => ({
        entries: [{ path: join(projectRoot, '..', 'ws-wt') }],
      }),
    },
  }
}

describe('键族聚合（2026-11-24 方案 A——spec 快照族多键合并）', () => {
  function familyRemote(
    opts: {
      worktrees?: ForgeWorktreesFamilyFace
      diag?: (line: string) => void
    } = {},
  ): ForgeSpecsRemote {
    const { deps } = lazy()
    const wtFix = worktreeFixture()
    return new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      worktrees:
        'worktrees' in opts ? () => opts.worktrees : () => wtFix.worktrees,
      ...(opts.diag !== undefined ? { diag: opts.diag } : {}),
    })
  }

  it('list：行集主根键归拢——worktree 键行不单列（r11 裁决：逐成员原始 projectKey 直读把存量 worktree 键行带进列表属无意行为变化，修前行经 keyOf 归拢恒主根键行集）', async () => {
    const cards = await familyRemote().list({ projectId: 'proj-1' })
    expect(cards.map((c) => c.slug)).toEqual(['beta', 'alpha'])
  })

  it('follow：baseline 帧行集主根键归拢（worktree 键行不进看板，与 list 同口径）', async () => {
    const svc = lazy().deps.specs!()
    if (svc === undefined) throw new Error('specs 服务缺席')
    const controller = new AbortController()
    const frames: FollowFrame[] = []
    for await (const frame of familyRemote().follow(
      { projectId: 'proj-1' },
      controller.signal,
    )) {
      frames.push(frame)
      controller.abort()
    }
    expect(frames).toHaveLength(1)
    const snapshot = frames[0]!.snapshot
    expect(snapshot.cards.map((c) => c.slug)).not.toContain('wt-spec')
    expect(snapshot.cards).toHaveLength(2)
    void svc
  })

  it('键族缝缺席（forge.worktrees 未装配）→ 快照族回退单键现状 + 诊断留痕', async () => {
    const diag = vi.fn()
    const cards = await familyRemote({ worktrees: undefined, diag }).list({
      projectId: 'proj-1',
    })
    expect(cards.map((c) => c.slug)).toEqual(['beta', 'alpha'])
    expect(diag).toHaveBeenCalledWith(expect.stringContaining('键族缝缺席'))
  })

  it('键族清单抛错 → fail-soft 回退单键 + 诊断留痕（不炸读面）', async () => {
    const diag = vi.fn()
    const cards = await familyRemote({
      worktrees: {
        list: async () => {
          throw new Error('seam broke')
        },
      },
      diag,
    }).list({ projectId: 'proj-1' })
    expect(cards.map((c) => c.slug)).toEqual(['beta', 'alpha'])
    expect(diag).toHaveBeenCalledWith(expect.stringContaining('键族清单失败'))
  })

  // ── 主根归拢（2026-11-24 同日裁决：归拢推导抽 lib-path project-root 单源三插件共享） ──

  it('主根归拢（lib 单源消费）：注册行落 worktree 检出（marker 触发）→ porcelain 现查归拢主检出根（list projectRoot = 主根）', async () => {
    const { deps } = lazy()
    const wtPath = 'Z:/ws/proj/.forge/worktrees/plugins'
    const porcelain = [
      'worktree Z:/ws/proj',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree Z:/ws/proj/.forge/worktrees/plugins',
      'HEAD def',
      'branch refs/heads/b1',
      '',
    ].join('\n')
    const listRoots: string[] = []
    const rollupRemote = new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      identity: async (id) =>
        id === 'proj-1'
          ? { projectKey: deriveProjectKey(wtPath), wsPath: wtPath }
          : null,
      worktrees: () => ({
        list: async (q) => {
          listRoots.push(q.projectRoot)
          return { entries: [{ path: wtPath }] }
        },
      }),
      gitPorcelain: () => porcelain,
    })
    const cards = await rollupRemote.list({ projectId: 'proj-1' })
    // 归拢生效：forge.worktrees 注册面消费主检出根（非注册行 worktree 路径原样）
    expect(listRoots).toEqual(['Z:/ws/proj'])
    // 族 = 主根键（无 spec 文档空读）+ worktree 行键（无 spec 文档空读）→ 空卡集（键族证据在 listRoots）
    expect(cards).toEqual([])
  })

  it('主根归拢 fail-soft：git 探针抛错 → 回退注册行键（list projectRoot 原样）+ 诊断留痕', async () => {
    const { deps } = lazy()
    const wtPath = 'Z:/ws/proj/.forge/worktrees/plugins'
    const diag = vi.fn()
    const listRoots: string[] = []
    const rollupRemote = new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      identity: async (id) =>
        id === 'proj-1'
          ? { projectKey: deriveProjectKey(wtPath), wsPath: wtPath }
          : null,
      worktrees: () => ({
        list: async (q) => {
          listRoots.push(q.projectRoot)
          return { entries: [{ path: wtPath }] }
        },
      }),
      gitPorcelain: () => {
        throw new Error('git not found')
      },
      diag,
    })
    await rollupRemote.list({ projectId: 'proj-1' })
    expect(listRoots).toEqual([wtPath])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('主根归拢 fail-soft'),
    )
  })
})

// ── 单键面键族兼容读 + AC 投影键同步──

describe('detail/query/transition 键族兼容读（审计 M4——列表有卡点开不 404）', () => {
  /**
   * 贴形 fixture（评审 H-P1 反假绿口径——替身形状复刻生产组合根）：worktree wsPath 含
   * `.forge/worktrees/` marker（非兄弟目录假绿形态）。存量行种子 = legacy 服务实例注桩
   * git fail-soft（行键 = worktree 键——归拢前 create 落点）；remote 注 rolled specs 服务
   * （porcelain 桩含主根 + worktree → keyOf 归拢生效——修口前族成员经 svc.getSpec 的查询键
   * 被归拢中和恒等主根键 → 本组用例必红；修口后 getSpecByKey 纯键直查 → 命中）。
   */
  function markerFamilyRemote(
    taskCardsOf?: () => ForgeTasksContainerCardsFace | undefined,
  ): ForgeSpecsRemote {
    const { deps, cwd } = lazy()
    const wt = join(cwd, '.forge', 'worktrees', 'wt')
    const porcelain = [
      `worktree ${cwd.replaceAll('\\', '/')}`,
      'HEAD abc',
      'branch refs/heads/main',
      '',
      `worktree ${wt.replaceAll('\\', '/')}`,
      'HEAD def',
      'branch refs/heads/b1',
      '',
    ].join('\n')
    const legacySvc = createForgeSpecsService({
      db: services.db.db,
      repos: services.db.repos,
      writeSpecDoc: () => {},
      gitPorcelain: () => {
        throw new Error('git not found')
      },
    })
    if (
      services.db.repos.specs.getBySlug(deriveProjectKey(wt), 'wt-spec') ===
      undefined
    ) {
      legacySvc.createSpec({
        cwd: wt,
        slug: 'wt-spec',
        title: 'Worktree Spec',
        tiers: [],
        goals: [{ title: 'G1', acs: ['AC wt one'] }],
        docRelPath: '.forge/specs/wt-spec/spec.md',
      })
    }
    const rolledSvc = createForgeSpecsService({
      db: services.db.db,
      repos: services.db.repos,
      writeSpecDoc: () => {},
      gitPorcelain: () => porcelain,
      ...(taskCardsOf !== undefined ? { taskCardsOf } : {}),
    })
    return new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      specs: () => rolledSvc,
      worktrees: () => ({ list: async () => ({ entries: [{ path: wt }] }) }),
    })
  }

  it('detail：主根键 spec（dangling=false 不回归）+ 存量 worktree 键 spec（经族内 worktree 纯键命中）', async () => {
    const r = markerFamilyRemote()
    const alpha = await r.detail({ projectId: 'proj-1', slug: 'alpha' })
    expect(alpha.doc?.dangling).toBe(false)
    const wtSpec = await r.detail({ projectId: 'proj-1', slug: 'wt-spec' })
    expect(wtSpec.title).toBe('Worktree Spec')
  })

  it('query：存量 worktree 键 spec 经纯键通道可达（include 门控不回归）', async () => {
    const r = markerFamilyRemote()
    const value = await r.query({ projectId: 'proj-1', slug: 'wt-spec' })
    expect(value.spec.title).toBe('Worktree Spec')
    expect(value.goals?.[0]?.acs[0]?.criterion).toBe('AC wt one')
  })

  it('list：存量 worktree 键行经主根键归拢不单列（生产 git worktree 形态夹具——修前逐成员原始键直读把 wt-spec 带进列表），detail 纯键兼容读仍可达', async () => {
    const r = markerFamilyRemote()
    const cards = await r.list({ projectId: 'proj-1' })
    expect(cards.map((c) => c.slug)).not.toContain('wt-spec')
    const wtSpec = await r.detail({ projectId: 'proj-1', slug: 'wt-spec' })
    expect(wtSpec.title).toBe('Worktree Spec')
  })

  it('transition：存量 worktree 键 spec 经键族纯键寻径流转成功（写面不 NOT_FOUND）', async () => {
    const r = markerFamilyRemote()
    const row = await r.transition({
      projectId: 'proj-1',
      slug: 'wt-spec',
      to: 'awaiting_approval',
    })
    expect(row.specStatus).toBe('awaiting_approval')
  })

  it('键族全键未命中 → typed NOT_FOUND（错误面不变）', async () => {
    const r = markerFamilyRemote()
    const failure = await failureOf(() =>
      r.detail({ projectId: 'proj-1', slug: 'missing' }),
    )
    expect(failure.code).toBe('ERR_SPEC_NOT_FOUND')
  })

  it('deleteSpec：任务卡查询键取主根键——worktree 检出行按命中键删、卡按主根键查（架构 §7.2）', async () => {
    const { cwd } = lazy()
    const wt = join(cwd, '.forge', 'worktrees', 'wt')
    const queriedKeys: string[] = []
    const r = markerFamilyRemote(() => ({
      listTasks: ({ projectKey }) => {
        queriedKeys.push(projectKey)
        return Promise.resolve([])
      },
    }))
    // 前序用例已把 wt-spec 流到 awaiting_approval——删除开放态复位（直接置行，非本测面）
    services.db.db
      .prepare(`UPDATE spec_specs SET spec_status = 'draft' WHERE slug = ?`)
      .run('wt-spec')

    const result = await r.deleteSpec({ projectId: 'proj-1', slug: 'wt-spec' })

    // spec 行按命中键（worktree 键）删除
    expect(result.docRelPaths).toEqual(['.forge/specs/wt-spec/spec.md'])
    expect(
      services.db.repos.specs.getBySlug(deriveProjectKey(wt), 'wt-spec'),
    ).toBeUndefined()
    // 任务卡查询键 = 主根键（family[0]），非命中键（守卫 + 提交前复查各一次）
    expect(queriedKeys).toEqual([deriveProjectKey(cwd), deriveProjectKey(cwd)])
    expect(queriedKeys).not.toContain(deriveProjectKey(wt))
  })

  it('deleteSpec：主根键下存在任务卡 → typed 拒绝零删除（worktree 检出下发起删除同拒）', async () => {
    const { cwd } = lazy()
    const wt = join(cwd, '.forge', 'worktrees', 'wt')
    const r = markerFamilyRemote(() => ({
      listTasks: () => Promise.resolve([stubTaskCard('t1')]),
    }))

    const failure = await failureOf(() =>
      r.deleteSpec({ projectId: 'proj-1', slug: 'wt-spec' }),
    )

    expect(failure.code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
    // 行仍在（零删除）——精确断言行键命中
    expect(
      services.db.repos.specs.getBySlug(deriveProjectKey(wt), 'wt-spec')?.slug,
    ).toBe('wt-spec')
  })
})

describe('AC 投影键同步（审计 M5——结算查归拢主根键，进度不再恒 0）', () => {
  it('归拢注册行（marker + porcelain 现查）：worktree 键存量 spec 行投影按主根键查结算', async () => {
    const { deps } = lazy()
    const mainRoot = 'Z:/ws/rollup-proj'
    // 注册行/身份拼写 = 会话 cwd 反斜杠形态（harness 口径——键派生拼写敏感，写读同拼写）
    const wtPath = 'Z:\\ws\\rollup-proj\\.forge\\worktrees\\wt'
    const porcelain = [
      `worktree ${mainRoot}`,
      'HEAD abc',
      'branch refs/heads/main',
      '',
      `worktree ${wtPath}`,
      'HEAD def',
      'branch refs/heads/b1',
      '',
    ].join('\n')
    // 存量形态种子（评审 H-P2 贴形——真存量 worktree 键行）：行键 = worktree 键。legacy
    // 服务实例注桩 git fail-soft（marker 命中但现查失败 → 回退 cwd 键）——归拢前 create
    // 落点恒 worktree 键，非归拢主根键。
    const legacySvc = createForgeSpecsService({
      db: services.db.db,
      repos: services.db.repos,
      writeSpecDoc: () => {},
      gitPorcelain: () => {
        throw new Error('git not found')
      },
    })
    if (
      services.db.repos.specs.getBySlug(
        deriveProjectKey('Z:\\ws\\rollup-proj'),
        'rolled-spec',
      ) === undefined
    ) {
      legacySvc.createSpec({
        cwd: 'Z:\\ws\\rollup-proj\\.forge\\worktrees\\wt',
        slug: 'rolled-spec',
        title: 'Rolled Spec',
        tiers: [],
        goals: [{ title: 'G1', acs: ['AC rolled one'] }],
        docRelPath: '.forge/specs/rolled-spec/spec.md',
      })
    }
    const settledKeys: string[] = []
    const r = new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      // 键族寻径面注 rolled specs 服务（porcelain 桩含主根 + worktree → keyOf 归拢生效——
      // 修口前族成员 svc.getSpec 查询键被归拢中和恒等主根键 → NOT_FOUND 必红；修口后
      // getSpecByKey 纯键直查 → worktree 键行命中）
      specs: () =>
        createForgeSpecsService({
          db: services.db.db,
          repos: services.db.repos,
          writeSpecDoc: () => {},
          gitPorcelain: () => porcelain,
        }),
      identity: async (id) =>
        id === 'proj-1'
          ? { projectKey: deriveProjectKey(wtPath), wsPath: wtPath }
          : null,
      worktrees: () => ({
        list: async () => ({ entries: [{ path: wtPath }] }),
      }),
      gitPorcelain: () => porcelain,
      acSettlementsOf: () => ({
        matchAcSettlements: async (projectKey, criteria) => {
          settledKeys.push(projectKey)
          return {
            matches: criteria.map((criterion) => ({ criterion, met: true })),
            unmatched: [],
          }
        },
      }),
    })
    const value = await r.projection({
      projectId: 'proj-1',
      slug: 'rolled-spec',
    })
    // 投影键 = 归拢主根键（task-loop 结算行落点）——非行键（worktree 键）
    expect(settledKeys).toEqual([deriveProjectKey('Z:\\ws\\rollup-proj')])
    expect(value.goals[0]?.acs[0]?.state).toBe('met')
  })

  it('普通项目（非 worktree）：投影键 = 行键（现状不回归）', async () => {
    const { deps, cwd } = lazy()
    const settledKeys: string[] = []
    const r = new ForgeSpecsRemote(fakeCtx(), {
      ...deps,
      acSettlementsOf: () => ({
        matchAcSettlements: async (projectKey, criteria) => {
          settledKeys.push(projectKey)
          return {
            matches: criteria.map((criterion) => ({ criterion, met: false })),
            unmatched: criteria,
          }
        },
      }),
    })
    await r.projection({ projectId: 'proj-1', slug: 'alpha' })
    expect(settledKeys).toEqual([deriveProjectKey(cwd)])
  })
})

// ── 生产形状回归钉（真机双层信封根因——双层不可再发，全部一元端点扩面）──

describe('生产形状双层不可再发（host 裸值 → serve 单层 → client 解得——十个一元端点全钉）', () => {
  type RemoteResultEnvelope<T> =
    | { ok: true; value: T }
    | { ok: false; error?: { code?: string; message?: string } }

  /** 官方 gateway serve 层 ok 路径单层包（rpcFailure/ok 单层——index.js 实况复刻） */
  function serveWrap<T>(value: T): RemoteResultEnvelope<T> {
    return { ok: true, value }
  }

  /** client remoteResultOf + invokeEnvelope 投影（plugins/project ui/rpc.ts 失败分支同形） */
  function clientUnwrap<T>(raw: RemoteResultEnvelope<T>): T {
    if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
      throw new Error(
        `响应形状非法——期望 RemoteResult 信封，实得 ${raw === null ? 'null' : typeof raw}`,
      )
    }
    if (raw.ok) return raw.value
    throw new Error(`rpc failure: ${String(raw.error?.code)}`)
  }

  /** host 端点返回值裸值钉（任一端点改回自返 Result 信封此处必红——双层不可再发） */
  function expectBareValue<T>(name: string, value: T): void {
    expect(
      value === null || typeof value !== 'object' || !('ok' in value),
      `端点 ${name} 不得自返 Result 信封（双层即真机形状回归根因）`,
    ).toBe(true)
    // serve 单层信封 → client 解得原值（单层、零内层 Result）
    expect(clientUnwrap(serveWrap(value)), `端点 ${name} wire 往返`).toEqual(
      value,
    )
  }

  it('十个一元端点 host 裸值逐点钉（每端点一次真实调用，非单点 list 抽样）', async () => {
    const r = remote()
    const values = {
      list: await r.list({ projectId: 'proj-1' }),
      detail: await r.detail({ projectId: 'proj-1', slug: 'alpha' }),
      query: await r.query({ projectId: 'proj-1', slug: 'alpha' }),
      projection: await r.projection({ projectId: 'proj-1', slug: 'alpha' }),
      transition: await r.transition({
        projectId: 'proj-1',
        slug: 'beta',
        to: 'awaiting_approval',
      }),
      roadmaps: await r.roadmaps({ projectId: 'proj-1' }),
      roadmapDetail: await r.roadmapDetail({
        projectId: 'proj-1',
        slug: 'rm-1',
      }),
      roadmapMutate: await r.roadmapMutate({
        projectId: 'proj-1',
        action: 'update',
        slug: 'rm-1',
        title: 'Roadmap One',
      }),
      goalBoard: await r.goalBoard({ projectId: 'proj-1', specSlug: 'alpha' }),
      goalReviewMutate: await (async () => {
        // 写面端点：goal 现值直推 awaiting_confirmation 后 finalize（成功路径取值）
        const alphaSpec = services.db.repos.specs.getBySlug(
          deriveProjectKey(lazy().cwd),
          'alpha',
        )!
        const goal = services.db.repos.specs.listGoalsBySpec(alphaSpec.id)[0]!
        services.db.repos.specs.updateGoalStatus(
          goal.id,
          'awaiting_confirmation',
          '2026-01-03T00:00:00.000Z',
        )
        return r.goalReviewMutate({
          projectId: 'proj-1',
          specSlug: 'alpha',
          goalSeq: goal.sortKey,
          action: 'finalize',
        })
      })(),
    }
    expect(Object.keys(values).sort()).toEqual([
      'detail',
      'goalBoard',
      'goalReviewMutate',
      'list',
      'projection',
      'query',
      'roadmapDetail',
      'roadmapMutate',
      'roadmaps',
      'transition',
    ])
    for (const [name, value] of Object.entries(values))
      expectBareValue(name, value)
  })

  it('typed 失败过 wire：RemoteError → serve rpcFailure 折叠 {ok:false,error{code}} → client failure 分支承接', async () => {
    // gateway rpcFailure 复刻（RemoteError 保真折叠 code；gateway-index.js 实况同形）——
    // failureOf 已钉官方 isDSHRemoteError 结构标记（typedFailure 退化 new Error 必红）
    const failure = await failureOf(() =>
      remote().detail({ projectId: 'proj-1', slug: 'missing' }),
    )
    const wire: {
      ok: false
      error: { code: string; message: string; details: Record<string, never> }
    } = {
      ok: false,
      error: {
        code: failure.code,
        message: failure.message ?? '',
        details: {},
      },
    }
    expect(() => clientUnwrap(wire)).toThrow(`rpc failure: ERR_SPEC_NOT_FOUND`)
  })
})

describe('list 读面批量水化（N 个 Spec 的 SQL 次数恒定）', () => {
  function batchHarness(): {
    ws: string
    remote: ForgeSpecsRemote
    resetSqlCount: () => void
    sqlCount: () => number
    seed: (slug: string) => void
    dispose: () => void
  } {
    const root = mkdtempSync(join(tmpdir(), 'spec-typert-batch-'))
    const ws = join(root, 'ws-batch')
    mkdirSync(ws, { recursive: true })
    const own = assembleSpecServices({
      home: root,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    const db = own.db.db
    const originalPrepare = db.prepare.bind(db)
    let count = 0
    db.prepare = (...args: Parameters<typeof originalPrepare>) => {
      count += 1
      return originalPrepare(...args)
    }
    const remote = new ForgeSpecsRemote(fakeCtx(), {
      specs: () => own.specs,
      repos: () => own.db.repos,
      tools: () => lazy().deps.tools(),
      uiTools: () => lazy().deps.uiTools(),
      identity: async (id) =>
        id === 'proj-1'
          ? { projectKey: deriveProjectKey(ws), wsPath: ws }
          : null,
    })
    return {
      ws,
      remote,
      resetSqlCount: () => {
        count = 0
      },
      sqlCount: () => count,
      seed: (slug) => {
        own.specs.createSpec({
          cwd: ws,
          slug,
          title: slug,
          tiers: [],
          goals: [
            { title: 'G1', acs: ['AC one', 'AC two'] },
            { title: 'G2', acs: ['AC three'] },
          ],
          docRelPath: `.forge/specs/${slug}/spec.md`,
          docContent: `# ${slug}\n`,
        })
      },
      dispose: () => {
        own.dispose()
        rmSync(root, { recursive: true, force: true })
      },
    }
  }

  it('list：N 增至 3 倍，SQL 次数不变（修前逐 Spec getSpec+getSpecAnchor 恒红）', async () => {
    const h = batchHarness()
    try {
      for (const slug of ['a1', 'a2', 'a3', 'a4']) h.seed(slug)
      h.resetSqlCount()
      await h.remote.list({ projectId: 'proj-1' })
      const small = h.sqlCount()
      expect(small).toBeGreaterThan(0)
      for (let i = 1; i <= 8; i += 1) h.seed(`b${i}`)
      h.resetSqlCount()
      await h.remote.list({ projectId: 'proj-1' })
      const large = h.sqlCount()
      expect(large).toBe(small)
    } finally {
      h.dispose()
    }
  })
})
