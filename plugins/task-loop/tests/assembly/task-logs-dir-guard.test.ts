// 任务日志目录三口径同源把守（两套口径收口 RED 锚）：
// ① worker 简报锚点（renderWorkerContext → taskLogsDirOf）
// ② 回收钩子注入（tool-family taskLogsDir → taskLogsDirOf；与 forgeResolvePath(taskLogs)
// 的注册侧 taskLogsDirOf(join(taskHome,'logs',slug,localId)) 形状逐字节等价——
// plugins/project 侧自有 anchors.test.ts 把守，本件把守 task-loop 三处一致）
// ③ 事故台账缺省目录（incident-log → taskLogsDirOf）
// 任一处改用别的派生（例如回退 <ws>/.forge/task-logs/ 或 <slug>-<localId> 拼接）即红。
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  FORGE_BASE_DIR_ENTRIES,
  resolveForgeDirs,
  type ForgeDirEntry,
  type ForgeDirs,
} from '@dsh-forge/lib-path'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import {
  assembleTaskLoopServices,
  createDefaultResolveWorkerContext,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'
import type {
  HostCtxFace,
  HostEventPayload,
  HostEventResult,
} from '../../host/faces.js'
import taskLoopPlugin from '../../host/index.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'
import { taskLogsDirOf } from '../../host/domain/tasks/task-logs-dir.js'
import { renderWorkerContext } from '../../host/domain/tasks/worker-context.js'
// 跨插件契约锚（仅测试面——host 代码零跨插件 import）：spec 声明正本充当宿主声明面替身
import { SPEC_DIR_ENTRIES } from '../../../spec/host/forge-dir-entries.js'

const HERE = dirname(fileURLToPath(import.meta.url))

/** 域装配捕获（forgeTasks 具名服务 provide退役后，测试侧组合根经
 * assembleTaskLoopServices 包装捕获插件装配产物，替代原 reflect 键取面；直通原实现） */
const assemblyCapture = vi.hoisted(() => ({
  last: undefined as TaskLoopAssembly | undefined,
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

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** 声明行装配（source + 条目集——ForgeDirDeclaration 同形；声明表快照行同形） */
function row(source: string, entries: Partial<ForgeDirs>): ForgeDirDeclaration {
  return { source, entries }
}

describe('taskLogsDirOf（任务目录派生单点）', () => {
  it('= join(containerDir, slug, localId)（注册侧 forge_resolve_path(task_loop.task_dir) 同形）', () => {
    expect(taskLogsDirOf('T:\\home\\c@deadbeef', 'feat-x', '2.1')).toBe(
      join('T:\\home\\c@deadbeef', 'feat-x', '2.1'),
    )
    expect(taskLogsDirOf('T:\\home\\c', 's', '1')).toBe('T:\\home\\c\\s\\1')
  })
})

describe('worker 简报锚点与钩子运行时目录同径（bug 26dff330 AC）', () => {
  const containerDir = join('T:', 'home', 'c@deadbeef')
  const expected = taskLogsDirOf(containerDir, 'feat-x', '2.1')

  it('renderWorkerContext 锚点段携带的 task_loop.task_dir 绝对路径 = taskLogsDirOf 产物', () => {
    const block = renderWorkerContext({
      forgeDir: '',
      containerDir,
      localId: '2.1',
      source: { slug: 'feat-x' },
    })
    // 取 task_loop.task_dir 段的首个绝对路径行
    const seg = block.slice(block.indexOf('task_loop.task_dir——'))
    const pathLine = /`([^`]+)`/.exec(seg.slice(seg.indexOf('`')))?.[1] ?? ''
    expect(pathLine).toBe(`${expected}\\`)
  })

  it('装配产物 containerDirOf = {tasksHome}/{projectKey}（worker 锚点与钩子共消费同一派生）', () => {
    const tasksHome = mkdtempSync(join(tmpdir(), 'task-loop-logs-guard-'))
    const services = assembleTaskLoopServices({
      home: join(tmpdir(), 'task-loop-logs-guard-db'),
      dbFile: ':memory:',
      tasksHome,
    })!
    expect(services.containerDirOf).not.toBeUndefined()
    expect(services.containerDirOf!('proj-key')).toBe(
      join(tasksHome, 'proj-key'),
    )
    services.dispose()
  })

  it('createDefaultResolveWorkerContext：调用即建目录（mkdirRecursive 在盘）+ 锚点含同径绝对路径', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-logs-guard-ctx'))
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => '',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    const dir = taskLogsDirOf(container, 'feat-x', '3.0')
    expect(existsSync(dir) && isDir(dir)).toBe(true)
    expect(text).toContain(`${dir}\\`)
  })
})

describe('worker 规格目录经注册表 spec.dir 解析（forge-dirs-unification §2.3 AC——键归 plugins/spec 声明）', () => {
  const ws = mkdtempSync(join(tmpdir(), 'task-loop-spec-ws-'))

  it('renderWorkerContext 消费 specDir 入参（注册表解析产物）；缺席 = 锚点规格段省略，零自拼', () => {
    const specDir = join(ws, '.forge', 'specs', 'feat-x')
    mkdirSync(specDir, { recursive: true }) // 锚点段为在盘 fail-soft 探测——先落盘再断言
    const withSpec = renderWorkerContext({
      forgeDir: join(ws, '.forge', 'docs'),
      containerDir: 'T:\\c',
      localId: '1',
      source: { slug: 'feat-x' },
      specDir,
    })
    expect(withSpec).toContain('spec.dir——')
    expect(withSpec).toContain(`${specDir}\\`)
    const withoutSpec = renderWorkerContext({
      forgeDir: join(ws, '.forge', 'docs'),
      containerDir: 'T:\\c',
      localId: '1',
      source: { slug: 'feat-x' },
    })
    expect(withoutSpec).not.toContain('spec.dir——')
    expect(withoutSpec).toContain('task_loop.task_dir——')
  })

  it('createDefaultResolveWorkerContext 经声明表快照 + 注册表解析规格目录（spec 声明 + 基座合并同源）', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-reg-'))
    mkdirSync(join(ws, '.forge', 'specs', 'feat-x'), { recursive: true }) // 在盘探测前置
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: () => [row('dirKeys.spec', SPEC_DIR_ENTRIES)],
      dshHome: 'T:\\dsh-home',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    // 注册表 spec.dir = join(workspaceRoot/.forge, 'specs', slug)——非 task-loop 自拼
    expect(text).toContain(`${join(ws, '.forge', 'specs', 'feat-x')}\\`)
  })

  it('spec 插件未声明 spec.dir = 规格段省略（未装载即缺席——不自拼、不回落基座）+ warn 留痕', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-undeclared-'))
    mkdirSync(join(ws, '.forge', 'specs', 'feat-x'), { recursive: true }) // 规格目录在盘也不出锚（键缺席即省略）
    const diag: Array<{ line: string; level?: string }> = []
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: () => [], // 零声明（声明表空——未装载即缺席语义）
      dshHome: 'T:\\dsh-home',
      diag: (line, level) => diag.push({ line, level }),
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    expect(text).not.toContain('spec.dir——')
    expect(text).toContain('task_loop.task_dir——') // 其余锚不变
    expect(
      diag.some(
        (d) =>
          d.level === 'warn' &&
          d.line.includes('spec.dir') &&
          d.line.includes('未被任何声明方提供'),
      ),
    ).toBe(true)
  })

  it('其它插件的键依赖闭包外目录键时不牵连（task_loop.* 依赖 project.runtime_dir——project 条目不在拉取集内，规格目录仍解析）', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-closure-'))
    mkdirSync(join(ws, '.forge', 'specs', 'feat-x'), { recursive: true })
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: () => [
        row('dirKeys.spec', SPEC_DIR_ENTRIES),
        row('dirKeys.task_loop', {
          'task_loop.runtime_dir': {
            description: 'x',
            deps: ['project.runtime_dir'] as const,
            params: ['slug'] as const,
            resolve: () => 'x',
          },
        }),
      ],
      dshHome: 'T:\\dsh-home',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    expect(text).toContain(`${join(ws, '.forge', 'specs', 'feat-x')}\\`)
  })

  it('正式装配入口行为级接线（host/index.ts）：dirKeys 声明经握手事件落声明表（删 index.ts declarationsOf 缺省注入即红）', async () => {
    const wsEntry = mkdtempSync(join(tmpdir(), 'task-loop-spec-entry-'))
    mkdirSync(join(wsEntry, '.forge', 'specs', 'feat-x'), { recursive: true })
    const tasksHome = mkdtempSync(join(tmpdir(), 'task-loop-spec-entry-home-'))
    // project 端口替身（生产 resolveWsPathAsync 消费面经 project-ports 查询现取：
    // 快照 'forge.projects' 端口 getProject.wsPath 供 ws 根）
    const serial = (
      event: string,
      _payload: HostEventPayload,
    ): HostEventResult =>
      Promise.resolve(
        event === FORGE_PROJECT_PORTS_QUERY
          ? {
              'forge.projects': {
                getProject: async () => ({ wsPath: wsEntry }),
              },
            }
          : undefined,
      )
    // dirKeys 握手事件面替身（声明表经 declared/request/withdrawn 事件维护）
    const listeners = new Map<
      string,
      Set<(payload: HostEventPayload) => HostEventResult>
    >()
    const emitted: { event: string; payload: HostEventPayload }[] = []
    const ctx: HostCtxFace = {
      ...necessarySeamsStub(),
      on: (
        event: string,
        handler: (payload: HostEventPayload) => HostEventResult,
      ) => {
        const set = listeners.get(event) ?? new Set()
        set.add(handler)
        listeners.set(event, set)
        return () => {}
      },
      emit: (event: string, payload: HostEventPayload) => {
        emitted.push({ event, payload })
        return undefined
      },
      serial,
      tools: { register: () => () => {} },
    }
    const dispose = taskLoopPlugin(ctx, {
      home: join(tmpdir(), 'task-loop-spec-entry-db'),
      dbFile: ':memory:',
      tasksHome,
      resolveWsPath: () => wsEntry,
      diag: () => {},
    })
    // 消费方启动请求广播锚（声明方先装顺序的收敛径——启动时 emitForgeDirKeysRequest）
    expect(emitted.some((e) => e.event === 'forge/dir-keys-request')).toBe(true)
    // spec 插件声明经 declared 事件落声明表（生产 = 声明方广播；此处测试侧直注载荷）
    for (const handler of listeners.get('forge/dir-keys-declared') ?? [])
      handler({
        declarer: '@dsh-forge/spec',
        entries: SPEC_DIR_ENTRIES,
      })
    const tasks = assemblyCapture.last!.tasks
    const added = await tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey: 'proj-key',
      slug: 'feat-x',
      title: 't',
      type: 'coding-feature',
    })
    const claimed = await tasks.claimTask({
      projectKey: 'proj-key',
      sessionId: 's-1',
      taskRef: { slug: 'feat-x', localId: added.localId },
    })
    // 声明表行为锚：生产装配（index.ts declarationsOf 缺省注入声明表快照）下 claim 消费
    // 表内 spec 声明——spec.dir 经注册表解析进 worker persona
    expect(claimed.persona).toContain(
      `${join(wsEntry, '.forge', 'specs', 'feat-x')}\\`,
    )
    dispose()
  })

  it('resolveWorkerContext 期间现取声明表快照（spy 每消费点现查——零缓存，AGENTS 1.6），规格目录 = 注册表解析值（非自拼——§2.3）', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-spy-'))
    mkdirSync(join(ws, '.forge', 'specs', 'feat-x'), { recursive: true }) // 在盘探测前置
    const snapshotSpy = vi.fn(() => [row('dirKeys.spec', SPEC_DIR_ENTRIES)])
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: snapshotSpy,
      dshHome: 'T:\\dsh-home',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    // 拉缝行为锚：resolveWorkerContext 期间现取声明表快照——
    // 反射枚举默认源已拆除，改回枚举/缓存快照 = 本断言红
    expect(snapshotSpy).toHaveBeenCalled()
    // 值锚：规格目录 = 注册表 resolveForgeDirs 解析值（同一合并事实在测试侧独立复算）
    const registry = resolveForgeDirs(
      [
        { source: 'forge.base', entries: FORGE_BASE_DIR_ENTRIES },
        { source: 'dirKeys.spec', entries: SPEC_DIR_ENTRIES },
      ],
      { dshHome: 'T:\\dsh-home', projectRoot: ws, workspaceRoot: ws },
      { slug: 'feat-x' },
    )
    expect(text).toContain(`${registry['spec.dir']}\\`)
  })

  it('声明表缺席（declarationsOf 未注入）= spec.dir 未声明，规格段省略（规格目录在盘亦不出锚——未装载即缺席；运行时目录双锚恒出）', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-absent-'))
    const wsOnDisk = mkdtempSync(join(tmpdir(), 'task-loop-spec-ws-ondisk-'))
    mkdirSync(join(wsOnDisk, '.forge', 'specs', 'feat-x'), { recursive: true })
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => wsOnDisk,
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    // 无反射面即无 spec 声明——不自拼回落（可失败：改回基座自拼 = 此红）
    expect(text).not.toContain('spec.dir——')
    expect(text).toContain('task_loop.runtime_dir——')
    expect(text).toContain('task_loop.task_dir——')
  })

  it('两个声明方同名键 spec.dir → warn 诊断点名两个声明方（bug fb3777a4——拉取缝不静默后到者胜）', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-collide-'))
    const okEntry: ForgeDirEntry<['workspaceRoot'], ['slug']> = {
      description: 'x',
      deps: ['workspaceRoot'],
      params: ['slug'],
      resolve: () => 'x',
    }
    const diag: Array<{ line: string; level?: string }> = []
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: () => [
        row('dirKeys.alpha', { 'spec.dir': okEntry }),
        row('dirKeys.beta', { 'spec.dir': okEntry }),
      ],
      dshHome: 'T:\\dsh-home',
      diag: (line, level) => diag.push({ line, level }),
    })
    await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    // Spec §2.2 同口径（project 侧 anchors.ts）：撞名报错并点名两个声明方，不取先到/后到者
    expect(
      diag.filter(
        (d) =>
          d.level === 'warn' &&
          d.line.includes('dirKeys.alpha') &&
          d.line.includes('dirKeys.beta'),
      ),
      '撞名 warn 点名两个声明方',
    ).toHaveLength(1)
  })

  it('dirKeys 声明逐条形状校验（lib/path 单源——bug 32532117）：坏形状跳过 + warn 诊断；forge.* 保留名拒绝', async () => {
    const container = mkdtempSync(join(tmpdir(), 'task-loop-spec-shape-'))
    mkdirSync(join(ws, '.forge', 'specs', 'feat-x'), { recursive: true })
    const diag: Array<{ line: string; level?: string }> = []
    const knowledgeDecl: ForgeDirDeclaration = {
      source: 'dirKeys.knowledge',
      entries: {},
    }
    Object.assign(knowledgeDecl.entries, {
      'forge.custom': {
        description: 'x',
        deps: ['workspaceRoot'],
        resolve: () => 'x',
      },
      'bad.resolve': {
        description: 'x',
        deps: ['workspaceRoot'],
        resolve: 42,
      },
    })
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => container,
      resolveWsPath: () => ws,
      declarationsOf: () => [
        row('dirKeys.spec', SPEC_DIR_ENTRIES),
        knowledgeDecl,
      ],
      dshHome: 'T:\\dsh-home',
      diag: (line, level) => diag.push({ line, level }),
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '3.0')
    // 坏形状声明方零贡献不牵连——规格段由 spec 声明经注册表解析（锚在盘，不缺席）
    expect(text).toContain(`${join(ws, '.forge', 'specs', 'feat-x')}\\`)
    // 诊断留痕：保留名与坏形状各自 warn（不静默——AGENTS §7）
    expect(
      diag.some(
        (d) =>
          d.level === 'warn' &&
          d.line.includes('forge.custom') &&
          d.line.includes('保留命名空间'),
      ),
    ).toBe(true)
    expect(
      diag.some((d) => d.level === 'warn' && d.line.includes('bad.resolve')),
    ).toBe(true)
  })
})

describe('消费位源码钉（改用别的派生即红）', () => {
  const readHost = (rel: string): string =>
    readFileSync(join(HERE, '..', '..', 'host', rel), 'utf-8')

  it('回收钩子 taskLogsDir 注入消费 taskLogsDirOf（tool-family.ts）', () => {
    // 空白无关匹配（prettier 可把箭头体拆行——只钉委派语义，不钉换行排版）
    expect(readHost(join('assembly', 'tool-family.ts'))).toMatch(
      /taskLogsDir:\s*\(containerDir,\s*slug,\s*localId\)\s*=>\s*taskLogsDirOf\(containerDir,\s*slug,\s*localId\)/s,
    )
  })

  it('worker 锚点节消费 taskLogsDirOf（worker-context.ts）', () => {
    expect(readHost(join('domain', 'tasks', 'worker-context.ts'))).toContain(
      'taskLogsDirOf(containerDir',
    )
  })

  it("worker 规格目录不再自行拼接（join(...'specs'...) 自拼退役——经 specDir 入参）", () => {
    expect(
      readHost(join('domain', 'tasks', 'worker-context.ts')),
    ).not.toContain(`"specs"`)
  })

  it('事故台账缺省目录消费 taskLogsDirOf（incident-log.ts）', () => {
    expect(readHost(join('notify', 'incident-log.ts'))).toContain(
      'taskLogsDirOf(taskHome, slug, taskKey)',
    )
  })

  it('挂起通知材料路径消费 taskLogsDirOf（driver.ts——join(containerDir, localId) 自拼退役即红）', () => {
    const driver = readHost(join('loop', 'driver.ts'))
    expect(driver).toContain(
      'taskLogsDirOf(containerDir, task.slug, task.localId)',
    )
    expect(driver).not.toMatch(/join\(containerDir,\s*task\.localId\)/)
  })

  it('worker 规格目录经注册表解析缝（default-assembly.ts 消费 resolveSpecDirViaRegistry——自拼退役，改回 join 自拼即红）', () => {
    const assembly = readHost(join('assembly', 'default-assembly.ts'))
    expect(assembly).toContain('resolveSpecDirViaRegistry')
    expect(assembly).not.toContain('"specs", source.slug')
  })

  it('worker 规格目录声明表生产接线（index.ts declarationsOf 缺省注入声明表快照——删注入行即红）', () => {
    // 空白无关匹配（prettier 可把属性值拆行——只钉注入行语义，不钉换行排版）
    expect(readHost('index.ts')).toMatch(
      /declarationsOf:\s*config\.declarationsOf\s*\?\?/s,
    )
  })

  it('反射枚举默认源已拆除（default-assembly 零 dirKeys.* 枚举分支——bug def63c1e，改回枚举即红）', () => {
    const assembly = readHost(join('assembly', 'default-assembly.ts'))
    expect(assembly).not.toContain(`startsWith('dirKeys.')`)
    expect(assembly).not.toContain('reflect.props')
  })
})
