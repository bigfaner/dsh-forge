// 诊断落盘器装配锚（bug 2ba0579c——真实 cordis Context，硬要求）：forge host apply
// 装配后，diag/log 事件域必须有订阅者且落盘到 <home>/logs——自建宿主层退役后无任何宿主
// 消费该事件域，forge 全部诊断曾是死信（判例：Desktop 宿主下循环挂起通知丢失且零告警）。
// 临时拆掉 apply 内的 attachForgeDiagAppender 调用本锚即红（文件零落盘）。
// 假 ctx 会把订阅语义遮住（bug ef93a72c 判例），故走真实 Context。
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DIAG_EVENT } from '@dsh-forge/lib-diag'
import { apply, attachForgeDiagAppender } from '../host/index.js'

const tick = () => new Promise((r) => setTimeout(r, 5))

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

function tmpHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-diag-appender-'))
  dirs.push(dir)
  return dir
}

/** 真实 cordis Context：mini-plugin 捕获 forge apply 的作用域 ctx */
async function capturePluginCtx(home: string | undefined): Promise<{
  root: Context
  pluginCtx: Context | undefined
}> {
  const root = new Context()
  let pluginCtx: Context | undefined
  await root.plugin({
    name: 'forge-diag-capture',
    async apply(ctx: Context) {
      pluginCtx = ctx
    },
  })
  await tick()
  apply(pluginCtx as Parameters<typeof apply>[0], { home })
  return { root, pluginCtx }
}

/** 轮询等待日志目录出现含指定文本的行（磁盘写是 fire-and-forget 异步面） */
async function waitForLine(dir: string, text: string): Promise<string> {
  for (let i = 0; i < 40; i += 1) {
    if (existsSync(dir)) {
      const body = readdirSync(dir)
        .map((name) => readFileSync(join(dir, name), 'utf8'))
        .join('')
      if (body.includes(text)) return body
    }
    await tick()
  }
  throw new Error(`日志未落盘：等待 "${text}" 超时（目录 ${dir}）`)
}

describe('forge host 诊断落盘器装配（真实 Context 装配锚）', () => {
  it('apply 后 diag/log 有订阅者：warn 诊断落到 <home>/logs，info 不落盘，挂接自证行在场', async () => {
    const home = tmpHome()
    const { root } = await capturePluginCtx(home)
    root.emit(DIAG_EVENT, {
      level: 'warn',
      process: 'child',
      event: 'forge-progress',
      message: 'skipped (agents-absent)',
      sessionId: 's-1',
    })
    root.emit(DIAG_EVENT, {
      level: 'info',
      process: 'main',
      event: 'forge-bundle-apply',
      message: 'milestone-not-persisted',
    })
    const body = await waitForLine(
      join(home, 'logs'),
      'skipped (agents-absent)',
    )
    expect(body).toContain('"event":"forge-progress"')
    expect(body).toContain('"sessionId":"s-1"')
    expect(body).toContain('"event":"diag-appender"')
    expect(body).not.toContain('milestone-not-persisted')
    const names = readdirSync(join(home, 'logs'))
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(name).toMatch(/^diag-\d{8}\.jsonl$/)
    for (const line of body.trim().split('\n'))
      expect(JSON.parse(line), '每行是带时间戳的 JSON').toHaveProperty(
        'timestamp',
      )
  })

  it('forge home 未配置：不挂接并经 console 兜底留痕（诊断不静默）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await capturePluginCtx(undefined)
      expect(
        warn.mock.calls.some((c) => String(c[0]).includes('forge home 未配置')),
      ).toBe(true)
    } finally {
      warn.mockRestore()
    }
  })

  it('attachForgeDiagAppender 直接调用：dispose 后停止落盘且注销订阅', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const home = tmpHome()
      const { root, pluginCtx } = await capturePluginCtx(undefined)
      const attached = attachForgeDiagAppender(
        pluginCtx as Parameters<typeof attachForgeDiagAppender>[0],
        home,
      )
      expect(attached).not.toBeUndefined()
      await attached?.appender.idle()
      root.emit(DIAG_EVENT, {
        level: 'warn',
        process: 'child',
        event: 'before-dispose',
        message: 'kept',
      })
      await attached?.appender.idle()
      attached?.dispose()
      root.emit(DIAG_EVENT, {
        level: 'warn',
        process: 'child',
        event: 'after-dispose',
        message: 'dropped',
      })
      await tick()
      await tick()
      const body = await waitForLine(join(home, 'logs'), 'kept')
      expect(body).not.toContain('dropped')
    } finally {
      warn.mockRestore()
    }
  })
})
