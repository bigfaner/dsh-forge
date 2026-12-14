// host/assembly · workspace 域装配缝合面（从 index.ts 装配根拆出）：workspace 域
// domain/changed 事件跟随（官方删除 → 级联删 projects 行）与官方 workspace 域事件全量
// 诊断留痕（纯观测面，零写入）。域逻辑归 projects/workspace-follow.ts 与
// projects/workspace-stream-diag.ts，本面只装配。
import { existsSync } from 'node:fs'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { normalizeFsPath } from '@dsh-forge/lib-path'
import {
  resolveMainCheckoutRoot,
  spawnGitWorktreePorcelain,
} from '@dsh-forge/lib-path/project-root'
import { createRegistryAdapter } from '../projects/registry-adapter.js'
import {
  attachWorkspaceFollow,
  type SessionIdleProbeFace,
  type WorktreeCascadeFace,
  type WorktreePathResolverFace,
} from '../projects/workspace-follow.js'
import { attachWorkspaceStreamDiag } from '../projects/workspace-stream-diag.js'
import { type SessionPersistenceFace } from '../worktrees/index.js'
import { deleteWorktree } from '../worktrees/worktree-ops.js'
import { invalidateResolveCaches } from '../worktrees/service.js'
import {
  rootServiceOf,
  type ProjectPluginCtx,
  type RegistryFace,
} from './ctx-service-faces.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { SeamDiag } from './seams.js'

/** 事件跟随装配依赖（host/index.ts 装配期注入——registry 惰性现查闭包） */
export interface WorkspaceFollowDeps {
  readonly domainDb: ProjectsDomainDb | undefined
  readonly diag: SeamDiag
  readonly diagEmit:
    | ((payload: Omit<DiagEventPayload, 'process'>) => void)
    | undefined
  readonly registryOf: () => RegistryFace
}

/**
 * workspace 域事件跟随与全量诊断留痕装配（db 缺席 = 零订阅）。registry 惰性现查闭包——
 * 每个消费点调用期求值，禁 memoize（AGENTS 1.6）；经 registry-adapter 适配官方 face。
 */
export function attachWorkspaceFollowers(
  face: ProjectPluginCtx,
  deps: WorkspaceFollowDeps,
): {
  readonly disposeWorkspaceFollow: (() => void) | undefined
  readonly disposeWorkspaceStreamDiag: () => void
} {
  const onDiag =
    (prefix: string) =>
    (payload: Omit<DiagEventPayload, 'process'>): void => {
      deps.diag(`[${prefix}] ${payload.message}`, payload.level)
      deps.diagEmit?.(payload)
    }
  const followRegistry = () => createRegistryAdapter(deps.registryOf())
  // Goal 4 级联真删（bug 702f9f11）：worktree 成员 workspace 删除 → git worktree remove
  // （非 force；执行面 = worktree-ops.deleteWorktree，结构化 argv、显式 cwd、超时，禁 shell）。
  const disposeWorkspaceFollow =
    deps.domainDb !== undefined
      ? attachWorkspaceFollow(
          face as Parameters<typeof attachWorkspaceFollow>[0],
          {
            projects: deps.domainDb.repos.projects,
            workspaces: deps.domainDb.repos.workspaces,
            onDiag: onDiag('project-workspace-follow'),
            registry: followRegistry,
            worktreeCascade: createWorktreeCascadeFace({
              onDiag: onDiag('project-workspace-follow'),
              onRemoved: (projectRoot) => invalidateResolveCaches(projectRoot),
            }),
            // bug 7cffdf64 识别真源：worktree 路径反查面——porcelain 现查（lib-path 单源）。
            worktreePathResolver: createWorktreePathResolver(),
            // 守卫②「非空闲」口径现证缝（主会话裁决 2026-12-05）：官方 sessionPersistence
            // 读句柄惰性取法（逐消费点现查）；读面缺席/失败 → 保守视为非空闲跳过删除。
            sessionIdleProbe: createSessionIdleProbe(rootServiceOf(face)),
          },
        )
      : undefined
  // 官方 workspace 域事件全量诊断留痕（纯观测面，零写入；订阅登记失败 fail-soft 不阻载）。
  const disposeWorkspaceStreamDiag = attachWorkspaceStreamDiag(
    face as Parameters<typeof attachWorkspaceStreamDiag>[0],
    {
      onDiag: onDiag('project-workspace-stream'),
      registry: followRegistry,
    },
  )
  return {
    disposeWorkspaceFollow,
    disposeWorkspaceStreamDiag: () => disposeWorkspaceStreamDiag?.(),
  }
}

/**
 * Goal 4 级联删除执行面工厂（bug 702f9f11）。Git 动词唯一 = worktree-ops.deleteWorktree
 * 投影（非 force，确认回调恒通过——删除决策归域事件跟随）；onRemoved = worktrees 域
 * 清单/解析缓存唯一失效出口。
 */
function createWorktreeCascadeFace(deps: {
  readonly onDiag: (payload: DiagEventPayload) => void
  readonly onRemoved?: ((projectRoot: string) => void) | undefined
}): () => WorktreeCascadeFace {
  return () => ({
    removeWorktree: async ({ cwd, path }) => {
      await deleteWorktree(cwd, path, async () => true)
    },
    pathPresent: (wsPath) => existsSync(wsPath),
    notify: (notice) => {
      deps.onDiag({
        level: 'warn',
        event: notice.kind,
        message: notice.message,
        process: 'main',
      })
    },
    onRemoved: deps.onRemoved,
  })
}

/**
 * 会话空闲探针工厂（守卫②「非空闲」口径现证——读缝 = 官方 sessionPersistence.open
 * (id,'read') 事件切片）：空会话（header-only）= 零事件 false；有事件 true；读面缺席/
 * 读失败/形状劣形 = undefined（域侧保守视为非空闲）。persistence 缺席 = 探针面 undefined。
 */
function createSessionIdleProbe(
  rootService: (name: string) => SessionPersistenceFace | undefined,
): () => SessionIdleProbeFace | undefined {
  return () => {
    let persistence: SessionPersistenceFace | undefined
    try {
      persistence = rootService('sessionPersistence')
    } catch {
      return undefined
    }
    if (persistence === undefined) return undefined
    return {
      hasEvents: async (sessionId) => {
        // 方法形式调用保 this 接收者（0.58.9 实证：拆离调用触发后端报错）。
        const handle = await persistence.open(SessionId(sessionId), 'read')
        try {
          const page = await handle.read(0, 50)
          const events = page.events
          // 非空闲判据（主会话裁决字面口径）= 已有用户/助手消息；官方自动建会话即追加
          // permission/preset 等预设事件——零事件 ≠ 空会话，只认 message 类事件。
          return events.some(
            (e) => e.type === 'user/message' || e.type === 'assistant/message',
          )
        } finally {
          await handle.close()
        }
      },
    }
  }
}

/**
 * worktree 路径反查面工厂（bug 7cffdf64 识别真源——porcelain 现查归 lib-path 单源）：
 * 快照路径在清单内 → kind=worktree（projectRoot=主检出根=首条目）；路径即主检出 →
 * kind=main；探针失败/空清单/不在清单 = undefined（fail-soft，由跟随侧 warn 留痕）。
 */
function createWorktreePathResolver(): () => WorktreePathResolverFace {
  return () => ({
    resolve: async (wsPath) => {
      const probe = resolveMainCheckoutRoot(wsPath, spawnGitWorktreePorcelain)
      if (probe.entries === undefined || probe.root === undefined)
        return undefined
      const key = normalizeFsPath(wsPath)
      if (!probe.entries.some((entry) => normalizeFsPath(entry.path) === key))
        return undefined
      return {
        kind: normalizeFsPath(probe.root) === key ? 'main' : 'worktree',
        projectRoot: probe.root,
      }
    },
  })
}
