// host/assembly · 五缝 provider 表装配单点（五缝合拢——proposal §三下沉面 +
// code-design §6「服务装配层重订：service = seam，一 service 多 provider」）。
// 五缝：forge.projects / forge.worktrees / forge.projectResolution / forge.bugs / forge.dirFacts。
// 装配语义（设计正本 §6，此处为唯一实现面）：
//   · 常驻 provider：域实现惰性工厂（装配期由 deps 注入——db/registry 等重依赖装配期闭包）；
//   · 兜底 provider：独立模式面（projects 恒空清单 / worktrees 独立模式 / resolution 默认 /
//     bugs 拒 ErrUnavailable / dirFacts 仅内置键集）；
//   · 覆写 provider：宿主/组合器注入（deps.overrides）——注入在场即覆写、劣形退常驻再退兜底；
//   · 择优在装配期一次完成，运行期不切换。
// 消费面（plugin-interaction-contract 起零反射）：resolveProjectSeamProviders(deps) 产出
//   portsOf() 闭包——host/index.ts 挂 forge/project-ports-query 查询监听每次现答，包内消费方
//   直接经 portsOf() 取端口（跨插件 provide/inject 注入面已退役）。
import type { DiagLevel } from '@dsh-forge/lib-api/diag'
import type {
  BugsServicePort,
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
  WorktreeServicePort,
} from '@dsh-forge/lib-api/ports'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type { WorktreeSealResult } from '@dsh-forge/lib-api/dto/worktree'
import { createDefaultExtensionPoints } from '../worktrees/extension-points.js'
import { WORKTREE_DIR_RELATIVE } from '../worktrees/service.js'

/** 五缝服务键单源（起常量正本在 lib/api/plugin-contracts——契约测试对账锚；本面再导出
 *  供包内装配与测试同锚引用，禁字面量散落） */
export { PROJECT_SEAM_KEYS } from '@dsh-forge/lib-api/plugin-contracts'

/** 缝契约键类型（ProjectPortsSnapshot 五键——lib 契约单源派生，不另立第二份名单） */
export type ProjectSeamKey = keyof ProjectPortsSnapshot

type ProjectSeamPort = NonNullable<ProjectPortsSnapshot[ProjectSeamKey]>

/** 诊断缝（行形态 + 可选级别——级别缺席 = warn；缺省出口 consoleDiagFallback 按级分流） */
export type SeamDiag = (line: string, level?: DiagLevel) => void

/** 常驻 provider 惰性工厂（装配期闭包重依赖——实例化失败 = 退兜底）。
 *  返回 undefined 允许（运行期真源现查缺席——如宿主 core 服务未装载且自建库未开）：
 *  resolveProvider 对 undefined 显式退兜底，不静默挂空 provider。 */
export type ResidentFactory<T> = () => T | undefined

/** 覆写 provider（宿主注入位——在场即覆写常驻） */
export type OverrideProvider<T> = T

/** 五缝装配依赖：常驻工厂 + 覆写位（均可选——缺席该缝 = 退兜底面） */
export interface ProjectSeamDeps {
  readonly projects?: ResidentFactory<ProjectsServicePort> | undefined
  readonly worktrees?: ResidentFactory<WorktreeServicePort> | undefined
  readonly projectResolution?:
    | ResidentFactory<ProjectResolutionPort>
    | undefined
  readonly bugs?: ResidentFactory<BugsServicePort> | undefined
  readonly dirFacts?: ResidentFactory<DirFactsPort> | undefined
  /** 覆写位（宿主注入——形状劣形 = 整缝退常驻/兜底） */
  readonly overrides?: {
    readonly projects?: OverrideProvider<ProjectsServicePort> | undefined
    readonly worktrees?: OverrideProvider<WorktreeServicePort> | undefined
    readonly projectResolution?:
      | OverrideProvider<ProjectResolutionPort>
      | undefined
    readonly bugs?: OverrideProvider<BugsServicePort> | undefined
    readonly dirFacts?: OverrideProvider<DirFactsPort> | undefined
  }
  readonly onDiag?: SeamDiag | undefined
}

/* ------------------------------------------------------------------ */
/* 兜底 provider（独立模式面——各缝语义见 code-design §6）               */
/* ------------------------------------------------------------------ */

/** projects 兜底：零库恒空清单（register/get/update 拒不可用——typed 错误上抛消费面） */
export function stubProjectsService(onDiag?: SeamDiag): ProjectsServicePort {
  const unavailable = async (): Promise<never> => {
    throw new Error(
      'forge.projects seam unavailable（独立模式兜底——project.db 未装配）',
    )
  }
  onDiag?.('[project-seams] forge.projects 兜底 provider 激活（零库恒空清单）')
  const stub: ProjectsServicePort = {
    registerProject: unavailable,
    listProjects: async () => [],
    getProject: async () => null,
    updateProject: unavailable,
    reconcileAtStartup: async () => ({ repaired: [], orphans: [] }),
    // 善后链委托动词——兜底面零库，解析恒 null / 删行恒 false
    // （幂等收敛语义，与 B13 同族）
    findProjectIdByWorkspace: async () => null,
    deleteProject: async () => false,
    // knowledge-worktree-multi-checkout §1.1——兜底面零库恒无检出，mainPathOf 恒 undefined
    mainPathOf: () => undefined,
  }
  return stub
}

/** worktrees 兜底：独立模式（list 恒零 / create/delete 拒不可用——封闭写集未装配 /
 *  resolve 恒空集 / seal 恒未封存——rpc-service 独立模式同语义） */
export function standaloneWorktreeService(
  onDiag?: SeamDiag,
): WorktreeServicePort {
  const writeUnavailable = async (): Promise<never> => {
    throw new Error(
      'forge.worktrees create/delete unavailable（独立模式兜底——worktree 封闭写集未装配）',
    )
  }
  onDiag?.(
    '[project-seams] forge.worktrees 兜底 provider 激活（独立 worktree 模式）',
  )
  return {
    list: async () => ({ isGit: false, entries: [] }),
    create: writeUnavailable,
    delete: writeUnavailable,
    ensureWorkspace: async () => ({}),
    select: async () => ({ ok: true }),
    seal: async () => {
      const sealed: WorktreeSealResult = {
        isGit: false,
        sealed: false,
        binding: null,
      }
      return sealed
    },
    resolve: async () => ({ resolved: [] }),
    getWorktreeDir: (projectRoot: string) =>
      `${projectRoot}/${WORKTREE_DIR_RELATIVE}`,
    resolveProject: async () => null,
  }
}

/** projectResolution 兜底 = 既有默认 provider（extension-points——resolveProject 恒 null） */
export function defaultResolutionService(): ProjectResolutionPort {
  return createDefaultExtensionPoints()
}

/** bugs 兜底：空实现（register 拒 ErrUnavailable 语义——code-design §6） */
export function stubBugsService(onDiag?: SeamDiag): BugsServicePort {
  const unavailable = async (): Promise<never> => {
    throw new Error(
      'forge.bugs seam unavailable（独立模式兜底——project.db 未装配）',
    )
  }
  onDiag?.('[project-seams] forge.bugs 兜底 provider 激活（register 拒不可用）')
  const stub: BugsServicePort = {
    registerBug: unavailable,
    resolveBug: unavailable,
    updateBug: unavailable,
    listBugs: async () => [],
    getBug: unavailable,
    aggregateByErrorType: async () => [],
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
  }
  return stub
}

/** dirFacts 兜底位说明：契约 = host/dirs minimalDirFactsPort（仅内置键集）——
 *  本装配面的 deps.dirFacts 缺席时以「拒绝工厂」占位，真实最小兜底由 host/dirs 提供
 *  （消费侧见 host/dirs/dir-facts.ts；此处不复制第二份实现）。 */
function missingDirFacts(): DirFactsPort {
  throw new Error('forge.dirFacts resident factory absent（装配缺位）')
}

/* ------------------------------------------------------------------ */
/* 装配期择优 + provider 表                                             */
/* ------------------------------------------------------------------ */

/** 覆写形状校验（注册值非对象/缺法 → 整缝覆写位作废） */
function usableOverride<T extends object>(raw: T | undefined): T | undefined {
  if (raw === undefined || raw === null || typeof raw !== 'object')
    return undefined
  return Object.keys(raw).length > 0 ? raw : undefined
}

/** 单缝择优：覆写（形状合格）→ 常驻（工厂惰性）→ 兜底。返回 provider 工厂。 */
function resolveProvider<T extends ProjectSeamPort>(
  key: ProjectSeamKey,
  override: OverrideProvider<T> | undefined,
  resident: ResidentFactory<T> | undefined,
  fallback: () => T,
  onDiag: SeamDiag | undefined,
): () => T {
  const usable = usableOverride<T>(override)
  if (usable !== undefined) {
    onDiag?.(`[project-seams] ${key} 覆写 provider 在场——装配期覆写常驻`)
    return () => usable
  }
  if (resident === undefined) return fallback
  return () => {
    try {
      const instance = resident()
      if (
        instance === undefined ||
        instance === null ||
        typeof instance !== 'object'
      ) {
        onDiag?.(`[project-seams] ${key} 常驻工厂产出非对象——退兜底`)
        return fallback()
      }
      return instance
    } catch (cause) {
      onDiag?.(
        `[project-seams] ${key} 常驻工厂实例化抛错——退兜底：${String(cause)}`,
      )
      return fallback()
    }
  }
}

/**
 * 五缝 provider 表（装配期择优一次成型；provider 惰性——首调才实例化）。
 * ports() 每次调用逐缝现调 provider 工厂，返回当次五缝端口快照（检测永不缓存——
 * AGENTS 1.6）：单缝 provider 产出失败 = 快照该键缺席（降级语义由消费方各自承接）；
 * 单装形态下兜底 provider 即该缝真源，查询应答携兜底端口而非缺席。
 */
export function resolveProjectSeamProviders(deps: ProjectSeamDeps): {
  readonly ports: () => ProjectPortsSnapshot
} {
  const overrides = deps.overrides ?? {}
  const plan: readonly {
    readonly key: ProjectSeamKey
    readonly factory: () => ProjectSeamPort
  }[] = [
    {
      key: 'forge.projects',
      factory: resolveProvider(
        'forge.projects',
        overrides.projects,
        deps.projects,
        () => stubProjectsService(deps.onDiag),
        deps.onDiag,
      ),
    },
    {
      key: 'forge.worktrees',
      factory: resolveProvider(
        'forge.worktrees',
        overrides.worktrees,
        deps.worktrees,
        () => standaloneWorktreeService(deps.onDiag),
        deps.onDiag,
      ),
    },
    {
      key: 'forge.projectResolution',
      factory: resolveProvider(
        'forge.projectResolution',
        overrides.projectResolution,
        deps.projectResolution,
        defaultResolutionService,
        deps.onDiag,
      ),
    },
    {
      key: 'forge.bugs',
      factory: resolveProvider(
        'forge.bugs',
        overrides.bugs,
        deps.bugs,
        () => stubBugsService(deps.onDiag),
        deps.onDiag,
      ),
    },
    {
      key: 'forge.dirFacts',
      factory: resolveProvider(
        'forge.dirFacts',
        overrides.dirFacts,
        deps.dirFacts,
        missingDirFacts,
        deps.onDiag,
      ),
    },
  ]
  return {
    ports: (): ProjectPortsSnapshot => {
      const snapshot: ProjectPortsSnapshot = {}
      for (const { key, factory } of plan) {
        try {
          const instance = factory()
          if (
            instance === undefined ||
            instance === null ||
            typeof instance !== 'object'
          ) {
            deps.onDiag?.(
              `[project-seams] ${key} provider 产出非对象——端口快照该缝降级`,
            )
            continue
          }
          putSeam(snapshot, key, instance)
        } catch (cause) {
          deps.onDiag?.(
            `[project-seams] ${key} provider 产出抛错——端口快照该缝降级：${String(cause)}`,
          )
        }
      }
      return snapshot
    },
  }
}

function putSeam<K extends ProjectSeamKey>(
  snapshot: ProjectPortsSnapshot,
  key: K,
  instance: ProjectPortsSnapshot[K],
): void {
  snapshot[key] = instance
}
