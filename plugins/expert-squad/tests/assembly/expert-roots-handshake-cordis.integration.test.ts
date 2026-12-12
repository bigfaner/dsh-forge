// expert-roots 双向握手真 cordis 贯通（plugin-interaction-contract-m2 任务 14——
// test-strategy §2 事件 2/3 补齐）：既有 expert-roots-handshake.integration.test.ts
// 走 fake 事件总线；本套件在同一真实 cordis Context 上贯通——expert-squad 真插件
// 经 rootCtx.plugin 装载，forge 声明方走真实 apply 路径同款入口 declareBuiltinExpertsRoot
// （forge/host/index.ts 装配期同款调用），emit/on 全部经官方 Context 事件分发。
//   ① 事件 forge/expert-root-declared：expert-squad 先装（顺序 B）→ 声明直中监听；
//   ② 事件 forge/expert-roots-request：声明方先装（顺序 A）→ 声明发射无接收方丢失 →
//      expert-squad 启动广播 request → 声明方补发监听真实应答（请求→补发链路唯一路径）；
//   ③ 断言 registry 含 (插件名, 目录) 条目：instanceId = `@dsh-forge/forge#键`
//      （插件名登记证据）+ sourcePath 落 forge 随包 experts/ 目录（目录登记证据）；
//      重复声明幂等（同对 (名,目录) 仍恰一份）。
// forge 真插件整装不进本 ctx：expert-squad 的 INV-3 安装互斥守卫与 forge 互斥
// （mutex-presence.integration.test.ts 顺序矩阵同因）——声明方以装配期同款入口入座。
// storage/tools 缺席 = 既定降级路径（内存态）；DSH_HOME 钉空 tmp（user 层专家目录隔离）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import expertSquadPlugin from '../../host/index.js'
import { EXPERTS_SERVICE_KEY } from '@dsh-forge/lib-api/expert-squad'
import type { ExpertsService } from '../../host/registry.js'
import { declareBuiltinExpertsRoot } from '../../../forge/host/index.js'
import type {
  PluginEventEmit,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { Context } from '@deepseek-ai/cordis'

const FORGE_PACKAGE = '@dsh-forge/forge'
/** forge 随包名册代表键（roster 6 键之一——键集基数由 forge 包装配序集成测试钉）。 */
const PROBE_KEY = 'code-master'

const tempRoots: string[] = []
let savedDshHome: string | undefined

afterEach(async () => {
  if (savedDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedDshHome
  savedDshHome = undefined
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

function tmpRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `expert-roots-cordis-${label}-`))
  tempRoots.push(dir)
  return dir
}

async function pollUntil(
  probe: () => boolean,
  what: string,
  dump?: () => string,
): Promise<void> {
  const deadline = Date.now() + 8000
  for (;;) {
    if (probe()) return
    if (Date.now() > deadline)
      throw new Error(
        `等待超时：${what}（registry 换代链未收敛）${dump ? `——${dump()}` : ''}`,
      )
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

/** 组合根 Context 生命周期窄面（dispose 由 cordis 实现承载——类型上经声明合并缝补位）。 */
type RootCtxRuntime = Context & { dispose?: () => Promise<void> }

/** 真实 cordis Context + 官方注入缝假体（expert-squad inject 名单：connection/subagents/
 *  skills/agentPresets/systemPrompt——只注官方服务；跨插件键一律不提供）。
 *  reflect.provide 包裹捕获 experts 服务（测试侧探针面——registry 真值断言口）。 */
async function makeRootCtx(): Promise<{
  ctx: Context
  experts: () => ExpertsService
  dispose: () => Promise<void>
}> {
  const cordisUrl = pathToFileURL(
    resolve(
      './plugins/expert-squad/node_modules/@deepseek-ai/cordis/lib/index.js',
    ),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => Context
  }
  const rootCtx = new Context()
  rootCtx.reflect.provide('connection', { fetch: { register: () => {} } })
  rootCtx.reflect.provide('subagents', {})
  rootCtx.reflect.provide('skills', {})
  rootCtx.reflect.provide('agentPresets', {})
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  let experts: ExpertsService | undefined
  const originalProvide = rootCtx.reflect.provide.bind(rootCtx.reflect)
  rootCtx.reflect.provide = (name, value) => {
    if (name === EXPERTS_SERVICE_KEY) experts = value as ExpertsService
    return originalProvide(name, value)
  }
  return {
    ctx: rootCtx,
    experts: () => {
      if (experts === undefined) throw new Error('experts 服务未 provide')
      return experts
    },
    dispose: async () => {
      await (rootCtx as RootCtxRuntime).dispose?.()
    },
  }
}

describe.each([
  ['顺序 A——声明方先装（expert-roots-request 补发收敛）', 'declarer-first'],
  ['顺序 B——expert-squad 先装载（声明直中监听）', 'squad-first'],
])('expert-roots 真 cordis 握手贯通——%s', (_label, mode) => {
  it('registry 含 (插件名, 目录) 条目（六键整目录登记）；重复声明幂等；请求→补发链路收敛（声明先装序唯一路径）', async () => {
    const dshHome = tmpRoot('dsh-home')
    savedDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = dshHome
    const m = await makeRootCtx()
    try {
      // 真 cordis ctx.on 是 K extends keyof Events 泛型方法，窄面 PluginEventOn 接受
      // 全 string 事件名——泛型约束不匹配，经 never 转接桥接（bug ddc4c3de：不再对
      // 监听函数做 as unknown as 双重强转，强转收敛到事件名/监听器两个实参位）。
      const on: PluginEventOn = (event, listener) =>
        m.ctx.on(event as never, listener as never)
      const emit: PluginEventEmit = (event, payload) =>
        m.ctx.emit(event as never, payload as never)
      const forgeHits = (): number =>
        m
          .experts()
          .list({ includeDisabled: true })
          .filter((entry) => entry.instanceId.startsWith(`${FORGE_PACKAGE}#`))
          .length
      const probePresent = (): boolean =>
        m
          .experts()
          .list({ includeDisabled: true })
          .some(
            (entry) =>
              entry.instanceId === `${FORGE_PACKAGE}#${PROBE_KEY}` &&
              entry.sourcePath
                .replace(/\\/g, '/')
                .includes('/plugins/forge/experts/'),
          )

      if (mode === 'declarer-first') {
        // 顺序 A：声明先发（expert-squad 未装即无人接收——官方 emit 分发语义），随后
        // expert-squad 装载启动广播 expert-roots-request → 声明方补发监听应答收敛
        declareBuiltinExpertsRoot({ emit, on })
      }
      const fiber = m.ctx.plugin(
        expertSquadPlugin as never,
        {
          name: 'expert-squad',
        } as never,
      )
      await fiber
      await new Promise((r) => setTimeout(r, 0))
      if (mode === 'squad-first') {
        // 顺序 B：登记监听已挂，声明发射直中监听
        declareBuiltinExpertsRoot({ emit, on })
      }

      await pollUntil(probePresent, '声明收敛（registry 换代可见）', () =>
        JSON.stringify(
          m
            .experts()
            .list({ includeDisabled: true })
            .map((e) => [e.instanceId, e.sourcePath]),
        ),
      )
      expect(probePresent(), 'registry 含 (插件名, 目录) 条目').toBe(true)
      expect(forgeHits()).toBe(6) // forge 随包名册整目录登记（键集基数归 forge 包测试钉）

      // 重复声明幂等：同 (插件名, 目录) 再声明仍恰一份登记（换代后无翻倍）
      declareBuiltinExpertsRoot({ emit, on })
      await pollUntil(() => forgeHits() === 6, '重复声明幂等收敛')
      expect(forgeHits()).toBe(6)
    } finally {
      await m.dispose()
    }
  })
})
