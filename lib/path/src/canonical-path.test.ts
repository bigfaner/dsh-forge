// canonicalizePath 基座场景单测（forge-home-path-canonicalization 配套——基座函数层）：
// · 场景一 目录联接入口：entry → target，以 entry 为 dsh home，规范化收敛 target\forge
//   真实路径；非 Windows 用符号链接，建不了则跳过并说明。
// · 场景二 短文件名与大小写变体：Windows 取临时目录 8.3 短路径形式并改动盘符与目录
//   大小写，断言与标准写法解析结果字符串相等、同一变体两次解析稳定；卷禁用 8.3（ShortPath
//   展开与原路径相同）时警告说明并只测大小写变体；非 Windows 只测大小写变体，文件系统
//   大小写敏感则跳过并说明。
// 反例：两种写法未经规范化的拼接结果字符串不相等（纯字符串事实，不复制实现）。
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalizePath } from './canonical-path.js'

/** 目录联接入口构造：真实目录 target + 指向它的入口 entry；建不了（权限/非 NTFS）= null 跳过。 */
function junctionEntry(
  prefix: string,
): { target: string; entry: string; cleanup: () => void } | null {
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
    target,
    entry,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

/** ASCII 字母逐字符翻转大小写（盘符与目录段一并变体）。 */
function caseSwap(s: string): string {
  return s.replace(/[a-zA-Z]/g, (c) =>
    c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(),
  )
}

/** Windows 8.3 短路径形式（FSO COM 取 ShortPath）；卷禁用（展开与原路径相同）= undefined。 */
function shortPathOf(dir: string): string | undefined {
  if (process.platform !== 'win32') return undefined
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ErrorActionPreference='Stop'; (New-Object -ComObject Scripting.FileSystemObject).GetFolder('${dir.replace(/'/g, "''")}').ShortPath`,
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 30_000 },
  )
  const short = result.status === 0 ? result.stdout?.trim() : undefined
  return short !== undefined &&
    short !== '' &&
    short !== dir &&
    short.includes('~')
    ? short
    : undefined
}

/** 文件系统大小写敏感性探针（大小写敏感 = 无法构造大小写变体）。 */
function caseSensitiveFs(root: string): boolean {
  const probe = join(root, 'CaseProbe')
  mkdirSync(probe, { recursive: true })
  try {
    return !existsSync(probe.toLowerCase())
  } finally {
    rmSync(probe, { recursive: true, force: true })
  }
}

describe('canonicalizePath 场景一：目录联接入口', () => {
  it('entry 拼写的 {entry}/forge 规范化收敛 {target}/forge 真实路径，两次解析稳定', () => {
    const j = junctionEntry('canon-base-junction-')
    if (j === null) return // 目录联接/符号链接建不了（权限或非 NTFS）——跳过并说明
    try {
      mkdirSync(join(j.target, 'forge'), { recursive: true })
      const viaEntry = join(j.entry, 'forge')
      const realForge = realpathSync.native(join(j.target, 'forge'))
      // 反例（纯字符串事实）：入口拼写与真实路径未经规范化即不相等
      expect(viaEntry).not.toBe(realForge)
      expect(canonicalizePath(viaEntry)).toBe(realForge)
      expect(canonicalizePath(canonicalizePath(viaEntry))).toBe(realForge)
    } finally {
      j.cleanup()
    }
  })

  it('不可达路径原样返回（兜底语义）', () => {
    const unreachable = join(
      tmpdir(),
      'canon-base-missing',
      'no',
      'such',
      'dir',
    )
    expect(canonicalizePath(unreachable)).toBe(unreachable)
  })
})

describe('canonicalizePath 场景二：短文件名与大小写变体', () => {
  it('Windows：盘符与目录大小写变体与标准写法解析结果字符串相等，两次解析稳定（8.3 短路径可用时叠加短名形态）', () => {
    if (process.platform !== 'win32') return // 非 Windows 只测大小写变体（下一用例）
    const root = mkdtempSync(join(tmpdir(), 'canon-base-short-'))
    try {
      const short = shortPathOf(root)
      if (short === undefined) {
        console.warn(
          '[canonical-path.test] 本卷禁用 8.3 短文件名（ShortPath 展开与原路径相同）——短名分支跳过，仅测大小写变体',
        )
      }
      const form = short ?? root
      const standard = canonicalizePath(form)
      const variant = caseSwap(form)
      if (variant === standard) return // 路径无字母段，变体构造不了——跳过并说明
      // 反例：变体拼写与标准写法未经规范化即不相等
      expect(variant).not.toBe(standard)
      expect(canonicalizePath(variant)).toBe(standard)
      expect(canonicalizePath(canonicalizePath(variant))).toBe(standard)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('非 Windows：大小写变体与标准写法解析结果字符串相等，两次解析稳定', () => {
    if (process.platform === 'win32') return // Windows 已由上一用例覆盖
    const root = mkdtempSync(join(tmpdir(), 'canon-base-case-'))
    try {
      if (caseSensitiveFs(root)) {
        console.warn(
          '[canonical-path.test] 文件系统大小写敏感——大小写变体指向不同目录，跳过并说明',
        )
        return
      }
      const standard = canonicalizePath(root)
      const variant = caseSwap(root)
      if (variant === standard) return // 路径无字母段，变体构造不了——跳过并说明
      expect(variant).not.toBe(standard)
      expect(canonicalizePath(variant)).toBe(standard)
      expect(canonicalizePath(canonicalizePath(variant))).toBe(standard)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
