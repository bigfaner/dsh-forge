// 专家档案握手（forge/expert-root-declared ↔ forge/expert-roots-request）跨插件贯通
// （plugin-interaction-contract-review-remediation 任务 6.1——bug 9fb7496c 握手部分）：
// 真实声明方插件（spec、task-loop）与真实消费方（expert-squad）装在同一个真实 cordis
// Context（公共夹具 mountPlugins 多方可装载扩展），两种装载顺序各一用例，断言登记结果：
//   顺序 A——声明方先装：spec/task-loop 启动广播 declared 时 expert-squad 未装（emit 零
//     接收方）→ expert-squad 后装，启动广播 request → 声明方补发监听幂等补发 → registry 收敛；
//   顺序 B——消费方先装：expert-squad 先落座（登记监听已挂）→ 声明方启动广播直中监听。
// 断言面 = experts 服务 registry（官方 reflect.provide('experts') 捕获口）：条目
// instanceId = `@dsh-forge/<包名>#键`（插件名登记证据）+ sourcePath 落随包 experts/ 目录
// （目录登记证据）。forge 声明方不进本 ctx（其 INV-3 互斥守卫与成员并立 loud-fail——
// expert-roots-handshake-cordis.integration.test.ts 同因，声明面由该套件承担）。
// 替身只落官方服务面假体（夹具统一提供），跨插件键零注入。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupTempRoots, mountPlugins } from './assemble.js'

// 声明方包名与随包名册代表键（roster 键集基数归各插件包自己的装配序测试钉；
// spec 名册 6 键 = plugins/spec/experts/ 六档，本处按基数钉登记完整性）
const SPEC_PACKAGE = '@dsh-forge/spec'
const TASK_LOOP_PACKAGE = '@dsh-forge/task-loop'
const SPEC_ROSTER_SIZE = 6
const SPEC_PROBE_KEY = 'test-master'
const TASK_LOOP_PROBE_KEY = 'test-script-author'

const tempHomes: string[] = []
let savedDshHome: string | undefined

afterEach(() => {
  if (savedDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedDshHome
  savedDshHome = undefined
  cleanupTempRoots()
  for (const dir of tempHomes.splice(0)) {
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

/** DSH_HOME 隔离（expert-squad user 层专家目录不落真实数据） */
function isolateDshHome(): void {
  const dir = mkdtempSync(join(tmpdir(), 'expert-roots-dsh-home-'))
  tempHomes.push(dir)
  savedDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
}

async function pollUntil(probe: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 8000
  for (;;) {
    if (probe()) return
    if (Date.now() > deadline)
      throw new Error(`等待超时：${what}（registry 换代链未收敛）`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

function entriesOfPackage(
  m: Awaited<ReturnType<typeof mountPlugins>>,
  pkg: string,
): { instanceId: string; sourcePath?: string }[] {
  return m.experts!()
    .list({ includeDisabled: true })
    .filter((e) => e.instanceId.startsWith(`${pkg}#`))
}

/** 登记结果断言：spec 与 task-loop 两声明方的 (插件名, 目录) 条目整册在案 */
function expectRegistered(m: Awaited<ReturnType<typeof mountPlugins>>): void {
  const specEntries = entriesOfPackage(m, SPEC_PACKAGE)
  expect(specEntries, 'spec 随包名册整目录登记（6 键）').toHaveLength(
    SPEC_ROSTER_SIZE,
  )
  const probe = specEntries.find(
    (e) => e.instanceId === `${SPEC_PACKAGE}#${SPEC_PROBE_KEY}`,
  )
  expect(probe, 'spec 代表键登记在案').toBeInstanceOf(Object)
  expect(probe!.sourcePath?.replace(/\\/g, '/')).toContain(
    '/plugins/spec/experts/',
  )
  const loopEntries = entriesOfPackage(m, TASK_LOOP_PACKAGE)
  const loopProbe = loopEntries.find(
    (e) => e.instanceId === `${TASK_LOOP_PACKAGE}#${TASK_LOOP_PROBE_KEY}`,
  )
  expect(loopProbe, 'task-loop 代表键登记在案').toBeInstanceOf(Object)
  expect(loopProbe!.sourcePath?.replace(/\\/g, '/')).toContain(
    '/plugins/task-loop/experts/',
  )
}

describe('专家档案握手跨插件贯通（真实插件同一 cordis ctx——两装载顺序）', () => {
  it('顺序 A——声明方先装：启动广播零接收方丢失 → expert-squad 后装启动 request → 声明方补发收敛', async () => {
    isolateDshHome()
    // spec + task-loop 即装（声明方先落座），expert-squad 延后经 mountPartyLater 装
    const m = await mountPlugins({ deferredParties: ['expertSquad'] })
    try {
      expect(m.fibers.expertSquad).toBeUndefined()
      await m.mountPartyLater!('expertSquad')
      expect(m.fibers.expertSquad).toBeInstanceOf(Object)
      await pollUntil(
        () => entriesOfPackage(m, TASK_LOOP_PACKAGE).length > 0,
        '声明收敛（registry 换代可见）',
      )
      expectRegistered(m)
    } finally {
      await m.dispose()
    }
  })

  it('顺序 B——消费方先装：expert-squad 先落座（登记监听在挂）→ 声明方启动广播直中监听', async () => {
    isolateDshHome()
    // spec 与 task-loop 均延后——expert-squad 先于一切声明方落座
    const m = await mountPlugins({
      specInstall: 'deferred',
      taskLoopInstall: 'deferred',
      deferredParties: ['expertSquad'],
    })
    try {
      expect(m.fibers.spec).toBeUndefined()
      await m.mountPartyLater!('expertSquad')
      await m.mountSpecLater!()
      await m.mountTaskLoopLater!()
      await pollUntil(
        () => entriesOfPackage(m, TASK_LOOP_PACKAGE).length > 0,
        '声明收敛（registry 换代可见）',
      )
      expectRegistered(m)
    } finally {
      await m.dispose()
    }
  })
})
