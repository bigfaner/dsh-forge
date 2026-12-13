// home 读取点规范化锁定（forge-home-path-canonicalization，dsh home 层级）：
// resolveSpecHome / assembleSpecServices 的 home 链（config.home > env DSH_HOME）选出最终值
// 后 canonicalizePath——junction 入口拼写收敛真实路径；specDbFileName(home) 只拼一次 forge 段
//（层级套错会把 forge 根再拼一段 forge）。反例 = 入口拼写与真实路径字符串不相等（纯字符串
// 事实，不复制实现）。
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  resolveSpecHome,
  specDbFileName,
} from '../../host/assembly/default-assembly.js'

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

describe('resolveSpecHome 链后规范化（dsh home 层级）', () => {
  it('junction 入口拼写（env DSH_HOME）收敛真实路径；specDbFileName 只拼一次 forge 段（层级锁定）', () => {
    const j = junctionEntry('spec-canon-home-')
    if (j === null) return // 建不了联接的环境跳过并说明
    const prev = process.env.DSH_HOME
    try {
      // 反例（纯字符串事实）：入口拼写 ≠ 真实路径
      expect(j.entry).not.toBe(j.target)
      process.env.DSH_HOME = j.entry
      const home = resolveSpecHome({})
      if (home === undefined) throw new Error('expected resolved home')
      expect(home).toBe(realpathSync.native(j.target))
      // dsh home 层级的值只拼一次 forge 段——拼名与真实路径落点逐字相等
      expect(specDbFileName(home)).toBe(
        join(j.target, 'forge', 'db', 'spec', 'spec.db'),
      )
      expect(specDbFileName(home)).not.toContain(join('forge', 'forge'))
    } finally {
      if (prev === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prev
      j.cleanup()
    }
  })

  it('显式 config.home（junction 入口拼写）同样收敛真实路径', () => {
    const j = junctionEntry('spec-canon-cfg-')
    if (j === null) return
    try {
      expect(j.entry).not.toBe(j.target)
      expect(resolveSpecHome({ home: j.entry })).toBe(
        realpathSync.native(j.target),
      )
    } finally {
      j.cleanup()
    }
  })

  it('不可达路径原样返回（canonicalizePath 兜底语义不因消费点引入而漂移）', () => {
    const unreachable = 'X:\\no\\such\\dir'
    expect(resolveSpecHome({ home: unreachable })).toBe(unreachable)
  })
})
