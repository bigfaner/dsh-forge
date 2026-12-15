// 身份核销单测（test-host-toolchain——verifyIdentity + down 收尾分支）。
// 判据（Spec 二.9）：state.json 记录的进程存活但命令行不含该实例端口时，down 不杀该
// 进程，只清状态文件。proc / spawnSync 经 deps 注入替身——正例（命令行含 dsh 与端口 →
// 杀进程树）、反例（不含端口 → 不杀只清状态；不含 dsh → 不杀；pid 已死 → 不杀）。
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  downOne,
  realDeps,
  verifyIdentity,
  writeState,
} from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 造带 state.json 的 worktree 夹具 */
function makeWorktree(state: { pid: number; port: number }): string {
  const root = mkdtempSync(join(tmpdir(), 'test-host-id-'))
  tempRoots.push(root)
  const paths = join(root, '.forge', 'tmp', 'test-host')
  mkdirSync(paths, { recursive: true })
  writeState({ ...realDeps, fs: realDeps.fs }, join(paths, 'state.json'), {
    pid: state.pid,
    port: state.port,
    token: 'tok',
    contentHash: 'a'.repeat(64),
    versions: {},
    startedAt: '2026-12-06T00:00:00.000Z',
    isolatedHome: join(paths, 'home'),
    outDir: join(paths, 'out'),
    logFile: join(paths, 'logs', 'boot.log'),
  })
  return root
}

/** spawnSync 替身：回放既定命令行文本并记录调用 */
function fakeSpawnSync(commandLine: string) {
  const calls: string[] = []
  return {
    calls,
    fn: (_file: string, args: readonly string[]) => {
      calls.push([_file, ...args].join(' '))
      return { status: 0, stdout: commandLine, stderr: '' }
    },
  }
}

/** spawn 替身：记录启动调用（killProcessTree 观察面） */
function fakeSpawn() {
  const calls: string[] = []
  return {
    calls,
    fn: (file: string, args: readonly string[]) => {
      calls.push([file, ...args].join(' '))
      return { pid: 1 }
    },
  }
}

/** deps 替身 → HostDeps 注入位（替身按消费面构造——观察面成员与真实句柄单向断言桥，
 *  免 unknown 双跳；真实运行期行为沿 spread 的 realDeps 句柄保留） */
function asHostDeps<D>(deps: D): typeof realDeps {
  return deps as typeof realDeps
}

/** 组装注入 deps：pidAlive / spawnSync / spawn / sleep 全替身，env 清空。
 * spawn 首次启动调用（taskkill）后 pidAlive 翻转为 false——killProcessTree 有界等待即刻收敛 */
function depsWith(opts: {
  alive: boolean
  commandLine: string
  spawn?: ReturnType<typeof fakeSpawn>
  spawnSync?: ReturnType<typeof fakeSpawnSync>
}) {
  const spawn = opts.spawn ?? fakeSpawn()
  const spawnSync = opts.spawnSync ?? fakeSpawnSync(opts.commandLine)
  let killed = false
  // 替身 deps 按消费面注入（真实句柄沿 realDeps 展开保留——fake spawn 以观察面调用
  // 记录替代 ChildProcess 返回）
  return asHostDeps({
    ...realDeps,
    spawn: (file: string, args: readonly string[]) => {
      killed = true
      return spawn.fn(file, args)
    },
    spawnSync: spawnSync.fn,
    pidAlive: (_pid: number) => opts.alive && !killed,
    sleep: async () => {},
    env: {},
  })
}

describe('verifyIdentity（pid 存活且命令行含 dsh 与实例端口）', () => {
  const state = { pid: 4321, port: 51234 }
  const shellWrapped = (port: number): string =>
    `cmd.exe /d /s /c "dsh.CMD --profile web --no-open --port ${String(port)}"`

  it('命令行含 dsh 与端口（shell 包装壳形态 dsh.CMD --profile web --no-open --port <端口>）→ 核销通过', () => {
    const spawnSync = fakeSpawnSync(shellWrapped(51234))
    expect(
      verifyIdentity(
        depsWith({ alive: true, commandLine: '', spawnSync }),
        state,
      ),
    ).toBe(true)
    expect(spawnSync.calls.length).toBe(1)
  })

  it('命令行含 dsh 与端口（裸 node 形态）→ 核销通过', () => {
    expect(
      verifyIdentity(
        depsWith({
          alive: true,
          commandLine: 'node Z:\\app\\dsh.cmd --profile web --port 51234',
        }),
        state,
      ),
    ).toBe(true)
  })

  it('进程存活但命令行端口不符 → 核销失败', () => {
    expect(
      verifyIdentity(
        depsWith({ alive: true, commandLine: shellWrapped(9999) }),
        state,
      ),
    ).toBe(false)
  })

  it('命令行不含 dsh → 核销失败', () => {
    expect(
      verifyIdentity(
        depsWith({ alive: true, commandLine: 'node server --port 51234' }),
        state,
      ),
    ).toBe(false)
  })

  it('pid 已死 → 核销失败且不读命令行', () => {
    const spawnSync = fakeSpawnSync('node dsh --port 51234')
    expect(
      verifyIdentity(
        depsWith({ alive: false, commandLine: '', spawnSync }),
        state,
      ),
    ).toBe(false)
    expect(spawnSync.calls.length).toBe(0)
  })
})

describe('down 收尾分支（核销通过 → 杀进程树；不通过 → 不杀只清状态）', () => {
  it('存活实例命令行含端口 → down 杀进程树并清状态文件', async () => {
    const root = makeWorktree({ pid: 4321, port: 51234 })
    const spawn = fakeSpawn()
    const deps = depsWith({
      alive: true,
      commandLine: 'node dsh --profile web --port 51234',
      spawn,
    })
    const result = await downOne(deps, root)
    expect(result.code).toBe(0)
    expect(spawn.calls.some((c) => c.includes('taskkill'))).toBe(true)
    expect(
      existsSync(join(root, '.forge', 'tmp', 'test-host', 'state.json')),
    ).toBe(false)
  })

  it('存活实例命令行不含端口 → down 不杀任何进程，只清状态文件', async () => {
    const root = makeWorktree({ pid: 4321, port: 51234 })
    const spawn = fakeSpawn()
    const deps = depsWith({
      alive: true,
      commandLine: 'node other-server --port 9999',
      spawn,
    })
    const result = await downOne(deps, root)
    expect(result.code).toBe(0)
    expect(spawn.calls.length).toBe(0)
    expect(
      existsSync(join(root, '.forge', 'tmp', 'test-host', 'state.json')),
    ).toBe(false)
  })

  it('state 在场但进程已死 → down 不杀，只清状态文件', async () => {
    const root = makeWorktree({ pid: 4321, port: 51234 })
    const spawn = fakeSpawn()
    const deps = depsWith({ alive: false, commandLine: '', spawn })
    const result = await downOne(deps, root)
    expect(result.code).toBe(0)
    expect(spawn.calls.length).toBe(0)
    expect(
      existsSync(join(root, '.forge', 'tmp', 'test-host', 'state.json')),
    ).toBe(false)
  })

  it('state 缺席 → down 直接输出 running:false', async () => {
    const root = makeWorktree({ pid: 1, port: 1 })
    rmSync(join(root, '.forge', 'tmp', 'test-host', 'state.json'), {
      force: true,
    })
    const spawn = fakeSpawn()
    const deps = depsWith({ alive: true, commandLine: '', spawn })
    const result = await downOne(deps, root)
    expect(result.code).toBe(0)
    expect(result.payload).toEqual({ running: false })
    expect(spawn.calls.length).toBe(0)
  })
})
