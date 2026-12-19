// 接线点③ · 重启不可续跑的停链（真实装配灰盒，host.md §5 改读投影）：
// 真实域服务进程内组装（':memory:' db + 临时 tasksHome），dispatch.jsonl 直写 loop-state
// timeout 行 → reconcile 重建径 → onRebuildAbnormalEnd 通报 → headOnly stopChain 写
// action=stopped 编排事件（reason=restart-unresumable）。链头由投影 done 推导（AC 三.19/
// 三.20——检查点读面退出停链判定）；真实检查点域库保留，承担 retro-done 落库到通报的
// 触发链路（链外角色）；会话 append 用事件 spy（替身只落测试目录）。
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import { forgeLogFileOf } from '../../host/events/log-listener.js'
import { createLoopRegistry } from '../../host/loop/registry.js'
import {
  createStopChain,
  type LoopAbnormalEndInfo,
  type StopChainDeps,
} from '../../host/schedule/chain.js'
import type { ForgeScheduleState } from '../../host/schedule/projection.js'
import type { ForgeScheduleEventPayload } from '@dsh-forge/lib-api/dto/forge'

const WS = 'Z:\\project\\rebuild-stop-demo'
const PROJECT_KEY = deriveDirName(WS)
const OWNER = 'sess-owner'
const SLUG = 'rebuild-stop-a'
const NEXT = 'rebuild-stop-b'

interface Recorded {
  readonly slug: string
  readonly projectKey: string
  readonly ownerSessionId: string
}

function tempRoot(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

/** 装配组合根（真实域服务 + 注入 registry 缝 + onRebuildAbnormalEnd 捕获） */
function build(onRebuildAbnormalEnd?: (info: Recorded) => void): {
  services: TaskLoopAssembly
  containerDir: string
} {
  const tasksHome = tempRoot('task-loop-rebuild-stop-')
  const registry = createLoopRegistry()
  const services = assembleTaskLoopServices({
    home: tempRoot('task-loop-rebuild-stop-home-'),
    dbFile: ':memory:',
    tasksHome,
    registry,
    resolveWsPath: () => WS,
    ...(onRebuildAbnormalEnd !== undefined ? { onRebuildAbnormalEnd } : {}),
  })!
  return { services, containerDir: join(tasksHome, PROJECT_KEY) }
}

interface LoopStateLinePayload {
  verb: string
  scenario: string
  status: string
  ownerSessionId: string
  takeoverSessions: readonly string[]
}

function writeLoopState(
  containerDir: string,
  slug: string,
  ts: number,
  payload: LoopStateLinePayload,
): void {
  const file = forgeLogFileOf(containerDir, slug)
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(
    file,
    `${JSON.stringify({ ts, sessionId: OWNER, slug, type: 'loop-state', payload: { contextSlug: slug, ...payload } })}\n`,
    'utf8',
  )
}

async function seedContainer(
  services: TaskLoopAssembly,
  slug: string,
): Promise<void> {
  await services.tasks.addTask({
    acceptanceCriteria: ['验收判据'],
    projectKey: PROJECT_KEY,
    slug,
    title: '任务',
  })
}

/** retro-done 检查点落行（真实域库——append-only 唯一写径；落行结局不入断言面） */
async function appendRetroDone(
  services: TaskLoopAssembly,
  slug: string,
): Promise<void> {
  await services.checkpoints.appendCheckpoint({
    projectKey: PROJECT_KEY,
    containerSlug: slug,
    mark: 'retro-done',
    baseCommitHash: 'base-1',
    snapshots: {
      tasksTotal: 0,
      commitsTotal: 0,
      fixesTotal: 0,
      evidenceDebtsTotal: 0,
    },
  })
}

/** headOnly stopChain 组装（同 index.ts 装配闭包形态——投影句柄替身（含 done）+ 事件 spy 会话） */
function stopChainHarness(state: ForgeScheduleState): {
  deps: StopChainDeps
  events: Array<{ type: string; data: ForgeScheduleEventPayload }>
} {
  const events: Array<{ type: string; data: ForgeScheduleEventPayload }> = []
  const session = {
    id: OWNER,
    header: {},
    append: (type: string, data: ForgeScheduleEventPayload) => {
      events.push({ type, data })
    },
  }
  const deps: StopChainDeps = {
    chainOf: () => ({ stateOf: () => state }),
    sessionAnchorOf: () => session,
    headOnly: true,
  }
  return { deps, events }
}

function abnormalEndInfo(): LoopAbnormalEndInfo {
  return {
    slug: SLUG,
    reason: 'restart-unresumable',
    ownerSessionId: OWNER,
    projectKey: PROJECT_KEY,
  }
}

describe('重启不可续跑的停链（真实装配 + headOnly stopChain 集成）', () => {
  it('链头容器 timeout 重建（链 [SLUG, NEXT] open，done 空）→ 通报 + 写 stopped（reason=restart-unresumable）', async () => {
    const seen: Recorded[] = []
    const { services, containerDir } = build((info) => seen.push(info))
    await seedContainer(services, SLUG)
    await seedContainer(services, NEXT)
    writeLoopState(containerDir, SLUG, 1000, {
      verb: 'timeout',
      scenario: 'loop/timeout',
      status: '',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await services.ensureRebuilt()
    // 重建确实落了等待处理登记 + 通报带齐取数三元组
    expect(services.registry.awaitingBySlug(SLUG)).toBeInstanceOf(Object)
    expect(seen).toEqual([
      { slug: SLUG, projectKey: PROJECT_KEY, ownerSessionId: OWNER },
    ])
    // 通报 → 装配同款 headOnly stopChain（链头由投影 done 推导：done 空 → 链头 SLUG）
    const { deps, events } = stopChainHarness({
      chainId: 'chain-rebuild-1',
      slugs: [SLUG, NEXT],
      done: [],
      open: true,
    })
    createStopChain(deps)(abnormalEndInfo())
    expect(events).toEqual([
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-rebuild-1',
          slugs: [SLUG, NEXT],
          reason: 'restart-unresumable',
        },
      },
    ])
    services.dispose()
  })

  it('suspend 重建不通报（挂起等人不算结束）→ 零通报', async () => {
    const seen: Recorded[] = []
    const { services, containerDir } = build((info) => seen.push(info))
    await seedContainer(services, SLUG)
    writeLoopState(containerDir, SLUG, 2000, {
      verb: 'suspend',
      scenario: 'loop/blocked-pool',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await services.ensureRebuilt()
    expect(seen).toEqual([])
    services.dispose()
  })

  it('链头已推进（done=[SLUG]，head=NEXT）：NEXT 的 timeout 重建通报后照写 stopped；非链头 SLUG 零停链', async () => {
    const seen: Recorded[] = []
    const { services, containerDir } = build((info) => seen.push(info))
    await seedContainer(services, SLUG)
    await seedContainer(services, NEXT)
    // 链头 SLUG 已收口（落行驱动真实通报链路），投影 done 记 SLUG，链头推进到 NEXT；重建的是 NEXT 的 timeout 终态
    await appendRetroDone(services, SLUG)
    writeLoopState(containerDir, NEXT, 4000, {
      verb: 'timeout',
      scenario: 'loop/timeout',
      status: '',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await services.ensureRebuilt()
    expect(services.registry.awaitingBySlug(NEXT)).toBeInstanceOf(Object)
    expect(seen).toEqual([
      { slug: NEXT, projectKey: PROJECT_KEY, ownerSessionId: OWNER },
    ])
    const { deps, events } = stopChainHarness({
      chainId: 'chain-rebuild-3',
      slugs: [SLUG, NEXT],
      done: [SLUG],
      open: true,
    })
    // 链头 NEXT：headOnly 门命中照写
    createStopChain(deps)({
      slug: NEXT,
      reason: 'restart-unresumable',
      ownerSessionId: OWNER,
      projectKey: PROJECT_KEY,
    })
    expect(events).toEqual([
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-rebuild-3',
          slugs: [SLUG, NEXT],
          reason: 'restart-unresumable',
        },
      },
    ])
    // 非链头 SLUG（已收口节点）：零停链不重复写
    createStopChain(deps)({
      slug: SLUG,
      reason: 'restart-unresumable',
      ownerSessionId: OWNER,
      projectKey: PROJECT_KEY,
    })
    expect(events).toHaveLength(1)
    services.dispose()
  })

  it('全部节点已收口（done 覆盖 slugs，head=null 编排结束推导）→ stopChain 不写 stopped', async () => {
    const { services } = build()
    await seedContainer(services, SLUG)
    await appendRetroDone(services, SLUG)
    const { deps, events } = stopChainHarness({
      chainId: 'chain-rebuild-4',
      slugs: [SLUG],
      done: [SLUG],
      open: true,
    })
    createStopChain(deps)(abnormalEndInfo())
    expect(events).toEqual([])
    services.dispose()
  })

  it('链已停止（open=false）后链头循环异常结束：不写第二条 stopped（AC 三.19 装配径佐证）', async () => {
    const { services } = build()
    await seedContainer(services, SLUG)
    const { deps, events } = stopChainHarness({
      chainId: 'chain-rebuild-5',
      slugs: [SLUG],
      done: [SLUG],
      open: false,
    })
    createStopChain(deps)(abnormalEndInfo())
    expect(events).toEqual([])
    services.dispose()
  })
})
