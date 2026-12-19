import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import {
  assembleTaskLoopServices,
  memoizedAwaitingRebuild,
} from '../../host/assembly/default-assembly.js'
import { forgeLogFileOf } from '../../host/events/log-listener.js'

const WS = 'Z:\\project\\lazy-rebuild-fixture'
const PROJECT_KEY = deriveDirName(WS)
const OWNER = 'sess-owner'
const SLUG = 'lazy-rebuild-a'

function tempRoot(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

function writeFinishAllLoopState(containerDir: string, slug: string): void {
  const file = forgeLogFileOf(containerDir, slug)
  mkdirSync(dirname(file), { recursive: true })
  const event = {
    ts: 1000,
    sessionId: OWNER,
    slug,
    type: 'loop-state',
    payload: {
      contextSlug: slug,
      verb: 'finish-all',
      scenario: 'loop/finish-all',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    },
  }
  appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
}

describe('懒重建 memo 只缓存成功', () => {
  it('重建失败后下一次调用重新执行重建，不永久复用 rejected promise', async () => {
    let calls = 0
    const diagLines: string[] = []
    const rebuild = async (): Promise<void> => {
      calls += 1
      if (calls === 1) throw new Error('重建失败注入')
    }
    const ensure = memoizedAwaitingRebuild(rebuild, (line) =>
      diagLines.push(line),
    )
    await expect(ensure()).rejects.toThrow('重建失败注入')
    expect(calls).toBe(1)
    expect(diagLines.some((line) => line.includes('重建失败注入'))).toBe(true)
    await expect(ensure()).resolves.toBeUndefined()
    expect(calls).toBe(2)
  })
})

describe('启动期零容器重建（懒重建）', () => {
  it('装配 + 启动对账后等待处理登记册为空（重建不在启动期跑）', async () => {
    const tasksHome = tempRoot('disc50-lazy-tasks-')
    const services = assembleTaskLoopServices({
      home: tempRoot('disc50-lazy-home-'),
      dbFile: ':memory:',
      tasksHome,
      resolveWsPath: () => WS,
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    try {
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: PROJECT_KEY,
        slug: SLUG,
        title: '任务',
      })
      writeFinishAllLoopState(join(tasksHome, PROJECT_KEY), SLUG)

      await services.reconcile()
      expect(services.registry.awaitingAll()).toHaveLength(0)

      await services.ensureRebuilt() // 首触懒重建
      expect(services.registry.awaitingBySlug(SLUG)?.ownerSessionId).toBe(OWNER)
      expect(services.registry.awaitingBySlug(SLUG)?.ownerSessionId).toBe(OWNER)
      expect(
        services.registry.awaitingBySlug(SLUG)?.rebuild?.lastLoopState.verb,
      ).toBe('finish-all')
      await services.ensureRebuilt()
      expect(services.registry.awaitingAll()).toHaveLength(1)
    } finally {
      services.dispose()
    }
  })
})
