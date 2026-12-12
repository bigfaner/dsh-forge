// 归属解析三级查询单测（knowledge-worktree-multi-checkout——design §1.2/§1.3、
// test-strategy §2 Goal 1）：被测对象 = host/index.ts 装配端 createProjectKeyResolver
// 闭包（① project 端口 mainPathOf → ② 自有注册表 registryQuery 回落 → ③ lib-path
// resolveProjectKey 兜底）。
// 替身口径（spec §5 禁 mkdir 假子树）：project 端口查询用 serial 快照桩（先例
// spec/tests/prompt/index.test.ts:235——ctx 侧 emit 应答 FORGE_PROJECT_PORTS_QUERY
// 快照）；git 侧 spawnSync 全量替身（spy——命中径零 git 调用断言）。
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { PluginEventEmit } from '@dsh-forge/lib-api/plugin-events'
import { canonicalizePath, projectKeyOf } from '@dsh-forge/lib-path'
import { createProjectKeyResolver } from '../../host/index.js'

const { spawnSyncMock } = vi.hoisted(() => ({ spawnSyncMock: vi.fn() }))
// git 生产探针全量替身（lib-path project-root 的 spawnSync 模块绑定）——任何 git 调用
// 皆计入 spy，命中径零 git 断言以调用计数为零收口。
vi.mock('node:child_process', () => ({ spawnSync: spawnSyncMock }))

const MAIN_WS = 'C:\\ws\\main'
const WORKTREE_CWD = 'C:\\ws\\main\\.forge\\worktrees\\wt-a'

type PortsSnapshotStub = {
  readonly 'forge.projects'?: {
    mainPathOf(cwd: string): string | undefined
  }
}

/** project 端口查询替身（serial 快照桩——mainPathOf 可缺席；缺席 = 缺席降级形态） */
function portsStub(mainPathOf?: (cwd: string) => string | undefined): {
  emit: PluginEventEmit
  calls: string[]
} {
  const calls: string[] = []
  return {
    calls,
    emit: (event) => {
      if (event !== FORGE_PROJECT_PORTS_QUERY) return Promise.resolve(undefined)
      const snapshot: PortsSnapshotStub = mainPathOf
        ? {
            'forge.projects': {
              mainPathOf: (cwd: string): string | undefined => {
                calls.push(cwd)
                return mainPathOf(cwd)
              },
            },
          }
        : {}
      return Promise.resolve(snapshot)
    },
  }
}

/** 诊断收集面（emit 推数组） */
function diagCollector(): DiagEventPayload[] {
  const diags: DiagEventPayload[] = []
  return diags
}

const resolverWith = (opts: {
  ports?: ReturnType<typeof portsStub>
  registryQuery?: (cwd: string) => string | undefined
  diags?: DiagEventPayload[]
}): ((cwd: string) => Promise<string | undefined>) =>
  createProjectKeyResolver({
    ...(opts.ports !== undefined ? { portsQueryEmit: opts.ports.emit } : {}),
    registryQuery:
      opts.registryQuery ??
      ((): string | undefined => {
        throw new Error('registryQuery 替身缺席——不应被触达')
      }),
    ...(opts.diags !== undefined
      ? {
          emit: (payload: DiagEventPayload): void =>
            void opts.diags!.push(payload),
        }
      : {}),
  })

describe('createProjectKeyResolver——归属解析三级查询（异步）', () => {
  it('主检出 cwd：端口未命中 + 注册表整串命中 → key = projectKeyOf(主检出)，零 git 调用', async () => {
    spawnSyncMock.mockClear()
    const ports = portsStub(() => undefined)
    const registryCalls: string[] = []
    const resolve = resolverWith({
      ports,
      registryQuery: (cwd) => {
        registryCalls.push(cwd)
        return cwd === MAIN_WS ? MAIN_WS : undefined
      },
    })
    const key = await resolve(MAIN_WS)
    expect(key).toBe(projectKeyOf(MAIN_WS))
    expect(ports.calls).toEqual([canonicalizePath(MAIN_WS)])
    expect(registryCalls).toEqual([MAIN_WS])
    expect(spawnSyncMock).not.toHaveBeenCalled()
  })

  it('project 在场且关系表有 worktree 行：mainPathOf 命中 → worktree cwd 与主检出同键；二级未触、零 git、一条 info', async () => {
    spawnSyncMock.mockClear()
    const ports = portsStub((cwd) =>
      cwd === canonicalizePath(WORKTREE_CWD) ? MAIN_WS : undefined,
    )
    const registryCalls: string[] = []
    const diags = diagCollector()
    const resolve = resolverWith({
      ports,
      registryQuery: (cwd) => {
        registryCalls.push(cwd)
        return undefined
      },
      diags,
    })
    const worktreeKey = await resolve(WORKTREE_CWD)
    const mainKey = await resolve(MAIN_WS)
    expect(worktreeKey).toBe(projectKeyOf(MAIN_WS))
    expect(mainKey).toBe(projectKeyOf(MAIN_WS))
    expect(ports.calls).toEqual([
      canonicalizePath(WORKTREE_CWD),
      canonicalizePath(MAIN_WS),
    ])
    expect(registryCalls).toEqual([MAIN_WS])
    expect(spawnSyncMock).not.toHaveBeenCalled()
    const infos = diags.filter((d) => d.level === 'info')
    expect(infos).toHaveLength(1)
    expect(infos[0]!.event).toBe('knowledge-ownership')
    expect(infos[0]!.cwd).toBe(WORKTREE_CWD)
    expect(infos[0]!.message).toContain(MAIN_WS)
  })

  it('project 缺席（serial 无应答）：注册表回落整串命中主检出行 → 主检出键', async () => {
    spawnSyncMock.mockClear()
    const resolve = resolverWith({
      registryQuery: (cwd) => (cwd === MAIN_WS ? MAIN_WS : undefined),
    })
    const key = await resolve(MAIN_WS)
    expect(key).toBe(projectKeyOf(MAIN_WS))
    expect(spawnSyncMock).not.toHaveBeenCalled()
  })

  it('project 缺席 + 注册表保留段子树命中父项目行 → 主检出键（第②级回落，零 git）', async () => {
    spawnSyncMock.mockClear()
    const diags = diagCollector()
    const resolve = resolverWith({
      registryQuery: (cwd) => (cwd === WORKTREE_CWD ? MAIN_WS : undefined),
      diags,
    })
    const key = await resolve(WORKTREE_CWD)
    expect(key).toBe(projectKeyOf(MAIN_WS))
    expect(spawnSyncMock).not.toHaveBeenCalled()
    // 归拢成功对照：一条 info（主检出 ≠ cwd）
    const infos = diags.filter((d) => d.level === 'info')
    expect(infos).toHaveLength(1)
    expect(infos[0]!.message).toContain(MAIN_WS)
  })

  it('三级未命中（保留段 cwd + 注册表 miss + git 清单不含 cwd）→ cwd 键 + 一条 warn 携回退原因', async () => {
    spawnSyncMock.mockReset()
    spawnSyncMock.mockReturnValue({
      status: 0,
      stdout: 'worktree Z:/other/repo\nHEAD abc\nbranch refs/heads/main\n',
      stderr: '',
    })
    const diags = diagCollector()
    const resolve = resolverWith({ registryQuery: () => undefined, diags })
    const key = await resolve(WORKTREE_CWD)
    expect(key).toBe(projectKeyOf(WORKTREE_CWD))
    const warns = diags.filter((d) => d.level === 'warn')
    expect(warns).toHaveLength(1)
    expect(warns[0]!.event).toBe('knowledge-ownership')
    expect(warns[0]!.cwd).toBe(WORKTREE_CWD)
    expect(warns[0]!.message).toContain('回退')
  })

  it('三级未命中（git 探针抛错形态）→ 同样回退 cwd 键 + 一条 warn', async () => {
    spawnSyncMock.mockReset()
    spawnSyncMock.mockReturnValue({
      status: 1,
      stdout: '',
      stderr: 'git not found',
    })
    const diags = diagCollector()
    const resolve = resolverWith({ registryQuery: () => undefined, diags })
    const key = await resolve(WORKTREE_CWD)
    expect(key).toBe(projectKeyOf(WORKTREE_CWD))
    expect(diags.filter((d) => d.level === 'warn')).toHaveLength(1)
  })

  it('project 缺席 + 注册表未命中 + 非保留段 cwd：回退 cwd 键（lib-path 兜底，零 git）', async () => {
    spawnSyncMock.mockClear()
    const resolve = resolverWith({ registryQuery: () => undefined })
    const key = await resolve('C:\\elsewhere\\proj')
    expect(key).toBe(projectKeyOf('C:\\elsewhere\\proj'))
    expect(spawnSyncMock).not.toHaveBeenCalled()
  })
})

describe('结构 pin：findByWorktreePath 符号退役（knowledge-worktree-multi-checkout §3.1）', () => {
  it('plugins/knowledge/host/** 递归扫描零该符号', () => {
    const hostDir = join(import.meta.dirname, '..', '..', 'host')
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name)
        if (entry.isDirectory()) walk(p)
        else if (readFileSync(p, 'utf8').includes('findByWorktreePath'))
          offenders.push(p)
      }
    }
    walk(hostDir)
    expect(offenders).toEqual([])
  })
})
