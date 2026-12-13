// 单装装配 + cordis 注册三态可观测单测（plugin-spec 1.4）——
// default plugin：forgeSpecs provide + 六动词 ctx.tools.register + 诊断留痕
//（完成/注销两径）+ unmount 全撤回；tools/systemPrompt/sessionProjections 为必要依赖
//直取（缺席 = 装配期抛错，无降级分支）。
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import specPlugin, {
  registerForgeEventListeners,
  registerSpecToolFamily,
} from '../../host/index.js'
import {
  assembleSpecServices,
  createSpecDocWriter,
} from '../../host/assembly/default-assembly.js'
import { FORGE_SPEC_TOOL_NAMES } from '../../host/tools/index.js'
import { projectKeyOf as deriveProjectKey } from '@dsh-forge/lib-path'
import {
  FORGE_SPEC_TRANSITIONED,
  SPEC_TIERS_QUERY_EVENT,
  type PluginEventEmit,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { createSpecHostCtxStub } from '../support/index.js'

function config(tempRoot: string) {
  return {
    home: join(tempRoot, 'home'),
    dbFile: ':memory:',
    resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
    diag: () => {},
  }
}

describe('default plugin（cordis 装配入口——三态可观测）', () => {
  it('注册态：六动词注册（unmount 全撤回）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-asm-'))
    try {
      const t = createSpecHostCtxStub()
      const c = config(tempRoot)
      const dispose = specPlugin(t.ctx, c)
      // 目录键声明改广播制（M2 任务 13——emit declared + request 补发监听）：
      // 域服务 forgeSpecs provide 已退役（M2 任务 8），零 provide
      expect(t.provided).toEqual([])
      // 协作状态两工具常驻注册（spec-review-and-design 6.2——不按协作状态动态放行）
      expect(t.registered).toEqual([
        ...FORGE_SPEC_TOOL_NAMES,
        'enter_spec',
        'exit_spec',
      ])
      dispose()
      expect(t.registered).toEqual([])
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('inject 名单显式含 tools + systemPrompt + workspaceRegistry（cordis inject 门判据——bug fefd5149 缝①；workspaceRegistry = identity 回落源）；不含跨插件服务键 forge.projects（M2——inject 名单只含官方服务）', () => {
    const inject = specPlugin.inject
    expect(inject).toContain('tools')
    expect(inject).toContain('systemPrompt')
    expect(inject).toContain('workspaceRegistry')
    expect(inject).not.toContain('forge.projects')
  })
})

describe('forge/spec-tiers-query 监听（delivery-tiers-unification——add_tasks 子集门应答面）', () => {
  /** 挂插件 + 种一个存量旧值 spec（读侧换算断言经同一次发射覆盖）。
   *  seed 径 = 同 config 文件库直连域装配（forgeSpecs 服务面收窄后 provide 只剩在场标记——
   *  plugin-interaction-contract M1；文件形才能与被装插件同库）。 */
  function mountWithSpec(tempRoot: string, lines: string[]) {
    const t = createSpecHostCtxStub()
    const seedConfig = {
      home: join(tempRoot, 'home'),
      dbFile: join(tempRoot, 'spec.db'),
      resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
    }
    const specServices = assembleSpecServices(seedConfig)
    if (specServices === undefined)
      throw new Error('expected spec services assembly')
    const dispose = specPlugin(t.ctx, {
      ...seedConfig,
      diag: (l: string, level?: string) =>
        lines.push(`${level ?? 'info'} ${l}`),
    })
    const cwd = join(tempRoot, 'ws')
    const spec = specServices.specs.createSpec({
      cwd,
      slug: 'tiered',
      title: '档位',
      goals: [{ title: 'G1', acs: ['AC-1'] }],
      docRelPath: '.forge/specs/tiered/spec.md',
      tiers: ['pure-logic', 'docs'], // 存量旧值——应答面按读侧同口径换算
    })
    return {
      t,
      dispose: () => {
        dispose()
        specServices.dispose()
      },
      spec,
    }
  }

  it('spec slug 返回换算后 tiers；非 spec slug 返回空（读侧换算同口径）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-tiersq-'))
    try {
      const lines: string[] = []
      const { t, dispose, spec } = mountWithSpec(tempRoot, lines)
      const payload = { projectKey: spec.projectKey, slug: 'tiered' }
      expect(t.emitSerial(SPEC_TIERS_QUERY_EVENT, payload)).toEqual({
        tiers: ['function', 'docs'],
      })
      // 非 spec slug（容器 slug 不是 spec）→ 空 tiers，调用方判空不拦
      expect(
        t.emitSerial(SPEC_TIERS_QUERY_EVENT, {
          projectKey: spec.projectKey,
          slug: 'not-a-spec',
        }),
      ).toEqual({ tiers: [] })
      // 挂接留痕
      expect(
        lines.some((l) => l.includes('forge/spec-tiers-query 监听挂接完成')),
      ).toBe(true)
      dispose()
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('ctx.on 缺席而 ctx.emit 在场：spec 流转仍发出 forge/spec-transitioned（发射装饰无条件安装——拆掉装饰本锚即红）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-trans-deco-'))
    try {
      const lines: string[] = []
      const emitted: Array<{
        event: string
        payload: Parameters<PluginEventEmit>[1]
      }> = []
      const t = createSpecHostCtxStub({
        on: false,
        emit: (event, payload) => {
          emitted.push({ event, payload })
        },
      })
      const seedConfig = {
        home: join(tempRoot, 'home'),
        dbFile: join(tempRoot, 'spec.db'),
        resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
      }
      const specServices = assembleSpecServices(seedConfig)
      if (specServices === undefined)
        throw new Error('expected spec services assembly')
      // 直挂监听挂接缝（被装插件同函数——M1 复核：装饰先于 on 缺席分支无条件安装）
      const dispose = registerForgeEventListeners(
        t.ctx,
        specServices,
        (l: string) => lines.push(l),
      )
      const cwd = join(tempRoot, 'ws')
      const spec = specServices.specs.createSpec({
        cwd,
        slug: 'deco',
        title: '装饰',
        goals: [{ title: 'G1', acs: ['AC-1'] }],
        docRelPath: '.forge/specs/deco/spec.md',
      })
      // on 缺席：warn 留痕 + 零退订器
      expect(lines.some((l) => l.includes('ctx.on 缺席'))).toBe(true)
      expect(dispose).toBeUndefined()
      // 流转发射装饰仍安装：状态流转发出类型化事件（载荷 slug/from/to 就地）
      specServices.specs.transitionSpec({
        cwd,
        slug: 'deco',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      const hit = emitted.find((e) => e.event === FORGE_SPEC_TRANSITIONED)
      if (hit === undefined)
        throw new Error('expected FORGE_SPEC_TRANSITIONED emit')
      expect(hit.payload).toEqual({
        projectKey: spec.projectKey,
        specSlug: 'deco',
        from: 'draft',
        to: 'awaiting_approval',
      } satisfies SpecTransitionedPayload)
      specServices.dispose()
    } finally {
      try {
        rmSync(tempRoot, {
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

  it('unmount 后监听摘除：dispose 再发射 = 无人应答（undefined）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-tiersq-'))
    try {
      const lines: string[] = []
      const { t, dispose, spec } = mountWithSpec(tempRoot, lines)
      dispose()
      expect(
        t.emitSerial(SPEC_TIERS_QUERY_EVENT, {
          projectKey: spec.projectKey,
          slug: 'tiered',
        }),
      ).toBeUndefined()
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('ctx.on 缝缺席：warn 留痕不挂接（零监听方，装配不失败）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-tiersq-'))
    try {
      const lines: string[] = []
      const t = createSpecHostCtxStub({ on: false })
      const dispose = specPlugin(t.ctx, {
        ...config(tempRoot),
        diag: (l: string) => lines.push(l),
      })
      expect(
        lines.some(
          (l) =>
            l.includes('ctx.on 缺席') && l.includes('forge/spec-tiers-query'),
        ),
      ).toBe(true)
      dispose()
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })
})

describe('装配件（default-assembly / tool-family）', () => {
  it('createSpecDocWriter：真写 tmp+rename 落 resolveWsPath 检出根', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-writer-'))
    try {
      const write = createSpecDocWriter((projectKey) =>
        join(tempRoot, projectKey),
      )
      write('.forge/specs/demo/spec.md', '# 演示\n', 'demo')
      const file = join(tempRoot, 'demo', '.forge', 'specs', 'demo', 'spec.md')
      expect(existsSync(file)).toBe(true)
      expect(readFileSync(file, 'utf8')).toBe('# 演示\n')
      expect(existsSync(`${file}.tmp`)).toBe(false)
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('写缝缺席检出根解析 = 拒绝落盘（fail-loud）', async () => {
    const { createSpecDocWriter } = await import(
      '../../host/assembly/default-assembly.js'
    )
    const write = createSpecDocWriter(undefined)
    expect(() => write('.forge/specs/x/spec.md', 'c', 'proj')).toThrow(
      /resolveWsPath/,
    )
  })

  it('assembleSpecServices：config.resolveWsPath 缺席 = 缺省缝按调用 cwd 直写（bug fefd5149 缝②——同键守卫）', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-wsfallback-'))
    const prevHome = process.env.DSH_HOME
    process.env.DSH_HOME = join(tempRoot, 'home')
    try {
      const services = assembleSpecServices({ dbFile: ':memory:' })
      if (services === undefined)
        throw new Error('expected spec services assembly')
      try {
        // 命中：cwd 即检出根（deriveProjectKey(cwd) === projectKey）
        const ws = join(tempRoot, 'ws-demo')
        const row = services.specs.createSpec({
          cwd: ws,
          slug: 'demo',
          title: '演示',
          goals: [{ title: 'G1', acs: ['AC-1'] }],
          docRelPath: '.forge/specs/demo/spec.md',
        })
        expect(row.projectKey).toBe(deriveProjectKey(ws))
        const file = join(ws, '.forge', 'specs', 'demo', 'spec.md')
        expect(existsSync(file)).toBe(true)
        // 键恒同源（projectKey 即由调用 cwd 派生）——缺省缝直写语义：文档恒落会话检出根；
        // 显式 config.resolveWsPath 注入时仍优先走 config 缝（上方 createSpecDocWriter 用例已锁）。
      } finally {
        services.dispose()
      }
    } finally {
      if (prevHome !== undefined) process.env.DSH_HOME = prevHome
      else delete process.env.DSH_HOME
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('assembleSpecServices：home 双缺 = undefined 降级（零 provide 前提）', () => {
    const prevHome = process.env.DSH_HOME
    delete process.env.DSH_HOME
    try {
      expect(assembleSpecServices({})).toBeUndefined()
    } finally {
      if (prevHome !== undefined) process.env.DSH_HOME = prevHome
    }
  })

  it('registerSpecToolFamily：六动词逐枚注册 + dispose 全撤回', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-family-'))
    try {
      const services = assembleSpecServices(config(tempRoot))
      if (services === undefined)
        throw new Error('expected spec services assembly')
      try {
        const t = createSpecHostCtxStub()
        const family = registerSpecToolFamily(t.ctx, services, () => {})
        expect(t.registered).toEqual([...FORGE_SPEC_TOOL_NAMES])
        family.dispose()
        expect(t.registered).toEqual([])
      } finally {
        services.dispose()
      }
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })
})
