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
import * as childProcessModule from 'node:child_process'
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

  /** child_process 桩：以真模块命名空间为 target 的 Proxy——七个启动函数的读取返回
   *  捕获实参域的桩函数，其余键（含 ChildProcess 类）直通真模块；patchChildProcessHide
   *  的写面（包装函数、补丁标记）与 calls 落入桩自有后备层，读时后备层优先。
   *  桩保持 `typeof import('node:child_process')` 真型：patchChildProcessHide 的 cp 形参
   *  即该类型，手工拼装全量形状会撞上启动函数的重载族（string/Buffer 返回签名互斥，
   *  单一签名无法逐签名满足），Proxy 取真模块既有形状故零逃逸写法。 */
  function fakeCp() {
    type CpModule = typeof childProcessModule
    const calls: { name: string; args: readonly CpCallArg[] }[] = []
    const wrappedNames = new Set([
      'spawn',
      'spawnSync',
      'execFile',
      'execFileSync',
      'exec',
      'execSync',
      'fork',
    ])
    const stubs = new Map<string, (...args: CpCallArg[]) => undefined>()
    const store = new Map<string | symbol, CpModule[keyof CpModule]>()
    const handler: ProxyHandler<CpModule> = {
      get(target, prop, receiver) {
        if (prop === 'calls') return calls
        // 补丁标记不透传真模块——预载在真模块上已自打标记（导入即 patch），透传会让
        // patchChildProcessHide 在桩上幂等早退、包装全程落空；桩上标记只读自有后备层
        if (prop === '__consoleHidePatched') return store.get(prop)
        if (store.has(prop)) return store.get(prop)
        if (typeof prop === 'string' && wrappedNames.has(prop)) {
          let stub = stubs.get(prop)
          if (stub === undefined) {
            stub = (...args: CpCallArg[]) => {
              calls.push({ name: prop, args })
              return undefined
            }
            stubs.set(prop, stub)
          }
          return stub
        }
        return Reflect.get(target, prop, receiver)
      },
      set(target, prop, value) {
        store.set(prop, value)
        return true
      },
    }
    const cp = new Proxy(childProcessModule, handler)
    return { calls, cp }
  }

  it.skipIf(process.platform !== 'win32')(
    '各签名形态：options 被补入，回调不被挤位',
    () => {
      const fake = fakeCp()
      const cp = fake.cp
      patchChildProcessHide(cp)
      const cb = () => {}
      cp.spawnSync('git', ['--version'], { encoding: 'utf8' })
      // spawn 无 callback 型重载（@types/node 未声明）——回调不挤位路径由 execFile/exec 的
      // callback 型重载覆盖（同一 wrapWithOptionObject 包装路径）
      cp.spawn('node', ['x.mjs'])
      cp.execFile('git', ['status'], cb)
      cp.execFileSync('git', ['status'], { windowsHide: false })
      cp.exec('git status', cb)
      cp.execSync('git status')
      cp.fork('x.mjs')
      expect(fake.calls.map((c) => c.name)).toEqual([
        'spawnSync',
        'spawn',
        'execFile',
        'execFileSync',
        'exec',
        'execSync',
        'fork',
      ])
      expect(fake.calls[0]!.args[2]).toEqual({
        encoding: 'utf8',
        windowsHide: true,
      })
      expect(fake.calls[1]!.args[2]).toEqual({ windowsHide: true })
      expect(fake.calls[2]!.args[2]).toEqual({ windowsHide: true })
      expect(fake.calls[2]!.args[3]).toBe(cb)
      expect(fake.calls[3]!.args[2]).toEqual({ windowsHide: false })
      expect(fake.calls[4]!.args[1]).toEqual({ windowsHide: true })
      expect(fake.calls[4]!.args[2]).toBe(cb)
      expect(fake.calls[5]!.args[1]).toEqual({ windowsHide: true })
      expect(fake.calls[6]!.args[1]).toEqual({ windowsHide: true })
    },
  )

  it.skipIf(process.platform !== 'win32')('幂等：重复打补丁不叠层', () => {
    const fake = fakeCp()
    const cp = fake.cp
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
      const child = childProcessModule.spawnSync(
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
