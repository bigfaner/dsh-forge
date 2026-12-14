// 1.7 扩展点注入装配（插件侧）：注入缝解析（config 覆写 → ctx 注入服务 → 默认独立模式）
// + git 缺席 fail-soft 零注入。真机 git 链取证见文件尾「真机在场性」节（checkGitPresence
// 默认 runner 打真 PATH——CI/本机无 git 时该节自动跳过语义见用例内 guard）。
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WorktreeIdentityRegistration } from './extension-points.js'
import gitWorktreePlugin, {
  checkGitPresence,
  defaultGetWorktreeDir,
  defaultResolveProject,
  GIT_WORKTREE_IDENTITY_SERVICE,
  GIT_WORKTREE_SERVICE,
  resolveExtensionPoints,
  type GitWorktreeCapability,
} from './index.js'

/** ctx 桩：官方 provide 面记录 + ctx.get 可编程（官方 Context 结构 Proxy——omitProvide = 非 cordis 嵌入态） */
function ctxStub(
  opts: {
    injected?: WorktreeIdentityRegistration | 'throw'
    provideFail?: boolean
    omitProvide?: boolean
  } = {},
) {
  const provided: { name: string; value: GitWorktreeCapability }[] = []
  const diagLines: string[] = []
  const injectedRef: {
    value: WorktreeIdentityRegistration | 'throw' | undefined
  } = { value: opts.injected }
  const target = {} as Context
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop === 'get') {
        return (name: string) => {
          if (name !== GIT_WORKTREE_IDENTITY_SERVICE) return undefined
          const injected = injectedRef.value
          if (injected === 'throw') throw new Error('boom')
          return injected
        }
      }
      if (prop === 'provide' && opts.omitProvide !== true) {
        return (name: string, value: GitWorktreeCapability) => {
          if (opts.provideFail) throw new Error('provide boom')
          provided.push({ name, value })
          return () => provided.pop()
        }
      }
      return Reflect.get(t, prop)
    },
  })
  return {
    ctx,
    provided,
    diagLines,
    setInjected: (value: WorktreeIdentityRegistration): void => {
      injectedRef.value = value
    },
  }
}

const mergeImpl = async (cwd: string) => ({
  projectId: 'p-main',
  projectRoot: cwd,
  isGit: true,
})

describe('resolveExtensionPoints（注入缝解析）', () => {
  it('无注入 → 默认实现 = 独立 worktree 模式（resolveProject 恒 null；目录 <root>/.forge/worktrees）', () => {
    const { ctx } = ctxStub()
    const xp = resolveExtensionPoints(ctx, {})
    expect(xp.resolveProject).toBe(defaultResolveProject)
    expect(xp.getWorktreeDir).toBe(defaultGetWorktreeDir)
    void xp.resolveProject('Z:/any').then((r) => expect(r).toBeNull())
    expect(xp.getWorktreeDir('Z:/repo')).toBe(
      join('Z:/repo', '.forge', 'worktrees'),
    )
  })

  it('ctx 注入缝服务在场 → 集成层实现生效（归并 resolveProject + worktree_dir 列值）', async () => {
    const { ctx } = ctxStub({
      injected: {
        resolveProject: mergeImpl,
        getWorktreeDir: () => 'Z:/wt-custom',
      },
    })
    const xp = resolveExtensionPoints(ctx, {})
    await expect(xp.resolveProject('Z:/repo')).resolves.toEqual({
      projectId: 'p-main',
      projectRoot: 'Z:/repo',
      isGit: true,
    })
    expect(xp.getWorktreeDir('Z:/repo')).toBe('Z:/wt-custom')
  })

  it('config 覆写优先于注入缝服务（嵌入方直配面）', async () => {
    const { ctx } = ctxStub({ injected: { resolveProject: mergeImpl } })
    const xp = resolveExtensionPoints(ctx, {
      getWorktreeDir: () => 'Z:/from-config',
    })
    await expect(xp.resolveProject('Z:/any')).resolves.toEqual({
      projectId: 'p-main',
      projectRoot: 'Z:/any',
      isGit: true,
    })
    expect(xp.getWorktreeDir('Z:/repo')).toBe('Z:/from-config')
  })

  it('注入面形状残缺（null/非对象/缺法）/get 抛异常 → 逐面降级默认（不抛）', () => {
    for (const injected of [
      undefined,
      null,
      42,
      {},
      { resolveProject: 42 },
      'throw',
    ]) {
      const { ctx } = ctxStub({ injected })
      const xp = resolveExtensionPoints(ctx, {})
      expect(xp.resolveProject).toBe(defaultResolveProject)
      expect(xp.getWorktreeDir).toBe(defaultGetWorktreeDir)
    }
  })

  it('注入单面（仅 getWorktreeDir）→ 该面注入、另一面退默认', () => {
    const { ctx } = ctxStub({
      injected: { getWorktreeDir: () => 'Z:/only-dir' },
    })
    const xp = resolveExtensionPoints(ctx, {})
    expect(xp.getWorktreeDir('Z:/r')).toBe('Z:/only-dir')
    expect(xp.resolveProject).toBe(defaultResolveProject)
  })
})

describe('插件激活（git 在场性门 + 能力服务 provide）', () => {
  it('git 在场（stub）→ 经官方 provide 面 provide gitWorktree 具名能力服务；getExtensionPoints 惰性取到晚注入的集成层实现', async () => {
    const { ctx, provided, setInjected } = ctxStub()
    const dispose = gitWorktreePlugin(ctx, { checkGit: async () => true })
    await vi.waitFor(() => expect(provided).toHaveLength(1))
    expect(provided[0]!.name).toBe(GIT_WORKTREE_SERVICE)
    // 激活时注入缝还空（host 装配方晚于 runProfile provide）——调用期先取先得
    const svc = provided[0]!.value
    await expect(
      svc.getExtensionPoints().resolveProject('Z:/any'),
    ).resolves.toBeNull()
    setInjected({ resolveProject: mergeImpl })
    await expect(
      svc.getExtensionPoints().resolveProject('Z:/repo'),
    ).resolves.toEqual({
      projectId: 'p-main',
      projectRoot: 'Z:/repo',
      isGit: true,
    })
    dispose() // 幂等注销
    dispose()
  })

  it('激活即注册 forge/worktree-bind 词汇（bug 80a923ec）：会话恢复 observe 整本日志早于任何 append/read 消费——惰性注册缺席即拒解读历史日志', async () => {
    const { KNOWN_SESSION_EVENT_TYPES } = await import(
      '@deepseek-ai/dsh-session'
    )
    const { WORKTREE_BIND_EVENT_TYPE } = await import('./session-attach.js')
    ;(KNOWN_SESSION_EVENT_TYPES as Set<string>).delete(WORKTREE_BIND_EVENT_TYPE) // 模拟未注册进程
    expect(KNOWN_SESSION_EVENT_TYPES.has(WORKTREE_BIND_EVENT_TYPE)).toBe(false)
    const { ctx } = ctxStub()
    gitWorktreePlugin(ctx, { checkGit: async () => false })
    expect(KNOWN_SESSION_EVENT_TYPES.has(WORKTREE_BIND_EVENT_TYPE)).toBe(true)
  })

  it('git 缺席（stub）→ 零注入（provide 不被调用）——fail-soft 不生效', async () => {
    const { ctx, provided } = ctxStub()
    gitWorktreePlugin(ctx, { checkGit: async () => false })
    await new Promise((r) => setTimeout(r, 20))
    expect(provided).toHaveLength(0)
  })

  it('git 检测异常（注入缝实现带异常上浮）→ 兜底零注入不抛', async () => {
    const { ctx, provided } = ctxStub()
    gitWorktreePlugin(ctx, {
      checkGit: async () => {
        throw new Error('runner boom')
      },
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(provided).toHaveLength(0)
  })

  it('provide 抛异常 → 能力面降级 + diag 留痕（fix-4 不静默），激活不抛、disposer 安全', async () => {
    const { ctx, diagLines } = ctxStub({ provideFail: true })
    const dispose = gitWorktreePlugin(ctx, {
      checkGit: async () => true,
      diag: (l) => diagLines.push(l),
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(() => dispose()).not.toThrow()
    expect(
      diagLines.some(
        (l) => l.includes('[git-worktree]') && l.includes('provide 失败'),
      ),
    ).toBe(true)
  })

  it('ctx 无官方 provide 面（非 cordis 嵌入）→ diag 留痕、激活/disposer 均不抛', async () => {
    const { ctx, diagLines } = ctxStub({ omitProvide: true })
    const dispose = gitWorktreePlugin(ctx, {
      checkGit: async () => true,
      diag: (l) => diagLines.push(l),
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(() => dispose()).not.toThrow()
    expect(
      diagLines.some(
        (l) => l.includes('[git-worktree]') && l.includes('官方面缺席'),
      ),
    ).toBe(true)
  })
})

describe('真机在场性（外部依赖装配面——默认 runner 打真 PATH）', () => {
  it('真机 git --version 探测：本机在场 → true（缺席环境 skip）', async () => {
    const present = await checkGitPresence()
    if (!present) {
      console.warn(
        '[git-worktree] 本机无 git——真机在场用例按缺席环境降级通过（缺席分支由 stub 用例覆盖）',
      )
      return
    }
    expect(present).toBe(true)
    // 真机端到端：真探测在场 → 插件生效（provide 能力服务）
    const { ctx, provided } = ctxStub()
    gitWorktreePlugin(ctx) // 默认 checkGit = 真 git --version
    await vi.waitFor(() => expect(provided).toHaveLength(1))
    expect(provided[0]!.name).toBe(GIT_WORKTREE_SERVICE)
  })
})
