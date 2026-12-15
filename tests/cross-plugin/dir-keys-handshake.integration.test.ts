// 目录键握手（forge/dir-keys-declared / request / withdrawn）跨插件贯通
// （plugin-interaction-contract-review-remediation 任务 6.1——bug 9fb7496c 握手部分）：
// 真实声明方插件（spec）与真实消费方（task-loop 声明表）装在同一个真实 cordis Context
// （公共夹具 mountPlugins 多方可装载扩展），两种装载顺序各一用例断言登记结果，另加
// 声明方卸载撤回用例（fiber dispose 真实执行 → withdrawn 广播 → 消费方声明表删行）：
//   顺序 A——声明方先装：spec 启动广播 declared 时 task-loop 未装（零接收方丢失）→
//     task-loop 后装，启动 request → spec 补发监听补发 → 声明表收敛；
//   顺序 B——消费方先装：task-loop 先落座（声明表监听在挂）→ spec 启动广播直中监听。
// 登记断言面 = 消费方目录事实：claim persona 的 spec.dir 锚点节（声明表快照唯一源解析
// ——workspaceRoot 取 task-loop resolveWsPathAsync 注入缝）。撤回判据同源：dispose spec
// fiber 后新 claim persona 不含 spec.dir 锚点行；重载 → declared 重播恢复。
// 替身只落进程外装配面（spawn）与生产装配捕获（tool-family）——文件级 vi.mock，
// plugins/task-loop 同名套件同配方；跨插件键零注入。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type {
  DirKeysDeclaredPayload,
  DirKeysEntryLocal,
  DirKeysWithdrawnPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { cleanupTempRoots, mountPlugins, type Mounted } from './assemble.js'

// worker spawn 替身（模块级 mock——进程外装配面；防真实 spawn）
vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

// tool-family 装配捕获（取 task-loop services——claim 面消费；index-assembly 同款 mock）
type ToolFamilyModule =
  typeof import('../../plugins/task-loop/host/assembly/tool-family.js')
/** tool-family 装配 deps.services（claim 面消费域） */
type ToolFamilyServices = Parameters<
  ToolFamilyModule['assembleTaskLoopToolFamily']
>[0]['services']
const familyCapture = vi.hoisted(() => ({
  services: undefined as ToolFamilyServices | undefined,
}))
vi.mock(
  '../../plugins/task-loop/host/assembly/tool-family.js',
  async (importOriginal) => {
    const mod =
      await importOriginal<
        typeof import('../../plugins/task-loop/host/assembly/tool-family.js')
      >()
    return {
      ...mod,
      assembleTaskLoopToolFamily: (
        deps: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
      ) => {
        familyCapture.services = deps.services
        return mod.assembleTaskLoopToolFamily(deps)
      },
    }
  },
)

const tempTaskHomes: string[] = []
afterEach(() => {
  cleanupTempRoots()
  for (const dir of tempTaskHomes.splice(0)) {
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

function tmpTaskHome(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `dirkeys-tasks-home-${label}-`))
  tempTaskHomes.push(dir)
  return dir
}

type TasksServices = {
  tasks: {
    addTask(input: {
      acceptanceCriteria: ['验收判据']
      projectKey: string
      slug: string
      title: string
      type: string
    }): Promise<{ localId: string }>
    claimTask(input: {
      projectKey: string
      sessionId: string
      taskRef: { slug: string; localId: string }
    }): Promise<{ persona: string }>
  }
}

/** 被测工作区 seed（spec.dir 锚点节在盘探测前置——{ws}/.forge/specs/{slug} 在盘才入锚清单） */
function seedSpecDir(ws: string, slug: string): void {
  mkdirSync(join(ws, '.forge', 'specs', slug), { recursive: true })
  writeFileSync(join(ws, '.forge', 'specs', slug, 'spec.md'), '# s\n', 'utf8')
}

/** claim 一单取 persona（task-loop services 域面——声明表快照消费的既有锚点节路径） */
async function claimPersona(m: Mounted, sessionId: string): Promise<string> {
  const services = familyCapture.services as TasksServices
  const added = await services.tasks.addTask({
    acceptanceCriteria: ['验收判据'],
    projectKey: 'proj-key',
    slug: 'alpha',
    title: 't',
    type: 'coding-feature',
  })
  const claimed = await services.tasks.claimTask({
    projectKey: 'proj-key',
    sessionId,
    taskRef: { slug: 'alpha', localId: added.localId },
  })
  return claimed.persona
}

/**
 * ws 根解析 holder（mountPlugins 返回前 root 未定——延后装时经 holder 闭合注入）+
 * tasksHome（containerDirOf 源——缺席即 persona 锚点节零追加，锚点断言面前置）。
 */
function loopFaces(label: string) {
  const holder: { root?: string } = {}
  return {
    holder,
    taskLoopConfig: {
      tasksHome: tmpTaskHome(label),
      resolveWsPath: (): string => holder.root ?? '',
      resolveWsPathAsync: async (): Promise<string> => {
        if (holder.root === undefined) throw new Error('holder.root 未接线')
        return holder.root
      },
    },
  }
}

describe('目录键握手跨插件贯通（真实插件同一 cordis ctx——两装载顺序与卸载撤回）', () => {
  it('顺序 A——声明方先装：启动广播零接收方丢失 → task-loop 后装启动 request → spec 补发收敛（persona 锚点含 spec.dir）', async () => {
    const ws = loopFaces('a')
    // spec 即装（声明方先落座）、task-loop 延后（消费方后落座）
    const m = await mountPlugins({
      taskLoopInstall: 'deferred',
      taskLoopConfig: ws.taskLoopConfig,
    })
    try {
      ws.holder.root = m.root
      await m.mountTaskLoopLater!()
      seedSpecDir(m.root, 'alpha')
      const persona = await claimPersona(m, 's-a1')
      expect(persona).toContain(join(m.root, '.forge', 'specs', 'alpha'))
    } finally {
      await m.dispose()
    }
  })

  it('顺序 B——消费方先装：task-loop 先落座（声明表监听在挂）→ spec 启动广播直中监听（persona 锚点同样含 spec.dir）', async () => {
    const ws = loopFaces('b')
    const m = await mountPlugins({
      specInstall: 'deferred',
      taskLoopInstall: 'deferred',
      taskLoopConfig: ws.taskLoopConfig,
    })
    try {
      ws.holder.root = m.root
      await m.mountTaskLoopLater!()
      await m.mountSpecLater!()
      seedSpecDir(m.root, 'alpha')
      const persona = await claimPersona(m, 's-b1')
      expect(persona).toContain(join(m.root, '.forge', 'specs', 'alpha'))
    } finally {
      await m.dispose()
    }
  })

  it('卸载撤回：dispose spec fiber（withdrawn 真实广播）→ 消费方目录事实不再含该声明方；重载恢复', async () => {
    const ws = loopFaces('w')
    const m = await mountPlugins({
      specInstall: 'deferred',
      taskLoopInstall: 'deferred',
      taskLoopConfig: ws.taskLoopConfig,
    })
    try {
      ws.holder.root = m.root
      await m.mountTaskLoopLater!()
      const specFiber = await m.mountSpecLater!()
      seedSpecDir(m.root, 'alpha')
      // 撤回前：声明表在案，persona 锚点解析 spec.dir
      expect(await claimPersona(m, 's-w1')).toContain(
        join(m.root, '.forge', 'specs', 'alpha'),
      )
      // 真实卸载：fiber.dispose() 执行声明方卸载函数 → withdrawn 广播 → 声明表删行
      await specFiber.dispose()
      await new Promise((r) => setTimeout(r, 0))
      expect(await claimPersona(m, 's-w2')).not.toContain('spec.dir——')
      // 撤回-重载闭环：重载 spec → declared 重播 → 条目恢复
      await m.mountSpecLater!()
      expect(await claimPersona(m, 's-w3')).toContain(
        join(m.root, '.forge', 'specs', 'alpha'),
      )
    } finally {
      await m.dispose()
    }
  })

  it('载荷类型钉（cordis 同进程引用传递——载荷形状类型单源 pin）', () => {
    expectTypeOf<DirKeysDeclaredPayload['declarer']>().toEqualTypeOf<string>()
    expectTypeOf<DirKeysDeclaredPayload['entries']>().toEqualTypeOf<
      Record<string, DirKeysEntryLocal>
    >()
    expectTypeOf<DirKeysWithdrawnPayload['declarer']>().toEqualTypeOf<string>()
  })
})
