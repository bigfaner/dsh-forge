// solo 装载贯通（plugin-interaction-contract-m2 AC 2.3 spec 侧——test-strategy §1 2.3）：
// 真实 cordis Context 只装 spec 本插件，不提供任何 project 五缝键、不装 project——
// await 装载不抛错、插件激活成功（工具注册 + 常驻 provide 在场）。
// M1 夹具差异（test-strategy §2.1）：forge.projects / experts 假体行不再 provide。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import specPlugin from '../../host/index.js'

const tempRoots: string[] = []
afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // tmp 目录清理 best-effort（Windows 句柄延迟释放 EPERM 不炸测试）
    }
  }
})

type ToolDef = { readonly name: string }

describe('solo 装载：没装 project 时 spec 能加载（AC 2.3）', () => {
  it('真实 cordis ctx 只装 spec（零五缝键、零 project）→ await 装载不抛错、激活成功', async () => {
    const home = mkdtempSync(join(tmpdir(), 'spec-solo-home-'))
    tempRoots.push(home)
    const specConfig = {
      home: join(home, 'home'),
      dbFile: ':memory:',
    }
    const cordisUrl = pathToFileURL(
      resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
    )
    const { Context } = (await import(cordisUrl)) as {
      Context: new () => Record<string, any>
    }
    const rootCtx = new Context()
    const registered: ToolDef[] = []
    // 宿主注入缝假体只注官方服务（test-strategy §0 清单）——跨插件键一律不提供
    rootCtx.reflect.provide('tools', {
      register: (definition: ToolDef) => {
        registered.push(definition)
        return () => {
          const at = registered.indexOf(definition)
          if (at >= 0) registered.splice(at, 1)
        }
      },
    })
    rootCtx.reflect.provide('systemPrompt', { section: () => [] })
    rootCtx.reflect.provide('workspaceRegistry', {})
    rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
    rootCtx.reflect.provide('agents', {})
    rootCtx.reflect.provide('webServer', {})
    // 激活（await fiber——装载抛错即本用例红；五缝/专家键缺席 = 降级不阻载）
    await rootCtx.plugin(specPlugin as never, specConfig)
    await new Promise((r) => setTimeout(r, 0))
    // 激活成功判据：工具族注册在场（单装工具族注册正门 tools.register 被调用）
    expect(registered.length).toBeGreaterThan(0)
    await rootCtx.dispose?.()
  })
})
