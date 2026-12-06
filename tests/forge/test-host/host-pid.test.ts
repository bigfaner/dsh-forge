// 长命宿主后代解析单测（fix-7 缺陷 A——state 记真宿主 pid，不记短命启动器壳）。
// 判据（AC）：注入进程快照里启动器已亡、其子进程存活且命令行含 --profile web 与端口
// → 断言解析结果是子进程 pid；壳穿透；深度上限 3；无存活后代 → null（up 级反例见
// install-flow.test.ts 的 up 状态机 describe——非零退出、不写 state）。
import { describe, expect, it } from 'vitest'
import { realDeps, resolveHostPid } from '../../../scripts/test-host.mjs'

type Proc = { pid: number; name: string; commandLine: string }

/** 快照替身 deps：tree = pid → 直系子进程清单；alive = 存活 pid 集合（测试侧组合根注入） */
function depsWith(
  tree: ReadonlyMap<number, Proc[]>,
  alive: ReadonlySet<number>,
): typeof realDeps {
  return {
    ...realDeps,
    childProcesses: (pid: number): Proc[] => tree.get(pid) ?? [],
    pidAlive: (pid: number): boolean => alive.has(pid),
  } as unknown as typeof realDeps
}

/** 宿主形态进程行（DSH Desktop.exe 拉起 cli bin.js——真机实测命令行形态） */
const hostProc = (pid: number, port: number): Proc => ({
  pid,
  name: 'DSH Desktop.exe',
  commandLine: `"DSH Desktop.exe" Z:\\app\\apps\\cli\\lib\\bin.js --profile web --no-open --port ${String(port)}`,
})

describe('resolveHostPid（fix-7——从启动器向下找长命宿主）', () => {
  it('启动器已亡、其子进程存活且命令行含 --profile web 与端口 → 记子进程 pid', () => {
    const tree = new Map<number, Proc[]>([[42192, [hostProc(32292, 3660)]]])
    const alive = new Set([32292])
    expect(
      resolveHostPid(depsWith(tree, alive), 42192, 3660),
      '记录的是宿主子进程 pid',
    ).toBe(32292)
  })

  it('壳进程（cmd / powershell）不匹配且穿透——孙代宿主命中', () => {
    const tree = new Map<number, Proc[]>([
      [
        100,
        [
          {
            pid: 101,
            name: 'cmd.exe',
            commandLine:
              'cmd.exe /d /s /c "node dsh.CMD --profile web --no-open --port 3660"',
          },
        ],
      ],
      [101, [hostProc(102, 3660)]],
    ])
    const alive = new Set([101, 102])
    expect(
      resolveHostPid(depsWith(tree, alive), 100, 3660),
      '跳过壳、记孙代宿主 pid',
    ).toBe(102)
  })

  it('端口不符或命令行缺 --profile web 的后代不命中', () => {
    const tree = new Map<number, Proc[]>([
      [
        100,
        [
          {
            pid: 101,
            name: 'node.exe',
            commandLine: 'node server --port 9999',
          },
          {
            pid: 102,
            name: 'node.exe',
            commandLine: 'node other --profile web',
          },
        ],
      ],
    ])
    const alive = new Set([101, 102])
    expect(resolveHostPid(depsWith(tree, alive), 100, 3660)).toBeNull()
  })

  it('深度上限 3：第四层才出现宿主形态 → null', () => {
    const tree = new Map<number, Proc[]>([
      [1, [{ pid: 2, name: 'node.exe', commandLine: 'node a' }]],
      [2, [{ pid: 3, name: 'node.exe', commandLine: 'node b' }]],
      [3, [{ pid: 4, name: 'node.exe', commandLine: 'node c' }]],
      [4, [hostProc(5, 3660)]],
    ])
    const alive = new Set([2, 3, 4, 5])
    expect(resolveHostPid(depsWith(tree, alive), 1, 3660)).toBeNull()
  })

  it('快照内后代已亡（启动器与子进程全亡）→ null', () => {
    const tree = new Map<number, Proc[]>([[42192, [hostProc(32292, 3660)]]])
    expect(resolveHostPid(depsWith(tree, new Set()), 42192, 3660)).toBeNull()
  })

  it('启动器无任何子进程 → null', () => {
    expect(
      resolveHostPid(depsWith(new Map(), new Set()), 42192, 3660),
    ).toBeNull()
  })
})
