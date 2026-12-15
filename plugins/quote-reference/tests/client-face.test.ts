import { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  ConversationController,
  IConversation,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  InputTriggerServiceContract,
  InputTriggerSource,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import quoteReferenceClientDefault, {
  apply,
  quoteReferenceClient,
  wireQuoteReferenceClient,
  wireQuoteReferenceServices,
} from '../src/client/index.js'
import { createQuoteReferenceSource } from '../src/client/quote-source.js'

/** 本包 package.json（dsh.client 清单硬门断言源）。 */
interface PkgManifest {
  exports: { './client': string }
  dsh: {
    bundle: { patch: string }
    client: { platform: string; inject: readonly string[] }
  }
}
const pkg = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../package.json'),
    'utf8',
  ),
) as PkgManifest

const unused = (): never => {
  throw new Error('test fixture: 官方面成员未被 quote-reference 消费')
}

/** 官方 ISessions 最小替身（本包只消费 list 快照 + binding；binding 恒缺席 = 空态）。 */
function emptySessions(): ISessions {
  return {
    list: {
      getSnapshot: () => ({
        ids: [],
        byId: {},
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
    retain: unused,
    using: unused,
    retainInfo: unused,
    searchResultLimit: 20,
    create: unused,
    subagentAddress: () => undefined,
    refreshProjections: unused,
    refresh: unused,
    search: unused,
    fork: unused,
    scope: () => undefined,
    scopeOf: () => undefined,
    sessionOf: () => undefined,
    binding: () => undefined,
  }
}

/** conversation 替身（IConversation 面 + 官方具体类的 sendSession 成员）。 */
function conversationWithSendSessionOf(
  sendSession: ConversationController['sendSession'],
): IConversation & { sendSession: ConversationController['sendSession'] } {
  const input: SessionInputResolver = {
    for: unused,
    requestDraftInitialization: unused,
  }
  return {
    input,
    blocks: {
      set: () => undefined,
      storeFor: () => ({
        getSnapshot: () => undefined,
        subscribe: () => () => undefined,
        update: unused,
        set: unused,
      }),
      forget: () => undefined,
    },
    send: unused,
    updateQueue: unused,
    cancel: unused,
    loadOlder: unused,
    sendSession,
  }
}

/** inputTriggers 名册替身（registerSource 间谍；sessionOf 未被本包消费）。 */
function inputTriggersOf(
  register: (src: InputTriggerSource) => () => void,
): InputTriggerServiceContract {
  return { registerSource: register, sessionOf: unused }
}

describe('组合包形态清单（dsh.client 清单硬门）', () => {
  it('dsh.client.platform=web（缺 platform = UI 静默缺失）', () => {
    expect(pkg.dsh.client.platform).toBe('web')
  })

  it('dsh.bundle.patch 指向组合行 + exports["./client"] 在场', () => {
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(pkg.exports['./client']).toBeInstanceOf(Object)
  })

  it('inject 声明硬门：引用的 ctx 服务（sessions + inputTriggers）全部在 inject 清单', () => {
    expect(pkg.dsh.client.inject).toContain(
      '@deepseek-ai/dsh-api-session-controller',
    )
    expect(pkg.dsh.client.inject).toContain(
      '@deepseek-ai/dsh-client-ui-input-trigger',
    )
  })
})

describe('client face apply 骨架（真实 cordis Context）', () => {
  it('default 导出即插件本体：静态 inject 声明 sessions、apply 为组合入口、具名 apply 为装载器兜底', () => {
    expect(quoteReferenceClient.inject).toEqual(['sessions'])
    expect(quoteReferenceClient.apply).toBeTypeOf('function')
    expect(quoteReferenceClientDefault).toBe(quoteReferenceClient)
    expect(apply).toBeTypeOf('function')
  })

  it('apply 返回 undefined（cordis effect 返回值铁律）；sessions 缺席 = fail-soft 静默降级不抛', () => {
    const ctx = new Context()
    expect(quoteReferenceClient.apply(ctx)).toBeUndefined()
    expect(wireQuoteReferenceClient(ctx).sessionsAvailable).toBe(false)
  })

  it('sessions 在场 = 接线（face sessionsAvailable true；dispose 幂等）', () => {
    const ctx = new Context()
    ctx.provide('sessions', emptySessions())
    const face = wireQuoteReferenceClient(ctx)
    expect(face.sessionsAvailable).toBe(true)
    face.dispose()
    expect(() => face.dispose()).not.toThrow()
  })

  it('apply：sessions 在场 = 组合入口不抛（Node 无 document = 菜单不装配，只挂卸载缝）', () => {
    vi.useFakeTimers()
    try {
      const ctx = new Context()
      ctx.provide('sessions', emptySessions())
      expect(() => quoteReferenceClient.apply(ctx)).not.toThrow()
    } finally {
      vi.useRealTimers()
    }
  })

  it('wireQuoteReferenceServices：quote source 挂 inputTriggers 名册 + conversation.sendSession 方法 wrap', () => {
    vi.useFakeTimers()
    try {
      const ctx = new Context()
      ctx.provide('sessions', emptySessions())
      const registered: string[] = []
      ctx.provide(
        'inputTriggers',
        inputTriggersOf((src) => {
          // 官方契约：duplicate trigger/name pairs throw——重复注册抛错
          if (registered.includes(src.name))
            throw new Error(`duplicate trigger ${src.name}`)
          registered.push(src.name)
          return () => undefined
        }),
      )
      const conversation = conversationWithSendSessionOf(unused)
      ctx.provide('conversation', conversation)
      const originalSend = conversation.sendSession
      wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
      expect(registered).toEqual(['quote'])
      // 方法 wrap 落实：sendSession 已被替换为归一化包装（AGENTS 方法 wrap 合法缝）
      expect(conversation.sendSession).not.toBe(originalSend)
      wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
      expect(registered).toEqual(['quote'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('可降级服务俱缺 = 有界重试降级（30 次上界后定时器自清，不炸不挂死）', () => {
    vi.useFakeTimers()
    try {
      const ctx = new Context()
      ctx.provide('sessions', emptySessions())
      wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
      for (let i = 0; i < 40; i += 1) vi.advanceTimersByTime(2_000)
      expect(ctx.get('conversation', false)).toBeUndefined()
      expect(ctx.get('inputTriggers', false)).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('conversation 迟到 provide：下一轮重试即完成 sendSession wrap（服务晚序装配径）', () => {
    vi.useFakeTimers()
    try {
      const ctx = new Context()
      ctx.provide('sessions', emptySessions())
      const conversation = conversationWithSendSessionOf(unused)
      wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
      const originalSend = conversation.sendSession
      vi.advanceTimersByTime(2_000)
      expect(conversation.sendSession).toBe(originalSend)
      ctx.provide('conversation', conversation)
      vi.advanceTimersByTime(2_000)
      expect(conversation.sendSession).not.toBe(originalSend)
    } finally {
      vi.useRealTimers()
    }
  })
})
