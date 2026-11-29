// @dsh-forge/project · host/worktrees —— git-read-cache 清单缓存单测。
// 外部依赖全经注入缝以替身承担（假执行器计数 / 注入时钟 / 诊断收集器）——零 git 子进程。
import { describe, expect, it, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import {
  LIST_TTL_MS,
  closeAllWorktreeListWatchers,
  ensureWorktreeListWatcher,
  invalidateWorktreeList,
  readWorktreeList,
  registerWorktreeListInvalidationSource,
  type PathWatcher,
  type WorktreeListDiag,
  type WorktreeListWatchDeps,
} from './git-read-cache.js'
import type { WorktreeEntry } from './worktree-ops.js'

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
