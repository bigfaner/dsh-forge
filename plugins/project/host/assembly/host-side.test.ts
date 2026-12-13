// worktree-branch-management 1.7 装配层集成测试：真机 git CLI + lib-git GitIdentityPort +
// 集成层扩展点实现（assembly/worktree-identity.ts）。真实仓库/worktree 落临时目录（外部依赖装配面
// ——真机取证口径：fake 全绿不算交付，此处 git 链全真）。
// 1.17 批二：自 src/ipc/worktree-identity.test.ts 随域下沉迁入；装配段
//（host-side.ts）冒烟面补挂——扩展点 provide + 桥服务零装配 fail-soft 两形态。
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGitIdentityPort } from '@dsh-forge/lib-git'
import {
  createWorktreeIdentity,
  type ForgeProjectsIdentityFace,
} from './worktree-identity.js'
import { assembleProjectHostSide, type HostSideCtxFace } from './host-side.js'
import type { WorkspaceRegistryFace } from '../worktrees/index.js'
import type { WorktreeIdentityOverrides } from './worktree-identity.js'

const run = promisify(execFile)

let ROOT: string
let REPO: string // 主 worktree（注册根）
let WTA: string // 附属 worktree（feat/a）
let WTB: string // 附属 worktree（feat/b——不在注册行集，模拟「未注册树 cwd」）
let NONGIT: string

const git = async (cwd: string, args: string[]): Promise<string> => {
  const r = await run('git', args, {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: 'C:\\nonexistent' },
  })
  return r.stdout.trim()
}

beforeAll(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'dsh-forge-wt-identity-'))
  REPO = join(ROOT, 'repo')
  WTA = join(ROOT, 'wt-a')
  WTB = join(ROOT, 'wt-b')
  NONGIT = join(ROOT, 'nongit')
  mkdirSync(REPO, { recursive: true })
  mkdirSync(NONGIT, { recursive: true })
  await git(REPO, ['init', '-b', 'main'])
  writeFileSync(join(REPO, 'a.txt'), 'a\n')
  await git(REPO, ['add', '.'])
  await git(REPO, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@x',
    'commit',
    '-m',
    'init',
  ])
  await git(REPO, ['worktree', 'add', '-b', 'feat/a', WTA])
  await git(REPO, ['worktree', 'add', '-b', 'feat/b', WTB])
}, 60_000)

afterAll(() => {
  try {
    rmSync(ROOT, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
  } catch {
    // 清理 EPERM 为本机环境慢性问题（同其它 git fixture 口径），不反噬用例结论
  }
})

/** forgeProjects 行集桩（形状 = contracts 面；行集 = 本测试注册态） */
function stubProjects(
  rows: {
    id: string
    wsPath: string
    worktreeDir?: string
    name?: string
    archived?: boolean
  }[],
): ForgeProjectsIdentityFace {
  return {
    async listProjects() {
      return rows.map((r) => ({
        id: r.id,
        workspaceId: 'w',
        name: r.name ?? 'n',
        wsPath: r.wsPath,
        archived: r.archived ?? false,
      }))
    },
    async getProject(id: string) {
      const r = rows.find((x) => x.id === id)
      return r === undefined
        ? null
        : {
            id: r.id,
            workspaceId: 'w',
            wsPath: r.wsPath,
            name: r.name ?? 'n',
            forgeDir: join(r.wsPath, '.forge'),
            forgeDirExternal: false,
            ...(r.worktreeDir !== undefined
              ? { worktreeDir: r.worktreeDir }
              : {}),
            archived: r.archived ?? false,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          }
    },
  }
}

describe('1.7 扩展点注入装配（集成层实现——真机 git 链）', () => {
  it('AC1：worktree 路径 resolveProject → 主项目归属非 null（同锚 projects 行：id/projectRoot/isGit）', async () => {
    const identity = createWorktreeIdentity(
      stubProjects([{ id: 'p-main', wsPath: REPO }]),
      createGitIdentityPort(),
    )
    const resolved = await identity.resolveProject(WTA)
    expect(resolved).not.toBeNull()
    expect(resolved).toMatchObject({
      projectId: 'p-main',
      projectRoot: REPO,
      isGit: true,
    })
    // 注册根本体同锚自归（精确 ws_path 命中短路）
    expect(await identity.resolveProject(REPO)).toMatchObject({
      projectId: 'p-main',
      projectRoot: REPO,
      isGit: true,
    })
  })

  it('非 git 目录 / 未注册仓库 → null（fail-soft：归并失效退独立语义）', async () => {
    const identity = createWorktreeIdentity(
      stubProjects([{ id: 'p-main', wsPath: REPO }]),
      createGitIdentityPort(),
    )
    expect(await identity.resolveProject(NONGIT)).toBeNull()
    const other = join(ROOT, 'elsewhere')
    mkdirSync(other, { recursive: true })
    await git(other, ['init', '-b', 'main'])
    expect(await identity.resolveProject(other)).toBeNull()
  })

  it('bug bc81f4b8/57b494f5：祖先仓内的非 git 注册根 → null（git 域归属核验——锚命中≠受本仓治理）', async () => {
    // k5 夹具现场同构：plain 目录落 REPO 之内（git rev-parse 向上行走得 REPO 锚），
    // 注册为项目根——精确 ws_path 命中分支不得据此判 git（祖先仓 worktree 清单不含该目录）
    const plainInside = join(REPO, 'plain-inside')
    mkdirSync(plainInside, { recursive: true })
    writeFileSync(
      join(plainInside, 'notes.txt'),
      'plain (non-git) inside repo\n',
    )
    const identity = createWorktreeIdentity(
      stubProjects([
        { id: 'p-plain', wsPath: plainInside },
        { id: 'p-main', wsPath: REPO },
      ]),
      createGitIdentityPort(),
    )
    // 非 git 注册根本体 → null（能力位 false——防 seal 误封存拒发/list 误注入祖先仓清单）
    expect(await identity.resolveProject(plainInside)).toBeNull()
    // plain 项目内子目录 cwd 同判 null（同锚退路不得复入）
    const subInside = join(plainInside, 'sub')
    mkdirSync(subInside, { recursive: true })
    expect(await identity.resolveProject(subInside)).toBeNull()
    // 真 git 注册根不受影响（核验只拒非 git 根）
    expect(await identity.resolveProject(REPO)).toMatchObject({
      projectId: 'p-main',
      projectRoot: REPO,
      isGit: true,
    })
    expect(await identity.resolveProject(WTA)).toMatchObject({
      projectId: 'p-main',
      projectRoot: REPO,
      isGit: true,
    })
  })

  it('git 域核验判据②：附属 worktree 注册为项目根（锚在主树外）仍归真 git（worktree 清单成员）', async () => {
    const identity = createWorktreeIdentity(
      stubProjects([{ id: 'p-wt', wsPath: WTA }]),
      createGitIdentityPort(),
    )
    expect(await identity.resolveProject(WTA)).toMatchObject({
      projectId: 'p-wt',
      projectRoot: WTA,
      isGit: true,
    })
  })

  it('同锚多行仲裁：主树行（ws_path ≡ 锚）必胜——created_at 更早的同锚 worktree 行不劫持归属', async () => {
    // 残留演进形态（redesign→main 切换）：同锚 worktree 行在前（created_at 序），主行在后；
    // cwd = 未注册树（无精确命中）→ 走锚匹配，主行必胜
    const rows = [
      { id: 'p-old-worktree', wsPath: WTA, name: 'old-worktree' }, // 同锚 worktree 行，created_at 序在前
      { id: 'p-main', wsPath: REPO, name: 'dsh-forge' },
    ]
    const identity = createWorktreeIdentity(
      stubProjects(rows),
      createGitIdentityPort(),
    )
    const resolved = await identity.resolveProject(WTB)
    expect(resolved).toMatchObject({
      projectId: 'p-main',
      projectRoot: REPO,
      projectName: 'dsh-forge',
    })
    expect(await identity.resolveProject(REPO)).toMatchObject({
      projectId: 'p-main',
      projectName: 'dsh-forge',
    })
  })

  it('归档行不参与归属：同锚 archived 行在前 → 活跃主行胜出', async () => {
    const identity = createWorktreeIdentity(
      stubProjects([
        { id: 'p-archived', wsPath: WTA, name: 'redesign', archived: true },
        { id: 'p-main', wsPath: REPO, name: 'dsh-forge' },
      ]),
      createGitIdentityPort(),
    )
    expect(await identity.resolveProject(WTB)).toMatchObject({
      projectId: 'p-main',
      projectName: 'dsh-forge',
    })
  })

  it('AC2：getWorktreeDir 提供 worktree_dir 列值（每项目可配）；未配置/未注册退默认 <root>/.forge/worktrees', async () => {
    const identity = createWorktreeIdentity(
      stubProjects([
        { id: 'p-a', wsPath: REPO, worktreeDir: join(ROOT, 'custom-wt') },
        { id: 'p-b', wsPath: NONGIT }, // 未配置列 → 默认
      ]),
    )
    await expect(identity.refresh()).resolves.toBe(true) // 装配期快照
    expect(identity.getWorktreeDir(REPO)).toBe(join(ROOT, 'custom-wt'))
    expect(identity.getWorktreeDir(NONGIT)).toBe(
      join(NONGIT, '.forge', 'worktrees'),
    )
    expect(identity.getWorktreeDir(join(ROOT, 'unknown'))).toBe(
      join(ROOT, 'unknown', '.forge', 'worktrees'),
    )
  })

  it('resolveProject 顺带刷新目录快照（同步提供者的取数缓存随归并自愈）', async () => {
    const rows = {
      id: 'p-main',
      wsPath: REPO,
      worktreeDir: join(ROOT, 'late-wt'),
    }
    const identity = createWorktreeIdentity(stubProjects([rows]))
    // 刷新前：默认目录（快照空）
    expect(identity.getWorktreeDir(REPO)).toBe(
      join(REPO, '.forge', 'worktrees'),
    )
    await identity.resolveProject(WTA)
    expect(identity.getWorktreeDir(REPO)).toBe(join(ROOT, 'late-wt'))
  })

  it('listProjects 抛异常 → resolveProject null、refresh false（永不抛断装配）', async () => {
    const broken: ForgeProjectsIdentityFace = {
      listProjects: () => Promise.reject(new Error('boom')),
      getProject: () => Promise.reject(new Error('boom')),
    }
    const identity = createWorktreeIdentity(
      broken,
      createGitIdentityPort(),
      () => {},
    )
    expect(await identity.resolveProject(WTA)).toBeNull()
    await expect(identity.refresh()).resolves.toBe(false)
  })
})

describe('1.17 批二 host-side 装配段（child.ts 513-670 平移面）', () => {
  const noDeps = () => ({
    diag: () => {},
    bindWarnDiag: () => {},
    failOpenWarn: () => {},
    createDiag: () => {},
    bindDiag: () => {},
    bindDriftDiag: () => {},
  })
  const registryStub: WorkspaceRegistryFace = {
    create: () => {
      throw new Error('workspaceRegistry 未在本组用例消费')
    },
    resolveByPath: async () => {
      throw new Error('workspaceRegistry 未在本组用例消费')
    },
  }

  it('core 键缺席形态（零读取）→ 拦截零装配面 fail-soft 不抛；桥服务壳恒在场同 host-assembly 契约', () => {
    const diagLines: string[] = []
    const assembled = assembleProjectHostSide(
      {
        get: () => undefined,
        on: () => () => {},
        workspaceRegistry: registryStub,
      },
      { ...noDeps(), diag: (l) => diagLines.push(l) },
    )
    expect(typeof assembled.service).toBe('object') // 服务壳恒装配（能力解析门内恒独立模式面）
    expect(typeof assembled.revokeSendGuard).toBe('function') // 拦截未安装 = no-op 撤销缝
    expect(diagLines.some((l) => l.includes('扩展点零注入'))).toBe(false)
  })

  it('AC11：forgeProjects 服务键在场 → 装配段零 identity 注入（identity 单源 = 插件自注入，core 数据不进缝）', () => {
    const provided: Record<string, WorktreeIdentityOverrides | undefined> = {}
    const ctx: HostSideCtxFace & {
      reflect: {
        provide(
          name: string,
          value?: WorktreeIdentityOverrides | undefined,
        ): void
      }
    } = {
      get: () => undefined,
      on: () => () => {},
      workspaceRegistry: registryStub,
      reflect: {
        provide: (name, value) => {
          provided[name] = value
        },
      },
    }
    const assembled = assembleProjectHostSide(ctx, noDeps())
    expect(provided['forgeWorktreeIdentity']).toBeUndefined()
    expect(typeof assembled.service).toBe('object')
  })
})
