import { describe } from 'vitest' // @vitest-environment happy-dom -- visibilitychange 停轮询测试需 document.hidden 缝
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExpertListController } from '../ui/panel/list-source.js'
import type { ExpertView } from '../ui/panel/filter.js'

const ENTRIES: ExpertView[] = []

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: hidden,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  setHidden(false)
})

afterEach(() => {
  vi.useRealTimers()
  setHidden(false)
})

describe('ExpertListController 可见性停轮询（N-4）', () => {
  it('页签不可见期零轮询（含首装零请求）；恢复可见立即补拉并续拍', async () => {
    let fetches = 0
    const controller = new ExpertListController(
      {
        fetchList: async () => {
          fetches += 1
          return ENTRIES
        },
      },
      500,
    )
    setHidden(true)
    controller.start()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(fetches).toBe(0)
    setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetches).toBe(1) // 恢复可见立即补拉
    await vi.advanceTimersByTimeAsync(500)
    expect(fetches).toBe(2) // 轮询节拍续跑
    controller.stop()
  })

  it('可见期轮询照常（既有语义零回归）；隐藏暂停不清 generation（在途响应仍回写）', async () => {
    let fetches = 0
    const controller = new ExpertListController(
      {
        fetchList: async () => {
          fetches += 1
          return ENTRIES
        },
      },
      500,
    )
    controller.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetches).toBe(3) // 首装 + 2 拍
    setHidden(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(fetches).toBe(3) // 隐藏期零请求
    controller.stop()
  })
})
