// hero 新会话 e2e 探针入口（走查取证构建用）：
// 真组件 createHeroView + fake rpc（worktree 清单可变）+
// fake api（session.create 守卫回执可变 / prompt / selectModel）。
// window.__probe 钩子供 spec 驱动。
import { createHeroView, HERO_WORKTREE_LIST_CHANNEL } from '../../apps/mobile/src/views/hero.ts'
import type { OfficialApi } from '../../apps/mobile/src/core/api.ts'
import type { RpcResult } from '../../apps/mobile/src/core/rpc.ts'

// 建会话守卫回执（host 建会话守卫语义在探针内仿制：reject = 守卫拒绝）。
type GuardResult = RpcResult<{ sessionId: string }>
let guardResult: GuardResult = { ok: false, error: { code: 'invalid-state', reason: 'worktree 不在场' } }
let lastSessionCreate: unknown

const listPayload = {
  isGit: true,
  entries: [
    { path: 'Z:/proj', workspaceId: 'ws-main', branch: 'main', worktreeName: 'proj', isMain: true },
    { path: 'Z:/wt/fix-mobile-rpc', workspaceId: 'ws-fix', branch: 'fix/mobile-rpc', worktreeName: 'wt-fix', isMain: false },
    { path: 'Z:/wt/feat-pin-durable', workspaceId: 'ws-feat', branch: 'feat/pin-durable', worktreeName: 'wt-feat', isMain: false },
  ],
}

const rpc = {
  async call<T = unknown>(channel: string): Promise<{ ok: true; data: T } | { ok: false; error: { code: string; reason: string } }> {
    if (channel === HERO_WORKTREE_LIST_CHANNEL) return { ok: true, data: listPayload as T }
    return { ok: false, error: { code: 'unknown', reason: channel } }
  },
}

const api: OfficialApi = {
  createSession: async (workspaceId, worktreePath) => {
    lastSessionCreate = { workspaceId, worktreePath }
    if (!guardResult.ok) throw new Error(guardResult.error.reason)
    return guardResult.data
  },
  listSessions: async () => ({ items: [] }),
  history: async () => ({}),
  prompt: async () => ({}),
  cancel: async () => ({}),
  models: async () => ({}),
  selectModel: async () => ({}),
  pendingInteractions: async () => ({}),
  answerInteraction: async () => ({}),
  cancelInteraction: async () => ({}),
  listWorkspaces: async () => ({ items: [] }),
  listAgentPresets: async () => ({ presets: [] }),
  selectAgentPreset: async () => ({}),
  executeCommand: async () => ({}),
  status: async () => true,
}

interface ProbeHooks {
  setGuardResult(next: unknown): void
  readonly lastSessionCreate: unknown
}
;(window as unknown as { __probe: ProbeHooks }).__probe = {
  setGuardResult(next: unknown) {
    guardResult = next as GuardResult
  },
  get lastSessionCreate() {
    return lastSessionCreate
  },
}

const app = document.querySelector<HTMLElement>('#app')!
app.appendChild(
  createHeroView({
    rpc,
    api,
    projectRoot: 'Z:/proj',
    projectName: 'dsh-forge',
    currentBranch: 'main',
    currentWorktreePath: 'Z:/proj',
    workspaceId: 'ws-main',
    onOpenSession: (sessionId) => {
      ;(window as unknown as { __opened?: string }).__opened = sessionId
    },
  }),
)
