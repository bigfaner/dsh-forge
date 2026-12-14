// @dsh-forge/project · host/worktrees —— git-read-cache 清单缓存单测。
// 外部依赖全经注入缝以替身承担（假执行器计数 / 注入时钟 / 诊断收集器）——零 git 子进程。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  describe,
  expect,
  it,
  vi,
  afterEach,
  beforeAll,
  afterAll,
  beforeEach,
} from 'vitest'
import { join } from 'node:path'
import { createWorktreeRpcService, invalidateResolveCaches } from './service.js'
import { normalizePathForCompare } from './seal-guard.js'
import {
  AHEAD_BEHIND_TTL_MS,
  LIST_TTL_MS,
  closeAllWorktreeListWatchers,
  ensureWorktreeListWatcher,
  invalidateWorktreeList,
  readAheadBehind,
  readWorktreeList,
  type PathWatcher,
  type WorktreeListDiag,
  type WorktreeListWatchDeps,
} from './git-read-cache.js'
import type { WorktreeEntry } from './worktree-ops.js'

// ── 临时 git 仓 fixture（沿 send-guard.test.ts 写法）──
// listWorktrees 包一层计数（vi.mock 文件级替身——其余 ops 保持真实 git 实现），
// 建删树失效 / 两实例共用 / 提交检出失效出口以计数断言证明「重新执行 git」。
const { listCalls } = vi.hoisted(() => ({ listCalls: { n: 0 } }))
vi.mock('./worktree-ops.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./worktree-ops.js')>()
  const realList = actual.listWorktrees
  return {
    ...actual,
    listWorktrees: async (
      cwd: string,
      runner?: Parameters<typeof realList>[1],
    ) => {
      listCalls.n += 1
      return realList(cwd, runner)
    },
  }
})

const fixtureRoot = mkdtempSync(join(tmpdir(), 'list-cache-invalidate-'))
const wtA = join(fixtureRoot, 'wt-a')

const git = (args: string[], cwd = fixtureRoot): void => {
  execFileSync(
    'git',
    ['-c', 'user.name=t14', '-c', 'user.email=t14@test', ...args],
    { cwd, windowsHide: true },
  )
}

beforeAll(() => {
  git(['init', '--initial-branch', 'main'])
  git(['commit', '--allow-empty', '-m', 'seed'])
  git(['branch', 'other'])
  git(['worktree', 'add', '-b', 'feat/a', wtA])
})

afterAll(() => {
  // Windows：git 仓内 pack 文件只读——rmSync 直接删报 EPERM；win32 先清只读属性（平台
  // 专有命令按 AGENTS §4 约束位于 win32 分支内），其它平台 rmSync 原生可用。
  if (process.platform === 'win32') {
    execFileSync('attrib', ['-R', join(fixtureRoot, '*'), '/S', '/D'], {
      windowsHide: true,
    })
  }
  rmSync(fixtureRoot, { recursive: true, force: true })
})

/** service 依赖：extension points 把 fixture 根判为 git 项目根；listWatch: false 关闭监听
 *  挂接（本区判定前提为缓存语义不含监听失效——计数确定性） */
const serviceDeps = {
  listWatch: false as const,
  workspaceRegistry: {
    create: async (): Promise<never> => {
      throw new Error('stubRegistry：registry 行为无关用例不应触达 create')
    },
    resolveByPath: async (): Promise<never> => {
      throw new Error(
        'stubRegistry：registry 行为无关用例不应触达 resolveByPath',
      )
    },
  },
  gitWorktree: {
    getExtensionPoints: () => ({
      resolveProject: async (cwd: string) =>
        cwd === fixtureRoot || cwd.startsWith(fixtureRoot)
          ? { projectId: 'p1', projectRoot: fixtureRoot, isGit: true }
          : null,
      getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
    }),
  },
}

const hasPath = (entries: readonly { path: string }[], path: string): boolean =>
  entries.some(
    (entry) =>
      normalizePathForCompare(entry.path) === normalizePathForCompare(path),
  )

const entries: WorktreeEntry[] = [
  {
    path: 'C:/repo',
    head: 'abc',
    branch: 'main',
    detached: false,
    bare: false,
  },
]

function makeDiag(): WorktreeListDiag & {
  debugLines: string[]
  infoLines: string[]
} {
  const debugLines: string[] = []
  const infoLines: string[] = []
  return {
    debug: (line) => debugLines.push(line),
    info: (line) => infoLines.push(line),
    debugLines,
    infoLines,
  }
}

/** 假执行器（计数 + 可编程结果），配合每次用例前 invalidate() 全清单例缓存 */
function makeExecutor(result: WorktreeEntry[] | Error) {
  let calls = 0
  const executor = vi.fn(async () => {
    calls += 1
    if (result instanceof Error) throw result
    return result
  })
  return { executor, calls: () => calls }
}

describe('readWorktreeList 并发合并', () => {
  it('首个请求未完成时到达的第二个请求共享同一在途 Promise——git 只执行一次、结果相同', async () => {
    invalidateWorktreeList()
    const { executor, calls } = makeExecutor(entries)
    const first = readWorktreeList('C:/repo', { executor })
    const second = readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(1)
    const [a, b] = await Promise.all([first, second])
    expect(calls()).toBe(1)
    expect(a).toBe(b)
    expect(a).toEqual(entries)
  })

  it('路径拼写不同、归一后同键——同样合并为一次执行', async () => {
    invalidateWorktreeList()
    const { executor, calls } = makeExecutor(entries)
    const [a, b] = await Promise.all([
      readWorktreeList('C:/repo', { executor }),
      readWorktreeList('c:/REPO', { executor }),
    ])
    expect(calls()).toBe(1)
    expect(a).toEqual(b)
  })
})

describe('readWorktreeList 失败共享', () => {
  it('合并中的首个请求失败时，等待的请求得到同样的失败结果，不各自重试', async () => {
    invalidateWorktreeList()
    const failure = new Error('git exploded')
    const { executor, calls } = makeExecutor(failure)
    const first = readWorktreeList('C:/repo', { executor })
    const second = readWorktreeList('C:/repo', { executor })
    await expect(first).rejects.toBe(failure)
    await expect(second).rejects.toBe(failure)
    expect(calls()).toBe(1)
    // 失败结果不写入缓存：下次读取重新执行
    const recovering = makeExecutor(entries)
    await expect(
      readWorktreeList('C:/repo', { executor: recovering.executor }),
    ).resolves.toEqual(entries)
    expect(recovering.calls()).toBe(1)
  })
})

describe('在途竞态（失效后陈旧结果不写缓存）', () => {
  it('读取在途时失效：完成结果仍返回本次调用方，但不写缓存——后续读取重新执行', async () => {
    invalidateWorktreeList()
    const gate: { release: ((entries: WorktreeEntry[]) => void) | undefined } =
      { release: undefined }
    const promise = new Promise<WorktreeEntry[]>((resolve) => {
      gate.release = resolve
    })
    const gateExecutor = vi.fn(async () => {
      return promise
    })
    const pending = readWorktreeList('C:/repo', { executor: gateExecutor })
    expect(gateExecutor).toHaveBeenCalledTimes(1)
    // 在途期间失效：缓存与在途表同时逐出
    invalidateWorktreeList('C:/repo')
    const release = gate.release
    if (release === undefined) throw new Error('expected gate release captured')
    release(entries)
    await expect(pending).resolves.toBe(entries) // 本次调用方仍拿到结果
    // 陈旧结果未写缓存、陈旧在途 Promise 已被逐出：下一次读取走全新执行
    const second = makeExecutor(entries)
    await expect(
      readWorktreeList('C:/repo', { executor: second.executor }),
    ).resolves.toEqual(entries)
    expect(second.calls()).toBe(1)
    expect(gateExecutor).toHaveBeenCalledTimes(1)
  })

  it('aheadBehind 在途时失效：完成结果不写缓存——后续读取重新探测', async () => {
    invalidateWorktreeList()
    const gate: {
      release:
        | ((counts: { ahead: number; behind: number } | null) => void)
        | undefined
    } = { release: undefined }
    const promise = new Promise<{ ahead: number; behind: number } | null>(
      (resolve) => {
        gate.release = resolve
      },
    )
    const gateExecutor = vi.fn(async () => promise)
    const pending = readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: gateExecutor,
      ttlMs: 60_000,
    })
    invalidateWorktreeList('C:/repo')
    const release = gate.release
    if (release === undefined) throw new Error('expected gate release captured')
    release(counts)
    await expect(pending).resolves.toEqual(counts)
    const second = makeAheadBehindExecutor(counts)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: second.executor,
        ttlMs: 60_000,
      }),
    ).resolves.toEqual(counts)
    expect(second.calls()).toBe(1)
    expect(gateExecutor).toHaveBeenCalledTimes(1)
  })
})

describe('TTL 惰性过期', () => {
  it('写入 5 分钟后（无任何监听事件）下一次读取重新执行 git worktree list', async () => {
    invalidateWorktreeList()
    let now = 1_000_000
    const firstRun = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: firstRun.executor,
      now: () => now,
    })
    expect(firstRun.calls()).toBe(1)
    // TTL 边界内：命中缓存零重跑
    now += LIST_TTL_MS - 1
    const withinTtl = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: withinTtl.executor,
      now: () => now,
    })
    expect(withinTtl.calls()).toBe(0)
    // 恰到 5 分钟：过期，重跑
    now += 1
    const afterTtl = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: afterTtl.executor,
      now: () => now,
    })
    expect(afterTtl.calls()).toBe(1)
  })
})

describe('诊断发射', () => {
  it('缓存命中发 debug 级诊断', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const { executor } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor, diag })
    await readWorktreeList('C:/repo', { executor, diag })
    expect(diag.debugLines.length).toBeGreaterThanOrEqual(1)
    expect(diag.debugLines.join('\n')).toContain('c:/repo')
  })

  it('缓存失效发 info 级诊断', () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    invalidateWorktreeList('C:/repo', { diag })
    expect(diag.infoLines.length).toBe(1)
    expect(diag.infoLines[0]).toContain('c:/repo')
  })
})

describe('invalidate 范围', () => {
  it('invalidate(root) 只清该键；invalidate() 全清', async () => {
    invalidateWorktreeList()
    let now = 0
    const a = makeExecutor(entries)
    const b = makeExecutor(entries)
    await readWorktreeList('C:/a', { executor: a.executor, now: () => now })
    await readWorktreeList('C:/b', { executor: b.executor, now: () => now })
    invalidateWorktreeList('C:/a')
    const a2 = makeExecutor(entries)
    const b2 = makeExecutor(entries)
    await readWorktreeList('C:/a', { executor: a2.executor, now: () => now })
    await readWorktreeList('C:/b', { executor: b2.executor, now: () => now })
    expect(a2.calls()).toBe(1)
    expect(b2.calls()).toBe(0)
    invalidateWorktreeList()
    const a3 = makeExecutor(entries)
    await readWorktreeList('C:/a', { executor: a3.executor, now: () => now })
    expect(a3.calls()).toBe(1)
  })
})

// ── aheadBehind 缓存 ──
// 假执行器返回 AheadBehind | null（无上游）或抛错（探测失败）——两态分明，缓存层不折错。
const counts = { ahead: 1, behind: 2 }

/** 假 aheadBehind 执行器（计数 + 可编程结果；null = 无上游，Error = 探测失败） */
function makeAheadBehindExecutor(
  result: { ahead: number; behind: number } | null | Error,
) {
  let calls = 0
  const executor = vi.fn(async () => {
    calls += 1
    if (result instanceof Error) throw result
    return result
  })
  return { executor, calls: () => calls }
}

describe('readAheadBehind 缓存有效期', () => {
  beforeEach(() => invalidateWorktreeList()) // 清单与 aheadBehind 同链失效——顺带清残留

  it('同一工作树与分支在有效期内重复请求只执行一次 git', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(counts)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: first.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).resolves.toEqual(counts)
    expect(first.calls()).toBe(1)
    const second = makeAheadBehindExecutor(counts)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: second.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).resolves.toEqual(counts)
    expect(second.calls()).toBe(0) // 有效期内命中缓存——零 git 执行
  })

  it('有效期届满后下一次请求重新执行 git', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: first.executor,
      now: () => now,
      ttlMs: 60_000,
    })
    now += AHEAD_BEHIND_TTL_MS - 1
    const within = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: within.executor,
      now: () => now,
      ttlMs: 60_000,
    })
    expect(within.calls()).toBe(0) // 边界内命中
    now += 1
    const after = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: after.executor,
      now: () => now,
      ttlMs: 60_000,
    })
    expect(after.calls()).toBe(1) // 到期重跑
  })

  it('无上游的空结果（null）进入缓存——有效期内不重复探测上游', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(null)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'lonely', {
        executor: first.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).resolves.toBeNull()
    const second = makeAheadBehindExecutor(null)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'lonely', {
        executor: second.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).resolves.toBeNull()
    expect(second.calls()).toBe(0)
  })

  it('探测失败不进入缓存——下一次请求重新探测', async () => {
    let now = 0
    const failure = new Error('git rev-list exploded')
    const failing = makeAheadBehindExecutor(failure)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: failing.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).rejects.toBe(failure)
    const retry = makeAheadBehindExecutor(counts)
    await expect(
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: retry.executor,
        now: () => now,
        ttlMs: 60_000,
      }),
    ).resolves.toEqual(counts)
    expect(retry.calls()).toBe(1) // 失败未污染缓存——重试真实执行
  })
})

describe('readAheadBehind 并发合并', () => {
  beforeEach(() => invalidateWorktreeList())

  it('同一工作树与分支的两个并发请求共享同一 Promise——git 只执行一次、结果相同', async () => {
    const shared = makeAheadBehindExecutor(counts)
    const [a, b] = await Promise.all([
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: shared.executor,
        ttlMs: 60_000,
      }),
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: shared.executor,
        ttlMs: 60_000,
      }),
    ])
    expect(shared.calls()).toBe(1)
    expect(a).toEqual(counts)
    expect(b).toEqual(counts)
  })

  it('合并中的首个请求失败时，等待的请求得到同样的失败结果，不各自重试', async () => {
    const failure = new Error('probe failed')
    const failing = makeAheadBehindExecutor(failure)
    const first = readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: failing.executor,
      ttlMs: 60_000,
    })
    const second = readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: failing.executor,
      ttlMs: 60_000,
    })
    await expect(first).rejects.toBe(failure)
    await expect(second).rejects.toBe(failure)
    expect(failing.calls()).toBe(1)
  })

  it('不同分支不同键——不共享在途请求，各自执行', async () => {
    const a = makeAheadBehindExecutor(counts)
    const b = makeAheadBehindExecutor(null)
    const [ra, rb] = await Promise.all([
      readAheadBehind('C:/repo', 'C:/repo', 'main', {
        executor: a.executor,
        ttlMs: 60_000,
      }),
      readAheadBehind('C:/repo', 'C:/repo', 'other', {
        executor: b.executor,
        ttlMs: 60_000,
      }),
    ])
    expect(a.calls()).toBe(1)
    expect(b.calls()).toBe(1)
    expect(ra).toEqual(counts)
    expect(rb).toBeNull()
  })
})

describe('aheadBehind 失效出口与清单缓存共用', () => {
  beforeEach(() => invalidateWorktreeList())

  it('invalidateWorktreeList 同链清 aheadBehind 缓存——失效后重新执行 git', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: first.executor,
      now: () => now,
      ttlMs: 60_000,
    })
    invalidateWorktreeList('C:/repo') // 唯一失效出口——建删树/提交检出走同一调用点
    const second = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: second.executor,
      now: () => now,
      ttlMs: 60_000,
    })
    expect(second.calls()).toBe(1)
  })
})

describe('文件监听注册表', () => {
  afterEach(() => closeAllWorktreeListWatchers()) // 模块级单例——逐用例清残留（退回集/注册表/记忆/缓存）

  /** 公共目录解析 fake（计数——可编程成功/失败） */
  function makeResolver(result: string | Error) {
    let calls = 0
    const resolveCommonDir = vi.fn(async () => {
      calls += 1
      if (result instanceof Error) throw result
      return result
    })
    return { resolveCommonDir, calls: () => calls }
  }

  /** 路径存在性探测 fake（按集合判定） */
  const existsOf =
    (...existing: string[]) =>
    async (path: string) =>
      existing.includes(path)

  /** 监听器 fake：记录挂接目标，暴露逐句柄 change(文件名)/error 触发器与关闭标记 */
  function makeWatchFake(): {
    watch: PathWatcher
    targets: { path: string; recursive: boolean }[]
    handles: {
      path: string
      recursive: boolean
      closed: boolean
      change(filename?: string): void
      error(cause: Error): void
    }[]
  } {
    const targets: { path: string; recursive: boolean }[] = []
    const handles: {
      path: string
      recursive: boolean
      closed: boolean
      change(filename?: string): void
      error(cause: Error): void
    }[] = []
    const watch: PathWatcher = (path, recursive, onChange, onError) => {
      targets.push({ path, recursive })
      const handle = {
        path,
        recursive,
        closed: false,
        change: onChange,
        error: onError,
      }
      handles.push(handle)
      return {
        close: () => {
          handle.closed = true
        },
      }
    }
    return { watch, targets, handles }
  }

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  // 期望路径经 node:path join 构造——与实现同源，不写死平台分隔符（AGENTS §4 代码不写死平台专有形态）
  const commonDir = 'C:/repo/.git'
  const allTargets = [
    commonDir,
    join(commonDir, 'refs', 'heads'),
    join(commonDir, 'worktrees'),
  ]

  function watchDeps(
    resolver: { resolveCommonDir: WorktreeListWatchDeps['resolveCommonDir'] },
    watch: PathWatcher,
    existing: string[],
    diag: WorktreeListDiag,
  ): WorktreeListWatchDeps {
    return {
      resolveCommonDir: resolver.resolveCommonDir,
      watch,
      pathExists: existsOf(...existing),
      diag,
    }
  }

  it('监听目标集：公共目录（非递归，文件名过滤）与 refs/heads（递归）；worktrees/ 存在一并递归挂、缺席跳过', async () => {
    invalidateWorktreeList()
    const resolver = makeResolver('C:/repo/.git')
    const withWorktrees = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, withWorktrees.watch, allTargets, makeDiag()),
    )
    await flush()
    expect(withWorktrees.targets).toEqual([
      { path: commonDir, recursive: false },
      { path: join(commonDir, 'refs', 'heads'), recursive: true },
      { path: join(commonDir, 'worktrees'), recursive: true },
    ])
    closeAllWorktreeListWatchers()
    // worktrees/ 缺席：不挂
    const withoutWorktrees = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(
        resolver,
        withoutWorktrees.watch,
        allTargets.slice(0, 2),
        makeDiag(),
      ),
    )
    await flush()
    expect(withoutWorktrees.targets.map((t) => t.path)).not.toContain(
      join(commonDir, 'worktrees'),
    )
    closeAllWorktreeListWatchers()
  })

  it('公共目录监听按事件文件名过滤：HEAD / packed-refs（含文件名缺席）失效，其它文件不失效', async () => {
    invalidateWorktreeList()
    let now = 0
    const resolver = makeResolver('C:/repo/.git')
    const fake = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, fake.watch, allTargets, makeDiag()),
    )
    await flush()
    const commonHandle = fake.handles.find((h) => h.path === commonDir)
    if (commonHandle === undefined)
      throw new Error(`expected watch handle for ${commonDir}`)
    const read = async (): Promise<number> => {
      const run = makeExecutor(entries)
      await readWorktreeList('C:/repo', {
        executor: run.executor,
        now: () => now,
      })
      return run.calls()
    }
    expect(await read()).toBe(1) // 首读执行
    commonHandle.change('ORIG_HEAD')
    expect(await read()).toBe(0) // 非引用文件——命中缓存
    commonHandle.change('HEAD')
    expect(await read()).toBe(1) // 引用变更——失效重跑
    commonHandle.change('packed-refs')
    expect(await read()).toBe(1)
    commonHandle.change(undefined) // 平台不提供文件名——保守失效
    expect(await read()).toBe(1)
  })

  it('任一监听目标变化即失效该项目缓存——下次读取重跑 git（info 诊断同径）', async () => {
    invalidateWorktreeList()
    let now = 0
    const diag = makeDiag()
    const resolver = makeResolver('C:/repo/.git')
    const fake = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, fake.watch, allTargets, diag),
    )
    await flush()
    const first = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: first.executor,
      now: () => now,
    })
    expect(first.calls()).toBe(1)
    const headsHandle = fake.handles.find(
      (h) => h.path === join(commonDir, 'refs', 'heads'),
    )
    if (headsHandle === undefined)
      throw new Error('expected refs/heads watch handle')
    headsHandle.change()
    const second = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: second.executor,
      now: () => now,
    })
    expect(second.calls()).toBe(1)
    expect(diag.infoLines.join('\n')).toContain(
      'worktree-list-cache-invalidate',
    )
    closeAllWorktreeListWatchers()
  })

  it('同一项目根只挂一个监听——重复 ensure 不重复挂、公共目录只解析一次', async () => {
    invalidateWorktreeList()
    const resolver = makeResolver('C:/repo/.git')
    const fake = makeWatchFake()
    const deps = watchDeps(resolver, fake.watch, allTargets, makeDiag())
    ensureWorktreeListWatcher('C:/repo', deps)
    ensureWorktreeListWatcher('C:/repo', deps)
    await flush()
    expect(fake.targets).toHaveLength(3)
    expect(resolver.calls()).toBe(1)
    closeAllWorktreeListWatchers()
  })

  it('公共目录解析失败：该项目退回不缓存——每次读取都执行 git、一条 info 诊断、不抛错', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver(new Error('network drive unreachable'))
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, makeWatchFake().watch, [], diag),
    )
    await flush()
    const { executor, calls } = makeExecutor(entries)
    await expect(
      readWorktreeList('C:/repo', { executor, diag }),
    ).resolves.toEqual(entries)
    await expect(
      readWorktreeList('C:/repo', { executor, diag }),
    ).resolves.toEqual(entries)
    expect(calls()).toBe(2) // 退回不缓存——两次读取两次执行
    const fallbackLines = diag.infoLines.filter((line) =>
      line.includes('worktree-list-watch-fallback'),
    )
    expect(fallbackLines).toHaveLength(1)
  })

  it('监听退回可恢复：显式失效把该根移出退回集——后续读取重新缓存', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver(new Error('temporarily unreachable'))
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, makeWatchFake().watch, [], diag),
    )
    await flush()
    const { executor, calls } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor })
    await readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(2) // 退回态——每次读取都执行
    // 显式失效解除退回：缓存恢复生效（网络盘恢复后不再永久放弃缓存）
    invalidateWorktreeList('C:/repo')
    await readWorktreeList('C:/repo', { executor, now: () => 0 })
    expect(calls()).toBe(3) // 重跑一次填缓存
    await readWorktreeList('C:/repo', { executor, now: () => 0 })
    expect(calls()).toBe(3) // 命中缓存——不再退回态
    // 退回解除后可重新挂接监听
    const resolverRetry = makeResolver('C:/repo/.git')
    const rewatch = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolverRetry, rewatch.watch, allTargets, makeDiag()),
    )
    await flush()
    expect(rewatch.targets).toHaveLength(3)
  })

  it('监听器注册抛异常：同样退回不缓存（fail-soft，不抛出 ensure）', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver('C:/repo/.git')
    const watch: PathWatcher = () => {
      throw new Error('watch not supported')
    }
    expect(() =>
      ensureWorktreeListWatcher(
        'C:/repo',
        watchDeps(resolver, watch, allTargets, diag),
      ),
    ).not.toThrow()
    await flush()
    const { executor, calls } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor })
    await readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(2)
    expect(diag.infoLines.join('\n')).toContain('worktree-list-watch-fallback')
    closeAllWorktreeListWatchers()
  })

  it('运行中出错（含网络盘不可用）：关闭句柄、清缓存、退回不缓存 + info 诊断', async () => {
    invalidateWorktreeList()
    let now = 0
    const diag = makeDiag()
    const resolver = makeResolver('C:/repo/.git')
    const fake = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, fake.watch, allTargets, diag),
    )
    await flush()
    const first = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: first.executor,
      now: () => now,
    })
    expect(first.calls()).toBe(1)
    const firstHandle = fake.handles.at(0)
    if (firstHandle === undefined)
      throw new Error('expected first watch handle')
    firstHandle.error(new Error('EBIFI: network drive gone'))
    expect(fake.handles.every((h) => h.closed)).toBe(true)
    const second = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: second.executor,
      now: () => now,
    })
    expect(second.calls()).toBe(1) // 缓存已清且退回——重跑
    const third = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: third.executor,
      now: () => now,
    })
    expect(third.calls()).toBe(1) // 退回态——每次读取都执行
    expect(
      diag.infoLines.filter((l) => l.includes('worktree-list-watch-fallback')),
    ).toHaveLength(1)
    closeAllWorktreeListWatchers()
  })

  it('卸载发生在装配等待期：复查注册表后不再挂接——句柄零泄漏', async () => {
    invalidateWorktreeList()
    const gate: { release: (() => void) | undefined } = { release: undefined }
    const promise = new Promise<string>((resolve) => {
      gate.release = () => resolve('C:/repo/.git')
    })
    const fake = makeWatchFake()
    ensureWorktreeListWatcher('C:/repo', {
      resolveCommonDir: async () => promise,
      watch: fake.watch,
      pathExists: async () => true,
      diag: makeDiag(),
    })
    closeAllWorktreeListWatchers() // 卸载先于解析完成
    const release = gate.release
    if (release === undefined) throw new Error('expected gate release captured')
    release()
    await flush()
    expect(fake.targets).toEqual([]) // 等待返回后复查注册表——不再挂任何监听
  })

  it('卸载发生在 pathExists 等待期：身份比对不符即中止——已挂句柄关闭、不把句柄挂到被丢弃的旧 entry', async () => {
    invalidateWorktreeList()
    const gate: { releaseExists: (() => void) | undefined } = {
      releaseExists: undefined,
    }
    const existsPromise = new Promise<boolean>((resolve) => {
      gate.releaseExists = () => resolve(true)
    })
    const fake = makeWatchFake()
    ensureWorktreeListWatcher('C:/repo', {
      resolveCommonDir: async () => commonDir,
      watch: fake.watch,
      pathExists: async (path) => {
        if (path === join(commonDir, 'worktrees')) return false // worktrees/ 缺席——跳过该目标
        if (path === commonDir) return true // 第一个目标直接挂接
        return existsPromise // 第二个目标的探测挂起——卸载窗口
      },
      diag: makeDiag(),
    })
    await flush()
    expect(fake.handles).toHaveLength(1) // 公共目录句柄已挂
    closeAllWorktreeListWatchers() // 卸载发生在探测等待期
    // 卸载后同根重新 ensure：注册表换成新 entry——旧 entry 已被丢弃
    const rewatch = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(makeResolver(commonDir), rewatch.watch, allTargets, makeDiag()),
    )
    const releaseExists = gate.releaseExists
    if (releaseExists === undefined)
      throw new Error('expected pathExists gate release captured')
    releaseExists()
    await flush()
    expect(fake.handles).toHaveLength(1) // 中止后不往旧 entry 补挂句柄
    const firstHandle = fake.handles.at(0)
    if (firstHandle === undefined)
      throw new Error('expected first watch handle')
    expect(firstHandle.closed).toBe(true) // 已挂句柄已关闭——零泄漏
    expect(rewatch.targets.length).toBeGreaterThan(0) // 新 entry 正常挂接
    closeAllWorktreeListWatchers()
  })

  it('closeAllWorktreeListWatchers 完整卸载：关闭句柄、清两族缓存与在途表——之后读取全部重跑', async () => {
    invalidateWorktreeList()
    const { executor, calls } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor, now: () => 0 })
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: makeAheadBehindExecutor(counts).executor,
      ttlMs: 60_000,
    })
    expect(calls()).toBe(1)
    // 在途读取期间卸载
    const gate: { release: ((entries: WorktreeEntry[]) => void) | undefined } =
      { release: undefined }
    const promise = new Promise<WorktreeEntry[]>((resolve) => {
      gate.release = resolve
    })
    const gateExecutor = vi.fn(async () => promise)
    const pending = readWorktreeList('C:/other', { executor: gateExecutor })
    closeAllWorktreeListWatchers()
    const release = gate.release
    if (release === undefined) throw new Error('expected gate release captured')
    release(entries)
    await expect(pending).resolves.toEqual(entries) // 在途调用方仍拿到结果
    // 清单缓存已清：同键读取重新执行
    const afterList = makeExecutor(entries)
    await readWorktreeList('C:/repo', {
      executor: afterList.executor,
      now: () => 0,
    })
    expect(afterList.calls()).toBe(1)
    // aheadBehind 缓存已清：同键读取重新探测
    const afterAb = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'C:/repo', 'main', {
      executor: afterAb.executor,
      ttlMs: 60_000,
    })
    expect(afterAb.calls()).toBe(1)
    // 在途表已清：卸载前在途的键再次读取走全新执行
    const afterInflight = makeExecutor(entries)
    await readWorktreeList('C:/other', {
      executor: afterInflight.executor,
      now: () => 0,
    })
    expect(afterInflight.calls()).toBe(1)
  })
})

describe('建删树 / 两实例共用 / 提交检出失效出口（临时 git 仓 fixture）', () => {
  beforeEach(() => {
    invalidateWorktreeList()
    listCalls.n = 0
  })

  it('提交/检出后重新执行：直接调用监听触发时所调的同一失效入口，下一次读取重跑并返回新分支', async () => {
    const service = createWorktreeRpcService(serviceDeps)
    await service.list({ projectRoot: fixtureRoot })
    await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(1) // 第二次命中缓存
    // 外部 git 事实变更：链接工作树检出其它分支
    git(['checkout', 'other'], wtA)
    // 监听触发时所调的同一个失效入口（不依赖 fs.watch 事件到达时序——真机端到端由 4.1 取证）
    invalidateWorktreeList(fixtureRoot)
    const result = await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(2) // 失效后重跑
    const row = result.entries.find(
      (entry) =>
        normalizePathForCompare(entry.path) === normalizePathForCompare(wtA),
    )
    expect(row?.branch).toBe('other')
  })

  it('经本服务建树/删树后清单缓存立即失效——后续 list 读到新清单', async () => {
    const service = createWorktreeRpcService(serviceDeps)
    await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(1)
    const newPath = join(fixtureRoot, 'wt-created')
    await service.create({
      projectRoot: fixtureRoot,
      path: newPath,
      branch: 'feat/created',
      base: 'main',
    })
    const afterCreate = await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(2) // 建树即失效——失效后 list 重跑
    expect(hasPath(afterCreate.entries, newPath)).toBe(true)
    await service.remove({ projectRoot: fixtureRoot, path: newPath })
    const afterRemove = await service.list({ projectRoot: fixtureRoot })
    // 删树即失效——失效后 list 再跑
    expect(listCalls.n).toBe(3)
    expect(hasPath(afterRemove.entries, newPath)).toBe(false)
  })

  it('经本服务建树/删树后该项目全部工作树（含链接工作树）的领先落后缓存失效', async () => {
    const service = createWorktreeRpcService(serviceDeps)
    const mainExec = makeAheadBehindExecutor(counts)
    const linkExec = makeAheadBehindExecutor(null)
    // 主工作树与链接工作树各自缓存一份领先落后数（同一项目根分组）
    await readAheadBehind(fixtureRoot, fixtureRoot, 'main', {
      executor: mainExec.executor,
      ttlMs: 60_000,
    })
    await readAheadBehind(fixtureRoot, wtA, 'other', {
      executor: linkExec.executor,
      ttlMs: 60_000,
    })
    expect(mainExec.calls()).toBe(1)
    expect(linkExec.calls()).toBe(1)
    const newPath = join(fixtureRoot, 'wt-ab-cache')
    await service.create({
      projectRoot: fixtureRoot,
      path: newPath,
      branch: 'feat/ab-cache',
      base: 'main',
    })
    const mainAfterCreate = makeAheadBehindExecutor(counts)
    const linkAfterCreate = makeAheadBehindExecutor(null)
    await readAheadBehind(fixtureRoot, fixtureRoot, 'main', {
      executor: mainAfterCreate.executor,
      ttlMs: 60_000,
    })
    await readAheadBehind(fixtureRoot, wtA, 'other', {
      executor: linkAfterCreate.executor,
      ttlMs: 60_000,
    })
    expect(mainAfterCreate.calls()).toBe(1) // 建树后主工作树缓存已失效——重新探测
    expect(linkAfterCreate.calls()).toBe(1) // 建树后链接工作树缓存同组失效——重新探测
    await service.remove({ projectRoot: fixtureRoot, path: newPath })
    const mainAfterRemove = makeAheadBehindExecutor(counts)
    const linkAfterRemove = makeAheadBehindExecutor(null)
    await readAheadBehind(fixtureRoot, fixtureRoot, 'main', {
      executor: mainAfterRemove.executor,
      ttlMs: 60_000,
    })
    await readAheadBehind(fixtureRoot, wtA, 'other', {
      executor: linkAfterRemove.executor,
      ttlMs: 60_000,
    })
    expect(mainAfterRemove.calls()).toBe(1) // 删树后再次失效——重新探测
    expect(linkAfterRemove.calls()).toBe(1)
  })

  it('失效出口并入 invalidateResolveCaches——单链失效清单缓存（建删树走同一调用点）', async () => {
    const { executor, calls } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(1)
    invalidateResolveCaches('C:/repo') // 归属事实变更事件唯一失效出口
    await readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(2)
  })

  it('两个 service 实例共用同一份缓存——任一实例建树/删树后另一实例读到新清单', async () => {
    const first = createWorktreeRpcService(serviceDeps)
    const second = createWorktreeRpcService(serviceDeps)
    await first.list({ projectRoot: fixtureRoot })
    await second.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(1) // 第二实例命中同一缓存——零 git 重跑
    const newPath = join(fixtureRoot, 'wt-shared')
    await first.create({
      projectRoot: fixtureRoot,
      path: newPath,
      branch: 'feat/shared',
      base: 'main',
    })
    const afterCreate = await second.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(2) // 实例一建树失效——实例二重跑读到新树
    expect(hasPath(afterCreate.entries, newPath)).toBe(true)
    await second.remove({ projectRoot: fixtureRoot, path: newPath })
    const afterRemove = await first.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(3) // 删树失效——实例一重跑读到删后清单
    expect(hasPath(afterRemove.entries, newPath)).toBe(false)
  })
})
