// pin ㉓：子进程窗口隐藏预载契约。
// 背景：外层启动带的 windowsHide 只作用于被启的那个进程，传不到孙进程。脚本运行器（pnpm 起各包
// build 脚本的 cmd 壳）自身不带隐藏选项时，它们起的每一层壳都会弹出可见的控制台窗口——判例：
// test-host 出包逐包 `pnpm -C <包> build`，每个包弹一个 cmd 窗口。
// 守卫 = scripts/lib/windows-hide-console.mjs：经 NODE_OPTIONS=--import 带给全部 node 后代，
// 让 child_process 的启动调用默认带 windowsHide（显式值保留）。
// 断言面：
//   1. 选项补全：缺席补 true、显式 false 保留、其它键不丢
//   2. 环境拼装：加预载标志、保留既有 NODE_OPTIONS、幂等
//   3. 启动函数包装：各签名形态下 options 被补入且回调不被挤位（替身对象，非真实 child_process）
//   4. 端到端：带该环境起真实子进程，子进程内的 child_process 已被打补丁
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import {
  PRELOAD_URL,
  hideConsoleOfDescendants,
  patchChildProcessHide,
  withWindowsHide,
} from '../../scripts/lib/windows-hide-console.mjs'

describe('pin ㉓-1 选项补全', () => {
  it('缺席 → { windowsHide: true }；空对象 → 补 true', () => {
    expect(withWindowsHide(undefined)).toEqual({ windowsHide: true })
    expect(withWindowsHide({})).toEqual({ windowsHide: true })
  })

  it('显式值一律保留，其它键不丢', () => {
    expect(withWindowsHide({ windowsHide: false, stdio: 'ignore' })).toEqual({
      windowsHide: false,
      stdio: 'ignore',
    })
    expect(withWindowsHide({ stdio: 'inherit' })).toEqual({
      stdio: 'inherit',
      windowsHide: true,
    })
  })
})

describe('pin ㉓-2 环境拼装', () => {
  it('加预载标志；标志即本模块的 file URL', () => {
    const base: Record<string, string> = { PATH: 'x' }
    const env: Record<string, string | undefined> =
      hideConsoleOfDescendants(base)
    expect(env.NODE_OPTIONS).toBe(`--import=${PRELOAD_URL}`)
    expect(env.PATH).toBe('x')
  })

  it('保留既有 NODE_OPTIONS；重复调用幂等', () => {
    const once = hideConsoleOfDescendants({ NODE_OPTIONS: '--trace-warnings' })
    expect(once.NODE_OPTIONS).toBe(`--trace-warnings --import=${PRELOAD_URL}`)
    expect(hideConsoleOfDescendants(once).NODE_OPTIONS).toBe(once.NODE_OPTIONS)
  })
})

describe('pin ㉓-3 启动函数包装（替身对象）', () => {
  /** child_process 桩捕获实参域（断言消费：数值位索引 + toEqual 对象/回调同体；options
   *  桩按消费面收敛为 windowsHide/encoding 子面） */
  type CpCallArg =
    | string
    | readonly string[]
    | (() => void)
    | Record<string, string>
    | { readonly windowsHide?: boolean; readonly encoding?: string }

  function fakeCp() {
    const calls: { name: string; args: readonly CpCallArg[] }[] = []
    const make =
      (name: string) =>
      (...args: CpCallArg[]) => {
        calls.push({ name, args })
        return { name }
      }
    return {
      calls,
      spawn: make('spawn'),
      spawnSync: make('spawnSync'),
      execFile: make('execFile'),
      execFileSync: make('execFileSync'),
      exec: make('exec'),
      execSync: make('execSync'),
      fork: make('fork'),
    }
  }

  it.skipIf(process.platform !== 'win32')(
    '各签名形态：options 被补入，回调不被挤位',
    () => {
      const cp = fakeCp()
      patchChildProcessHide(cp)
      const cb = () => {}
      cp.spawnSync('git', ['--version'], { encoding: 'utf8' })
      cp.spawn('node', ['x.mjs'], cb)
      cp.execFile('git', ['status'], cb)
      cp.execFileSync('git', ['status'], { windowsHide: false })
      cp.exec('git status', cb)
      cp.execSync('git status')
      cp.fork('x.mjs')
      expect(cp.calls.map((c) => c.name)).toEqual([
        'spawnSync',
        'spawn',
        'execFile',
        'execFileSync',
        'exec',
        'execSync',
        'fork',
      ])
      expect(cp.calls[0]!.args[2]).toEqual({
        encoding: 'utf8',
        windowsHide: true,
      })
      expect(cp.calls[1]!.args[2]).toEqual({ windowsHide: true })
      expect(cp.calls[1]!.args[3]).toBe(cb)
      expect(cp.calls[2]!.args[2]).toEqual({ windowsHide: true })
      expect(cp.calls[2]!.args[3]).toBe(cb)
      expect(cp.calls[3]!.args[2]).toEqual({ windowsHide: false })
      expect(cp.calls[4]!.args[1]).toEqual({ windowsHide: true })
      expect(cp.calls[4]!.args[2]).toBe(cb)
      expect(cp.calls[5]!.args[1]).toEqual({ windowsHide: true })
      expect(cp.calls[6]!.args[1]).toEqual({ windowsHide: true })
    },
  )

  it.skipIf(process.platform !== 'win32')('幂等：重复打补丁不叠层', () => {
    const cp = fakeCp()
    patchChildProcessHide(cp)
    const first = cp.spawn
    patchChildProcessHide(cp)
    expect(cp.spawn).toBe(first)
  })
})

describe('pin ㉓-4 端到端：子进程经 NODE_OPTIONS 加载预载', () => {
  it.skipIf(process.platform !== 'win32')(
    '子进程内的 child_process 已带补丁标记，且显式 windowsHide: false 仍被保留',
    () => {
      const child = spawnSync(
        process.execPath,
        [
          '-e',
          [
            "const cp = require('node:child_process')",
            'if (cp.__consoleHidePatched !== true) process.exit(3)',
            // 经包装后的 execFileSync 以显式 false 起一个极短进程——证明显式值穿透
            "cp.execFileSync(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: false })",
            "process.stdout.write('ok')",
          ].join(';'),
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          env: hideConsoleOfDescendants(),
        },
      )
      expect(child.status, child.stderr).toBe(0)
      expect(child.stdout).toBe('ok')
    },
  )
})
