// R5 发送拦截现查测试（plugin-project 1.13——RED 锚④，worktree-lifecycle J2 契约供料）：
// 临时 git 仓真机 fixture——拦截回调执行前删树（git worktree remove），发送仍被拒。
// 判据 = 现查：sealOf 回调执行时点经 service.sealForSendGuard → listPresentFresh() 实时
// git worktree list 判定在场性（绕过清单缓存），不消费切换时点快照——TOCTOU 窗口不存在
// （快照式实现此用例即 RED）。生产路径首读会挂清单文件监听（模块内失效）——本文件用例
// 的判定前提是「缓存语义不含监听失效」，一律显式 listWatch: false 关闭监听挂接。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type {
  SessionPromptRequest,
  SessionRequestId,
} from '@deepseek-ai/dsh-api-session-controller'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  createWorktreeRpcService,
  type SessionControllerFace,
  type WorkspaceRegistryFace,
} from './service.js'
import { interceptSessionSends } from './send-guard.js'
import { SessionSealedError } from './seal-guard.js'

const promptRequestOf = (sessionId: string): SessionPromptRequest => ({
  requestId: `req-${sessionId}` as SessionRequestId,
  sessionId: SessionId(sessionId),
  mode: 'queue',
  content: [{ type: 'text', text: 'payload' }],
})

const signalOf = (): AbortSignal => new AbortController().signal

const stubRegistry: WorkspaceRegistryFace = {
  create: async (): Promise<never> => {
    throw new Error('stubRegistry：registry 行为无关用例不应触达 create')
  },
  resolveByPath: async (): Promise<never> => {
    throw new Error('stubRegistry：registry 行为无关用例不应触达 resolveByPath')
  },
}

const root = mkdtempSync(join(tmpdir(), 'r5-present-fresh-'))
const wt = join(root, 'wt-a')
const wtB = join(root, 'wt-b')

const git = (args: string[], cwd = root): void => {
  execFileSync(
    'git',
    ['-c', 'user.name=r5', '-c', 'user.email=r5@test', ...args],
    { cwd, windowsHide: true },
  )
}

git(['init', '--initial-branch', 'main'])
git(['commit', '--allow-empty', '-m', 'seed'])
git(['worktree', 'add', '-b', 'feat/r5', wt])
git(['worktree', 'add', '-b', 'feat/r5b', wtB])

const fakeExt = {
  getExtensionPoints: () => ({
    resolveProject: async (cwd: string) =>
      cwd === root || cwd.startsWith(root)
        ? { projectId: 'p1', projectRoot: root, isGit: true }
        : null,
    getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
  }),
}

afterAll(() => {
  // fail-soft 清理：Windows 上临时目录句柄延迟释放可致 EPERM（存量环境问题，HEAD 基线同现）
  // ——重试后仍失败不令 suite 挂红（os.tmpdir() 目录由 OS 兜底回收），用例判定不受影响。
  try {
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
  } catch {
    // 清理失败静默——临时区目录
  }
})

describe('R5 · 发送拦截回调内 listPresentFresh() 现查（临时 git 仓 fixture）', () => {
  it('回调执行前删树（git worktree remove）→ 发送仍被拒（SessionSealedError）', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWatch: false,
    })
    const controller: SessionControllerFace = {
      prompt: async () => ({ accepted: true }),
      updateQueue: async () => ({ accepted: true }),
    }
    const revoke = interceptSessionSends(controller, (sessionId) =>
      service.sealForSendGuard({ sessionId, cwd: wt }),
    )
    try {
      // 回调执行前删树：盘上事实与 git worktree list 同时消失
      git(['worktree', 'remove', '--force', wt])
      await expect(
        controller.prompt(promptRequestOf('s1'), signalOf()),
      ).rejects.toBeInstanceOf(SessionSealedError)
    } finally {
      revoke()
    }
  })

  it('拦截路径不读清单缓存：缓存未失效（无监听失效）时外部删树后发送仍被拒', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWatch: false,
    })
    const controller: SessionControllerFace = {
      prompt: async () => ({ accepted: true }),
      updateQueue: async () => ({ accepted: true }),
    }
    const revoke = interceptSessionSends(controller, (sessionId) =>
      service.sealForSendGuard({ sessionId, cwd: wtB }),
    )
    try {
      // 预热清单缓存（测试环境无文件监听失效——缓存陈旧度受控）
      await service.seal({ sessionId: 's0', cwd: wtB })
      // 外部 git worktree remove：缓存不经失效出口，仍持有 wtB 在场陈旧行
      git(['worktree', 'remove', '--force', wtB])
      // 前置锚：followSeal 路径（走缓存）此刻确实读到陈旧行——证明缓存既热且未失效
      await expect(
        service.seal({ sessionId: 's2', cwd: wtB }),
      ).resolves.toMatchObject({ sealed: false })
      // 判据：拦截路径（sealForSendGuard）绕过缓存现查 → 必拒
      await expect(
        controller.prompt(promptRequestOf('s1'), signalOf()),
      ).rejects.toBeInstanceOf(SessionSealedError)
    } finally {
      revoke()
    }
  })
})
