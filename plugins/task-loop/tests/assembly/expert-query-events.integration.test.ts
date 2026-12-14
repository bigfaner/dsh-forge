// experts 查询事件贯通（plugin-interaction-contract-m2 任务 11——test-strategy §2 事件 4/5
// task-loop 发射半 + §1 AC 3.4 派发路由钉）：真实 cordis Context 上装 task-loop +
// expert-squad 两真实插件（配方 = dir-keys-handshake.integration.test.ts mount 同款），
// 发射方做真实动作、断言发射方取到的返回值：
//   ① forge/expert-profile-query：tmp 档案目录种真档案 + 声明广播 → task-loop 真实取用面
//      （createExpertProfileResolver——faces 装配同源）查询返回档案对象；
//   ② forge/expert-list-query：同一声明链 → 清单含种入档案；reviewExpertsPresent（tool-family
//      真实消费点）三评审键齐 → true；
//   ③ 空池（零声明、零档案）：清单恰为 []（空数组是合法应答——serial 终止条件），
//      reviewExpertsPresent → false；
//   ④ 通用 worker 兜底档钉（AC 3.4 单元半）：专家查询无应答（无监听 serial 真 undefined）
//      且任务未指定专家键 → resolveWorkerProfile 路由 = generic（agentOptions 父会话继承、
//      零档案人格段）；提示词形态 = 程序段缺省档（composePersona 不含档案人格「你是」头，
//      对照组 composePersonaWithProfile 含之——判别子可红）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PluginEventEmit } from '@dsh-forge/lib-api/plugin-events'
import {
  queryForgeExpertList,
  queryForgeExpertProfile,
} from '@dsh-forge/lib-api/plugin-events'
import { emitForgeExpertRootDeclared } from '@dsh-forge/lib-api/plugin-events'
import taskLoopPlugin from '../../host/index.js'
import expertSquadPlugin from '../../../expert-squad/host/index.js'
import {
  hostFaceOf,
  type AssemblyCommandsScope,
} from '../support/assembly-ctx.js'
import type { Context, Plugin } from '@deepseek-ai/cordis'
import type { HostCtxFace } from '../../host/faces.js'
import {
  createExpertProfileResolver,
  resolveWorkerProfile,
  type WorkerAgentOptions,
} from '../../host/faces.js'
import {
  composePersona,
  composePersonaWithProfile,
} from '../../host/domain/tasks/prompt/persona.js'
import {
  expertQueryEmitOf,
  reviewExpertsPresent,
} from '../../host/assembly/tool-family.js'

// worker spawn 替身（模块级 mock——进程外装配面；本文件无循环启动用例，防真 spawn）
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

const tempRoots: string[] = []
let savedDshHome: string | undefined

afterEach(() => {
  // DSH_HOME 还原（user 层专家目录隔离销毁——不污染真实 ~/.dsh/forge/experts）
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
  const dir = mkdtempSync(join(tmpdir(), `expert-query-${label}-`))
  tempRoots.push(dir)
  return dir
}

/** 种一份真实专家档案（frontmatter md——expert-squad scan 层同格式；禁裸 {{） */
function seedExpert(
  dir: string,
  key: string,
  title: string,
  personaMd: string,
): void {
  writeFileSync(
    join(dir, `${key}.md`),
    [
      '---',
      `name: ${key}`,
      `title: ${title}`,
      'description: 查询事件贯通种入档案',
      'tools:',
      '  - read',
      '---',
      personaMd,
      '',
    ].join('\n'),
    'utf8',
  )
}

/**
 * 真实 cordis Context 组合装配（dir-keys-handshake mount 配方）：task-loop 恒装；
 * squad=true 加装 expert-squad。DSH_HOME 钉到空 tmp（user 层专家目录隔离——
 * registry 空池判定不受真实宿主目录污染）。
 */
async function mount(opts: { squad: boolean }): Promise<{
  ctx: Context
  face: HostCtxFace
  emit: PluginEventEmit
}> {
  const home = tmpRoot(opts.squad ? 'seeded-home' : 'solo-home')
  const dshHome = tmpRoot('dsh-home') // 空 user 层（零档案）
  savedDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(
    cordisUrl.href
  )) as typeof import('@deepseek-ai/cordis')
  const rootCtx: Context = new Context()
  // 宿主注入缝假体（task-loop + expert-squad inject 名单并集——只注官方服务）
  rootCtx.reflect.provide('tools', { register: () => () => {} })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})
  rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
  rootCtx.reflect.provide('agents', {})
  rootCtx.reflect.provide('connection', { fetch: { register: () => {} } })
  rootCtx.reflect.provide('subagents', {})
  rootCtx.reflect.provide('skills', {})
  rootCtx.reflect.provide('agentPresets', {})
  rootCtx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: AssemblyCommandsScope['commands'] }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  const fibers: Array<ReturnType<Context['plugin']>> = [
    rootCtx.plugin(taskLoopPlugin as Plugin.Function, {
      home: join(home, 'home'),
      dbFile: ':memory:',
    }),
  ]
  if (opts.squad)
    fibers.push(
      rootCtx.plugin(expertSquadPlugin as Plugin.Function, {
        name: 'expert-squad',
      }),
    )
  await Promise.all(fibers)
  await new Promise((r) => setTimeout(r, 0))
  const face = hostFaceOf(rootCtx)
  const emit = expertQueryEmitOf(face)
  if (emit === undefined)
    throw new Error('expected expert query emit face assembled')
  return { ctx: rootCtx, face, emit }
}

/** 声明 tmp 档案目录（emit 真广播——expert-squad 登记并触发 registry 换代），轮询到清单可见 */
async function declareRoot(
  ctx: HostCtxFace,
  dir: string,
  probeKey: string,
): Promise<void> {
  const emit = expertQueryEmitOf(ctx)
  if (emit === undefined)
    throw new Error('expected expert query emit face assembled')
  const busEmit = ctx.emit
  if (busEmit === undefined) throw new Error('expected ctx.emit face')
  emitForgeExpertRootDeclared(busEmit, {
    pluginName: 'test-fixture',
    dir,
  })
  const deadline = Date.now() + 8000
  for (;;) {
    const rows = await queryForgeExpertList(emit)
    if (rows?.some((row) => row.key === probeKey) === true) return
    if (Date.now() > deadline)
      throw new Error(
        `等待超时：声明收敛（registry 换代可见）——${JSON.stringify(rows)}`,
      )
    await new Promise((r) => setTimeout(r, 25))
  }
}

describe('forge/expert-profile-query 贯通（真实 cordis ctx——task-loop 取用面真发射）', () => {
  it('种真档案 + 声明广播 → createExpertProfileResolver 查询返回档案对象（含 personaMd 与生效键注解）', async () => {
    const m = await mount({ squad: true })
    try {
      const expertsDir = tmpRoot('experts-root')
      mkdirSync(expertsDir, { recursive: true })
      seedExpert(
        expertsDir,
        'fixture-expert',
        '贯通钉专家',
        '# 贯通钉专家人设正文',
      )
      await declareRoot(m.face, expertsDir, 'fixture-expert')

      // 发射方真实动作：task-loop 档案取用面（faces 装配单源——spawn/claim 链同款）
      const resolver = createExpertProfileResolver({ emit: m.emit })
      const profile = await resolver('fixture-expert')
      if (profile === undefined)
        throw new Error('expected expert profile resolved')
      expect(profile).toMatchObject({
        name: 'fixture-expert',
        personaMd: '# 贯通钉专家人设正文',
        expertKey: 'fixture-expert', // 生效键注解随档案带回（bug 17734753）
      })
      expect(profile.tools).toContain('read')
    } finally {
      void m
    }
  })
})

describe('forge/expert-list-query 贯通（真实 cordis ctx——清单消费点真发射）', () => {
  it('种真档案 + 声明广播 → 清单含键与标题；reviewExpertsPresent 三评审键齐 → true', async () => {
    const m = await mount({ squad: true })
    try {
      const expertsDir = tmpRoot('experts-root')
      mkdirSync(expertsDir, { recursive: true })
      seedExpert(expertsDir, 'fixture-expert', '贯通钉专家', '# 正文')
      for (const key of [
        'spec-reviewer',
        'code-reviewer',
        'architecture-reviewer',
      ])
        seedExpert(expertsDir, key, `${key} 标题`, `# ${key} 人设`)
      await declareRoot(m.face, expertsDir, 'fixture-expert')

      // 清单应答：发射方取到的返回值 = expert-squad registry 真实清单投影
      const rows = await queryForgeExpertList(m.emit)
      expect(rows).toBeDefined()
      expect(rows).toContainEqual({
        key: 'fixture-expert',
        title: '贯通钉专家',
      })
      expect(rows).toContainEqual({
        key: 'architecture-reviewer',
        title: 'architecture-reviewer 标题',
      })

      // 真实消费点（tool-family 循环收口评审指示的专家在场探测）：三评审键齐 → true
      expect(await reviewExpertsPresent(m.face)).toBe(true)
    } finally {
      void m
    }
  })

  it('空池（零声明、零档案）→ 清单恰为 []（空数组是合法应答，非 undefined 无应答）；reviewExpertsPresent → false', async () => {
    const m = await mount({ squad: true })
    try {
      const rows = await queryForgeExpertList(m.emit)
      expect(rows).toEqual([]) // defined 且空——与无应答 undefined 可判别
      expect(await reviewExpertsPresent(m.face)).toBe(false)
    } finally {
      void m
    }
  })
})

describe('专家查询无应答且任务未指定专家键 → 通用 worker 档（AC 3.4——路由与提示词形态钉）', () => {
  const parentAgentOptions: WorkerAgentOptions = {
    provider: 'deepseek',
    model: 'reasoner',
  }

  it('task-loop 单装（expert-squad 缺席）：真 serial 无应答 = undefined；路由 = generic（agentOptions 父会话继承、零档案人格段）', async () => {
    const m = await mount({ squad: false })
    try {
      // 「专家查询无应答」实锚：无监听的真 serial 查询返回 undefined（非 [] 非对象）
      expect(
        await queryForgeExpertProfile(m.emit, { key: 'any-key' }),
      ).toBeUndefined()

      // 路由断言：未指定专家键（expertKey = undefined）→ generic 档 + 父会话 agentOptions 继承
      const resolver = createExpertProfileResolver({ emit: m.emit })
      const route = await resolveWorkerProfile(
        {
          expertsOf: () => resolver,
          parentAgentOptions: () => parentAgentOptions,
        },
        undefined,
      )
      expect(route.kind).toBe('generic')
      expect(route.agentOptions).toEqual(parentAgentOptions)
      expect(route.toolFilter).toBeUndefined()
      expect(route.persona).toBeUndefined() // generic 不携带档案人格段
    } finally {
      void m
    }
  })

  it('提示词形态：通用档 persona = 程序段缺省档（零档案人格「你是」头）；对照组档案档含之（判别子可红）', () => {
    // generic 档：composePersona（程序段单源）——不含档案人格段头
    const generic = composePersona('medium')
    expect(generic.includes('你是')).toBe(false)
    // 对照组（防判别子恒真）：档案档合成必含「你是<title>」头——判别子区分两档
    const withProfile = composePersonaWithProfile(
      { name: 'fixture-expert', title: '贯通钉专家', personaMd: '# 正文' },
      'medium',
    )
    expect(withProfile.startsWith('你是贯通钉专家。')).toBe(true)
    expect(withProfile.includes(generic)).toBe(true) // 档案档 = 档案段 + 同一程序段
  })
})
