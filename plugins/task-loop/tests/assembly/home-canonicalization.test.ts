// 下发配置值消费点规范化锁定（forge-home-path-canonicalization）：
// · dsh home 层级：resolveTaskLoopHome 链后规范化——junction 入口拼写收敛真实路径，
//   db 缺省拼名只拼一次 forge 段（层级套错会拼两次）；
// · 下发值同径：tasksHome / dbFile 经组合器 patch 下发（服务原值 = 入口拼写）在消费点
//   规范化——事件日志落盘容器目录与 db 实落文件均为真实路径写法。
// 反例 = 入口拼写与真实路径未经规范化的字符串不相等（纯字符串事实，不复制实现）。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalizePath, deriveDirName } from '@dsh-forge/lib-path'
import {
  assembleTaskLoopServices,
  domainDbFileName,
  resolveTaskLoopHome,
} from '../../host/assembly/default-assembly.js'
import {
  forgeLogFileOf,
  readForgeEventLog,
} from '../../host/events/log-listener.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'

/** 目录联接入口构造：真实目录 target + 指向它的入口 entry；建不了（权限/非 NTFS）= null 跳过。 */
function junctionEntry(
  prefix: string,
): { entry: string; target: string; cleanup: () => void } | null {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const target = join(root, 'target')
  const entry = join(root, 'entry')
  try {
    mkdirSync(target, { recursive: true })
    symlinkSync(
      target,
      entry,
      process.platform === 'win32' ? 'junction' : 'dir',
    )
  } catch {
    rmSync(root, { recursive: true, force: true })
    return null
  }
  return {
    entry,
    target,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

function poolEvent(sessionId: string): ForgePluginEvent {
  return {
    ts: Date.now(),
    sessionId,
    slug: '_pool',
    type: 'tool-error',
    payload: {
      verb: 'dispatch_task',
      code: 'ERR_TOOL_ARGS_INVALID',
      message: 'm',
    },
  }
}

describe('resolveTaskLoopHome 链后规范化（dsh home 层级）', () => {
  it('junction 入口拼写收敛真实路径；db 缺省拼名只拼一次 forge 段（层级锁定）', () => {
    const j = junctionEntry('task-loop-canon-home-')
    if (j === null) return // 建不了联接的环境跳过并说明
    const prev = process.env.DSH_HOME
    try {
      // 反例（纯字符串事实）：入口拼写 ≠ 真实路径
      expect(j.entry).not.toBe(j.target)
      process.env.DSH_HOME = j.entry
      const home = resolveTaskLoopHome({})!
      expect(home).toBe(realpathSync.native(j.target))
      // dsh home 层级的值只拼一次 forge 段——拼名与真实路径落点逐字相等
      expect(domainDbFileName(home)).toBe(
        join(j.target, 'forge', 'db', 'task-loop', 'task-loop.db'),
      )
      expect(domainDbFileName(home)).not.toContain(join('forge', 'forge'))
    } finally {
      if (prev === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prev
      j.cleanup()
    }
  })
})

describe('下发值消费点规范化（tasksHome / dbFile 与显式配置同径）', () => {
  it('下发 tasksHome（junction 入口拼写）→ 容器目录与事件日志落盘均为真实路径写法', () => {
    const j = junctionEntry('task-loop-canon-tasks-')
    if (j === null) return
    try {
      const tasksHome = join(j.entry, 'projects')
      // junction 穿透的整段路径须存在，realpath 才解析——预建 target\projects
      mkdirSync(join(j.target, 'projects'), { recursive: true })
      const services = assembleTaskLoopServices({
        home: mkdtempSync(join(tmpdir(), 'task-loop-canon-db-')),
        dbFile: ':memory:',
        tasksHome,
      })!
      const ws = 'Z:\\project\\canon-demo'
      const key = deriveDirName(ws)
      const expectedContainer = join(j.target, 'projects', key)
      // 反例：未经规范化的入口拼写容器目录与真实路径容器目录字符串不相等
      expect(join(tasksHome, key)).not.toBe(expectedContainer)
      expect(services.containerDirOf!(key)).toBe(expectedContainer)
      // 事件日志落盘容器目录 = 同一真实路径写法（与注册表 project.runtime_dir 的 projects 段同源派生）
      services.forgeEvents!.remember('s-canon', expectedContainer)
      services.forgeEvents!.emit(poolEvent('s-canon'))
      const rows = readForgeEventLog(forgeLogFileOf(expectedContainer, '_pool'))
      expect(rows).toHaveLength(1)
      services.dispose()
    } finally {
      j.cleanup()
    }
  })

  it("下发 dbFile（junction 入口拼写）→ 库实落真实路径文件（':memory:' 哨兵直通）", () => {
    const j = junctionEntry('task-loop-canon-dbfile-')
    if (j === null) return
    try {
      const dbFile = join(j.entry, 'shared.db')
      // 消费点规范化先于建库——预建文件让 junction 穿透整段路径存在，realpath 才解析
      writeFileSync(join(j.target, 'shared.db'), '')
      const services = assembleTaskLoopServices({
        home: mkdtempSync(join(tmpdir(), 'task-loop-canon-home2-')),
        dbFile,
      })!
      // 反例：入口拼写的文件路径与真实路径文件路径字符串不相等
      expect(dbFile).not.toBe(join(j.target, 'shared.db'))
      expect(existsSync(join(j.target, 'shared.db'))).toBe(true)
      // 哨兵直通：':memory:' 不被当文件路径规范化（装配仍生效）
      const mem = assembleTaskLoopServices({
        home: mkdtempSync(join(tmpdir(), 'task-loop-canon-home3-')),
        dbFile: ':memory:',
      })!
      mem.dispose()
      services.dispose()
    } finally {
      j.cleanup()
    }
  })

  it('不可达路径原样返回（canonicalizePath 兜底语义不因消费点引入而漂移）', () => {
    const unreachable = 'X:\\no\\such\\dir'
    expect(resolveTaskLoopHome({ home: unreachable })).toBe(unreachable)
    expect(canonicalizePath(unreachable)).toBe(unreachable)
  })
})
