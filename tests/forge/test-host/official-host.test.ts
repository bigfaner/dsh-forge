// official-host 三级回落单测（test-host-toolchain §三.6-8）：
// ① E2E_OFFICIAL_WEB_URL 在场 → 以 env 为舞台地址（source 'env'，即使实例状态在场 env 优先）；
// ② env 缺席且实例状态在场 → 以实例地址与隔离 home 为舞台（source 'test-host'）；
// ③ 双缺席 → 返回 null，且 up 零调用（不自动 up）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveOfficialHostStage } from '../../project/support/official-host.js'

const tempRoots: string[] = []
afterEach(() => {
  for (const root of tempRoots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

/** 实例状态读面替身：恒缺席 */
function absentStateReader(): null {
  return null
}

/** up 替身：被调用即失败（三级回落语义里 officialHostStage 不允许自动 up） */
function fakeUp(): never {
  throw new Error('officialHostStage 不允许自动 up')
}

describe('officialHostStage 三级回落', () => {
  it('env 在场 → 以 env 为舞台地址（source env；实例状态在场时 env 仍优先）', () => {
    const stage = resolveOfficialHostStage({
      env: { E2E_OFFICIAL_WEB_URL: 'http://127.0.0.1:19777' },
      readInstanceState: () => ({
        port: 19877,
        token: 'tok.en-abc',
        isolatedHome: 'X:\\home',
      }),
      up: fakeUp,
    })
    expect(stage).toEqual({ webUrl: 'http://127.0.0.1:19777', source: 'env' })
  })

  it('env 缺席且实例状态在场 → 实例地址 + 隔离 home 为舞台（source test-host）', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'official-host-stage-'))
    tempRoots.push(tmp)
    // state.json fixture 由真实 readInstanceState 读——临时目录充当 worktreeRoot
    const { readInstanceState } = await import('../../../scripts/test-host.mjs')
    const stateFile = join(tmp, '.forge', 'tmp', 'test-host', 'state.json')
    mkdirSync(join(tmp, '.forge', 'tmp', 'test-host'), { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        pid: 1,
        port: 19877,
        token: 'tok.en-abc',
        isolatedHome: join(tmp, 'home'),
      }),
      'utf8',
    )
    const stage = resolveOfficialHostStage({
      env: {},
      readInstanceState,
      up: fakeUp,
      worktreeRoot: tmp,
    })
    expect(stage).toEqual({
      webUrl: 'http://127.0.0.1:19877/?token=tok.en-abc',
      dshHome: join(tmp, 'home'),
      source: 'test-host',
    })
  })

  it('env 与实例状态双缺席 → null，up 零调用', () => {
    const up = vi.fn(fakeUp)
    const stage = resolveOfficialHostStage({
      env: {},
      readInstanceState: absentStateReader,
      up,
    })
    expect(stage).toBeNull()
    expect(up).not.toHaveBeenCalled()
  })
})
