// bug 7ba48c55（diag-face-consolidation 统一口径）：诊断缝缺席的 console 兜底必须按级
// 分流——error→console.error、其余→console.warn（expert-squad index.ts 配方），禁止直落
// 单级 console.warn 兜底。三站点：index.ts config.diag 兜底 / rpc-service.ts deps.warn 兜底
// / send-guard.ts warn 参数兜底。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import gitWorktreePlugin, { type GitWorktreeCapability } from './index.js'
import {
  createWorktreeRpcService,
  type SessionControllerFace,
} from './service.js'
import { interceptSessionSends } from './send-guard.js'
import type {
  SessionPromptRequest,
  SessionRequestId,
} from '@deepseek-ai/dsh-api-session-controller'
import { SessionId } from '@deepseek-ai/dsh-session'

afterEach(() => {
  vi.restoreAllMocks()
})

function ctxStub(
  provide?: (name: string, value: GitWorktreeCapability) => () => void,
): Context {
  return new Proxy({} as Context, {
    get(target, prop) {
      if (prop === 'provide') return provide
      return Reflect.get(target, prop)
    },
  })
}

const promptRequestOf = (sessionId: string): SessionPromptRequest => ({
  requestId: `req-${sessionId}` as SessionRequestId,
  sessionId: SessionId(sessionId),
  mode: 'queue',
  content: [],
})

describe('诊断缝缺席 console 兜底按级分流（bug 7ba48c55）', () => {
  it('index.ts：config.diag 缺席 + provide 失败（error 级）→ console.error，不落 console.warn', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dispose = gitWorktreePlugin(
      ctxStub(() => {
        throw new Error('boom')
      }),
      {
        checkGit: async () => true,
      },
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    dispose()
    expect(err).toHaveBeenCalledTimes(1)
    expect(err.mock.calls[0]?.[0]).toContain('provide 失败')
    expect(warn).not.toHaveBeenCalled()
  })

  it('index.ts：config.diag 缺席 + 官方 provide 面缺席（error 级）→ console.error', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dispose = gitWorktreePlugin(ctxStub(), {
      checkGit: async () => true,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    dispose()
    expect(err).toHaveBeenCalledTimes(1)
    expect(err.mock.calls[0]?.[0]).toContain('官方面缺席')
  })

  it('rpc-service.ts：deps.warn 缺席 + workspace 懒物化失败（warn 级）→ console.warn', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const service = createWorktreeRpcService({
      workspaceRegistry: () => ({
        create: async (): Promise<never> => {
          throw new Error('registry boom')
        },
        resolveByPath: async () => undefined,
      }),
    })
    await service.ensureWorkspace({
      path: process.cwd(),
      projectRoot: process.cwd(),
    })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('workspace 懒物化失败')
    expect(err).not.toHaveBeenCalled()
  })

  it('send-guard.ts：warn 缺席 + 判读链异常 fail-open（warn 级）→ console.warn', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const controller: SessionControllerFace = {
      prompt: async () => ({ accepted: true }),
      updateQueue: async () => ({ accepted: true }),
    }
    const restore = interceptSessionSends(controller, async () => {
      throw new Error('seal boom')
    })
    await expect(
      controller.prompt(promptRequestOf('s1'), new AbortController().signal),
    ).resolves.toEqual({ accepted: true })
    restore()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('发送拦截判读失败')
    expect(err).not.toHaveBeenCalled()
  })
})
