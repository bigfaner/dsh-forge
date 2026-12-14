// spawn 替换缝 + 回放计划驱动器 pin（worker-exec-evidence-replay fix-1——AC1 注入面）。
// 覆盖：一次性替换缝取摘语义；计划驱动器（taskKey, occurrence）匹配 / abort 无结算死亡 /
// script 动作序（tool→runTool 会话身份、fs-write 工作区围栏、git-commit 哈希代位 '$commit'
// 哨兵）/ 键漂移 spawn 拒绝 / 计划载入形状门。
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  type Dirent,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { agentStubOf } from '../support/assembly-ctx.js'
import type { JsonValue } from '../../host/spawn/seam.js'
import type {
  SpawnWorker,
  SpawnWorkerRequest,
} from '../../host/dispatch-core/index.js'
import {
  createPlanReplaySpawn,
  loadReplayPlanFromEnv,
  setForgeSpawnOverride,
  takeForgeSpawnOverride,
  writeReplayPlan,
  type PlanToolRunner,
  type ReplayPlan,
} from '../../host/spawn/seam.js'

function requestOf(
  label: string,
  signal: AbortSignal = new AbortController().signal,
): SpawnWorkerRequest {
  return {
    prompt: 'P',
    parent: agentStubOf({ id: 'replay-parent' }),
    signal,
    toolFilter: { deny: [] },
    label,
  }
}

/** 隔离 git 仓工作区（fs-write/git-commit 动作作用域） */
function makeWs(): string {
  const ws = mkdtempSync(join(tmpdir(), 'forge-seam-ws-'))
  execFileSync('git', ['init'], { cwd: ws, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 'seam@example.invalid'], {
    cwd: ws,
    stdio: 'pipe',
  })
  execFileSync('git', ['config', 'user.name', 'seam-test'], {
    cwd: ws,
    stdio: 'pipe',
  })
  writeFileSync(join(ws, 'base.txt'), 'base\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: ws, stdio: 'pipe' })
  execFileSync('git', ['commit', '-m', 'base'], { cwd: ws, stdio: 'pipe' })
  return ws
}

/**
 * 递归摘只读位后删目录：git commit 产生的 loose objects 在 Windows 上带只读属性，
 * rmSync 直接删报 EPERM（清理红、业务断言绿）。只经 node:fs 的 chmodSync（跨平台，
 * Windows 上映射只读位），不写死平台专有命令。
 */
function rmRfGit(dir: string): void {
  clearReadOnlyRecursive(dir)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
}

function clearReadOnlyRecursive(dir: string): void {
  let entries: Dirent<string>[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return // 目录不在盘 = 无需摘位
  }
  for (const entry of entries) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) {
      clearReadOnlyRecursive(p)
    } else {
      try {
        chmodSync(p, 0o666)
      } catch {
        // 摘位失败留给 rmSync 重试兜底
      }
    }
  }
  try {
    chmodSync(dir, 0o700)
  } catch {
    // 同上
  }
}

const noopRunner: PlanToolRunner = async () => undefined

describe('spawn 一次性替换缝', () => {
  afterEach(() => {
    takeForgeSpawnOverride() // 清残留——测试隔离
  })

  it('take 即摘：装配取走后二次取为 undefined（防跨装配泄漏）', async () => {
    expect(takeForgeSpawnOverride()).toBeUndefined()
    const seen: string[] = []
    const stub: SpawnWorker = async (req) => {
      seen.push(req.label ?? '')
      return {
        workerSessionId: 'w1',
        result: Promise.resolve({ stopReason: 'completed', output: '' }),
        dispose: async () => {},
      }
    }
    const dispose = setForgeSpawnOverride(stub)
    expect(takeForgeSpawnOverride()).toBe(stub)
    expect(takeForgeSpawnOverride()).toBeUndefined()
    dispose() // 摘除器幂等不误伤
  })

  it('摘除器：未取走径直接摘除（装配结束清理）', async () => {
    const stub: SpawnWorker = async () => {
      throw new Error('not used')
    }
    const dispose = setForgeSpawnOverride(stub)
    dispose()
    expect(takeForgeSpawnOverride()).toBeUndefined()
  })
})

describe('回放计划驱动器（taskKey × occurrence 匹配）', () => {
  it('script：动作依序执行——tool 会话身份（裸 uuid + cwd 路由）、fs-write、git-commit 哨兵代位', async () => {
    const ws = makeWs()
    try {
      const toolCalls: {
        name: string
        args: Record<string, JsonValue>
        sessionId: string
      }[] = []
      const plan: ReplayPlan = {
        version: 1,
        workspaceDir: ws,
        entries: [
          {
            taskKey: 'feat-x/1.1',
            occurrence: 1,
            behavior: 'script',
            actions: [
              {
                kind: 'fs-write',
                relPath: join('docs', 'out.md'),
                content: 'done\n',
              },
              {
                kind: 'git-commit',
                message: 'docs: out',
                paths: ['docs/out.md'],
              },
              {
                kind: 'tool',
                name: 'submitTask',
                args: {
                  slug: 'feat-x',
                  local_id: '1.1',
                  commit_hash: '$commit',
                },
              },
            ],
          },
        ],
      }
      const spawn = createPlanReplaySpawn(
        plan,
        async (name, args, sessionId) => {
          toolCalls.push({ name, args, sessionId })
        },
      )
      const handle = await spawn(requestOf('feat-x/1.1 · 创建 out.md'))
      expect(handle.workerSessionId).toMatch(/^[0-9a-f-]{36}$/)
      const settled = await handle.result
      expect(settled.stopReason).toBe('completed')
      expect(readFileSync(join(ws, 'docs', 'out.md'), 'utf8')).toBe('done\n')
      expect(toolCalls).toHaveLength(1)
      expect(toolCalls[0]!.name).toBe('submitTask')
      expect(toolCalls[0]!.sessionId).toBe(handle.workerSessionId)
      expect(
        (toolCalls[0]!.args.commit_hash as string).length,
      ).toBeGreaterThanOrEqual(7)
      expect(toolCalls[0]!.args.commit_hash).not.toBe('$commit')
      const gitLog = execFileSync('git', ['log', '--format=%s'], {
        cwd: ws,
        encoding: 'utf8',
      })
      expect(gitLog).toContain('docs: out')
    } finally {
      rmRfGit(ws)
    }
  })

  it('abort：句柄即回（spawn 成功）而 result 拒绝——无结算死亡面', async () => {
    const plan: ReplayPlan = {
      version: 1,
      workspaceDir: 'unused',
      entries: [
        {
          taskKey: 'feat-x/1.1',
          occurrence: 1,
          behavior: 'abort',
          message: 'worker run ended without a settlement (replay halt)',
        },
      ],
    }
    const handle = await createPlanReplaySpawn(
      plan,
      noopRunner,
    )(requestOf('feat-x/1.1 · halted 靶'))
    expect(handle.workerSessionId).toMatch(/^[0-9a-f-]{36}$/)
    await expect(handle.result).rejects.toThrow(
      'worker run ended without a settlement',
    )
  })

  it('occurrence 递增：同任务两次派发命中两条目；同键同次重派拒绝（幂等重入面外漂移）', async () => {
    const plan: ReplayPlan = {
      version: 1,
      workspaceDir: 'unused',
      entries: [
        {
          taskKey: 'f/1.1',
          occurrence: 1,
          behavior: 'abort',
          message: 'abort #1',
        },
        {
          taskKey: 'f/1.1',
          occurrence: 2,
          behavior: 'script',
          actions: [{ kind: 'tool', name: 'submitTask', args: {} }],
        },
      ],
    }
    const spawn = createPlanReplaySpawn(plan, noopRunner)
    const h1 = await spawn(requestOf('f/1.1 · a'))
    await expect(h1.result).rejects.toThrow('abort #1')
    const h2 = await spawn(requestOf('f/1.1 · a'))
    await expect(h2.result).resolves.toMatchObject({ stopReason: 'completed' })
    await expect(spawn(requestOf('f/1.1 · a'))).rejects.toThrow('回放键漂移')
  })

  it('键漂移：无匹配条目 = spawn 拒绝（绝不回落真实模型）', async () => {
    const plan: ReplayPlan = { version: 1, workspaceDir: 'unused', entries: [] }
    const spawn = createPlanReplaySpawn(plan, noopRunner)
    await expect(spawn(requestOf('other/9.9 · x'))).rejects.toThrow(
      '回放键漂移',
    )
  })

  it('cwd 钉定核销（1.14）：钉定检出 = 计划工作区（拼写变体归一）→ 照常；错位检出 → spawn 拒绝并自解释', async () => {
    const ws = makeWs()
    try {
      const plan: ReplayPlan = {
        version: 1,
        workspaceDir: ws,
        entries: [
          {
            taskKey: 'f/1.1',
            occurrence: 1,
            behavior: 'abort',
            message: 'abort #pin',
          },
        ],
      }
      const spawn = createPlanReplaySpawn(plan, noopRunner)
      const h = await spawn({
        ...requestOf('f/1.1 · x'),
        workspaceCwd: ws.replaceAll('\\', '/'),
      })
      await expect(h.result).rejects.toThrow('abort #pin')
      await expect(
        spawn({ ...requestOf('f/1.1 · x'), workspaceCwd: join(ws, '..') }),
      ).rejects.toThrow(/\[replay-plan\] cwd 钉定冲突/)
    } finally {
      rmRfGit(ws)
    }
  })

  it('fs-write 路径逃逸工作区 = 拒绝（围栏）', async () => {
    const ws = makeWs()
    try {
      const plan: ReplayPlan = {
        version: 1,
        workspaceDir: ws,
        entries: [
          {
            taskKey: 'f/1.1',
            occurrence: 1,
            behavior: 'script',
            actions: [
              {
                kind: 'fs-write',
                relPath: join('..', 'escape.md'),
                content: 'x',
              },
            ],
          },
        ],
      }
      const handle = await createPlanReplaySpawn(
        plan,
        noopRunner,
      )(requestOf('f/1.1 · x'))
      await expect(handle.result).rejects.toThrow('fs-write 路径逃逸工作区')
    } finally {
      rmRfGit(ws)
    }
  })

  it('dispose 后续步拒绝（回放收尾中止）', async () => {
    const plan: ReplayPlan = {
      version: 1,
      workspaceDir: 'unused',
      entries: [
        {
          taskKey: 'f/1.1',
          occurrence: 1,
          behavior: 'script',
          actions: [
            { kind: 'tool', name: 'submitTask', args: {} },
            { kind: 'tool', name: 'submitTask', args: {} },
          ],
        },
      ],
    }
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const handle = await createPlanReplaySpawn(plan, async () => {
      calls += 1
      if (calls === 2) await gate // 第二步挂起——为 dispose 中止制造在途回放窗
    })(requestOf('f/1.1 · x'))
    await handle.dispose() // 先置 disposed 再放行——第二步恢复即撞收尾中止
    release()
    await expect(handle.result).rejects.toThrow('disposed')
    expect(calls).toBe(2)
  })
})

describe('回放计划 · triage 处置代理 spawn（expert-squad-forge-2/fix-13——fix-4 阶梯语义同步）', () => {
  it('triage spawn（label 后缀 · 处置分析）按独立键回放：命中条目 → 决策 output 承载；worker 同 taskKey 计数不受污染', async () => {
    const plan: ReplayPlan = {
      version: 1,
      workspaceDir: 'unused',
      entries: [
        {
          taskKey: 'f/1.3',
          occurrence: 1,
          behavior: 'script',
          actions: [
            { kind: 'tool', name: 'submitTask', args: { result: 'blocked' } },
          ],
        },
        {
          taskKey: 'f/1.3',
          occurrence: 2,
          behavior: 'script',
          actions: [
            { kind: 'tool', name: 'submitTask', args: { result: 'success' } },
          ],
        },
        {
          taskKey: 'f/1.3 · 处置分析',
          occurrence: 1,
          behavior: 'script',
          actions: [],
          output: '分析略。\n{"action":"escalate"}',
        },
      ],
    }
    const spawn = createPlanReplaySpawn(plan, noopRunner)
    const h1 = await spawn(requestOf('f/1.3 · 一轮结算'))
    await expect(h1.result).resolves.toMatchObject({ stopReason: 'completed' })
    const triage = await spawn(requestOf('f/1.3 · 处置分析'))
    await expect(triage.result).resolves.toMatchObject({
      stopReason: 'completed',
      output: '分析略。\n{"action":"escalate"}',
    })
    // worker 二轮不受 triage 键污染——occurrence 2 仍按 worker 序命中
    const h2 = await spawn(requestOf('f/1.3 · 二轮'))
    await expect(h2.result).resolves.toMatchObject({ stopReason: 'completed' })
    await expect(spawn(requestOf('f/1.3 · x'))).rejects.toThrow('回放键漂移')
  })

  it('triage spawn 无计划条目 = 键漂移拒绝（fail-loud 不放宽——未规划的处置代理同样拒绝）', async () => {
    const plan: ReplayPlan = { version: 1, workspaceDir: 'unused', entries: [] }
    const spawn = createPlanReplaySpawn(plan, noopRunner)
    await expect(spawn(requestOf('f/1.3 · 处置分析'))).rejects.toThrow(
      '回放键漂移',
    )
  })

  it('计划载入：script 条目零动作但携带 output = 合法（triage 决策回放形态）；两者皆缺仍 fail-loud', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-seam-triage-'))
    try {
      const triageOnly = join(dir, 'triage.json')
      writeFileSync(
        triageOnly,
        JSON.stringify({
          version: 1,
          workspaceDir: 'w',
          entries: [
            {
              taskKey: 'f/1 · 处置分析',
              occurrence: 1,
              behavior: 'script',
              actions: [],
              output: '{"action":"escalate"}',
            },
          ],
        }),
        'utf8',
      )
      expect(
        loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: triageOnly }),
      ).toBeDefined()
      const bare = join(dir, 'bare.json')
      writeFileSync(
        bare,
        JSON.stringify({
          version: 1,
          workspaceDir: 'w',
          entries: [
            { taskKey: 'f/1', occurrence: 1, behavior: 'script', actions: [] },
          ],
        }),
        'utf8',
      )
      expect(() =>
        loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: bare }),
      ).toThrow('动作列不可为空')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('回放计划载入（env 缝）', () => {
  it('env 缺席 = undefined（缝不生效——生产装配零影响）', () => {
    expect(loadReplayPlanFromEnv({})).toBeUndefined()
    expect(loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: '' })).toBeUndefined()
  })

  it('在场但文件缺席 = fail-loud；形状违例 = fail-loud；合法计划照载', () => {
    expect(() =>
      loadReplayPlanFromEnv({
        DSH_FORGE_REPLAY_PLAN: join(tmpdir(), 'definitely-missing-plan.json'),
      }),
    ).toThrow('不存在')
    const dir = mkdtempSync(join(tmpdir(), 'forge-seam-plan-'))
    try {
      const bad = join(dir, 'bad.json')
      writeFileSync(bad, JSON.stringify({ version: 2, entries: [] }), 'utf8')
      expect(() =>
        loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: bad }),
      ).toThrow('形状违例')
      const emptyScript = join(dir, 'empty.json')
      writeFileSync(
        emptyScript,
        JSON.stringify({
          version: 1,
          workspaceDir: 'w',
          entries: [
            { taskKey: 'f/1', occurrence: 1, behavior: 'script', actions: [] },
          ],
        }),
        'utf8',
      )
      expect(() =>
        loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: emptyScript }),
      ).toThrow('动作列不可为空')
      const good = join(dir, 'good.json')
      const plan: ReplayPlan = {
        version: 1,
        workspaceDir: 'w',
        entries: [{ taskKey: 'f/1', occurrence: 1, behavior: 'abort' }],
      }
      writeReplayPlan(good, plan)
      expect(loadReplayPlanFromEnv({ DSH_FORGE_REPLAY_PLAN: good })).toEqual(
        plan,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
