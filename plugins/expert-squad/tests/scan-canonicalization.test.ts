// user 层 experts 目录读取点规范化锁定（forge-home-path-canonicalization，forge 根层级）：
// resolveUserExpertsRoot 各腿（dshHomePath 服务 > env DSH_HOME/forge > 降级 ~/.dsh/forge）
// 选出最终值后 canonicalizePath——forge 根层级的值不再被拼 forge 段（experts 段为消费派生，
// 层级套错会出现 forge/forge）。反例 = 入口拼写与真实路径字符串不相等（纯字符串事实）。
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
import { resolveUserExpertsRoot } from '../host/store/scan.js'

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

describe('resolveUserExpertsRoot 链后规范化（forge 根层级）', () => {
  it('dshHomePath 服务腿：junction 入口拼写的 forge 根收敛真实路径，只派生 experts 段', () => {
    const j = junctionEntry('experts-canon-svc-')
    if (j === null) return
    try {
      // junction 穿透的整段路径须存在（realpath 才解析）——预建 target\forge\experts
      mkdirSync(join(j.target, 'forge', 'experts'), { recursive: true })
      const entryForge = join(j.entry, 'forge')
      // 反例（纯字符串事实）：入口拼写的 experts 目录 ≠ 真实路径 experts 目录
      expect(join(entryForge, 'experts')).not.toBe(
        join(j.target, 'forge', 'experts'),
      )
      const dir = resolveUserExpertsRoot(
        {},
        { dshHomePathOf: () => entryForge },
      )
      expect(dir).toBe(join(realpathSync.native(j.target), 'forge', 'experts'))
      expect(dir).not.toContain(join('forge', 'forge'))
    } finally {
      j.cleanup()
    }
  })

  it('env 降级腿：DSH_HOME（junction 入口拼写）收敛真实路径，forge 段恰一次', () => {
    const j = junctionEntry('experts-canon-env-')
    if (j === null) return
    try {
      // junction 穿透的整段路径须存在（realpath 才解析）——预建 target\forge\experts
      mkdirSync(join(j.target, 'forge', 'experts'), { recursive: true })
      expect(join(j.entry, 'forge', 'experts')).not.toBe(
        join(j.target, 'forge', 'experts'),
      )
      const dir = resolveUserExpertsRoot({ DSH_HOME: j.entry })
      expect(dir).toBe(join(realpathSync.native(j.target), 'forge', 'experts'))
      expect(dir).not.toContain(join('forge', 'forge'))
    } finally {
      j.cleanup()
    }
  })

  it('不可达路径原样返回（canonicalizePath 兜底语义不因消费点引入而漂移）', () => {
    const dir = resolveUserExpertsRoot({ DSH_HOME: 'X:\\no\\such\\home' })
    expect(dir).toBe(join('X:\\no\\such\\home', 'forge', 'experts'))
  })
})
