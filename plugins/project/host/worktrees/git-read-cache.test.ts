// @dsh-forge/project · host/worktrees —— git-read-cache 清单缓存单测。
// 外部依赖全经注入缝以替身承担（假执行器计数 / 注入时钟 / 诊断收集器）——零 git 子进程。
import { describe, expect, it, vi } from 'vitest'
import {
  LIST_TTL_MS,
  invalidateWorktreeList,
  readWorktreeList,
  registerWorktreeListInvalidationSource,
  type WorktreeListDiag,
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
