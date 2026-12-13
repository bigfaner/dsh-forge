// forge 告知事件监听 + spec-transitioned 发射装配锚（plugin-interaction-contract M1 2.2——
// 真实 cordis Context，硬要求）：两个告知事件（forge/loop-started、forge/task-settled）同一
// 处理函数三步（开工 → 写 forge/spec-handoff → 推进）、forge/spec-transitioned 流转发射、
// 丢失收敛与监听体容错。每个缝在真实 Context 上走完整分发链——临时拆掉挂接本组锚即红
//（假 ctx 会把注入语义遮住，bug ef93a72c 判例）。配方借用 plugins/task-loop/tests/assembly/
// forge-event-seams.test.ts（探针 world() 同源）。
// seed 径：被装插件同 config 文件库直连域装配（test-strategy §2.3 备选——:memory: 禁用）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import {
  FORGE_LOOP_STARTED,
  FORGE_SPEC_TRANSITIONED,
  FORGE_TASK_SETTLED,
  FORGE_TASK_SETTLEMENTS_QUERY,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { SPEC_HANDOFF_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import specPlugin from '../../host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import type { SessionStub, SpecPluginFiber } from '../support/index.js'
import { sessionHeader } from '../support/assembly.js'

const dirs: string[] = []
const fibers: SpecPluginFiber[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, {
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

const tick = () => new Promise((r) => setTimeout(r, 0))

function initGitRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(root)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

type SessionAppendTuple = [type: string, data: SessionEvent['data'] | undefined]

/** 真实 cordis Context 上装 spec 插件（inject 名单六服务全 provide + agents 会话注册表） */
async function mountSpec(): Promise<{
  projectRoot: string
  projectKey: string
  sessions: Map<string, { session: SessionStub }>
  specServices: SpecAssembly
  transitioned: SpecTransitionedPayload[]
  diagLines: string[]
  root: Context
}> {
  const projectRoot = initGitRoot('spec-forge-events-')
  const home = mkdtempSync(join(tmpdir(), 'spec-forge-events-home-'))
  dirs.push(home)
  const sessions = new Map<string, { session: SessionStub }>()
  const transitioned: SpecTransitionedPayload[] = []
  const diagLines: string[] = []
  const root = new Context()
  root.reflect.provide('tools', {
    register: () => () => {},
    get: () => undefined,
  })
  root.reflect.provide('systemPrompt', { section: () => () => {} })
  root.reflect.provide('workspaceRegistry', {})
  root.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ active: false, slug: null }),
    }),
  })
  root.reflect.provide('agents', { get: (id: string) => sessions.get(id) })
  const config = {
    home: join(home, 'home'),
    dbFile: join(home, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(home, 'ws', projectKey),
    diag: (line: string) => diagLines.push(line),
  }
  const specServices = assembleSpecServices(config)!
  const fiber: SpecPluginFiber = await root.plugin(
    specPlugin as (
      ctx: Context,
      config: Parameters<typeof specPlugin>[1],
    ) => () => void,
    config,
  )
  fibers.push(fiber)
  await tick()
  root.on(FORGE_SPEC_TRANSITIONED, (payload) => {
    transitioned.push(payload as SpecTransitionedPayload)
  })
  // 探针 spec（只为取 projectKey——git 检出根键派生单源与生产同径）
  const projectKey = specServices.specs.createSpec({
    cwd: projectRoot,
    slug: '__probe__',
    title: '探针',
    goals: [{ title: 'G', acs: ['AC-0'] }],
    docRelPath: '.forge/specs/__probe__/spec.md',
  }).projectKey
  return {
    projectRoot,
    projectKey,
    sessions,
    specServices,
    transitioned,
    diagLines,
    root,
  }
}

function seedSpec(
  specServices: SpecAssembly,
  cwd: string,
  slug: string,
  to: 'approved' | 'draft' = 'approved',
): void {
  const specs = specServices.specs
  specs.createSpec({
    cwd,
    slug,
    title: '锚',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: `.forge/specs/${slug}/spec.md`,
  })
  if (to === 'draft') return
  specs.transitionSpec({
    cwd,
    slug,
    to: 'awaiting_approval',
    actor: 'plugin-tool',
  })
  specs.transitionSpec({ cwd, slug, to: 'approved', actor: 'plugin-tool' })
}

function statusOf(
  m: Awaited<ReturnType<typeof mountSpec>>,
  slug: string,
): string {
  return m.specServices.specs.getSpecByKey({
    projectKey: m.projectKey,
    slug,
  })!.spec.specStatus
}

function goalStatusOf(
  m: Awaited<ReturnType<typeof mountSpec>>,
  slug: string,
): string {
  return m.specServices.specs.getSpecByKey({
    projectKey: m.projectKey,
    slug,
  })!.goals[0]!.goal.goalStatus
}

describe('forge/loop-started 监听缝（真实 Context——三步：开工 → 写交接 → 推进）', () => {
  it('approved spec：开工 in_progress + 台账一行 + 会话写 forge/spec-handoff + 流转发 forge/spec-transitioned（拆掉监听挂接或发射装饰本组锚即红）', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'alpha')
    const appends: SessionAppendTuple[] = []
    m.sessions.set('s-1', {
      session: {
        id: 's-1',
        header: sessionHeader('s-1'),
        append: (type, data) => appends.push([type, data]),
      },
    })
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'alpha',
      sessionId: 's-1',
    })
    await tick()
    const chain = m.specServices.specs.getSpecByKey({
      projectKey: m.projectKey,
      slug: 'alpha',
    })!
    expect(chain.spec.specStatus).toBe('in_progress')
    expect(
      chain.transitions.some(
        (t) => t.fromStatus === 'approved' && t.toStatus === 'in_progress',
      ),
    ).toBe(true)
    expect(appends).toContainEqual([SPEC_HANDOFF_EVENT_TYPE, { slug: 'alpha' }])
    expect(m.transitioned).toEqual([
      {
        projectKey: m.projectKey,
        specSlug: 'alpha',
        from: 'approved',
        to: 'in_progress',
      },
    ])
  }, 20_000)

  it('幂等：已开工的 spec 再收 forge/loop-started = 零写零交接零流转事件', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'beta')
    const appends: SessionAppendTuple[] = []
    m.sessions.set('s-1', {
      session: {
        id: 's-1',
        header: sessionHeader('s-1'),
        append: (type, data) => appends.push([type, data]),
      },
    })
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'beta',
      sessionId: 's-1',
    })
    await tick()
    m.transitioned.length = 0
    appends.length = 0
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'beta',
      sessionId: 's-1',
    })
    await tick()
    expect(m.transitioned).toEqual([])
    expect(appends).toEqual([])
    expect(statusOf(m, 'beta')).toBe('in_progress')
  }, 20_000)

  it('会话 origin 为 subagent：开工照常但不写交接事件', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'gamma')
    const appends: SessionAppendTuple[] = []
    m.sessions.set('s-9', {
      session: {
        id: 's-9',
        header: sessionHeader('s-9', 'subagent'),
        append: (type, data) => appends.push([type, data]),
      },
    })
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'gamma',
      sessionId: 's-9',
    })
    await tick()
    expect(statusOf(m, 'gamma')).toBe('in_progress')
    expect(appends).toEqual([])
  }, 20_000)
})

describe('告知事件丢失收敛与监听体容错（真实 Context）', () => {
  it('丢失收敛：task-settled 先到时无结算数据（query 无应答）Goal 停滞；同容器下一次任务事件按任务数据对齐（Goal pending → in_progress）', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'delta')
    m.sessions.set('s-1', {
      session: {
        id: 's-1',
        header: sessionHeader('s-1'),
        append: () => {},
      },
    })
    // 丢失半：settlements 查询零监听方（task-loop 未装）——Goal 无据不判（hold）
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'delta',
      sessionId: 's-1',
    })
    m.root.emit(FORGE_TASK_SETTLED, {
      projectKey: m.projectKey,
      containerSlug: 'delta',
      taskLocalId: '1',
      result: 'success',
    })
    await tick()
    expect(statusOf(m, 'delta')).toBe('in_progress')
    expect(goalStatusOf(m, 'delta')).toBe('pending')
    // 收敛半：提供方（task-loop 查询监听）上场——下一次任务事件按任务数据对齐
    m.root.on(FORGE_TASK_SETTLEMENTS_QUERY, () =>
      Promise.resolve({
        matches: [{ criterion: '判据 A', met: true }],
        unmatched: [],
      }),
    )
    m.root.emit(FORGE_TASK_SETTLED, {
      projectKey: m.projectKey,
      containerSlug: 'delta',
      taskLocalId: '1',
      result: 'success',
    })
    await tick()
    expect(goalStatusOf(m, 'delta')).toBe('in_progress')
  }, 20_000)

  it('slug 不是 spec 容器：静默跳过——不留警告诊断、零流转事件、发射方不炸', async () => {
    const m = await mountSpec()
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'not-a-spec',
      sessionId: 's-1',
    })
    await tick()
    expect(m.diagLines.some((l) => l.includes('监听体异常'))).toBe(false)
    expect(m.transitioned).toEqual([])
  }, 20_000)

  it('草稿 spec 容器任务被认领（AC-7）：拒绝流转留警告诊断——spec 状态不变、零交接、认领径不炸', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'epsilon', 'draft')
    const appends: SessionAppendTuple[] = []
    m.sessions.set('s-2', {
      session: {
        id: 's-2',
        header: sessionHeader('s-2'),
        append: (type, data) => appends.push([type, data]),
      },
    })
    expect(() =>
      m.root.emit(FORGE_LOOP_STARTED, {
        projectKey: m.projectKey,
        containerSlug: 'epsilon',
        sessionId: 's-2',
      }),
    ).not.toThrow()
    await tick()
    expect(statusOf(m, 'epsilon')).toBe('draft')
    expect(appends).toEqual([])
    expect(m.transitioned).toEqual([])
    expect(m.diagLines.some((l) => l.includes('监听体异常'))).toBe(true)
  }, 20_000)
})

describe('forge 告知事件退订收口（真实 Context——临时拆掉挂接本锚即红）', () => {
  it('插件卸载：退订接入 unmount 收口链——再发射零流转事件、spec 状态不变', async () => {
    const m = await mountSpec()
    seedSpec(m.specServices, m.projectRoot, 'zeta')
    m.sessions.set('s-1', {
      session: {
        id: 's-1',
        header: sessionHeader('s-1'),
        append: () => {},
      },
    })
    const fiber = fibers[fibers.length - 1]!
    await fiber.dispose()
    m.root.emit(FORGE_LOOP_STARTED, {
      projectKey: m.projectKey,
      containerSlug: 'zeta',
      sessionId: 's-1',
    })
    await tick()
    expect(m.transitioned).toEqual([])
    expect(statusOf(m, 'zeta')).toBe('approved')
  }, 20_000)
})
