// host/assembly · Typert 遥控器装配（从 index.ts 装配根拆出）——官方 UI 数据第一等通道，
// 控制器注册进根 ctx（forge:* 六族收编 Typert namespace）。装配异常 fail-soft 不阻载。
import type { WorktreeServicePort } from '@dsh-forge/lib-api/ports'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { createSelfDeriveOf } from '../dirs/self-derive.js'
import type { WorktreeRpcService } from '../worktrees/rpc-service.js'
import {
  registerForgeTypertRemotes,
  selfProbeOf,
  type ForgeTypertDeps,
  type TypertAssemblyCtxFace,
} from './typert-remotes.js'
import type { ProjectSeamDeps, SeamDiag } from './seams.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { ProjectHostConfig } from '../index.js'

/** Typert 遥控器装配依赖（host/index.ts 装配期注入——五缝 deps 与诊断桥共源） */
export interface TypertWiringDeps {
  readonly config: ProjectHostConfig
  readonly forgeHome: string
  readonly domainDb: ProjectsDomainDb | undefined
  readonly wsPathOf: (projectId: string) => Promise<string | null>
  readonly seamDeps: ProjectSeamDeps
  readonly worktreesResident: () => WorktreeServicePort
  readonly diag: SeamDiag
  readonly diagEmit:
    | ((payload: Omit<DiagEventPayload, 'process'>) => void)
    | undefined
}

/** Typert worktrees 遥控器数据源 = 常驻 Port 投影（与 forge.worktrees 缝同实例同语义） */
function worktreesSvcOnceOf(
  resident: () => WorktreeServicePort,
): () => WorktreeRpcService {
  let cached: WorktreeRpcService | undefined
  return () => {
    if (cached !== undefined) return cached
    const port = resident() as WorktreeRpcService & WorktreeServicePort
    cached = port
    return port
  }
}

/**
 * Typert 遥控器注册（诊断 emit 桥接 diagEmit 共消费）。selfDerive 缝 = config.tasksHome >
 * forge 根派生两级根 + 碰撞三态同收口（1.32②）；selfProbe 缝 = serve 层认领自证（boot
 * 竞速根治——官方 gateway 2.x invoke 必携 owner Peer，实现归 selfProbeOf 单源）。
 */
export function mountTypertRemotes(
  face: TypertAssemblyCtxFace,
  deps: TypertWiringDeps,
): void {
  const { config, diag } = deps
  try {
    const typertDeps: ForgeTypertDeps = {
      projects: deps.seamDeps.projects,
      bugs: deps.seamDeps.bugs,
      worktrees: worktreesSvcOnceOf(deps.worktreesResident),
      selfDerive: () =>
        createSelfDeriveOf({
          tasksHome: config.tasksHome,
          forgeHome: deps.forgeHome,
          registeredWsPaths: () => {
            const db = deps.domainDb
            if (db === undefined) return []
            return db.repos.projects
              .list()
              .map((p) => db.repos.workspaces.getMain(p.id)?.wsPath)
              .filter((ws): ws is string => typeof ws === 'string' && ws !== '')
          },
        }),
      // 基本信息区数据源（fix-1 插件自装配）：workspaceRoot 官方工作区面 + dirFacts 缝
      //（overrides.dirFacts 在场即覆写）；概览基本信息数据面零 core 服务消费。
      dirsWorkspaceRoot: () => deps.wsPathOf,
      dirFacts: () => config.overrides?.dirFacts ?? deps.seamDeps.dirFacts?.(),
      diag: (line) => {
        diag(line)
        deps.diagEmit?.({
          event: 'typert-remote-register',
          level: 'warn',
          message: line,
        })
      },
      // 派生失败 typed 诊断发射面（AGENTS §7——event 前缀 project-derive-store-dir）
      diagEmit: deps.diagEmit,
      selfProbe: selfProbeOf(face),
    }
    registerForgeTypertRemotes(face, typertDeps)
  } catch (cause) {
    diag(
      `[project-typert] Typert 遥控器装配异常（fail-soft 不阻载）：${String(cause)}`,
    )
  }
}
