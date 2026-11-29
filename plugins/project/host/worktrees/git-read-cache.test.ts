// @dsh-forge/project · host/worktrees —— git-read-cache 清单缓存单测。
// 外部依赖全经注入缝以替身承担（假执行器计数 / 注入时钟 / 诊断收集器）——零 git 子进程。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi, afterEach, beforeAll, afterAll, beforeEach } from 'vitest'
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
  registerWorktreeListInvalidationSource,
  type PathWatcher,
  type WorktreeListDiag,
  type WorktreeListWatchDeps,
} from './git-read-cache.js'
import type { WorktreeEntry } from './worktree-ops.js'

// ── 临时 git 仓 fixture（project-git-read-caching 1.4——沿 send-guard.test.ts 写法）──
// listWorktrees 包一层计数（vi.mock 文件级替身——其余 ops 保持真实 git 实现），
// 建删树失效 / 两实例共用 / 提交检出失效出口以计数断言证明「重新执行 git」。
const { listCalls } = vi.hoisted(() => ({ listCalls: { n: 0 } }))
vi.mock('./worktree-ops.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./worktree-ops.js')>()
  const realList = actual.listWorktrees
  return {
    ...actual,
    listWorktrees: async (cwd: string, runner?: Parameters<typeof realList>[1]) => {
      listCalls.n += 1
      return realList(cwd, runner)
    },
  }
})

const fixtureRoot = mkdtempSync(join(tmpdir(), 'list-cache-invalidate-'))
const wtA = join(fixtureRoot, 'wt-a')

const git = (args: string[], cwd = fixtureRoot): void => {
  execFileSync('git', ['-c', 'user.name=t14', '-c', 'user.email=t14@test', ...args], { cwd, windowsHide: true })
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
    execFileSync('attrib', ['-R', join(fixtureRoot, '*'), '/S', '/D'], { windowsHide: true })
  }
  rmSync(fixtureRoot, { recursive: true, force: true })
})

/** service 依赖：extension points 把 fixture 根判为 git 项目根 */
const serviceDeps = {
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
  entries.some((entry) => normalizePathForCompare(entry.path) === normalizePathForCompare(path))

const entries: WorktreeEntry[] = [
  { path: 'C:/repo', head: 'abc', branch: 'main', detached: false, bare: false },
]

function makeDiag(): WorktreeListDiag & { debugLines: string[]; infoLines: string[] } {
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
    await expect(readWorktreeList('C:/repo', { executor: recovering.executor })).resolves.toEqual(entries)
    expect(recovering.calls()).toBe(1)
  })
})

describe('TTL 惰性过期', () => {
  it('写入 5 分钟后（无任何监听事件）下一次读取重新执行 git worktree list', async () => {
    invalidateWorktreeList()
    let now = 1_000_000
    const firstRun = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: firstRun.executor, now: () => now })
    expect(firstRun.calls()).toBe(1)
    // TTL 边界内：命中缓存零重跑
    now += LIST_TTL_MS - 1
    const withinTtl = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: withinTtl.executor, now: () => now })
    expect(withinTtl.calls()).toBe(0)
    // 恰到 5 分钟：过期，重跑
    now += 1
    const afterTtl = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: afterTtl.executor, now: () => now })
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

// ── aheadBehind 缓存（project-git-read-caching 2.1）──
// 假执行器返回 AheadBehind | null（无上游）或抛错（探测失败）——两态分明，缓存层不折错。
const counts = { ahead: 1, behind: 2 }

/** 假 aheadBehind 执行器（计数 + 可编程结果；null = 无上游，Error = 探测失败） */
function makeAheadBehindExecutor(result: { ahead: number; behind: number } | null | Error) {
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
    await expect(readAheadBehind('C:/repo', 'main', { executor: first.executor, now: () => now, ttlMs: 60_000 })).resolves.toEqual(counts)
    expect(first.calls()).toBe(1)
    const second = makeAheadBehindExecutor(counts)
    await expect(readAheadBehind('C:/repo', 'main', { executor: second.executor, now: () => now, ttlMs: 60_000 })).resolves.toEqual(counts)
    expect(second.calls()).toBe(0) // 有效期内命中缓存——零 git 执行
  })

  it('有效期届满后下一次请求重新执行 git', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'main', { executor: first.executor, now: () => now, ttlMs: 60_000 })
    now += AHEAD_BEHIND_TTL_MS - 1
    const within = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'main', { executor: within.executor, now: () => now, ttlMs: 60_000 })
    expect(within.calls()).toBe(0) // 边界内命中
    now += 1
    const after = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'main', { executor: after.executor, now: () => now, ttlMs: 60_000 })
    expect(after.calls()).toBe(1) // 到期重跑
  })

  it('无上游的空结果（null）进入缓存——有效期内不重复探测上游', async () => {
    let now = 0
    const first = makeAheadBehindExecutor(null)
    await expect(readAheadBehind('C:/repo', 'lonely', { executor: first.executor, now: () => now, ttlMs: 60_000 })).resolves.toBeNull()
    const second = makeAheadBehindExecutor(null)
    await expect(readAheadBehind('C:/repo', 'lonely', { executor: second.executor, now: () => now, ttlMs: 60_000 })).resolves.toBeNull()
    expect(second.calls()).toBe(0)
  })

  it('探测失败不进入缓存——下一次请求重新探测', async () => {
    let now = 0
    const failure = new Error('git rev-list exploded')
    const failing = makeAheadBehindExecutor(failure)
    await expect(readAheadBehind('C:/repo', 'main', { executor: failing.executor, now: () => now, ttlMs: 60_000 })).rejects.toBe(failure)
    const retry = makeAheadBehindExecutor(counts)
    await expect(readAheadBehind('C:/repo', 'main', { executor: retry.executor, now: () => now, ttlMs: 60_000 })).resolves.toEqual(counts)
    expect(retry.calls()).toBe(1) // 失败未污染缓存——重试真实执行
  })
})

describe('readAheadBehind 并发合并', () => {
  beforeEach(() => invalidateWorktreeList())

  it('同一工作树与分支的两个并发请求共享同一 Promise——git 只执行一次、结果相同', async () => {
    const first = readAheadBehind('C:/repo', 'main', { executor: makeAheadBehindExecutor(counts).executor, ttlMs: 60_000 })
    const second = readAheadBehind('C:/repo', 'main', { executor: makeAheadBehindExecutor(counts).executor, ttlMs: 60_000 })
    const [a, b] = await Promise.all([first, second])
    expect(a).toEqual(b)
    expect(a).toEqual(counts)
  })

  it('合并中的首个请求失败时，等待的请求得到同样的失败结果，不各自重试', async () => {
    const failure = new Error('probe failed')
    const failing = makeAheadBehindExecutor(failure)
    const first = readAheadBehind('C:/repo', 'main', { executor: failing.executor, ttlMs: 60_000 })
    const second = readAheadBehind('C:/repo', 'main', { executor: failing.executor, ttlMs: 60_000 })
    await expect(first).rejects.toBe(failure)
    await expect(second).rejects.toBe(failure)
    expect(failing.calls()).toBe(1)
  })

  it('不同分支不同键——不共享在途请求，各自执行', async () => {
    const a = makeAheadBehindExecutor(counts)
    const b = makeAheadBehindExecutor(null)
    const [ra, rb] = await Promise.all([
      readAheadBehind('C:/repo', 'main', { executor: a.executor, ttlMs: 60_000 }),
      readAheadBehind('C:/repo', 'other', { executor: b.executor, ttlMs: 60_000 }),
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
    await readAheadBehind('C:/repo', 'main', { executor: first.executor, now: () => now, ttlMs: 60_000 })
    invalidateWorktreeList('C:/repo') // 1.4 唯一失效出口——建删树/提交检出走同一调用点
    const second = makeAheadBehindExecutor(counts)
    await readAheadBehind('C:/repo', 'main', { executor: second.executor, now: () => now, ttlMs: 60_000 })
    expect(second.calls()).toBe(1)
  })
})

describe('监听失效源注入缝', () => {
  /** 假失效源：缓存经 source(handler) 注册回调，返回手动触发器与注销函数 */
  function makeSource(): {
    source: (handler: (root?: string) => void) => (() => void) | undefined
    fire: (root?: string) => void
  } {
    let handler: ((root?: string) => void) | undefined
    return {
      source: (h) => {
        handler = h
        return () => {
          handler = undefined
        }
      },
      fire: (root) => handler?.(root),
    }
  }

  it('失效源事件经缓存通道触发失效——下次读取重跑并携带 info 诊断', async () => {
    invalidateWorktreeList()
    let now = 0
    const diag = makeDiag()
    const firstRun = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: firstRun.executor, now: () => now, diag })
    expect(firstRun.calls()).toBe(1)
    const listenerSource = makeSource()
    const unsub = registerWorktreeListInvalidationSource(listenerSource.source, { diag })
    listenerSource.fire('C:/repo')
    expect(diag.infoLines.length).toBeGreaterThanOrEqual(1)
    const secondRun = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: secondRun.executor, now: () => now, diag })
    expect(secondRun.calls()).toBe(1)
    // 注销后失效源不再触发
    unsub()
    listenerSource.fire('C:/repo')
    const after = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: after.executor, now: () => now })
    expect(after.calls()).toBe(0)
  })

  it('失效源订阅抛异常不影响注册面（fail-soft 静默降级——缓存仍可用）', () => {
    expect(() =>
      registerWorktreeListInvalidationSource(() => {
        throw new Error('bad source')
      }),
    ).not.toThrow()
    invalidateWorktreeList()
  })
})

describe('文件监听注册表', () => {
  afterEach(() => closeAllWorktreeListWatchers()) // 模块级单例——逐用例清残留（退回集/注册表/记忆）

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
  const existsOf = (...existing: string[]) => async (path: string) => existing.includes(path)

  /** 监听器 fake：记录挂接目标，暴露逐句柄 change/error 触发器与关闭标记 */
  function makeWatchFake(): {
    watch: PathWatcher
    targets: { path: string; recursive: boolean }[]
    handles: { path: string; recursive: boolean; closed: boolean; change(): void; error(cause: unknown): void }[]
  } {
    const targets: { path: string; recursive: boolean }[] = []
    const handles: { path: string; recursive: boolean; closed: boolean; change(): void; error(cause: unknown): void }[] = []
    const watch: PathWatcher = (path, recursive, onChange, onError) => {
      targets.push({ path, recursive })
      const handle = { path, recursive, closed: false, change: onChange, error: onError }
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
    join(commonDir, 'HEAD'),
    join(commonDir, 'refs', 'heads'),
    join(commonDir, 'packed-refs'),
    join(commonDir, 'worktrees'),
  ]

  function watchDeps(
    resolver: { resolveCommonDir: WorktreeListWatchDeps['resolveCommonDir'] },
    watch: PathWatcher,
    existing: string[],
    diag: WorktreeListDiag,
  ): WorktreeListWatchDeps {
    return { resolveCommonDir: resolver.resolveCommonDir, watch, pathExists: existsOf(...existing), diag }
  }

  it('监听目标集：HEAD / refs/heads（递归）/ packed-refs；worktrees/ 存在一并递归挂、缺席跳过', async () => {
    invalidateWorktreeList()
    const resolver = makeResolver('C:/repo/.git')
    const withWorktrees = makeWatchFake()
    ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, withWorktrees.watch, allTargets, makeDiag()))
    await flush()
    expect(withWorktrees.targets).toEqual([
      { path: allTargets[0], recursive: false },
      { path: allTargets[1], recursive: true },
      { path: allTargets[2], recursive: false },
      { path: allTargets[3], recursive: true },
    ])
    closeAllWorktreeListWatchers()
    // worktrees/ 缺席：不挂
    const withoutWorktrees = makeWatchFake()
    ensureWorktreeListWatcher(
      'C:/repo',
      watchDeps(resolver, withoutWorktrees.watch, allTargets.slice(0, 3), makeDiag()),
    )
    await flush()
    expect(withoutWorktrees.targets.map((t) => t.path)).not.toContain(allTargets[3])
    closeAllWorktreeListWatchers()
  })

  it('任一监听目标变化即失效该项目缓存——下次读取重跑 git（info 诊断同径）', async () => {
    invalidateWorktreeList()
    let now = 0
    const diag = makeDiag()
    const resolver = makeResolver('C:/repo/.git')
    const fake = makeWatchFake()
    ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, fake.watch, allTargets, diag))
    await flush()
    const first = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: first.executor, now: () => now })
    expect(first.calls()).toBe(1)
    fake.handles.find((h) => h.path === allTargets[0])!.change()
    const second = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: second.executor, now: () => now })
    expect(second.calls()).toBe(1)
    expect(diag.infoLines.join('\n')).toContain('worktree-list-cache-invalidate')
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
    expect(fake.targets).toHaveLength(4)
    expect(resolver.calls()).toBe(1)
    closeAllWorktreeListWatchers()
  })

  it('公共目录解析失败：该项目退回不缓存——每次读取都执行 git、一条 info 诊断、不抛错', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver(new Error('network drive unreachable'))
    ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, makeWatchFake().watch, [], diag))
    await flush()
    const { executor, calls } = makeExecutor(entries)
    await expect(readWorktreeList('C:/repo', { executor, diag })).resolves.toEqual(entries)
    await expect(readWorktreeList('C:/repo', { executor, diag })).resolves.toEqual(entries)
    expect(calls()).toBe(2) // 退回不缓存——两次读取两次执行
    const fallbackLines = diag.infoLines.filter((line) => line.includes('worktree-list-watch-fallback'))
    expect(fallbackLines).toHaveLength(1)
  })

  it('监听器注册抛异常：同样退回不缓存（fail-soft，不抛出 ensure）', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver('C:/repo/.git')
    const watch: PathWatcher = () => {
      throw new Error('watch not supported')
    }
    expect(() => ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, watch, allTargets, diag))).not.toThrow()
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
    ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, fake.watch, allTargets, diag))
    await flush()
    const first = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: first.executor, now: () => now })
    expect(first.calls()).toBe(1)
    fake.handles[0].error(new Error('EBIFI: network drive gone'))
    expect(fake.handles.every((h) => h.closed)).toBe(true)
    const second = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: second.executor, now: () => now })
    expect(second.calls()).toBe(1) // 缓存已清且退回——重跑
    const third = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor: third.executor, now: () => now })
    expect(third.calls()).toBe(1) // 退回态——每次读取都执行
    expect(diag.infoLines.filter((l) => l.includes('worktree-list-watch-fallback'))).toHaveLength(1)
    closeAllWorktreeListWatchers()
  })

  it('closeAllWorktreeListWatchers：关闭全部句柄、清退回集——之后可重新挂接并恢复缓存', async () => {
    invalidateWorktreeList()
    const diag = makeDiag()
    const resolver = makeResolver(new Error('temporarily unreachable'))
    ensureWorktreeListWatcher('C:/repo', watchDeps(resolver, makeWatchFake().watch, [], diag))
    await flush()
    const { executor, calls } = makeExecutor(entries)
    await readWorktreeList('C:/repo', { executor })
    await readWorktreeList('C:/repo', { executor })
    expect(calls()).toBe(2) // 退回态
    closeAllWorktreeListWatchers()
    // 退回集已清——缓存恢复生效
    await readWorktreeList('C:/repo', { executor, now: () => 0 })
    await readWorktreeList('C:/repo', { executor, now: () => 0 })
    expect(calls()).toBe(3) // 重跑一次后命中缓存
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
    const row = result.entries.find((entry) => normalizePathForCompare(entry.path) === normalizePathForCompare(wtA))
    expect(row?.branch).toBe('other')
  })

  it('经本服务建树/删树后清单缓存立即失效——后续 list 读到新清单', async () => {
    const service = createWorktreeRpcService(serviceDeps)
    await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(1)
    const newPath = join(fixtureRoot, 'wt-created')
    await service.create({ projectRoot: fixtureRoot, path: newPath, branch: 'feat/created', base: 'main' })
    const afterCreate = await service.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(2) // 建树即失效——失效后 list 重跑
    expect(hasPath(afterCreate.entries, newPath)).toBe(true)
    await service.remove({ projectRoot: fixtureRoot, path: newPath })
    const afterRemove = await service.list({ projectRoot: fixtureRoot })
    // 删树即失效——失效后 list 再跑
    expect(listCalls.n).toBe(3)
    expect(hasPath(afterRemove.entries, newPath)).toBe(false)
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
    await first.create({ projectRoot: fixtureRoot, path: newPath, branch: 'feat/shared', base: 'main' })
    const afterCreate = await second.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(2) // 实例一建树失效——实例二重跑读到新树
    expect(hasPath(afterCreate.entries, newPath)).toBe(true)
    await second.remove({ projectRoot: fixtureRoot, path: newPath })
    const afterRemove = await first.list({ projectRoot: fixtureRoot })
    expect(listCalls.n).toBe(3) // 删树失效——实例一重跑读到删后清单
    expect(hasPath(afterRemove.entries, newPath)).toBe(false)
  })
})
