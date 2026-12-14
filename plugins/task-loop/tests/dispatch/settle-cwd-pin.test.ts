// 1.14 判例修复（bug 台账：worker 会话未钉定 worktree、提交落 main——判例 366bec6a）定向单测：
// ① settleWorkerRun 提交落点核验——success + commitHash + 容器检出现在场时核验「commit 所属
//    分支 = 容器检出分支」；不一致/核验故障 = landing-rejected 显式处置——任务 completed →
//    interrupted 真化（bug d8029b20：不得走 worker-abort 阶梯静默接受错分支提交）；
// ② 缺席容器检出（工具壳径）= 零核验，行为零变化；blocked 径不核验；
// ③ gitCommitLanding 真核验（临时 git 仓）：落点命中/落错分支/detached HEAD 三态。
// v1 列面适配：submit 载荷经 settlements 读缝（LastSettlementView evidence）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type { TransitionTaskInput } from '../../host/domain/tasks/transition.js'
import {
  settleWorkerRun,
  gitCommitLanding,
} from '../../host/dispatch-core/settle.js'
import type {
  CommitLandingVerifier,
  LastSettlementView,
  SettleSettlementsFace,
} from '../../host/dispatch-core/settle.js'
import type { SpawnWorkerHandle } from '../../host/dispatch-core/spawn.js'

function snapshot(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    taskId: 't-1',
    slug: 'feat-x',
    localId: '2.5',
    title: 'Implement the thing',
    taskType: 'coding-feature',
    taskStatus: 'in_progress',
    breaking: false,
    complexity: 'high',
    createdAt: '2026-10-11T00:00:00.000Z',
    updatedAt: '2026-10-11T00:00:00.000Z',
    ...over,
  }
}

function handle(): SpawnWorkerHandle {
  return {
    workerSessionId: 'worker-1',
    result: Promise.resolve({ stopReason: 'completed', output: '' }),
    dispose: async () => {},
  }
}

interface StubOptions {
  readonly status?: 'completed' | 'blocked' | 'in_progress'
  readonly settlement?: LastSettlementView
  readonly transitions?: TransitionTaskInput[]
}

function tasksStub(options: StubOptions = {}): {
  tasks: TasksService
  settlements?: SettleSettlementsFace
} {
  const status = options.status ?? 'completed'
  const query = {
    task: snapshot({ taskStatus: status }),
    container: { slug: 'feat-x' },
    records: [],
  }
  const settlements: SettleSettlementsFace | undefined =
    options.settlement === undefined
      ? undefined
      : { lastByTask: async () => options.settlement }
  const tasks = Object.assign(Object.create(null) as TasksService, {
    queryTask: async () => query,
    transitionTask: async (input: TransitionTaskInput) => {
      options.transitions?.push(input)
      return snapshot({
        taskStatus: input.toStatus,
      })
    },
    taskStats: async () => ({
      total: 1,
      byStatus: {
        pending: 0,
        in_progress: 0,
        blocked: 0,
        completed: 1,
        skipped: 0,
        rejected: 0,
        suspended: 0,
        interrupted: 0,
      },
      unmetPending: 0,
      gatedPending: 0,
    }),
    listTasks: async () => [],
  })
  return settlements !== undefined ? { tasks, settlements } : { tasks }
}

/** success 结算行（submit 载荷投影源——v1 列面 settlements 行） */
function successSettlement(
  commitHash?: string,
  evidence?: LastSettlementView['evidence'],
): LastSettlementView {
  return {
    result: 'success',
    ...(commitHash !== undefined ? { commitHash } : {}),
    evidence: evidence ?? { summary: '实现+单测绿' },
  }
}

const okLanding: CommitLandingVerifier = async (dir) => ({
  ok: true,
  branch: dir === 'Z:\\wt' ? 'feat-x' : 'other',
})
const badLanding: CommitLandingVerifier = async () => ({
  ok: false,
  branch: 'feat-x',
  commitBranches: ['main'],
})
const boomLanding: CommitLandingVerifier = async () => {
  throw new Error('git not found')
}

describe('1.14 · 提交落点核验（settleWorkerRun cwd 钉定收口）', () => {
  it('落点命中（commit 分支 = 容器检出分支）→ settled 照常', async () => {
    const settlement = await settleWorkerRun(
      {
        ...tasksStub({ settlement: successSettlement('abc1234') }),
        commitLanding: okLanding,
      },
      {
        projectId: 'p-1',
        task: snapshot(),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(settlement.case).toBe('settled')
  })

  it('跨分支结算特例：纯本项目 .forge/docs/ 文档提交落错分支 → 放行 settled（用户裁决 2026-10-24）', async () => {
    const docsEvidence: LastSettlementView['evidence'] = {
      summary: '文档落盘',
      files: [
        '.forge/docs/features/feat-x/design/api-contract.md',
        '.forge/docs/proposals/feat-x/proposal.md',
      ],
    }
    // docsRoot 在场 = 绝对路径归属判据：相对 '.forge/docs/…' resolve 后落文档根内 → 命中
    const settled = await settleWorkerRun(
      {
        ...tasksStub({
          settlement: successSettlement('abc1234', docsEvidence),
        }),
        commitLanding: badLanding,
      },
      {
        projectId: 'p-1',
        task: snapshot({ taskType: 'doc', taskStatus: 'completed' }),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
        docsRoot: 'Z:\\proj\\.forge\\docs',
      },
    )
    expect(settled.case).toBe('settled')
    // docsRoot 缺席 = 前缀判据回落（fail-soft——装配未接线时零变化）
    const fallback = await settleWorkerRun(
      {
        ...tasksStub({
          settlement: successSettlement('abc1234', docsEvidence),
        }),
        commitLanding: badLanding,
      },
      {
        projectId: 'p-1',
        task: snapshot({ taskType: 'doc', taskStatus: 'completed' }),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(fallback.case).toBe('settled')
  })

  it('特例归属判据（docsRoot 在场）：他项目 .forge/docs 文档与越界相对路径 → 仍 landing-rejected', async () => {
    const run = (files: string[]) =>
      settleWorkerRun(
        {
          ...tasksStub({
            settlement: successSettlement('abc1234', {
              summary: '提交',
              files,
            }),
          }),
          commitLanding: badLanding,
        },
        {
          projectId: 'p-1',
          task: snapshot({ taskType: 'doc', taskStatus: 'completed' }),
          digest: 'd',
          handle: handle(),
          spawnStartedAt: Date.now(),
          worktreeCwd: 'Z:\\wt',
          docsRoot: 'Z:\\proj\\.forge\\docs',
        },
      )
    // 他项目绝对路径（前缀同为 .forge/docs 但落他项目文档根外）→ 拒绝
    const foreign = await run(['Z:\\other\\.forge\\docs\\a.md'])
    expect(foreign.case).toBe('landing-rejected')
    if (foreign.case !== 'landing-rejected') return
    expect(foreign.cause.message).toContain('Z:\\other\\.forge\\docs\\a.md')
    // 相对路径穿越出本项目文档根（../other-proj/.forge/docs/…）→ 拒绝
    const traversal = await run([
      '.forge/docs/in.md',
      '../other-proj/.forge/docs/b.md',
    ])
    expect(traversal.case).toBe('landing-rejected')
  })

  it('特例 fail-closed：files 缺席或含文档外路径 → 仍 landing-rejected', async () => {
    const run = (evidence?: LastSettlementView['evidence']) =>
      settleWorkerRun(
        {
          ...tasksStub({ settlement: successSettlement('abc1234', evidence) }),
          commitLanding: badLanding,
        },
        {
          projectId: 'p-1',
          task: snapshot({ taskType: 'doc', taskStatus: 'completed' }),
          digest: 'd',
          handle: handle(),
          spawnStartedAt: Date.now(),
          worktreeCwd: 'Z:\\wt',
        },
      )
    const noFiles = await run({ summary: '提交' })
    expect(noFiles.case).toBe('landing-rejected')
    if (noFiles.case !== 'landing-rejected') return
    // 人/agent 双友好判词：事实行 + 原因行 + 二选一纠正行
    expect(noFiles.cause.message).toContain('未申报 files')
    expect(noFiles.cause.message).toContain('纠正（按改动性质二选一）')
    expect(noFiles.cause.message).toContain('.forge/docs/')
    const mixed = await run({
      summary: '提交',
      files: ['.forge/docs/a.md', 'packages/core/src/index.ts'],
    })
    expect(mixed.case).toBe('landing-rejected')
    if (mixed.case !== 'landing-rejected') return
    expect(mixed.cause.message).toContain('packages/core/src/index.ts')
    expect(mixed.cause.message).toContain('不适用纯文档跨分支特例')
  })

  it('落点不一致（判例 366bec6a 落 main）→ landing-rejected 显式处置：任务真化 interrupted（可恢复态）+ cause 自解释', async () => {
    const transitions: TransitionTaskInput[] = []
    const settlement = await settleWorkerRun(
      {
        ...tasksStub({ settlement: successSettlement('abc1234'), transitions }),
        commitLanding: badLanding,
      },
      {
        projectId: 'p-1',
        task: snapshot(),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(settlement.case).toBe('landing-rejected')
    if (settlement.case !== 'landing-rejected') return
    expect(settlement.cause).toBeInstanceOf(Error)
    expect(settlement.cause.message).toContain('[settle-cwd-pin]')
    expect(settlement.cause.message).toContain('feat-x')
    expect(settlement.cause.message).toContain('main')
    // 显式处置：completed → interrupted（合法边——任务可恢复，不 completed 挂死）
    expect(transitions).toEqual([
      {
        projectKey: 'p-1',
        taskId: 't-1',
        toStatus: 'interrupted',
        reason: expect.stringContaining('[settle-cwd-pin]'),
        actor: 'core',
      },
    ])
  })

  it('核验故障（git 不可用）→ landing-rejected 显式处置（fail-loud——落点判据不成立不静默）', async () => {
    const transitions: TransitionTaskInput[] = []
    const settlement = await settleWorkerRun(
      {
        ...tasksStub({ settlement: successSettlement('abc1234'), transitions }),
        commitLanding: boomLanding,
      },
      {
        projectId: 'p-1',
        task: snapshot(),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(settlement.case).toBe('landing-rejected')
    if (settlement.case !== 'landing-rejected') return
    expect(settlement.cause.message).toContain('git not found')
    expect(transitions).toHaveLength(1)
    expect((transitions[0] as { toStatus: string }).toStatus).toBe(
      'interrupted',
    )
  })

  it('容器检出席席（工具壳径）= 零核验行为零变化；blocked 径与无 commitHash 径不核验', async () => {
    let called = 0
    const counting: CommitLandingVerifier = async () => {
      called += 1
      return { ok: false, branch: 'feat-x', commitBranches: ['main'] }
    }
    const noWorktree = await settleWorkerRun(
      {
        ...tasksStub({ settlement: successSettlement('abc1234') }),
        commitLanding: counting,
      },
      {
        projectId: 'p-1',
        task: snapshot(),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
      },
    )
    expect(noWorktree.case).toBe('settled')
    const noCommit = await settleWorkerRun(
      {
        ...tasksStub({ settlement: successSettlement(undefined) }),
        commitLanding: counting,
      },
      {
        projectId: 'p-1',
        task: snapshot(),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(noCommit.case).toBe('settled')
    const blocked = await settleWorkerRun(
      {
        ...tasksStub({
          status: 'blocked',
          settlement: { result: 'blocked', evidence: { reason: 'e2e red' } },
        }),
        commitLanding: counting,
      },
      {
        projectId: 'p-1',
        task: snapshot({ taskStatus: 'blocked' }),
        digest: 'd',
        handle: handle(),
        spawnStartedAt: Date.now(),
        worktreeCwd: 'Z:\\wt',
      },
    )
    expect(blocked.case).toBe('settled')
    if (blocked.case !== 'settled') return
    expect(blocked.result.outcome).toBe('blocked')
    expect(blocked.result.reason).toBe('e2e red') // blocked 原因 = settlements evidence reason
    expect(called).toBe(0)
  })
})

describe('1.14 · gitCommitLanding 真核验（临时 git 仓）', () => {
  function initRepo(): string {
    const dir = mkdtempSync(join(tmpdir(), 'settle-cwd-pin-'))
    const git = (args: string[]): void => {
      execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
    }
    git(['init', '-b', 'feat-x'])
    git(['config', 'user.email', 'settle-pin@example.invalid'])
    git(['config', 'user.name', 'settle-pin'])
    execFileSync('git', ['commit', '--allow-empty', '-m', 'base'], { cwd: dir })
    return dir
  }

  /** 临时 git 仓收尾（best-effort）：Windows 真机上 git 子进程/索引句柄释放呈秒级迟滞——
   *  rmSync 重试耗尽后 EPERM 残留不作为测试失败（临时目录机器级可弃）。 */
  function rmBestEffort(p: string): void {
    try {
      rmSync(p, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
    } catch {
      /* EPERM 迟滞残留容忍 */
    }
  }

  it('提交落当前检出分支 → ok:true', async () => {
    const dir = initRepo()
    try {
      const hash = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim()
      await expect(gitCommitLanding(dir, hash)).resolves.toEqual({
        ok: true,
        branch: 'feat-x',
      })
    } finally {
      rmBestEffort(dir)
    }
  }, 30_000)

  it('提交只在其它分支（落错分支形态）→ ok:false 带两分支名', async () => {
    const dir = initRepo()
    try {
      execFileSync('git', ['-C', dir, 'checkout', '-b', 'stray'], {
        encoding: 'utf8',
      })
      execFileSync('git', ['commit', '--allow-empty', '-m', 'stray commit'], {
        cwd: dir,
      })
      const hash = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim()
      execFileSync('git', ['-C', dir, 'checkout', 'feat-x'], {
        encoding: 'utf8',
      })
      const verdict = await gitCommitLanding(dir, hash)
      expect(verdict).toEqual({
        ok: false,
        branch: 'feat-x',
        commitBranches: ['stray'],
      })
    } finally {
      rmBestEffort(dir)
    }
  }, 30_000)

  it('detached HEAD（无检出分支）→ 抛出（落点判据不成立）', async () => {
    const dir = initRepo()
    try {
      execFileSync('git', ['-C', dir, 'checkout', '--detach'], {
        encoding: 'utf8',
      })
      const hash = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim()
      await expect(gitCommitLanding(dir, hash)).rejects.toThrow(/detached HEAD/)
    } finally {
      rmBestEffort(dir)
    }
  }, 30_000)
})
