// host/assembly · 五缝 provider 表 deps 装配（从 index.ts 装配根拆出——常驻 + 兜底 +
// 覆写位择优，零域逻辑，全部委托域本体/组装面）。
import type {
  BugsServicePort,
  ProjectsServicePort,
  WorktreeServicePort,
} from '@dsh-forge/lib-api/ports'
import type { OfficialRegistryFace } from '../projects/registry-adapter.js'
import { createBugsService } from '../bugs/service.js'
import { minimalDirFactsPort } from '../dirs/dir-facts.js'
import type { createSelfAnchorsOf } from '../dirs/self-anchors.js'
import { createProjectsServicePort } from './projects-port.js'
import { createProjectKeyResolver } from './project-key.js'
import type { DirKeysTable } from '../dirs/dir-keys-table.js'
import type { WorktreeIdentityAssembly } from './worktree-identity.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { DeclareDiag } from './diag-bridge.js'
import type { ProjectSeamDeps, SeamDiag } from './seams.js'
import type { ProjectHostConfig } from '../index.js'

/** 三运行时事实解析缝（createSelfAnchorsOf 产物——dirFacts/forge_dirs/task-loop 同源消费） */
export type AnchorsOfFace = ReturnType<typeof createSelfAnchorsOf>

/** deps 装配依赖（host/index.ts 装配期注入——域产物与诊断桥共源） */
export interface ProjectSeamDepsInputs {
  readonly domainDb: ProjectsDomainDb | undefined
  readonly worktreesResident: () => WorktreeServicePort
  readonly identityResolution: WorktreeIdentityAssembly | undefined
  readonly anchorsOf: AnchorsOfFace
  readonly dirKeysTable: DirKeysTable
  readonly diag: SeamDiag
  readonly declareDiag: DeclareDiag
  readonly registryOf: () => OfficialRegistryFace | undefined
}

/**
 * 五缝 provider 表 deps（常驻 + 兜底 + 覆写位择优）：dirFacts 覆写位在场即覆写；归属缝
 * 常驻工厂直调 provideWorktreeIdentity 装配产物（缺席 = undefined，resolveProvider 退兜底
 * ——独立模式 resolveProject 恒 null 语义不变）；projects 常驻真源 = 自有库投影（db 缺 =
 * 劣形②退兜底 stub）；bugs 兜底接真实现（b5707fe4 归属键真源解析链——本库行缺席时经
 * registry 官方锚派生并惰性回写，派生失败 null，I5 拒写语义不变）。
 */
export function buildProjectSeamDeps(
  config: ProjectHostConfig,
  inputs: ProjectSeamDepsInputs,
): ProjectSeamDeps {
  const { domainDb: db, diag } = inputs
  const base = {
    ...(config.dirFacts !== undefined
      ? { dirFacts: config.dirFacts }
      : {
          dirFacts: () =>
            minimalDirFactsPort({
              sourcesOf: inputs.anchorsOf,
              // dirKeys 声明表快照（M2 数据源——声明事件维护，反射枚举退役）
              declarations: () => inputs.dirKeysTable.snapshot(),
              onDeclareDiag: inputs.declareDiag,
            }),
        }),
    worktrees: inputs.worktreesResident,
    ...(inputs.identityResolution !== undefined
      ? { projectResolution: () => inputs.identityResolution }
      : {}),
    projects: (): ProjectsServicePort | undefined => {
      if (db === undefined) return undefined
      return createProjectsServicePort({
        domainDb: db,
        // bug e6351546：face 惰性取法（调用期现查——宿主 face provide 晚于装配亦可达）
        registry: () => config.registry ?? inputs.registryOf(),
        tasksHome: config.tasksHome,
        onDiag: undefined,
      })
    },
    ...(config.overrides !== undefined ? { overrides: config.overrides } : {}),
    onDiag: diag,
  }
  if (db === undefined) return base
  const bugsDeps = config.bugsDeps ?? {
    resolveProjectKey: createProjectKeyResolver({
      domainDb: db,
      registry: config.registry ?? inputs.registryOf(),
      onDiag: (payload) =>
        diag(`[project-bugs] ${payload.level}: ${payload.message}`),
    }),
    resolveMainPath: (projectId: string): string =>
      db.repos.workspaces.getMain(projectId)?.wsPath ?? '',
  }
  return {
    ...base,
    bugs: () =>
      createBugsService({
        bugs: db.repos.bugs,
        resolveProjectKey: bugsDeps.resolveProjectKey,
        resolveMainPath: bugsDeps.resolveMainPath,
        // P1-3：bugs 域失败路径诊断——diag 单源透传（level 随载荷分流）
        onDiag: (payload) =>
          diag(`[project-bugs] ${payload.message}`, payload.level),
      }) as BugsServicePort,
  }
}
