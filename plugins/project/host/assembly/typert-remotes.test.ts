// typert-remotes 单测（八族 forge:* 并入 Typert namespace 新增面）：
// ① marker 表 pin（remoteMethods 快照 = gateway SRC 发现面的端点真源——namespace/method/
//   exportName/mode 逐位断言）；② SRC 形参名单源 pin（wire 名 = JS 形参名——client descriptor
//   表 ui/remote.ts 与本表成对锁定）；③ followSeal 快照钩（baseline + 变化才 yield + abort 出
//   循环）；④ 注册装配（根 ctx plugin 捕获 + 缺族降级清单 + 降级诊断留痕）。
import { describe, expect, it, vi } from 'vitest'
import {
  remoteMethods,
  type TypertRemoteService,
} from '@deepseek-ai/dsh-typert-protocol'
import { unavailableMessage } from './typert-remotes.js'
import { stubBugsService, stubProjectsService } from './seams.js'
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  BugsServicePort,
  DirFactsPort,
  ProjectsServicePort,
} from '@dsh-forge/lib-api/ports'
import type {
  WorktreeListRequest,
  WorktreeSealRequest,
  WorktreeSealResult,
} from '@dsh-forge/lib-api/dto/worktree'
import type {
  ProjectPatch,
  RegisterProjectInput,
} from '@dsh-forge/lib-api/dto/project'
import type { WorktreeRpcService } from '../worktrees/service.js'
import {
  ForgeBugsRemote,
  ForgeDirsRemote,
  ForgeFsRemote,
  ForgeProjectsRemote,
  ForgeWorktreeRemote,
  listDir,
  registerForgeTypertRemotes,
  selfProbeOf,
  SEAL_FOLLOW_INTERVAL_MS,
  type ForgeTypertDeps,
  type TypertAssemblyCtxFace,
} from './typert-remotes.js'

/** marker 端点表投影（namespace/method/exportName/mode 四面快照） */
function endpointsOf(service: TypertRemoteService): string[] {
  return remoteMethods(service).map(
    (m) =>
      `${m.method}${m.exportName !== undefined ? `>${m.exportName}` : ''}${m.mode !== undefined ? `:${m.mode}` : ''}`,
  )
}

type RemoteMethodRef = (...args: never[]) => never

/** 根 ctx plugin 捕获替身（真实 cordis 子 ctx——控制器构造走 reflect.provide） */
function captureRoot(): {
  face: TypertAssemblyCtxFace
  mounted: { name: string; scope: Context }[]
} {
  const mounted: { name: string; scope: Context }[] = []
  const face: TypertAssemblyCtxFace = {
    plugin(options) {
      const scope = new Context()
      mounted.push({ name: options.name, scope })
      options.apply(scope)
      // @ts-expect-error 测试桩同步 apply 承载注册捕获——cordis Fiber 运行期形态由宿主任期构造
      return scope as ReturnType<Context['plugin']>
    },
  }
  return { face, mounted }
}

function fakeCtx(): Context {
  // 真实 cordis ctx（TypertRemoteService 构造期 super(ctx, key) 走 reflect.provide——shape
  // 替身不可满足；seams.test/anchors.cordis.test 同径）
  return new Context()
}

function worktreeServiceWithSeal(
  seal: (request: WorktreeSealRequest) => Promise<WorktreeSealResult>,
): WorktreeRpcService {
  const unused = async (): Promise<never> => {
    throw new Error('unused')
  }
  return {
    list: unused,
    create: unused,
    remove: unused,
    aheadBehind: unused,
    branches: unused,
    checks: unused,
    seal,
    select: async () => ({ ok: true }),
    selected: async () => ({}),
    resolve: async () => ({ resolved: [] }),
    ensureWorkspace: async () => ({}),
  }
}

describe('端点面 pin（gateway SRC 端点真源——strict 生成贡献锁定，手写 descriptor 表已退役）', () => {
  it('forgeProjects：list/register/deriveTaskStoreDir/update 四端点（deriveTaskStoreDir = lib-path 真派生端点，占位已退役）', () => {
    const svc = new ForgeProjectsRemote(fakeCtx(), {})
    expect(endpointsOf(svc)).toEqual([
      'list',
      'register',
      'deriveTaskStoreDir',
      'update',
    ])
  })

  it('forgeBugs：list + get + workbenchPage 三端点（get = 弹窗按需单条全卡读面；workbenchPage = D3/D9 工作台读面单端点）', () => {
    const svc = new ForgeBugsRemote(fakeCtx(), {})
    expect(endpointsOf(svc)).toEqual(['list', 'get', 'workbenchPage'])
  })

  it('forgeBugs.list 列表轻投影：返回行不含卡片不用的大文本字段（详情走 getBug 单条全卡读面）', async () => {
    const svc = new ForgeBugsRemote(fakeCtx(), {
      bugs: () => ({
        ...stubBugsService(),
        listBugs: async () => [
          {
            bugId: 'b1',
            summary: '摘要',
            bugDesc: '完整描述全文',
            triggerDesc: '触发全文',
            expected: '期望全文',
            actual: '实际全文',
            suspected: 'src/x.ts:1',
            bugStatus: 'open',
            fixApproach: '修法总结全文',
            unresolvedReason: '无法复现全文',
            closeReason: '关闭理由全文',
            reporter: 'tester',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    })
    const rows = await svc.list({ projectId: 'p-light' })
    expect(rows).toHaveLength(1)
    const serialized = JSON.stringify(rows)
    for (const field of [
      'bugDesc',
      'triggerDesc',
      '"expected"',
      '"actual"',
      'suspected',
      'fixApproach',
      'unresolvedReason',
      'closeReason',
    ]) {
      expect(serialized).not.toContain(field)
    }
    expect(serialized).toContain('"summary"')
  })

  it('workbenchPage 读失败：diagEmit event=project-bugs-workbench-page 留痕（携带 projectId 与失败因）+ 原错上抛（稳态失败零静默——disc-30）', async () => {
    const diagEmit =
      vi.fn<(p: { level: string; event: string; message: string }) => void>()
    const svc = new ForgeBugsRemote(fakeCtx(), {
      bugs: () => ({
        ...stubBugsService(),
        bugWorkbenchPage: async () => {
          throw new Error('登记册读失败（注入）')
        },
      }),
      diagEmit,
    })
    await expect(
      svc.workbenchPage({ projectId: 'p-diag-probe', limit: 10 }),
    ).rejects.toThrow('登记册读失败（注入）')
    expect(diagEmit).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        event: 'project-bugs-workbench-page',
      }),
    )
    expect(diagEmit.mock.calls[0]?.[0]?.message).toContain('p-diag-probe')
    expect(diagEmit.mock.calls[0]?.[0]?.message).toContain(
      '登记册读失败（注入）',
    )
  })

  it('workbenchPage 成功路径零 diagEmit 发射（不噪声化）', async () => {
    const diagEmit =
      vi.fn<(p: { level: string; event: string; message: string }) => void>()
    const svc = new ForgeBugsRemote(fakeCtx(), {
      bugs: () => ({
        ...stubBugsService(),
        bugWorkbenchPage: async () => ({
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
      }),
      diagEmit,
    })
    await expect(
      svc.workbenchPage({ projectId: 'p-ok', limit: 10 }),
    ).resolves.toHaveProperty('total', 0)
    expect(diagEmit).not.toHaveBeenCalled()
  })

  it('forgeFs：listDir/canonicalize 双端点（canonicalize = bug 9d2905a4 落地判据对账通道）', () => {
    const svc = new ForgeFsRemote(fakeCtx())
    expect(endpointsOf(svc)).toEqual(['listDir', 'canonicalize'])
  })

  it('forgeWorktree：十二端点——remove 以 exportName delete 投影 + followSeal mode:stream + resolve（1.6 归属解析）', () => {
    const svc = new ForgeWorktreeRemote(fakeCtx(), {
      worktrees: () => ({}) as WorktreeRpcService,
    })
    expect(endpointsOf(svc)).toEqual([
      'list',
      'create',
      'remove>delete',
      'aheadBehind',
      'branches',
      'checks',
      'seal',
      'followSeal:stream',
      'select',
      'selected',
      'ensureWorkspace',
      'resolve',
    ])
  })

  it('forgeDirs：facts 单端点（基本信息区五行——host 侧解析下发）', () => {
    expect(endpointsOf(new ForgeDirsRemote(fakeCtx(), {}))).toEqual(['facts'])
  })
})

describe('ForgeDirsRemote.facts（fix-1——core 缺席插件自装配：workspaceRoot 自官方工作区面、forgeDir 插件派生）', () => {
  const WS = 'Z:\\ws\\demo'
  const wsRootOf = (ws: string | null) => () =>
    (async () => ws) as () => Promise<string | null>

  function dirFactsFace(
    overrides: Partial<Pick<DirFactsPort, 'listAnchors'>>,
  ): DirFactsPort {
    return {
      listAnchors: async () => [],
      resolveDestination: async () => '',
      audit: () => ({
        missingPartitions: [],
        misplacedDirs: [],
        strayFiles: [],
      }),
      ...overrides,
    }
  }

  it('core 缺席：workspaceRoot 经插件工作区面 + forgeDir = wsPath/.forge 插件内派生（零 core face）', async () => {
    const svc = new ForgeDirsRemote(fakeCtx(), {
      dirsWorkspaceRoot: wsRootOf(WS),
      dirFacts: () =>
        dirFactsFace({
          listAnchors: async () => [
            {
              dirKey: 'project.docs_dir',
              dir: 'dir:project.docs_dir',
              description: 'd',
            },
            {
              dirKey: 'project.worktrees_dir',
              dir: 'dir:project.worktrees_dir',
              description: 'd',
            },
          ],
        }),
    })
    const rows = await svc.facts({ projectId: 'p-1' })
    expect(rows.map((r) => r.dirKey)).toEqual([
      'workspaceRoot',
      'forgeDir',
      'project.docs_dir',
      'project.worktrees_dir',
    ])
    expect(rows[0]).toEqual({
      dirKey: 'workspaceRoot',
      dir: WS,
      description: '项目工作区根',
    })
    expect(rows[1]).toEqual({
      dirKey: 'forgeDir',
      dir: `${WS}\\.forge`,
      description: '本工作区 .forge 目录',
    })
    expect(rows[2]).toEqual({
      dirKey: 'project.docs_dir',
      dir: 'dir:project.docs_dir',
      description: 'd',
    })
  })

  it('键表行 = dirFacts 全量下发（零写死键清单）；键表解析抛 = 键表段 fail-soft 留空不阻断项目行', async () => {
    const svc = new ForgeDirsRemote(fakeCtx(), {
      dirsWorkspaceRoot: wsRootOf(null),
      dirFacts: () =>
        dirFactsFace({
          listAnchors: async () => {
            throw new Error('anchors unavailable')
          },
        }),
    })
    const rows = await svc.facts({ projectId: 'p-x' })
    expect(rows.every((r) => r.dir === null)).toBe(true)
    expect(rows.map((r) => r.dirKey)).toEqual(['workspaceRoot', 'forgeDir'])
    const noFacts = new ForgeDirsRemote(fakeCtx(), {
      dirsWorkspaceRoot: wsRootOf(WS),
    })
    const bare = await noFacts.facts({ projectId: 'p-1' })
    expect(bare.map((r) => r.dirKey)).toEqual(['workspaceRoot', 'forgeDir'])
    expect(bare[0]?.dir).toBe(WS)
    const throws = new ForgeDirsRemote(fakeCtx(), {
      dirsWorkspaceRoot: () =>
        (async () => {
          throw new Error('boom')
        }) as () => Promise<string | null>,
      dirFacts: () =>
        dirFactsFace({
          listAnchors: async () => {
            throw new Error('anchors unavailable')
          },
        }),
    })
    const safe = await throws.facts({ projectId: 'p-1' })
    expect(safe.slice(0, 2).every((r) => r.dir === null)).toBe(true)
    expect(safe).toHaveLength(2)
  })

  it('双面全缺 → typed unavailable（诚实拒绝）', async () => {
    const svc = new ForgeDirsRemote(fakeCtx(), {})
    await expect(svc.facts({ projectId: 'p-1' })).rejects.toThrow(
      unavailableMessage('facts', 'dirs'),
    )
  })
})

describe('SRC 形参名单源 pin（wire 名 = JS 形参名——client descriptor 表 wire 成对锁定）', () => {
  it('worktree 各方法首形参名 = query；followSeal 尾参 = signal（cancellation 注入位）', () => {
    const svc = Object.create(ForgeWorktreeRemote.prototype) as Record<
      string,
      RemoteMethodRef
    >
    for (const method of [
      'list',
      'create',
      'aheadBehind',
      'branches',
      'checks',
      'seal',
      'followSeal',
      'select',
      'selected',
      'ensureWorkspace',
      'resolve',
    ]) {
      expect(methodParameterNames(svc[method]), method).toEqual([
        'query',
        'signal',
      ])
    }
    expect(methodParameterNames(svc['remove']), 'remove').toEqual([
      'query',
      'signal',
    ])
  })

  it('forgeProjects 形参名：list(signal)/register(input)/deriveTaskStoreDir(workspaceDir)/update(id,patch)', () => {
    const svc = Object.create(ForgeProjectsRemote.prototype) as Record<
      string,
      RemoteMethodRef
    >
    expect(methodParameterNames(svc['list'])).toEqual(['signal'])
    expect(methodParameterNames(svc['register'])).toEqual(['input', 'signal'])
    expect(methodParameterNames(svc['deriveTaskStoreDir'])).toEqual([
      'workspaceDir',
      'signal',
    ])
    expect(methodParameterNames(svc['update'])).toEqual([
      'id',
      'patch',
      'signal',
    ])
  })

  it('forgeFs.listDir 形参名 = (dirPath, signal)', () => {
    const svc = Object.create(ForgeFsRemote.prototype) as Record<
      string,
      RemoteMethodRef
    >
    expect(methodParameterNames(svc['listDir'])).toEqual(['dirPath', 'signal'])
  })

  /** 函数形参名抽取（gateway methodParameterNames 同径——纯标识符源码解析） */
  function methodParameterNames(fn: RemoteMethodRef | undefined): string[] {
    if (fn === undefined) throw new Error('remote method face absent')
    const source = Function.prototype.toString.call(fn)
    const head = source.slice(source.indexOf('(') + 1, source.indexOf(')'))
    return head
      .split(',')
      .map((part) => part.trim().split(/[?:]/)[0]?.trim() ?? '')
      .filter((name) => name !== '')
  }
})

describe('followSeal 快照钩（baseline + 变化才 yield + abort 出循环）', () => {
  it('首帧 = baseline 原样；快照不变不重发；变化才逐帧增量', async () => {
    const baseline = {
      isGit: true,
      sealed: false,
      binding: { worktreePath: '/w', branch: 'main' },
    }
    const queue = [baseline, baseline, { ...baseline, sealed: true }]
    let cursor = 0
    const svc = new ForgeWorktreeRemote(fakeCtx(), {
      worktrees: () =>
        worktreeServiceWithSeal(async () => {
          const frame = queue[Math.min(cursor++, queue.length - 1)]
          if (frame === undefined) throw new Error('seal queue exhausted')
          return frame
        }),
      followIntervalMs: 0,
    })
    const frames: WorktreeSealResult[] = []
    const controller = new AbortController()
    for await (const frame of svc.followSeal(
      { sessionId: 's-1' },
      controller.signal,
    )) {
      frames.push(frame)
      // baseline 重复帧零重发（快照钩 JSON 比对）；sealed 翻转帧到达即 abort 出循环
      if (frame.sealed) controller.abort()
    }
    expect(frames).toHaveLength(2)
    expect(frames[0]).toEqual(baseline)
    expect(frames[1]?.sealed).toBe(true)
  })

  it('重估间隔常量 pin（轮询节拍单源——诊断/调参锚）', () => {
    expect(SEAL_FOLLOW_INTERVAL_MS).toBe(3_000)
  })
})

describe('registerForgeTypertRemotes（根 ctx plugin 装配）', () => {
  it('全族在场 → 五 plugin 挂根 ctx，各 scope 构造控制器（registered 清单）', () => {
    const { face, mounted } = captureRoot()
    const deps: ForgeTypertDeps = {
      projects: () => ({}) as ProjectsServicePort,
      bugs: () => ({}) as BugsServicePort,
      worktrees: () => ({}) as WorktreeRpcService,
      dirFacts: () => ({}) as DirFactsPort,
    }
    const result = registerForgeTypertRemotes(face, deps)
    expect(result.registered).toEqual([
      'forgeProjects',
      'forgeBugs',
      'forgeFs',
      'forgeWorktree',
      'forgeDirs',
    ])
    expect(result.degraded).toEqual([])
    expect(mounted.map((m) => m.name)).toEqual([
      'project-typert-forgeProjects',
      'project-typert-forgeBugs',
      'project-typert-forgeFs',
      'project-typert-forgeWorktree',
      'project-typert-forgeDirs',
    ])
    // 根 ctx 取法：符号键（Symbol.for("cordis.root")——cordis 1.1.0 inject 门控正规取法）
    const rootFace = {
      [Symbol.for('cordis.root')]: face,
      plugin: face.plugin,
    } as TypertAssemblyCtxFace
    const nested = registerForgeTypertRemotes(rootFace, deps)
    expect(nested.registered).toHaveLength(5)
  })

  it('缺族降级（projects/bugs/worktrees/dirs 缺席）→ 仅 forgeFs 注册 + degraded 清单', () => {
    const { face, mounted } = captureRoot()
    const result = registerForgeTypertRemotes(face, {})
    expect(result.registered).toEqual(['forgeFs'])
    expect(result.degraded).toEqual([
      'forgeProjects',
      'forgeBugs',
      'forgeWorktree',
      'forgeDirs',
    ])
    expect(mounted.map((m) => m.name)).toEqual(['project-typert-forgeFs'])
  })

  it('ctx.plugin 缺席（非 cordis 宿主）→ assembly 降级 + 诊断留痕', () => {
    const diag = vi.fn()
    const result = registerForgeTypertRemotes({}, { diag })
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['assembly'])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('ctx.plugin 缺席'),
    )
  })

  it('注册后自探针（boot 竞速根治 R2 host 半）：forgeProjects 注册在场 → selfProbe(forgeProjects, list) 直探一次，ok/失败各落诊断', async () => {
    const diag = vi.fn()
    const selfProbe = vi.fn<(ns: string, method: string) => Promise<void>>()
    const fullDeps: ForgeTypertDeps = {
      projects: () => ({}) as ProjectsServicePort,
      selfProbe,
      diag,
    }
    // ok 腿：完成行先落、自探针随后 ok 行
    selfProbe.mockResolvedValueOnce(undefined)
    const { face } = captureRoot()
    registerForgeTypertRemotes(face, fullDeps)
    await vi.waitFor(() => {
      expect(selfProbe).toHaveBeenCalledWith('forgeProjects', 'list')
      expect(diag).toHaveBeenCalledWith(
        expect.stringContaining('注册后自探针 ok'),
      )
    })
    const lines = diag.mock.calls.map((call) => String(call[0]))
    expect(lines.findIndex((l) => l.includes('注册完成'))).toBeLessThan(
      lines.findIndex((l) => l.includes('注册后自探针 ok')),
    )
    // 失败腿：探针抛错 → 失败因诊断行（fail-soft 不阻载）
    const diag2 = vi.fn()
    registerForgeTypertRemotes(captureRoot().face, {
      projects: () => ({}) as ProjectsServicePort,
      selfProbe: () => Promise.reject(new Error('typertGateway 服务缺席')),
      diag: diag2,
    })
    await vi.waitFor(() => {
      expect(diag2).toHaveBeenCalledWith(
        expect.stringContaining('注册后自探针失败'),
      )
      expect(diag2).toHaveBeenCalledWith(
        expect.stringContaining('typertGateway 服务缺席'),
      )
    })
  })

  it('自探针缺席缝 / forgeProjects 降级 → 不触发直探（零调用）', async () => {
    const selfProbe = vi.fn<(ns: string, method: string) => Promise<void>>()
    // 缝缺席（deps 无 selfProbe）→ 无从调用
    registerForgeTypertRemotes(captureRoot().face, {
      projects: () => ({}) as ProjectsServicePort,
    })
    // forgeProjects 降级（projects 缺）→ 不探
    registerForgeTypertRemotes(captureRoot().face, { selfProbe })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(selfProbe).not.toHaveBeenCalled()
  })
})

describe('selfProbeOf（bug a99a7293——官方 gateway 2.x invoke 必携 owner Peer）', () => {
  it('invoke 请求携 owner Peer（principal.kind = owner + AbortSignal）；结算后 Peer dispose（signal aborted）', async () => {
    interface GatewayInvokeRequest {
      namespace: string
      method: string
      args: Record<string, never>
      peer: {
        principal: { kind: string }
        signal: AbortSignal
        dispose(): Promise<void>
      }
    }
    const requests: GatewayInvokeRequest[] = []
    // 类形态桩（invoke 走原型链——receiver 解绑即红：bare extraction 调用丢 this）
    class GatewayStub {
      async invoke(request: GatewayInvokeRequest) {
        requests.push(request)
        return { ok: true }
      }
    }
    const ctx = new Context()
    ctx.provide('typertGateway', new GatewayStub())
    const probe = selfProbeOf({ [Symbol.for('cordis.root')]: ctx })
    await expect(probe('forgeProjects', 'list')).resolves.toEqual({ ok: true })
    expect(requests).toHaveLength(1)
    const req = requests[0]!
    expect(req.namespace).toBe('forgeProjects')
    expect(req.method).toBe('list')
    expect(req.args).toEqual({})
    expect(req.peer.principal.kind).toBe('owner')
    expect(req.peer.signal).toBeInstanceOf(AbortSignal)
    // 探针结算即 dispose——零悬空 Peer（scope fiber 回收判据 = lifetime signal aborted）
    await vi.waitFor(() => expect(req.peer.signal.aborted).toBe(true))
  })

  it('gateway 缺席 → 缺席错误（fail-soft 语义由注册面诊断承担，本缝只如实抛错）', async () => {
    const probe = selfProbeOf({ [Symbol.for('cordis.root')]: new Context() })
    await expect(probe('forgeProjects', 'list')).rejects.toThrow(
      'typertGateway 服务缺席',
    )
  })
})

describe('ForgeProjectsRemote.deriveTaskStoreDir（去 core 委托——self-derive 单源实现）', () => {
  it('selfDerive 在场：端点唯一实现 = self-derive 缝，结果直返（AC10）', async () => {
    const svc = new ForgeProjectsRemote(fakeCtx(), {
      selfDerive: () => async (workspaceDir: string) => ({
        dir: `T:\\tasks\\self@${workspaceDir.length}`,
      }),
    })
    await expect(svc.deriveTaskStoreDir('Z:\\ws\\demo')).resolves.toEqual({
      dir: 'T:\\tasks\\self@10',
    })
  })

  it('selfDerive 缺席：typed unavailable 诚实拒绝（语义不变）', async () => {
    await expect(
      new ForgeProjectsRemote(fakeCtx(), {}).deriveTaskStoreDir('Z:\\x'),
    ).rejects.toThrow(unavailableMessage('deriveTaskStoreDir', 'projects'))
  })

  it('AC10：core forgeProjects 服务键在场（ctx 提供 carry deriveTaskStoreDir 的 core face）→ 端点不委托 core', async () => {
    const ctx = new Context()
    const coreCalls: string[] = []
    ctx.provide('forgeProjects', {
      deriveTaskStoreDir: async () => {
        coreCalls.push('deriveTaskStoreDir')
        return { dir: 'core-dir' }
      },
    })
    const svc = new ForgeProjectsRemote(ctx, {
      selfDerive: () => async () => ({ dir: 'self-dir' }),
    })
    await expect(svc.deriveTaskStoreDir('Z:\\x')).resolves.toEqual({
      dir: 'self-dir',
    })
    expect(coreCalls, 'core 服务零消费（委托缝已退役）').toEqual([])
  })

  it('派生失败 fail-soft diag emit（host-integration-fixes/1.3）：typed 错误面上抛 + diagEmit event=project-derive-store-dir 断言在座', async () => {
    const diagEmit =
      vi.fn<(p: { level: string; event: string; message: string }) => void>()
    const svc = new ForgeProjectsRemote(fakeCtx(), { diagEmit })
    await expect(svc.deriveTaskStoreDir('Z:\\x')).rejects.toThrow(
      unavailableMessage('deriveTaskStoreDir', 'projects'),
    )
    expect(diagEmit).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        event: 'project-derive-store-dir',
      }),
    )
    expect(diagEmit.mock.calls[0]?.[0]?.message).toContain('projects')
  })

  it('selfDerive 失败：typed 错误原样上抛（真失败不遮蔽）+ diagEmit 留痕（携带失败因）', async () => {
    const diagEmit =
      vi.fn<(p: { level: string; event: string; message: string }) => void>()
    const svc = new ForgeProjectsRemote(fakeCtx(), {
      selfDerive: () => async () => {
        throw new Error('tasksHome 未注入')
      },
      diagEmit,
    })
    await expect(svc.deriveTaskStoreDir('Z:\\x')).rejects.toThrow(
      'tasksHome 未注入',
    )
    expect(diagEmit).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        event: 'project-derive-store-dir',
      }),
    )
    expect(diagEmit.mock.calls[0]?.[0]?.message).toContain('tasksHome 未注入')
  })

  it('派生成功路径零 diagEmit warn 发射（只留常规 diag 行，不噪声化）', async () => {
    const diagEmit =
      vi.fn<(p: { level: string; event: string; message: string }) => void>()
    const svc = new ForgeProjectsRemote(fakeCtx(), {
      selfDerive: () => async () => ({ dir: 'T:\\tasks\\demo@1a2b3c4d' }),
      diagEmit,
    })
    await expect(svc.deriveTaskStoreDir('Z:\\ws\\demo')).resolves.toEqual({
      dir: 'T:\\tasks\\demo@1a2b3c4d',
    })
    expect(diagEmit).not.toHaveBeenCalled()
  })
})

describe('typed unavailable 与 fs listDir（诚实降级面）', () => {
  it('族服务缺席 → 调用期 typed unavailable（projects.list / worktree.*）', async () => {
    await expect(new ForgeProjectsRemote(fakeCtx(), {}).list()).rejects.toThrow(
      unavailableMessage('list', 'projects'),
    )
    await expect(
      new ForgeWorktreeRemote(fakeCtx(), {}).list({} as WorktreeListRequest),
    ).rejects.toThrow(unavailableMessage('*', 'worktree'))
  })

  it('listDir：真实目录只读列举（子目录+文件混合入列 kind 区分 + 名称序 + canonical path）', async () => {
    const root = await mkdtemp(join(tmpdir(), 'forge-typert-fs-'))
    try {
      await mkdir(join(root, 'b-dir'))
      await mkdir(join(root, 'a-dir'))
      await import('node:fs/promises').then((fs) =>
        fs.writeFile(join(root, 'file.txt'), 'x'),
      )
      const listing = await listDir(root)
      expect(listing.path).toBe(root)
      expect(listing.parentPath).not.toBeNull()
      // 混合名称序（目录相对次序不变）+ kind 类型区分
      expect(listing.entries.map((e) => [e.name, e.kind])).toEqual([
        ['a-dir', 'dir'],
        ['b-dir', 'dir'],
        ['file.txt', 'file'],
      ])
      expect(listing.entries[0]?.path).toBe(join(root, 'a-dir'))
      expect(listing.entries[2]?.path).toBe(join(root, 'file.txt'))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('listDir：不可达路径 = 预期运行条件（Error 包装 canonical 路径，非 typed 码位）', async () => {
    const err = await listDir(join(rootAbsent(), 'gone')).then(
      () => null,
      (e: Error) => e,
    )
    expect(err).toBeInstanceOf(Error)
    expect(err?.message).toContain('目录不可达')
  })

  it('canonicalize：realpath 收敛真实拼写与大小写（junction/subst/大小写同径——bug 9d2905a4）', async () => {
    const real = await mkdtemp(join(tmpdir(), 'forge-typert-can-'))
    try {
      // 造与磁盘大小写不同的拼写段（realpathSync.native 收敛真实大小写——自证拼写确非 canonical）
      const segments = real.split(/[\\/]/)
      const last = segments.pop()!
      const spelled = [...segments, last.toUpperCase()].join('\\')
      const { realpathSync } = await import('node:fs')
      expect(realpathSync.native(spelled)).not.toBe(spelled) // 前置：拼写确与真实路径不同
      const svc = new ForgeFsRemote(fakeCtx())
      await expect(svc.canonicalize(spelled)).resolves.toBe(real) // canonical 对账成立
    } finally {
      await rm(real, { recursive: true, force: true })
    }
  })

  it('canonicalize：不可达路径 fail-soft 原样返回（canonical-path.ts 兜底语义同口径）', async () => {
    const absent = join(rootAbsent(), 'gone')
    const svc = new ForgeFsRemote(fakeCtx())
    await expect(svc.canonicalize(absent)).resolves.toBe(absent)
  })

  // typed error 过官方网关保真——Remote 边界翻译官方 RemoteError 形
  //（isDSHRemoteError + code + details），网关 rpcFailure 结构命中原样放行；
  // 非 typed 抛错原样透传（gateway 折叠 gateway/internal 语义不变）。
  describe('typed error 过网关保真（bug 7bf81ee2——Remote 边界翻译）', () => {
    type TypedErrorPayload = Record<
      string,
      string | boolean | readonly string[] | Record<string, string>
    >

    interface TypedErrorShape extends Error {
      readonly isDSHRemoteError?: boolean
      readonly code?: string
      readonly details?: TypedErrorPayload
    }

    /** core 域 typed error 形（core 域 typed error 投影——code + data 附载） */
    function coreStyleTypedError(
      code: string,
      message: string,
      data: TypedErrorPayload,
    ): Error {
      const err = new Error(message)
      Object.assign(err, { name: 'ProjectWriteError', code, data })
      return err
    }

    it('register 端点：typed error（code+data）→ isDSHRemoteError + code + details=data', async () => {
      const svc = new ForgeProjectsRemote(fakeCtx(), {
        projects: () => ({
          ...stubProjectsService(),
          registerProject: async () => {
            throw coreStyleTypedError(
              'ERR_PROJECT_WRITE',
              '应用库写入失败（补偿已执行）',
              {
                wsPath: 'Z:\\w',
                compensated: { workspaceId: 'ws-9', reason: 'r' },
              },
            )
          },
        }),
      })
      const err = await svc
        .register({ workspaceDir: 'Z:\\w', name: 'w' } as RegisterProjectInput)
        .then(
          () => null,
          (e: Error) => e,
        )
      expect((err as TypedErrorShape).isDSHRemoteError).toBe(true)
      expect((err as TypedErrorShape).code).toBe('ERR_PROJECT_WRITE')
      expect((err as TypedErrorShape).details).toEqual({
        wsPath: 'Z:\\w',
        compensated: { workspaceId: 'ws-9', reason: 'r' },
      })
      expect(err?.message).toBe('应用库写入失败（补偿已执行）')
    })

    it('update 端点：typed error 同径翻译（ERR_PROJECT_SORT_INVALID 家族）', async () => {
      const svc = new ForgeProjectsRemote(fakeCtx(), {
        projects: () => ({
          ...stubProjectsService(),
          updateProject: async () => {
            throw coreStyleTypedError(
              'ERR_PROJECT_SORT_INVALID',
              'sortOrders 校验拒绝',
              {
                missingProjectIds: ['p-x'],
              },
            )
          },
        }),
      })
      const err = await svc
        .update('p-1', { sortOrders: { 'p-x': 1 } } as ProjectPatch)
        .then(
          () => null,
          (e: Error) => e,
        )
      expect((err as TypedErrorShape).isDSHRemoteError).toBe(true)
      expect((err as TypedErrorShape).code).toBe('ERR_PROJECT_SORT_INVALID')
    })

    it('非 typed 抛错原样透传（无码位不翻译——gateway/internal 折叠语义不变）', async () => {
      const svc = new ForgeProjectsRemote(fakeCtx(), {
        projects: () => ({
          ...stubProjectsService(),
          registerProject: async () => {
            throw new Error('普通失败')
          },
        }),
      })
      const err = await svc
        .register({ workspaceDir: 'Z:\\w', name: 'w' } as RegisterProjectInput)
        .then(
          () => null,
          (e: Error) => e,
        )
      expect((err as TypedErrorShape).isDSHRemoteError).toBeUndefined()
      expect(err?.message).toBe('普通失败')
    })

    it('已具结构标记的抛错原样透传（插件域 ProjectDomainError 不二次包装）', async () => {
      const svc = new ForgeProjectsRemote(fakeCtx(), {
        projects: () => ({
          ...stubProjectsService(),
          registerProject: async () => {
            const e = new Error(' SuspectedMoveError')
            Object.assign(e, {
              isDSHRemoteError: true as const,
              code: 'ERR_SUSPECTED_MOVE',
              details: { guidance: 'g' },
            })
            throw e
          },
        }),
      })
      const err = await svc
        .register({ workspaceDir: 'Z:\\w', name: 'w' } as RegisterProjectInput)
        .then(
          () => null,
          (e: Error) => e,
        )
      expect((err as TypedErrorShape).code).toBe('ERR_SUSPECTED_MOVE')
      expect((err as TypedErrorShape).details).toEqual({ guidance: 'g' })
    })
  })

  function rootAbsent(): string {
    return join(
      tmpdir(),
      `forge-typert-absent-${Math.random().toString(36).slice(2)}`,
    )
  }
})
