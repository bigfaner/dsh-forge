// 子进程窗口隐藏预载——给本进程的 child_process 启动调用默认加 windowsHide。
//
// 为什么需要它：外层启动带的 windowsHide 只作用于被启的那个进程，传不到孙进程。
// 脚本运行器（pnpm 起各包 build 脚本的 cmd 壳、dsh 起 pnpm）自身不带隐藏选项时，
// 它们起的每一层壳都会弹出可见的控制台窗口（判例：test-host 出包逐包 `pnpm -C <包> build`，
// 每个包弹一个 cmd 窗口）。
//
// 用法：经 NODE_OPTIONS 带给全部 node 后代——
//   spawn('pnpm', [...], { shell: true, windowsHide: true, env: hideConsoleOfDescendants() })
// 启动参数（--import）不会传给孙进程，环境变量会。非 node 进程不受影响，也无需受影响：
// 它们继承已有的隐藏控制台。
//
// 显式传入的 windowsHide（含 false）一律保留；非 Windows 上为空操作。
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'

/** 预载模块自身的 file URL（NODE_OPTIONS 里用——不含空白，路径带空格也不拆参） */
export const PRELOAD_URL = new URL(import.meta.url).href

/** 选项对象缺 windowsHide 时补 true；显式值（含 false）原样保留 */
export function withWindowsHide(options) {
  if (options !== null && typeof options === 'object') {
    return options.windowsHide === undefined
      ? { ...options, windowsHide: true }
      : options
  }
  return { windowsHide: true }
}

/**
 * 包装 (command[, args], options?, callback?) 形态的启动函数：options 缺席则补入，
 * 在场则补 windowsHide（显式值保留）。
 */
function wrapWithOptionObject(cp, name) {
  const original = cp[name]
  cp[name] = function patched(command, ...rest) {
    const hasArgs = Array.isArray(rest[0])
    const at = hasArgs ? 1 : 0 // rest 内 options 的下标
    const slot = rest[at]
    if (slot === undefined || slot === null) {
      // options 缺席一律补入占位（其后若有回调，占位保证回调不被挤到 options 位置）
      rest[at] = {}
    } else if (typeof slot === 'function') {
      rest.splice(at, 0, {})
    }
    if (rest[at] !== undefined) rest[at] = withWindowsHide(rest[at])
    return original.call(this, command, ...rest)
  }
}

/** 给 child_process 的启动函数打补丁（幂等） */
export function patchChildProcessHide(cp = childProcess) {
  if (process.platform !== 'win32' || cp.__consoleHidePatched === true)
    return cp
  for (const name of [
    'spawn',
    'spawnSync',
    'execFile',
    'execFileSync',
    'exec',
    'execSync',
    'fork',
  ]) {
    wrapWithOptionObject(cp, name)
  }
  cp.__consoleHidePatched = true
  syncBuiltinESMExports()
  return cp
}

/** 返回带预载标志的环境副本（已有同标志则原样；其它 NODE_OPTIONS 内容保留） */
export function hideConsoleOfDescendants(env = process.env) {
  const flag = `--import=${PRELOAD_URL}`
  const current = typeof env.NODE_OPTIONS === 'string' ? env.NODE_OPTIONS : ''
  if (current.includes(flag)) return { ...env }
  return {
    ...env,
    NODE_OPTIONS: [current, flag].filter((part) => part !== '').join(' '),
  }
}

// 作为 --import 预载被加载时即生效；被当作工具模块导入时同样生效（对本进程无害）
patchChildProcessHide()
