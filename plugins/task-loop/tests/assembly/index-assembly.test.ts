// 单装缺省装配三件单测（fix-1——零组合器 config 自足）：
//   ① db 缺省路径：{home}/forge/db/task-loop/task-loop.db（contract-constants 单源组合 pin）；
//   ② 服务常驻 provider：db 打开即 provide forgeTasks/forgeCheckpoints 具名服务（方法面完整）；
//   ③ 任务目录缺省约定：home 缺省 = env DSH_HOME（显式 config.home 覆写；双缺 = 降级零 provide）。
// 附：启动对账接线（loop_sourced in_progress → interrupted 收敛）+ 具名服务 provide/降级径。
import {
  mkdtempSync,
  rmSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { KNOWN_SESSION_EVENT_TYPES } from '@deepseek-ai/dsh-session'
import taskLoopPlugin from '../../host/index.js'
import { FORGE_PROGRESS_EVENT_TYPE } from '@dsh-forge/lib-api/plugin-events'
import { WORKER_BUG_ESSENTIAL_TOOLS } from '../../host/dispatch-core/assemble.js'
import {
  assembleTaskLoopServices,
  domainDbFileName,
  resolveTaskLoopHome,
} from '../../host/assembly/default-assembly.js'
import { listDistinctProjectKeys } from '../../host/domain/tasks/query.js'
import { deriveDirName, resolveProjectKey } from '@dsh-forge/lib-path'
import { EXPERT_BUILTIN_QUERY_TOOLS } from '@dsh-forge/lib-api/expert-squad'
import {
  FORGE_EXPERT_PROFILE_QUERY,
  FORGE_PROJECT_PORTS_QUERY,
} from '@dsh-forge/lib-api/plugin-events'
import { settleWorkerRun } from '../../host/dispatch-core/settle.js'
import { assembleTaskLoopToolFamily } from '../../host/assembly/tool-family.js'
import { SPEC_DIR_ENTRIES } from '../../../spec/host/forge-dir-entries.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { SpawnWorkerHandle } from '../../host/dispatch-core/spawn.js'
import {
  TASK_LOOP_DB_DEFAULT_DIR,
  TASK_LOOP_DB_FILENAME,
} from '../../shared/contract-constants.js'

const dirs: string[] = []

/** 经 driver 驱动用例的 worker spawn 替身（in-process 真绑定模块级 mock——请求录制 + submit 后 end_turn 终态） */
const fakeSpawnState = vi.hoisted(() => ({
  requests: [] as Array<{ label?: string }>,
  submit: undefined as undefined | (() => Promise<unknown>),
}))
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async (request: { label?: string }) => {
    fakeSpawnState.requests.push(request)
    const result = (async () => {
      // 结算读 = worker 自行 submitTask 落账（settle 核只读终态）——替身先落 success 再终态
      await fakeSpawnState.submit?.()
      return { stopReason: 'end_turn' as const, output: 'done' }
    })()
    return { workerSessionId: 'worker-1', result, dispose: async () => {} }
  },
}))

/** tool-family 装配捕获（生产装配形态测试——经 taskLoopPlugin 正式入口驱动后取同一 services 产物装 family） */
const familyServicesCapture = vi.hoisted(() => ({
  services: undefined as unknown,
}))
vi.mock('../../host/assembly/tool-family.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('../../host/assembly/tool-family.js')>()
  return {
    ...mod,
    assembleTaskLoopToolFamily: (
      input: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
    ) => {
      familyServicesCapture.services = input.services
      return mod.assembleTaskLoopToolFamily(input)
    },
  }
})

/** 域装配捕获（M2 任务 8——forgeTasks 具名服务 provide 退役后，测试侧组合根经
 *  assembleTaskLoopServices 包装捕获插件装配产物，替代原 reflect 键取面） */
const assemblyCapture = vi.hoisted(() => ({
  last: undefined as
    | import('../../host/assembly/default-assembly.js').TaskLoopAssembly
    | undefined,
}))
vi.mock('../../host/assembly/default-assembly.js', async (importOriginal) => {
  const mod =
    await importOriginal<
      typeof import('../../host/assembly/default-assembly.js')
    >()
  return {
    ...mod,
    assembleTaskLoopServices: (
      ...args: Parameters<typeof mod.assembleTaskLoopServices>
    ) => {
      const services = mod.assembleTaskLoopServices(...args)
      if (services !== undefined) assemblyCapture.last = services
      return services
    },
  }
})

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

function tmpHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'task-loop-asm-'))
  dirs.push(dir)
  return dir
}

/** 结构化 ctx 桩（reflect.provide/get 同 Map + typert plugin 捕获 + inject 缝替身；
 *  M2——ports 快照经 serial 应答 forge/project-ports-query，五缝消费走查询事件；
 *  专家档案经 respond 缝应答 forge/expert-profile-query（experts 服务键零读取）；
 *  dirKeys 声明表消费走 on/emit 事件面——listeners 记录挂接、emitted 记录广播） */
function stubCtx(
  initial?: Record<string, unknown>,
  respond?: (event: string, payload: unknown) => unknown,
  opts?: { portsNoAnswer?: boolean },
) {
  const services: Record<string, unknown> = { ...initial }
  /** project 端口快照（测试侧注入——'forge.projects' 等端口键直填） */
  const ports: Record<string, unknown> = {}
  const mounted: string[] = []
  const listeners: Record<string, ((payload: unknown) => unknown)[]> = {}
  const emitted: { event: string; payload: unknown }[] = []
  const pending: Array<{
    key: string
    cb: (scope: Record<string, unknown>) => void
  }> = []
  const ctx = {
    reflect: {
      provide(name: string, value?: unknown) {
        services[name] = value
      },
      // 宿主声明枚举面（cordis reflect.props 同形——M2 前的 dirKeys.* 反射拉取缝已退役，
      // 生产消费走 dirKeys 声明表；本面仅保留给显式注入 reflectOf 的测试侧组合根）
      get props() {
        return services
      },
    },
    get(name: string) {
      return services[name]
    },
    on(event: string, handler: (payload: unknown) => unknown) {
      const list = listeners[event] ?? []
      list.push(handler)
      listeners[event] = list
      return () => {}
    },
    emit(event: string, payload: unknown) {
      emitted.push({ event, payload })
      return undefined
    },
    serial(event: string, payload: unknown) {
      if (event === FORGE_PROJECT_PORTS_QUERY)
        return Promise.resolve(
          opts?.portsNoAnswer === true ? undefined : { ...ports },
        )
      return Promise.resolve(respond?.(event, payload))
    },
    plugin(options: { name: string }) {
      mounted.push(options.name)
    },
    inject(
      deps: readonly string[],
      cb: (scope: Record<string, unknown>) => void,
    ) {
      const key = deps[0] as string
      if (services[key] !== undefined) cb({ [key]: services[key] })
      else pending.push({ key, cb })
      return () => {}
    },
    // 必要依赖硬声明替身缝（依赖声明清账——bare 回落径已退役，夹具以替身缝装配）
    systemPrompt: { section: () => () => {} },
    sessionProjections: { register: () => undefined as never },
    tools: { register: () => () => {}, schemas: () => [] },
  }
  return {
    ctx,
    mounted,
    services,
    ports,
    listeners,
    emitted,
    pendingCount: () => pending.length,
  }
}

describe('单装缺省装配三件', () => {
  it('① db 缺省路径：{home}/forge/db/task-loop/task-loop.db（contract-constants 单源组合）——装配后库文件在盘', () => {
    const home = tmpHome()
    // 落点组合单源 pin：domainDbFileName == constants 拼装（漂移即 RED）
    expect(domainDbFileName(home)).toBe(
      join(home, TASK_LOOP_DB_DEFAULT_DIR, TASK_LOOP_DB_FILENAME),
    )
    const services = assembleTaskLoopServices({ home })
    if (services === undefined)
      throw new Error('缺省装配返回面在场——返回 undefined 即红')
    services.dispose()
    expect(
      existsSync(join(home, TASK_LOOP_DB_DEFAULT_DIR, TASK_LOOP_DB_FILENAME)),
    ).toBe(true)
  })

  it('② 域装配：db 打开即装配 services.tasks（方法面完整——经装配捕获面取同一产物）；forgeTasks/forgeCheckpoints 服务键零 provide（M2 任务 8 退役，域服务本体保留）', () => {
    const home = tmpHome()
    const { ctx, services, mounted } = stubCtx()
    const dispose = taskLoopPlugin(ctx, { home, dbFile: ':memory:' })
    const tasks = assemblyCapture.last?.tasks as
      | Record<string, unknown>
      | undefined
    expect(tasks !== undefined, 'services.tasks 域装配').toBe(true)
    for (const method of [
      'addTask',
      'claimTask',
      'submitTask',
      'listTasks',
      'taskStats',
      'reconcileInterrupted',
    ]) {
      expect(typeof tasks?.[method], method).toBe('function')
    }
    expect(
      services['forgeTasks'],
      'forgeTasks 服务键零 provide（M2 任务 8 退役）',
    ).toBeUndefined()
    expect(
      services['forgeCheckpoints'],
      'forgeCheckpoints 服务键零 provide（M2 删除）',
    ).toBeUndefined()
    // Typert 通道挂载注册行（根 ctx plugin——CONTROLLERS 表 forgeTasks 行）
    expect(mounted).toContain('task-loop-typert-forgeTasks')
    dispose()
  })

  it('③ 任务目录缺省约定：config.home 缺席 → env DSH_HOME 兜底；双缺 → 降级零装配（诊断留痕）', () => {
    const home = tmpHome()
    const prev = process.env.DSH_HOME
    try {
      // env 兜底腿：DSH_HOME 在场 → 缺省装配生效
      process.env.DSH_HOME = home
      expect(resolveTaskLoopHome({})).toBe(home)
      const { ctx } = stubCtx()
      const dispose = taskLoopPlugin(ctx, { dbFile: ':memory:' })
      expect(assemblyCapture.last !== undefined, '域装配（env 兜底腿）').toBe(
        true,
      )
      dispose()

      // 双缺腿：DSH_HOME 清空 → 降级零装配（fail-soft 不阻载）
      delete process.env.DSH_HOME
      const lines: string[] = []
      const before = assemblyCapture.last
      const bare = stubCtx()
      const disposeBare = taskLoopPlugin(bare.ctx, {
        diag: (line) => lines.push(line),
      })
      expect(assemblyCapture.last).toBe(before)
      disposeBare()
      expect(lines.some((l) => l.includes('缺省装配缺席'))).toBe(true)
    } finally {
      if (prev === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prev
    }
  })
})

describe('cordis 官方宿主兼容（真 Context——reflect/bail 官方面）', () => {
  it('真 cordis Context：在场问询应答监听自证 { present: true }；forgeTasks/forgeCheckpoints 键零 provide（M2 任务 8 退役）', () => {
    const home = tmpHome()
    const ctx = new Context()
    // 必要依赖硬声明替身缝（依赖声明清账——bare 回落径已退役，真 Context 夹具同须装配）
    ctx.reflect.provide('tools', { register: () => () => {} })
    ctx.reflect.provide('systemPrompt', { section: () => [] })
    ctx.reflect.provide('sessionProjections', { register: () => undefined })
    const dispose = taskLoopPlugin(ctx as never, { home, dbFile: ':memory:' })
    try {
      const answer = ctx.bail('forge/plugin-presence-query', {
        plugin: 'task-loop',
      }) as { present: true } | undefined
      expect(answer).toEqual({ present: true })
      const tasks = ctx.reflect.get('forgeTasks') as
        | Record<string, unknown>
        | undefined
      const checkpoints = ctx.reflect.get('forgeCheckpoints') as
        | Record<string, unknown>
        | undefined
      expect(tasks).toBeUndefined()
      expect(checkpoints).toBeUndefined()
    } finally {
      dispose()
    }
  })
})

describe('forge/progress 读侧词汇激活注册（bug 6772ae40——直迁丢失调用点回归锚）', () => {
  it('插件 apply 即把 forge/progress 登入 KNOWN_SESSION_EVENT_TYPES（先撤出词汇表模拟未注册进程；调用点被删即红）', () => {
    const { ctx } = stubCtx()
    ;(KNOWN_SESSION_EVENT_TYPES as Set<string>).delete(
      FORGE_PROGRESS_EVENT_TYPE,
    )
    try {
      expect(KNOWN_SESSION_EVENT_TYPES.has(FORGE_PROGRESS_EVENT_TYPE)).toBe(
        false,
      )
      const dispose = taskLoopPlugin(ctx, {
        home: tmpHome(),
        dbFile: ':memory:',
      })
      expect(KNOWN_SESSION_EVENT_TYPES.has(FORGE_PROGRESS_EVENT_TYPE)).toBe(
        true,
      )
      dispose()
    } finally {
      ;(KNOWN_SESSION_EVENT_TYPES as Set<string>).add(FORGE_PROGRESS_EVENT_TYPE)
    }
  })
})

describe('启动对账接线（reconcile 降级）', () => {
  it('loop_sourced in_progress 中断态 → 装配对账收敛 interrupted；空库零对账零写入', async () => {
    const home = tmpHome()
    const reconcileServices = assembleTaskLoopServices({ home })
    if (reconcileServices === undefined)
      throw new Error('expected task-loop services assembly')
    const services = reconcileServices
    // 种中断态：addTask → loopSourced claim（in_progress ∧ loop_sourced=1）
    const projectKey = 'p-reconcile'
    const added = await services.tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey,
      slug: 'alpha',
      title: 'T',
      type: 'coding-feature',
    })
    await services.tasks.claimTask({
      projectKey,
      sessionId: 's-1',
      source: { slug: 'alpha' },
      loopSourced: true,
    })
    await services.reconcile()
    const status = services.db.db
      .prepare<
        unknown[],
        { task_status: string }
      >('SELECT task_status FROM task_tasks WHERE id = ?')
      .get(added.taskId)
    expect(status?.task_status).toBe('interrupted')
    // 空键容器零对账（listDistinctProjectKeys 只返回有行键）
    expect(listDistinctProjectKeys(services.db.db)).toEqual([projectKey])
    services.dispose()
  })

  it('对账降级径：reconcile 抛错 → index 接线 warn 留痕不阻载（fire-and-forget 吞错）', async () => {
    const home = tmpHome()
    const { ctx } = stubCtx()
    const lines: string[] = []
    const dispose = taskLoopPlugin(ctx, {
      home,
      dbFile: ':memory:',
      diag: (line, level) => lines.push(`${level}:${line}`),
    })
    // 空库对账零命中零写入——装配期 fire-and-forget 完成（await 一轮宏任务让出）
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(lines.some((l) => l.startsWith('error:'))).toBe(false)
    dispose()
  })
})

describe('worker persona 专家人格段接线（bug 044a310c 回归）', () => {
  /** 专家档案查询应答缝（forge/expert-profile-query serial 替身——M2 后生产装配只经
   *  查询事件取档案；entries 缺键 = { miss: 'not-found' }，与 expert-squad 应答面同形）。 */
  function expertsWith(
    entries: Record<
      string,
      { name: string; title?: string; personaMd: string }
    >,
  ) {
    return (event: string, payload: unknown) => {
      if (event !== FORGE_EXPERT_PROFILE_QUERY) return undefined
      const hit = entries[(payload as { key: string }).key]
      if (hit === undefined) return { miss: 'not-found' as const }
      return {
        ...hit,
        tools: [],
        skills: [],
        origin: 'plugin',
        enabled: true,
      }
    }
  }

  it('专家查询应答缝在场 → claim 链按任务 expert 列取档案 → persona 含「你是<title>」人格段（类型映射退役）', async () => {
    const home = tmpHome()
    const { ctx } = stubCtx(
      {},
      expertsWith({
        'tech-writer': {
          name: 'tech-writer',
          title: '技术作家',
          personaMd: '以读者视角落笔。',
        },
      }),
    )
    const dispose = taskLoopPlugin(ctx, { home, dbFile: ':memory:' })
    const capturedAssembly = assemblyCapture.last
    if (capturedAssembly === undefined)
      throw new Error('expected captured assembly services')
    const tasks = capturedAssembly.tasks as {
      addTask(input: {
        acceptanceCriteria: ['验收判据']
        projectKey: string
        slug: string
        title: string
        expert: string
      }): Promise<{ taskId: string }>
      claimTask(input: {
        projectKey: string
        sessionId: string
        source: { slug: string }
      }): Promise<{ task: unknown; persona: string }>
    }
    await tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey: 'p-persona',
      slug: 'alpha',
      title: 'T',
      expert: 'tech-writer',
    })
    const claimed = await tasks.claimTask({
      projectKey: 'p-persona',
      sessionId: 's-1',
      source: { slug: 'alpha' },
    })
    // 人格段在前（renderExpertProfileSection：你是<title>。\n\n<personaMd>）、程序段在后
    expect(claimed.persona.startsWith('你是技术作家。')).toBe(true)
    expect(claimed.persona).toContain('以读者视角落笔。')
    expect(claimed.persona).toContain('## 核心纪律')
    dispose()
  })

  it('experts 缺席（单装无 expert-squad）→ 不注入 → persona 仅程序段（既有形态兼容，不炸）', async () => {
    const home = tmpHome()
    const { ctx } = stubCtx()
    const dispose = taskLoopPlugin(ctx, { home, dbFile: ':memory:' })
    const capturedAssembly = assemblyCapture.last
    if (capturedAssembly === undefined)
      throw new Error('expected captured assembly services')
    const tasks = capturedAssembly.tasks as {
      addTask(input: {
        acceptanceCriteria: ['验收判据']
        projectKey: string
        slug: string
        title: string
        type: string
      }): Promise<{ taskId: string }>
      claimTask(input: {
        projectKey: string
        sessionId: string
        source: { slug: string }
      }): Promise<{ task: unknown; persona: string }>
    }
    await tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey: 'p-nopersona',
      slug: 'alpha',
      title: 'T',
      type: 'doc',
    })
    const claimed = await tasks.claimTask({
      projectKey: 'p-nopersona',
      sessionId: 's-1',
      source: { slug: 'alpha' },
    })
    expect(claimed.persona.startsWith('你是')).toBe(false)
    expect(claimed.persona).toContain('## 核心纪律')
    dispose()
  })

  it('映射缺键类型（validation-code）→ resolver 返回 undefined → 仅程序段（排除预设语义不变）', async () => {
    const home = tmpHome()
    const { ctx } = stubCtx(
      {},
      expertsWith({
        'tech-writer': {
          name: 'tech-writer',
          title: '技术作家',
          personaMd: 'x',
        },
      }),
    )
    const dispose = taskLoopPlugin(ctx, { home, dbFile: ':memory:' })
    const capturedAssembly = assemblyCapture.last
    if (capturedAssembly === undefined)
      throw new Error('expected captured assembly services')
    const tasks = capturedAssembly.tasks as {
      addTask(input: {
        acceptanceCriteria: ['验收判据']
        projectKey: string
        slug: string
        title: string
        type: string
      }): Promise<{ taskId: string }>
      claimTask(input: {
        projectKey: string
        sessionId: string
        source: { slug: string }
      }): Promise<{ task: unknown; persona: string }>
    }
    await tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey: 'p-nokey',
      slug: 'alpha',
      title: 'T',
      type: 'validation-code',
    })
    const claimed = await tasks.claimTask({
      projectKey: 'p-nokey',
      sessionId: 's-1',
      source: { slug: 'alpha' },
    })
    expect(claimed.persona.startsWith('你是')).toBe(false)
    dispose()
  })
})

describe('bug 四动词白名单（装配接线结构锚——bug 044a310c 同族漏接判例）', () => {
  const read = (rel: string): string =>
    readFileSync(join(PKG_ROOT, rel), 'utf8')
  const PKG_ROOT = join(import.meta.dirname, '..', '..')

  it('WORKER_BUG_ESSENTIAL_TOOLS 恰四动词（蛇形——list_bugs 在列；驼峰旧名零残留）', () => {
    expect([...WORKER_BUG_ESSENTIAL_TOOLS].sort()).toEqual([
      'get_bug',
      'list_bugs',
      'record_bug',
      'resolve_bug',
    ])
    for (const name of WORKER_BUG_ESSENTIAL_TOOLS)
      expect(name).toMatch(/^[a-z_]+$/)
  })

  it('update_bug 不在 WORKER_BUG_ESSENTIAL_TOOLS（仅主会话修正动词——worker 修正需求经 blocked 上浮）', () => {
    expect(WORKER_BUG_ESSENTIAL_TOOLS.includes('update_bug')).toBe(false)
  })

  it('tool-family 装配 createLoopDriver 时传 bugsPresent（bugs 面取法单源 bugs-face.ts——bug 3a776ecc）', () => {
    const src = read('host/assembly/tool-family.ts')
    const call = src.slice(src.indexOf('createLoopDriver({'))
    expect(call.slice(0, call.indexOf('});')).includes('bugsPresent')).toBe(
      true,
    )
    // 取法单源：tool-family 只消费 resolveBugsFace，不再内联取法（插件缝优先/工厂解包/core 兜底
    // 的行为断言见 bugs-face.test.ts——源码字符串锚放走过本 bug，不再单独承担正确性）
    // 引号/空白无关匹配（prettier 重排不敏感——只钉取法单源 import 面，不钉排版）
    expect(src).toMatch(
      /import\s*\{\s*resolveBugsFace\s*\}\s*from\s*['"]\.\/bugs-face\.js['"]/,
    )
    expect(src.includes('forgeBugs ??')).toBe(false)
    const face = read('host/assembly/bugs-face.ts')
    // 引号无关匹配（prettier 重排不敏感——只钉 project-ports 查询取缝语义，不钉排版；
    // M2——forge.bugs 服务键反射读取退役改查询事件现取）
    expect(face).toMatch(/queryForgeProjectPorts/)
    expect(face).not.toMatch(/reflect\?\.get\?\.\(\s*['"]forge\.bugs['"]/)
  })

  it('tool-family 装配 createLoopDriver 时传 settings（驱动器径飞轮阈值与重建径同口径——N1″：settings 经 TaskLoopAssembly.settings 透传）', () => {
    const src = read('host/assembly/tool-family.ts')
    const call = src.slice(src.indexOf('createLoopDriver({'))
    expect(
      call.slice(0, call.indexOf('});')).includes('services.settings'),
    ).toBe(true)
    // 缺席 fail-soft：条件注入，services.settings 缺席 = 不传（驱动器回落默认 6）
    expect(src).toMatch(
      /\.\.\.\(services\.settings !== undefined \? \{ settings: services\.settings \} : \{\}\)/,
    )
  })

  it('driver.ts LoopDriverDeps 声明并透传 bugsPresent 到 DispatchCoreDeps', () => {
    const src = read('host/loop/driver.ts')
    // 空白归一后匹配（prettier 可把三元拆行——只钉透传语义，不钉换行排版）
    const flat = src.replace(/\s+/g, ' ')
    expect(flat).toContain('readonly bugsPresent?: DispatchCoreDeps[')
    expect(
      flat.includes(
        'deps.bugsPresent !== undefined ? { bugsPresent: deps.bugsPresent }',
      ),
    ).toBe(true)
  })

  it('bug-hunter / triage-analyst / bug-investigator 有效名单含台账工具且零驼峰旧名（get_bug/list_bugs 自用户裁决 2026-12-06 起属专家内置查询集，不再逐份写进档案）', () => {
    const archives: ReadonlyArray<[string, string[]]> = [
      [
        '../task-loop/experts/bug-hunter.md',
        ['get_bug', 'list_bugs', 'record_bug', 'resolve_bug'],
      ],
      ['../task-loop/experts/triage-analyst.md', ['get_bug', 'list_bugs']],
      ['../spec/experts/bug-investigator.md', ['get_bug', 'list_bugs']],
    ]
    for (const [rel, required] of archives) {
      const md = read(rel)
      const toolsLine = md.split('\n').find((l) => l.startsWith('tools:')) ?? ''
      const archiveTools = toolsLine
        .replace(/^tools:\s*\[?|\]?\s*$/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const effective = [
        ...new Set([...archiveTools, ...EXPERT_BUILTIN_QUERY_TOOLS]),
      ]
      for (const name of required)
        expect(effective.includes(name), `${rel} 有效名单缺 ${name}`).toBe(true)
      expect(
        md.match(/\b(getBug|listBugs|recordBug|resolveBug|aggregateBugs)\b/),
        `${rel} 驼峰旧名残留`,
      ).toBeNull()
    }
  })
})

describe('结算报告回收装配回归锚（bug a31b96a2——proposalId 门退役 + 落点锚）', () => {
  const PROJECT_KEY = 'p-recovery'

  /** tasksHome 注入形态装配（回收缝单源：真实 services + tool-family 装配产物） */
  function assembleWithRecovery(
    ws: string,
    tasksHome: string,
    entries: Array<{ level?: string; message?: string }>,
  ) {
    const { ctx } = stubCtx()
    ;(ctx as { emit?: unknown }).emit = (
      _event: string,
      payload: { level?: string; message?: string },
    ) => {
      entries.push(payload)
    }
    const services = assembleTaskLoopServices({
      home: tmpHome(),
      dbFile: ':memory:',
      tasksHome,
      resolveWsPath: (key) => (key === PROJECT_KEY ? ws : ''),
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const family = assembleTaskLoopToolFamily({ services, ctx, diag: () => {} })
    return { services, family }
  }

  function okHandle(): SpawnWorkerHandle {
    return {
      workerSessionId: 'worker-1',
      result: Promise.resolve({ stopReason: 'end_turn', output: 'done' }),
      dispose: async () => {},
    }
  }

  it('真实结算核：tasksHome 运行时任务目录顶层 .md 结算后复制进 <ws>/.forge/specs/<slug>/issues/<localId>/；预置 spec.md 不被覆盖', async () => {
    const ws = tmpHome()
    const tasksHome = tmpHome()
    const entries: Array<{ level?: string; message?: string }> = []
    const { services, family } = assembleWithRecovery(ws, tasksHome, entries)
    try {
      // 装配锚：tasksHome 注入形态下回收缝在场（漏接变异即红）
      const recoveryFace = family.reportRecovery
      if (recoveryFace === undefined)
        throw new Error('expected reportRecovery face assembled')

      // 运行时任务目录（真实 mkdtemp 树）顶层放 .md 报告——localId 随真实任务编号
      const derivedKey = services.db.projectKeyOf(ws)
      const specMd = join(ws, '.forge', 'specs', 'alpha', 'spec.md')
      mkdirSync(join(ws, '.forge', 'specs', 'alpha'), { recursive: true })
      writeFileSync(specMd, '# 既有 Spec 正本\n', 'utf8')

      // 真实任务域：add → claim → submit（success 结算落 completed）
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: PROJECT_KEY,
        slug: 'alpha',
        title: 'T',
        type: 'doc',
      })
      const claimed = await services.tasks.claimTask({
        projectKey: PROJECT_KEY,
        sessionId: 's-1',
        source: { slug: 'alpha' },
      })
      const task = claimed.task as TaskSnapshot
      const runtimeDir = join(tasksHome, derivedKey, 'alpha', task.localId)
      mkdirSync(runtimeDir, { recursive: true })
      writeFileSync(
        join(runtimeDir, 'settle-report.md'),
        '# 结算回收证明\n',
        'utf8',
      )
      await services.tasks.submitTask({
        gate: { test: true },
        projectKey: PROJECT_KEY,
        taskRef: { slug: 'alpha', localId: task.localId },
        result: 'success',
        summary: 'done',
      })

      // 经 assembleTaskLoopToolFamily 装配的生产回收缝驱动真实结算核
      const settlement = await settleWorkerRun(
        {
          tasks: services.tasks,
          reportRecovery: recoveryFace,
          diag: (p) => entries.push(p),
        },
        {
          projectId: PROJECT_KEY,
          task,
          digest: 'd',
          handle: okHandle(),
          spawnStartedAt: Date.now(),
        },
      )
      expect(settlement.case).toBe('settled')
      if (settlement.case !== 'settled') return
      expect(settlement.result.outcome).toBe('success')

      // 回收落点断言（tool-family 落点改回 docs/proposals 或删掉 specsIssuesDir 注入 → 本断言红）
      const issuesDir = join(
        ws,
        '.forge',
        'specs',
        'alpha',
        'issues',
        task.localId,
      )
      expect(readFileSync(join(issuesDir, 'settle-report.md'), 'utf8')).toBe(
        '# 结算回收证明\n',
      )
      // 既有 Spec 文档不被覆盖
      expect(readFileSync(specMd, 'utf8')).toBe('# 既有 Spec 正本\n')
      // 运行时原件不动且内容不变（复制非移动——copyFile 变异为 rename 则本断言红）
      expect(readFileSync(join(runtimeDir, 'settle-report.md'), 'utf8')).toBe(
        '# 结算回收证明\n',
      )
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })

  it('经 driver 驱动：reportRecovery 透传链把守（tool-family 注入 createLoopDriver deps → driver.ts 透传结算核）——任一环被删即红', async () => {
    const ws = tmpHome()
    const tasksHome = tmpHome()
    const { services, family } = assembleWithRecovery(ws, tasksHome, [])
    try {
      const derivedKey = services.db.projectKeyOf(ws)
      mkdirSync(join(ws, '.forge', 'specs', 'alpha'), { recursive: true })
      // 真实任务域：add（不预领——由循环驱动器自己 claim）
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: PROJECT_KEY,
        slug: 'alpha',
        title: 'T',
        type: 'doc',
      })
      const cards = await services.tasks.listTasks({
        projectKey: PROJECT_KEY,
        slug: 'alpha',
      })
      const firstCard = cards.at(0)
      if (firstCard === undefined)
        throw new Error('expected at least one task card listed')
      const localId = firstCard.localId
      // 预置运行时回收源（结算前落 .md 报告——localId 随真实任务编号）
      const runtimeDir = join(tasksHome, derivedKey, 'alpha', localId)
      mkdirSync(runtimeDir, { recursive: true })
      writeFileSync(
        join(runtimeDir, 'settle-report.md'),
        '# driver 透传回收证明\n',
        'utf8',
      )
      fakeSpawnState.submit = () =>
        services.tasks.submitTask({
          gate: { test: true },
          projectKey: PROJECT_KEY,
          taskRef: { slug: 'alpha', localId },
          result: 'success',
          summary: 'done',
        })

      // 经装配产物 family.driver 全链驱动：claim → spawn（替身）→ 结算核 settle
      const start = await family.driver.start({
        source: { slug: 'alpha' },
        ownerSessionId: 's-1',
        parent: {},
        projectId: PROJECT_KEY,
      })
      expect(start).toEqual({ ok: true, loopId: expect.any(String) })

      // 结算回收经 driver 透传链落盘：tool-family 注入行 / driver.ts 透传行任一被删 → 本断言红
      // （回收发生在结算核 settle 期——文件在场即透传链已走通；随后 stop 收口不等静默窗）
      await vi.waitFor(
        () => {
          expect(
            existsSync(
              join(
                ws,
                '.forge',
                'specs',
                'alpha',
                'issues',
                localId,
                'settle-report.md',
              ),
            ),
          ).toBe(true)
        },
        { timeout: 15_000, interval: 10 },
      )
      expect(
        readFileSync(
          join(
            ws,
            '.forge',
            'specs',
            'alpha',
            'issues',
            localId,
            'settle-report.md',
          ),
          'utf8',
        ),
      ).toBe('# driver 透传回收证明\n')
      expect(fakeSpawnState.requests).toHaveLength(1)
      await family.driver.stop({ ownerSessionId: 's-1' })
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  }, 30_000)
})

describe('回收钩子目录归拢（bug 245bacf3——worktree 会话同目录性）', () => {
  it('worktree 会话：回收钩子定位目录 = 事件链落盘目录（主检出归拢取法单源，非未归拢 worktree 键）', async () => {
    const mainRoot = tmpHome()
    const wt = join(mainRoot, '.forge', 'worktrees', 'wt-1')
    mkdirSync(wt, { recursive: true })
    const tasksHome = tmpHome()
    const PROJECT_KEY = deriveDirName(mainRoot)
    const entries: Array<{ level?: string; message?: string }> = []
    const { ctx } = stubCtx()
    ;(ctx as { emit?: unknown }).emit = (
      _event: string,
      payload: { level?: string; message?: string },
    ) => {
      entries.push(payload)
    }
    const services = assembleTaskLoopServices({
      home: tmpHome(),
      dbFile: ':memory:',
      tasksHome,
      resolveWsPath: (key) => (key === PROJECT_KEY ? wt : ''),
      registryQuery: (cwd) => (cwd === wt ? mainRoot : undefined),
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const family = assembleTaskLoopToolFamily({ services, ctx, diag: () => {} })
    try {
      const rollupRecovery = family.reportRecovery
      if (rollupRecovery === undefined)
        throw new Error('expected reportRecovery face assembled')
      const rolledKey = resolveProjectKey(wt, {
        registryQuery: (cwd) => (cwd === wt ? mainRoot : undefined),
      }).key
      const runtimeDir = await rollupRecovery.resolveRuntimeTaskDir({
        projectId: PROJECT_KEY,
        slug: 'alpha',
        localId: '1.0',
      })
      // 事件链落盘目录 = resolveDir 同一归拢取法（default-assembly projectKeyOfCwd）→ 同容器目录
      const eventChainDir = join(tasksHome, rolledKey, 'alpha', '1.0')
      expect(runtimeDir).toBe(eventChainDir)
      // 防假绿：未归拢的 worktree 键目录 ≠ 归拢目录
      expect(runtimeDir).not.toBe(
        join(tasksHome, deriveDirName(wt), 'alpha', '1.0'),
      )
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })
})

describe('生产装配 resolveWsPath 接缝（bug 9b3c9a9b——零 config 注入、只给 tasksHome）', () => {
  it('经 taskLoopPlugin 正式入口：回收钩子把 projectId 解析出 wsPath 与运行时任务目录；worker 简报任务日志目录 ≡ 钩子解析目录；未注册项目 = undefined 不抛', async () => {
    const ws = tmpHome()
    // projectKey = deriveDirName(ws) 同名制（dual-memory-seam 单源——生产任务键派生同径）
    const PROJECT_KEY = deriveDirName(ws)
    const tasksHome = tmpHome()
    // 规格锚在盘（forge 根锚点节 fail-soft 探测的前置；落点 = 注册表 spec.dir
    // 解析真相 = {ws}/.forge/specs/{slug}——forge-dirs-unification §2.3；键归 plugins/spec
    // 声明——宿主声明面替身预置 dirKeys.spec）
    mkdirSync(join(ws, '.forge', 'specs', 'alpha'), { recursive: true })
    writeFileSync(
      join(ws, '.forge', 'specs', 'alpha', 'spec.md'),
      '# 既有 Spec 正本\n',
      'utf8',
    )
    const { ctx, ports, listeners, emitted } = stubCtx()
    let projectRegistered = true
    // project 端口替身（M2——project-ports 查询应答快照 'forge.projects' 端口：
    // ProjectsServicePort 窄面 getProject 行真值）
    ports['forge.projects'] = {
      getProject: async (id: string) =>
        id === PROJECT_KEY && projectRegistered ? { wsPath: ws } : null,
    }
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = tmpHome() // 零 config 注入：home 走 env DSH_HOME
    // 官方 tools 缝替身（插件内 family 装配前置——reportRecovery 装配在 family 侧）
    ;(ctx as { tools?: unknown }).tools = {
      register: (_definition: unknown) => () => {},
    }
    const dispose = taskLoopPlugin(ctx, { tasksHome })
    // spec 插件声明经 dirKeys 握手事件送达（M2——声明方广播 declared，消费方声明表落行；
    // 消费方启动时应已广播 request 请求补发）
    expect(
      emitted.some((e) => e.event === 'forge/dir-keys-request'),
      '消费方启动请求广播',
    ).toBe(true)
    for (const handler of listeners['forge/dir-keys-declared'] ?? [])
      handler({
        declarer: '@dsh-forge/spec',
        entries: SPEC_DIR_ENTRIES,
      })
    try {
      const tasks = assemblyCapture.last
        ?.tasks as import('../../host/domain/tasks/service.js').TasksService
      await tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: PROJECT_KEY,
        slug: 'alpha',
        title: 'T',
        type: 'doc',
      })
      const claimed = await tasks.claimTask({
        projectKey: PROJECT_KEY,
        sessionId: 's-1',
        source: { slug: 'alpha' },
      })
      const task = claimed.task as TaskSnapshot
      // ① worker 简报任务目录字符串（经 resolveWorkerContext 产物 = persona 尾部锚点节取）
      const seg = claimed.persona.slice(
        claimed.persona.indexOf('task_loop.task_dir——'),
      )
      const briefDir = /`([^`]+)`/.exec(seg.slice(seg.indexOf('`')))?.[1] ?? ''
      const expectedDir = join(tasksHome, PROJECT_KEY, 'alpha', task.localId)
      expect(briefDir).toBe(`${expectedDir}\\`)
      // ② worker 简报规格目录锚点（经注册表 spec.dir 解析 = {ws}/.forge/specs/<slug>——不缺席）
      expect(claimed.persona).toContain(join(ws, '.forge', 'specs', 'alpha'))

      // ③ 回收钩子（生产装配产物 family）把 projectId 解析出运行时任务目录，与 worker 简报直接比较相等
      const briefFamily = assembleTaskLoopToolFamily({
        services: familyServicesCapture.services as Parameters<
          typeof assembleTaskLoopToolFamily
        >[0]['services'],
        ctx,
        diag: () => {},
      })
      const briefRecovery = briefFamily.reportRecovery
      if (briefRecovery === undefined)
        throw new Error('expected reportRecovery face assembled')
      const runtimeDir = await briefRecovery.resolveRuntimeTaskDir({
        projectId: PROJECT_KEY,
        slug: 'alpha',
        localId: task.localId,
      })
      expect(runtimeDir).toBe(expectedDir)
      const issuesDir = await briefRecovery.resolveSpecsIssuesDir({
        projectId: PROJECT_KEY,
        slug: 'alpha',
        localId: task.localId,
      })
      expect(issuesDir).toBe(
        join(ws, '.forge', 'specs', 'alpha', 'issues', task.localId),
      )

      // ④ 项目未注册 → undefined 不抛（fail-soft 惰性跳过语义）
      projectRegistered = false
      expect(
        await briefRecovery.resolveRuntimeTaskDir({
          projectId: PROJECT_KEY,
          slug: 'alpha',
          localId: task.localId,
        }),
      ).toBeUndefined()
      briefFamily.disposeLoop()
    } finally {
      dispose()
      process.env.DSH_HOME = prev
    }
  })
})

describe('循环登记表单例锚（bug 36651d84——等待处理登记表双实例）', () => {
  it('装配实例锚：tool-family（driver 与工具注入面共消费）的登记表 ≡ services.registry（自建第二实例即红）', () => {
    const services = assembleTaskLoopServices({
      home: tmpHome(),
      dbFile: ':memory:',
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const family = assembleTaskLoopToolFamily({
      services,
      ctx: stubCtx().ctx,
      diag: () => {},
    })
    try {
      expect(family.registry).toBe(services.registry)
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })

  it('生产行为锚：重建径写入 services.registry 的等待处理登记 → stop_task_loop 确认清除命中同一册（双实例即红——旧实现清除落在自建实例，登记残留）', async () => {
    const services = assembleTaskLoopServices({
      home: tmpHome(),
      dbFile: ':memory:',
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const family = assembleTaskLoopToolFamily({
      services,
      ctx: stubCtx().ctx,
      diag: () => {},
    })
    try {
      // 重建径等价物：等待处理登记写入 services.registry（default-assembly rebuild 同一写点）
      services.registry.awaitHandling({
        id: 'rebuilt-1',
        source: { slug: 'await-anchored' },
        ownerSessionId: 's-owner',
        projectId: 'p-anchor',
        takeoverSessions: new Set<string>(),
      })
      // 工具壳注入面：stop_task_loop 确认清除（发起会话指向该容器）
      const stop = family.tools.find((t) => t.name === 'stop_task_loop')
      if (stop === undefined)
        throw new Error('expected stop_task_loop tool registered')
      const result = (await stop.execute({ slug: 'await-anchored' }, {
        sessionId: 's-owner',
      } as never)) as {
        kind: string
      }
      expect(result.kind).toBe('cleared')
      // 同一册清除生效（双实例变异下 services.registry 的登记残留 → 本断言红）
      expect(services.registry.awaitingBySlug('await-anchored')).toBeUndefined()
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })
})

describe('身份解析缺席留痕去重（评审整改 1.3——留痕单点在 lib querySerial）', () => {
  it('project 端口查询无应答：诊断面恰收到一条 warn（lib 单点——消费方不重复）', async () => {
    const home = tmpHome()
    const { ctx, emitted } = stubCtx(undefined, undefined, {
      portsNoAnswer: true,
    })
    const dispose = taskLoopPlugin(ctx, { home, dbFile: ':memory:' })
    try {
      // 消费身份解析缝（生产接缝真身 resolveWsPathAsyncOf——经装配产物 resolveWsPathAsync）
      const services = assemblyCapture.last
      if (services?.resolveWsPathAsync === undefined)
        throw new Error('生产接缝在场——resolveWsPathAsync 缺席即红')
      expect(await services.resolveWsPathAsync('pk-absent')).toBeUndefined()
      // 诊断面 = ctx.emit 的 diag/log 事件域：端口查询缺席径恰一条 warn
      // （lib querySerial 空应答中性降级——filter 收敛到端口查询缺席本径，
      //  装配面其余可降级缺席留痕如 task-loop-agents 不在本测窗口）
      const diagWarns = emitted.filter(
        (e) =>
          e.event === 'diag/log' &&
          (e.payload as { level?: string }).level === 'warn' &&
          String((e.payload as { message?: string }).message).includes(
            'forge/project-ports-query',
          ),
      )
      expect(diagWarns, '恰一条 warn').toHaveLength(1)
      const diagPayload = diagWarns.at(0)
      if (diagPayload === undefined)
        throw new Error('expected exactly one diag warn payload')
      expect(
        String((diagPayload.payload as { message?: string }).message),
      ).toContain('forge/project-ports-query')
    } finally {
      dispose()
    }
  })
})
