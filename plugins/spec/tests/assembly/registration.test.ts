// 单装装配 + cordis 注册三态可观测单测（plugin-spec 1.4）——
// default plugin：forgeSpecs provide + 六动词 ctx.tools.register + 诊断留痕
//（完成/缺席降级/注销三径）+ unmount 全撤回 + tools 缝缺席零注册降级。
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
import { FORGE_SPECS_SERVICE_KEY } from '../../shared/contract-constants.js'
import {
  FORGE_SPEC_TRANSITIONED,
  FORGE_TASK_SETTLEMENTS_QUERY,
  SPEC_TIERS_QUERY_EVENT,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { SPEC_DIR_KEYS_SERVICE_NAME } from '../../host/forge-dir-entries.js'

/** cordis ctx 桩（provide/register 记录面 + reflect.get 防御读取面 + on/emit/serial 事件面——
 *  serial 语义：逐监听方取首个非 undefined 应答；M1 事件化后 AC 投影替身 = 事件监听替身，
 *  opts.settlements 控制是否模拟 task-loop 在场应答 forge/task-settlements-query） */
function ctxStub(
  opts: {
    tools?: boolean
    settlements?: boolean
    on?: boolean
  } = {},
) {
  const provided: Array<{ name: string; value: unknown }> = []
  const registered: string[] = []
  const disposeFns: Array<() => void> = []
  const listeners = new Map<string, Array<(payload: unknown) => unknown>>()
  const ctx: Record<string, unknown> = {
    reflect: {
      provide: (name: string, value: unknown) => provided.push({ name, value }),
      get: (_name: string) => undefined,
    },
    emit: (event: string, payload: Record<string, unknown>) => {
      void event
      void payload
    },
  }
  if (opts.settlements !== false) {
    // 事件监听替身：模拟 task-loop 侧 forge/task-settlements-query 提供方（空聚合应答）
    listeners.set(FORGE_TASK_SETTLEMENTS_QUERY, [
      () => Promise.resolve({ matches: [], unmatched: [] }),
    ])
  }
  if (opts.tools !== false) {
    ctx['tools'] = {
      register: (definition: { name: string }) => {
        registered.push(definition.name)
        const dispose = () => {
          const at = registered.indexOf(definition.name)
          if (at >= 0) registered.splice(at, 1)
        }
        disposeFns.push(dispose)
        return dispose
      },
    }
  }
  if (opts.on !== false) {
    ctx['on'] = (event: string, handler: (payload: unknown) => unknown) => {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => {
        const at = list.indexOf(handler)
        if (at >= 0) list.splice(at, 1)
      }
    }
  }
  /** serial 语义发射：逐个调用监听方，返回首个非 undefined 应答（无监听方 = undefined）；
   *  同时作为 ctx.serial（spec 生产缝经 ctx.serial 现发取数——同面同语义） */
  const emitSerial = (event: string, payload: unknown): unknown => {
    for (const handler of listeners.get(event) ?? []) {
      const response = handler(payload)
      if (response !== undefined) return response
    }
    return undefined
  }
  ctx['serial'] = emitSerial
  return { ctx, provided, registered, listeners, emitSerial }
}

function config(tempRoot: string) {
  return {
    home: join(tempRoot, 'home'),
    dbFile: ':memory:',
    resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
    diag: () => {},
  }
}

describe('default plugin（cordis 装配入口——三态可观测）', () => {
  it('注册态：forgeSpecs provide + 六动词注册（unmount 全撤回）+ 提示段零缝降级不阻载', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-asm-'))
    try {
      const t = ctxStub()
      const c = config(tempRoot)
      const dispose = specPlugin(t.ctx, c)
      // 目录键声明（dirKeys.spec）先于域服务 provide——纯声明不依赖 db
      expect(t.provided.map((p) => p.name)).toEqual([
        SPEC_DIR_KEYS_SERVICE_NAME,
        FORGE_SPECS_SERVICE_KEY,
      ])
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

  it('缺席降级态：tools 缝缺席 = 六动词零注册（诊断留痕不阻载）', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-asm-'))
    try {
      const t = ctxStub({ tools: false })
      const lines: string[] = []
      const dispose = specPlugin(t.ctx, {
        ...config(tempRoot),
        diag: (l: string) => lines.push(l),
      })
      expect(t.registered).toEqual([])
      expect(lines.some((l) => l.includes('ctx.tools.register 缺席'))).toBe(
        true,
      )
      dispose()
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('inject 名单显式含 tools + systemPrompt + workspaceRegistry + forge.projects（cordis inject 门判据——bug fefd5149 缝①；workspaceRegistry = identity 回落源；forge.projects 点分缝 = identity 正源，bug ac27ab1a / task-loop host/index.ts:309 先例同径）', () => {
    const inject = (specPlugin as unknown as { inject: readonly string[] })
      .inject
    expect(inject).toContain('tools')
    expect(inject).toContain('systemPrompt')
    expect(inject).toContain('workspaceRegistry')
    expect(inject).toContain('forge.projects')
  })
})

describe('forge/spec-tiers-query 监听（delivery-tiers-unification——add_tasks 子集门应答面）', () => {
  /** 挂插件 + 种一个存量旧值 spec（读侧换算断言经同一次发射覆盖）。
   *  seed 径 = 同 config 文件库直连域装配（forgeSpecs 服务面收窄后 provide 只剩在场标记——
   *  plugin-interaction-contract M1；文件形才能与被装插件同库）。 */
  function mountWithSpec(tempRoot: string, lines: string[]) {
    const t = ctxStub()
    const seedConfig = {
      home: join(tempRoot, 'home'),
      dbFile: join(tempRoot, 'spec.db'),
      resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
    }
    const specServices = assembleSpecServices(seedConfig)!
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
      const emitted: Array<{ event: string; payload: unknown }> = []
      const t = ctxStub({ on: false })
      t.ctx['emit'] = (event: string, payload: unknown) => {
        emitted.push({ event, payload })
      }
      const seedConfig = {
        home: join(tempRoot, 'home'),
        dbFile: join(tempRoot, 'spec.db'),
        resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
      }
      const specServices = assembleSpecServices(seedConfig)!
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
      expect(hit).toBeDefined()
      expect(hit!.payload).toEqual({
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
      const t = ctxStub({ on: false })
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
      const services = assembleSpecServices({ dbFile: ':memory:' })!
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
      const services = assembleSpecServices(config(tempRoot))!
      try {
        const t = ctxStub()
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
