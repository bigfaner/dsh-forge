// pin ㉒：tsc 启动器隐藏子进程窗口契约。
// 背景（bug 487ef4e4）：TypeScript 7.0.2 的 lib/tsc.js 以 execFileSync(tsc.exe, { stdio: 'inherit' })
// 起原生编译器，不带 windowsHide。无控制台的 node 进程下每次 `tsc -b` 都给 tsc.exe 分配一个
// 可见控制台，经 Windows 默认终端移交产生 OpenConsole.exe -Embedding 且不收——两天累积 1587 个，
// commit charge 顶到 93%。修法 = pnpm patchedDependencies 给启动器加 windowsHide: true。
// 断言面：
//   1. 补丁登记在位（pnpm-workspace.yaml 的 patchedDependencies 指向补丁文件，补丁文件存在）
//   2. 已安装的启动器源码确实带 windowsHide: true（补丁已应用到 node_modules）
//   3. 启动器确实再起一层原生进程（形态未变——上游若改为进程内执行，本 pin 的前提失效，须重新评估）
// 上游修复落地（升级 TypeScript）后删除本 pin 与补丁。
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PATCH_REL = 'patches/typescript@7.0.2.patch'

function installedLauncher(): string {
  // typescript 的 exports 不暴露 lib/tsc.js——自包目录直取
  const req = createRequire(join(ROOT, 'package.json'))
  return readFileSync(
    join(dirname(req.resolve('typescript/package.json')), 'lib', 'tsc.js'),
    'utf8',
  )
}

describe('pin ㉒ tsc 启动器隐藏子进程窗口', () => {
  it('补丁登记在位：pnpm-workspace.yaml 指向的补丁文件存在', () => {
    const workspace = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8')
    const entry = workspace
      .split('\n')
      .find(
        (line) =>
          line.trim().startsWith('typescript@') && line.includes(PATCH_REL),
      )
    expect(
      entry,
      'pnpm-workspace.yaml 须有 patchedDependencies 条目指向 ' + PATCH_REL,
    ).toBeTypeOf('string')
    expect(existsSync(join(ROOT, PATCH_REL))).toBe(true)
  })

  it('已安装的 lib/tsc.js 起原生编译器时带 windowsHide: true', () => {
    const src = installedLauncher()
    expect(src).toMatch(/execFileSync\(/)
    expect(
      src,
      '已安装的 tsc 启动器未带 windowsHide——补丁未应用，先在当前检出执行安装',
    ).toMatch(/windowsHide\s*:\s*true/)
  })

  it('启动器仍是「再起一层原生进程」形态（本 pin 的前提）', () => {
    expect(installedLauncher()).toMatch(/execFileSync\(\s*exe\s*,/)
  })
})
