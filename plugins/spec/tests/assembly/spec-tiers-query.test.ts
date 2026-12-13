// 贯通测试（delivery-tiers-unification 3.2 AC-2）：spec 插件 + task-loop 插件装在同一真实
// cordis Context 上（公共装配配方 = plugins/task-loop/tests/assembly/spec-start-wiring.test.ts
// + 探针 .forge/probes/cordis-sibling-plugin-event-reach/probe.mjs world()），由 task-loop 的
// add_tasks 真实发射 forge/spec-tiers-query（发射点 = host/tools/add-tasks.ts 子集门），spec
// 插件监听应答换算后的 tiers——档位在 spec tiers 内建卡成功、越界档位 ERR_TIERS_OUTSIDE_SPEC
// 拒写即证明 tiers 经事件真实取到。拆掉接线（spec 监听 or task-loop emit 缝任一）该用例即红。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import specPlugin from '../../host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import taskLoopPlugin from '../../../task-loop/host/index.js'
import {
  TempDirs,
  execOf,
  initGitRoot,
  loadCordisContext,
} from '../support/index.js'

const tempDirs = new TempDirs()
afterEach(() => {
  tempDirs.disposeAll()
})

function initTempGitRoot(): string {
  return initGitRoot(tempDirs, 'spec-tiers-e2e-')
}

/** 真实 cordis Context 组合装配（探针 world() 配方）：两真实插件装同一 root，
 *  跨插件流转全部经 cordis 官方面——reflect.provide 服务、on/emit/serial 事件。 */
async function mountBoth(): Promise<{
  root: string
  specs: SpecAssembly['specs']
  byName: Map<string, ToolDefinition>
  dispose: () => Promise<void>
}> {
  const root = initTempGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'spec-tiers-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'spec-tiers-loop-home-'))
  tempDirs.add(specHome)
  tempDirs.add(loopHome)
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  }
  const specServices = assembleSpecServices(specConfig)
  if (specServices === undefined)
    throw new Error('expected spec services assembly')
  const rootCtx = await loadCordisContext()
  const registered: ToolDefinition[] = []
  // 宿主注入缝假体（两插件 inject 名单覆盖；事件面/反射面 = cordis 本体真实现）
  rootCtx.reflect.provide('tools', {
    register: (definition: ToolDefinition) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})
  // M2 五缝/专家键退役：forge.projects 与 experts 假体行删除（残余 provide 会掩盖
  // 「缺席可加载」回归——test-strategy §0）；两键消费均已改查询事件 / reflect 防御读取。
  rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
  rootCtx.reflect.provide('agents', {})
  const fiberSpec = rootCtx.plugin(
    specPlugin as (
      ctx: Context,
      config: Parameters<typeof specPlugin>[1],
    ) => () => void,
    specConfig,
  )
  const fiberLoop = rootCtx.plugin(taskLoopPlugin, {
    home: loopHome,
    dbFile: ':memory:',
  })
  await Promise.all([fiberSpec, fiberLoop])
  await new Promise((r) => setTimeout(r, 0))
  return {
    root,
    specs: specServices.specs,
    byName: new Map(registered.map((t) => [t.name, t])),
    dispose: async () => {
      await fiberSpec.dispose()
      await fiberLoop.dispose()
    },
  }
}

/** 建 approved spec（draft → awaiting_approval → approved 全合法边），tiers 种存量旧值 */
function seedApprovedSpec(
  specs: SpecAssembly['specs'],
  cwd: string,
  slug: string,
): void {
  specs.createSpec({
    cwd,
    slug,
    title: '贯通 pin',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: `.forge/specs/${slug}/spec.md`,
    tiers: ['pure-logic'], // 存量旧值——应答面换算后为 ["function"]
  })
  specs.transitionSpec({
    cwd,
    slug,
    to: 'awaiting_approval',
    actor: 'plugin-tool',
  })
  specs.transitionSpec({ cwd, slug, to: 'approved', actor: 'plugin-tool' })
}

describe('forge/spec-tiers-query 贯通（真实 cordis Context——两真实插件 + add_tasks 真实发射）', () => {
  it('档位在 spec tiers 内建卡成功，越界档位 ERR_TIERS_OUTSIDE_SPEC 拒写（tiers 经事件真实取到）', async () => {
    const { root, specs, byName, dispose } = await mountBoth()
    try {
      const addTasks = byName.get('add_tasks')
      if (addTasks === undefined)
        throw new Error('expected add_tasks tool registered')
      seedApprovedSpec(specs, root, 'tiers-e2e')
      // 档位在 spec tiers（function）内 → 子集门放行，建卡成功
      const inSpec = (await addTasks.execute(
        {
          slug: 'tiers-e2e',
          tasks: [
            {
              local_id: '1',
              title: 't1',
              expert: 'feature-builder',
              tiers: ['function'],
              acceptance_criteria: ['判据'],
            },
          ],
        },
        execOf(root),
      )) as { ok: boolean }
      expect(inSpec.ok).toBe(true)
      // 档位越出 spec tiers（ui 不在 function 内）→ ERR_TIERS_OUTSIDE_SPEC 拒写（批内零落库）
      const outside = (await addTasks.execute(
        {
          slug: 'tiers-e2e',
          tasks: [
            {
              local_id: '2',
              title: 't2',
              expert: 'feature-builder',
              tiers: ['ui'],
              acceptance_criteria: ['判据'],
            },
          ],
        },
        execOf(root),
      )) as { ok: boolean; errors: Array<{ code: string }> }
      expect(outside.ok).toBe(false)
      expect(
        outside.errors.some((e) => e.code === 'ERR_TIERS_OUTSIDE_SPEC'),
      ).toBe(true)
    } finally {
      await dispose()
    }
  })
})
