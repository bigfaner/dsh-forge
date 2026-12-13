// 告知事件交接写点 agents 直取（plugin-dependency-declaration-cleanup——调用期读取点
// 不加可选链、不包 try/catch）：替身 ctx 缺 agents 时，写点成员访问自然抛错，由告知
// 事件监听体的既有 catch 兜底、经诊断面留一条日志（不新增分支、不新增诊断）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_LOOP_STARTED,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import {
  registerForgeEventListeners,
  writeSpecHandoffEvent,
} from '../../host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import type { SpecHostContext } from '../../host/faces.js'
import type { SpecHostCtxStub } from '../support/index.js'

function mount(
  tempRoot: string,
  lines: string[],
): {
  services: SpecAssembly
  handlers: Array<Parameters<PluginEventOn>[1]>
} {
  const services = assembleSpecServices({
    home: join(tempRoot, 'home'),
    dbFile: join(tempRoot, 'spec.db'),
    resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
  })
  if (services === undefined) throw new Error('expected spec services assembly')
  const handlers: Array<Parameters<PluginEventOn>[1]> = []
  // 替身 ctx：on/emit 在场、agents 缺席（必要依赖卸载竞态窗口替身形态）
  const ctx: SpecHostCtxStub = {
    emit: () => {},
    on: (event: string, handler: Parameters<PluginEventOn>[1]) => {
      if (event === FORGE_LOOP_STARTED) handlers.push(handler)
      return () => {}
    },
  }
  // agents 缺席替身按卸载竞态窗口形态直投消费面（本测面锚即「缺 agents 自然抛错」）
  const dispose = registerForgeEventListeners(
    ctx as SpecHostContext,
    services,
    (line: string) => lines.push(line),
  )
  dispose?.()
  return { services, handlers }
}

function seedApproved(services: SpecAssembly, tempRoot: string): string {
  const cwd = join(tempRoot, 'ws')
  const spec = services.specs.createSpec({
    cwd,
    slug: 'handoff-absent',
    title: '交接写点缺席',
    goals: [{ title: 'G', acs: ['AC-1'] }],
    docRelPath: '.forge/specs/handoff-absent/spec.md',
  })
  services.specs.transitionSpec({
    cwd,
    slug: 'handoff-absent',
    to: 'awaiting_approval',
    actor: 'plugin-tool',
  })
  services.specs.transitionSpec({
    cwd,
    slug: 'handoff-absent',
    to: 'approved',
    actor: 'plugin-tool',
  })
  return spec.projectKey
}

describe('告知事件交接写点 agents 直取（缺 agents 即抛 + 监听体 catch 留痕）', () => {
  it('替身 ctx 缺 agents：写点成员访问抛错', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-handoff-absent-'))
    const services = assembleSpecServices({
      home: join(tempRoot, 'home'),
      dbFile: ':memory:',
      resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
    })
    if (services === undefined)
      throw new Error('expected spec services assembly')
    try {
      const ctx: SpecHostCtxStub = { emit: () => {} } // 无 agents
      expect(() =>
        writeSpecHandoffEvent(
          ctx as SpecHostContext,
          's-1',
          'handoff-absent',
          () => {},
        ),
      ).toThrow()
    } finally {
      services.dispose()
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('告知事件监听体：写点抛错由既有 catch 兜底——诊断面收到一条日志', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-handoff-absent-'))
    try {
      const lines: string[] = []
      const { services, handlers } = mount(tempRoot, lines)
      try {
        const projectKey = seedApproved(services, tempRoot)
        for (const handler of handlers) {
          await handler({
            projectKey,
            containerSlug: 'handoff-absent',
            sessionId: 's-1',
          })
        }
        // 读取点抛错 → 监听体 catch 留痕（开工已发生，异常只可能来自交接写点）
        const diags = lines.filter((l) => l.includes('监听体异常'))
        expect(diags).toHaveLength(1)
      } finally {
        services.dispose()
      }
    } finally {
      rmSync(tempRoot, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    }
  })
})
