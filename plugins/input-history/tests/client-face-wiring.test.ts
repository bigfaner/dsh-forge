// client face 组合 apply 接线单测：sessions 注入缝 + binding.eventSource 历史源 +
// DOM 键源 + mention 守卫 + 活跃会话跟随，全在包内 apply 装配（真实 cordis Context +
// 官方类型服务替身 + fake document 驱动）。
import { afterEach, describe, expect, it } from 'vitest'
import {
  apply,
  default as defaultExport,
  inputHistoryClient,
  wireInputHistoryClient,
} from '../src/client/index.js'
import {
  editableTarget,
  emptyContext,
  inputHistoryWorld,
  setComposerDocument,
} from './support/dom-fixtures.js'

// globalThis.document 手工注入的还原缝：断言失败不向后续用例泄漏污染。
afterEach(() => {
  setComposerDocument(undefined)
})

describe('inputHistoryClient 装载契约', () => {
  it('必需服务静态 inject 声明 sessions；default 导出与具名 apply 同源', () => {
    expect(inputHistoryClient.inject).toEqual(['sessions'])
    expect(defaultExport).toBe(inputHistoryClient)
    expect(apply).toBeTypeOf('function')
  })
})

describe('wireInputHistoryClient（组合接线面）', () => {
  it('sessions 缺席 = 空态降级（sessionsAvailable=false，不炸组合）', () => {
    setComposerDocument(undefined)
    const face = wireInputHistoryClient(emptyContext())
    expect(face.sessionsAvailable).toBe(false)
    expect(() => face.dispose()).not.toThrow()
  })

  it('全缝在场：活跃会话自动 attach，ArrowUp 翻出已发送消息并置稿（DOM 键源 → 历史）', () => {
    const world = inputHistoryWorld()
    world.setBinding('s1', [{ seq: 1, text: '会话一消息' }])
    world.setRetained('s1', 1)
    const face = wireInputHistoryClient(world.ctx)
    expect(face.sessionsAvailable).toBe(true)
    expect(face.history?.attachedSession()).toBe('s1')
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('s1')).toBe('会话一消息')
    // ArrowDown 翻过最新一条恢复暂存（空草稿）
    world.doc.dispatch('ArrowDown', editableTarget())
    expect(world.drafts.get('s1')).toBe('')
    face.dispose()
  })

  it('mention 菜单开时不抢键：方向键不进历史', () => {
    const world = inputHistoryWorld()
    world.setBinding('menu-open', [{ seq: 1, text: '消息' }])
    world.setRetained('menu-open', 1)
    const face = wireInputHistoryClient(world.ctx)
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('menu-open') ?? '').toBe('')
    face.dispose()
  })

  it('会话切换即切源：list 快照换活跃会话后翻出新会话消息', () => {
    const world = inputHistoryWorld()
    world.setBinding('s1', [{ seq: 1, text: '会话一消息' }])
    world.setBinding('s2', [{ seq: 10, text: '会话二消息' }])
    world.setRetained('s1', 1)
    world.setRetained('s2', 1)
    const face = wireInputHistoryClient(world.ctx)
    expect(face.history?.attachedSession()).toBe('s1')
    // 模拟宿主切换活跃会话：s1 退留、s2 在留
    world.setRetained('s1', 0)
    world.notifyList()
    expect(face.history?.attachedSession()).toBe('s2')
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('s2')).toBe('会话二消息')
    face.dispose()
  })

  it('世代换绑重挂：session id 不变、binding 换新世代（eventSource 窗口后到）→ 翻阅读新世代 feed', () => {
    // 真机 attach 时新会话 eventSource 窗口为空；UI 开会话装载历史落在换绑后的
    // 新世代 eventSource 上——旧世代孤儿 feed 恒空，翻阅恒不拦截。故按 binding
    // 对象同一性判重（src/client/index.ts attachHistory 同口径）。
    const world = inputHistoryWorld()
    world.setBinding('s1', []) // 首世代：空窗口（会话尚未 open 装载历史）
    world.setRetained('s1', 1)
    const face = wireInputHistoryClient(world.ctx)
    expect(face.history?.attachedSession()).toBe('s1')
    // 消息发送 + UI 装载历史发生在换绑后的新世代 binding 上（同 session id，新对象）
    world.setBinding('s1', [{ seq: 1, text: '新世代消息' }])
    world.notifyList()
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('s1'), 'ArrowUp 翻出新世代 feed 的已发送消息').toBe(
      '新世代消息',
    )
    face.dispose()
  })

  it('dispose 后键源退订：方向键不再触发置稿', () => {
    const world = inputHistoryWorld()
    world.setBinding('s1', [{ seq: 1, text: '消息' }])
    world.setRetained('s1', 1)
    const face = wireInputHistoryClient(world.ctx)
    face.dispose()
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.size).toBe(0)
  })
})

describe('inputHistoryClient.apply 生产路径（真实 cordis fiber 生命周期）', () => {
  it('apply 挂 ctx.effect：fiber unload 时 keydown/list/feed 全量退订', async () => {
    const world = inputHistoryWorld()
    const source = world.setBinding('s1', [{ seq: 1, text: '消息' }])
    world.setRetained('s1', 1)
    const fiber = world.ctx.plugin(inputHistoryClient)
    await fiber
    expect(world.drafts.size).toBe(0)
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('s1')).toBe('消息') // 卸载前接线有效
    await fiber.dispose() // fiber 卸载：ctx.effect 产物全量执行
    world.doc.dispatch('ArrowUp', editableTarget())
    expect(world.drafts.get('s1')).toBe('消息') // keydown 已退订，不再触发
    expect(world.listListeners).toHaveLength(0) // list.subscribe 已退订
    expect(source.releaseCount.count).toBeGreaterThan(0) // feed 订阅已释放
  })
})
