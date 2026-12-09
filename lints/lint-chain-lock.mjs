// lint 链互斥锁——同一工作树上并发的 lint 链与 lint-selftest 互斥（bugs ae6f9b0a / d215d295 / 207c69b2，
// 同族第三条记录后按「同类错误复发即沉淀机械拦截」落机械面；用户批准 2026-12-09）。
// 根因：lint-selftest 把负样例种在真实工作树（多条规则按真实路径域才命中 override），并发的 lint-all
// 会扫到正在种植的样例而假红。把样例挪到隔离目录需每条 lint 支持根目录注入，改动面过大；链级互斥锁
// 改动最小：
//   - lint-all 全程持锁；它拉起的子步骤带环境变量 LINT_CHAIN_LOCK_HELD=1，不再取锁（否则与父进程死锁）；
//   - 单独运行的 lint-selftest 先取锁再种样例，退出时释放；
//   - 锁文件记录持有者 PID，持有者进程已不存在即视为残锁，自动清除后重取；
//   - 等待上限 waitMs（缺省 15 分钟），超时抛错——不静默跳过，不与并发的链抢写真实工作树。
// 不在覆盖面：单独运行的其它单项 lint（如 node lints/lint-weak-assertions.mjs）不取锁，
// 与并发中的 lint-selftest 撞上仍可能假红——单项 lint 面窄、窗口短，按 run-once 错峰纪律规避。
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const DEFAULT_WAIT_MS = 15 * 60 * 1000
const POLL_MS = 500

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** 进程是否仍存活（kill(pid, 0) 只探测不发信号；EPERM 表示进程存在但无权发信号） */
function pidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

/**
 * 取 lint 链互斥锁，返回释放函数（幂等）。锁已被存活进程持有时轮询等待，超时抛错。
 * 环境变量 LINT_CHAIN_LOCK_HELD=1 表示父进程已持锁（lint-all 的子步骤），直接返回空释放函数。
 */
export function acquireChainLock(root, tag, options = {}) {
  const noop = () => {}
  if (process.env.LINT_CHAIN_LOCK_HELD === '1') return noop
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS
  const file = join(root, '.forge', 'tmp', 'lint-chain.lock')
  const deadline = Date.now() + waitMs
  for (;;) {
    try {
      mkdirSync(dirname(file), { recursive: true })
      const fd = openSync(file, 'wx')
      writeSync(fd, `${process.pid} ${tag} ${new Date().toISOString()}\n`)
      let released = false
      return () => {
        if (released) return
        released = true
        closeSync(fd)
        try {
          unlinkSync(file)
        } catch {
          // 锁文件已被清除——释放目的已达成
        }
      }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const owner = readOwnerPid(file)
      if (owner !== undefined && !pidAlive(owner)) {
        // 残锁：持有者进程已不存在，清除后重取
        try {
          unlinkSync(file)
        } catch {
          // 另一等待者已先清除
        }
        continue
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `lint 链锁被占用超时（${Math.round(waitMs / 1000)} 秒）：${file}，持有者 PID ${owner ?? '未知'}——并发的 lint 链未结束，本次不抢写真实工作树`,
        )
      }
      sleepMs(POLL_MS)
    }
  }
}

function writeSync(fd, text) {
  writeFileSync(fd, text)
}

/** 读锁文件里的持有者 PID；文件不存在或不可解析返回 undefined */
function readOwnerPid(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
  const pid = Number.parseInt(text.split(' ')[0] ?? '', 10)
  return Number.isInteger(pid) && pid > 0 ? pid : undefined
}
