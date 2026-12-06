// 目录注册表派生消费点场景单测（forge-home-path-canonicalization——消费点层）：
// 消费链 = project 注入缝（createSelfAnchorsOf：resolveForgeHome 出口规范化 + dshHome 注入侧
// 规范化）→ lib/path 目录注册表（resolveForgeDirs：forge.home / project.runtime_dir /
// task_loop.runtime_dir 派生）。两条场景各断言：派生的 task_loop.runtime_dir 以联接目标/
// 标准写法下的真实 forge 根开头；反例 = 入口拼写/变体拼写与真实路径未经规范化的拼接结果
// 字符串不相等（纯字符串事实，不复制实现）。
// · 场景一 目录联接入口：entry → target，forge home 以 entry 拼写下发；非 Windows 用符号
//   链接，建不了则跳过并说明。
// · 场景二 短文件名与大小写变体：Windows 取临时目录 8.3 短路径形式并改动盘符与目录大小写
//   作为 dsh home；卷禁用 8.3（ShortPath 展开与原路径相同）时警告说明并只测大小写变体；
//   非 Windows 只测大小写变体，文件系统大小写敏感则跳过并说明。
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
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_BASE_DIR_ENTRIES,
  canonicalizePath,
  resolveForgeDirs,
} from '@dsh-forge/lib-path'
import { PROJECT_DIR_ENTRIES } from '../../../project/host/dirs/project-entries.js'
import { createSelfAnchorsOf } from '../../../project/host/dirs/self-anchors.js'
import { TASK_LOOP_DIR_ENTRIES } from '../../host/forge-dir-entries.js'

const DECLARATIONS = [
  { source: 'lib/path', entries: FORGE_BASE_DIR_ENTRIES },
  // 跨插件契约锚（仅测试面——host 代码零跨插件 import，dual-memory-seam 同先例）
  { source: 'project 插件', entries: PROJECT_DIR_ENTRIES },
  { source: 'dirKeys.task_loop', entries: TASK_LOOP_DIR_ENTRIES },
] as const

const PARAMS = { slug: 'feat-x', localId: '2.1' } as const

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

/** 注入缝 + 注册表派生单次消费（createSelfAnchorsOf → resolveForgeDirs）。 */
async function deriveRuntimeDir(
  forgeHome: string,
  workspaceRoot: string,
): Promise<Record<string, string>> {
  const anchors = await createSelfAnchorsOf({
    wsPathOf: async () => workspaceRoot,
    forgeHome,
  })('p-canonicalization')
  return resolveForgeDirs(
    DECLARATIONS as unknown as Parameters<typeof resolveForgeDirs>[0],
    anchors,
    PARAMS,
  )
}

describe('注册表派生消费点：task_loop.runtime_dir（forge 根以入口/变体拼写下发）', () => {
  it('场景一：目录联接入口拼写下发 → 派生 runtime_dir 以联接目标真实 forge 根开头，两次解析稳定', async () => {
    const root = mkdtempSync(join(tmpdir(), 'task-loop-dir-variant-junction-'))
    const target = join(root, 'target')
    const entry = join(root, 'entry')
    try {
      mkdirSync(join(target, 'forge'), { recursive: true })
      const ws = mkdtempSync(join(tmpdir(), 'task-loop-dir-variant-ws-'))
      try {
        symlinkSync(
          target,
          entry,
          process.platform === 'win32' ? 'junction' : 'dir',
        )
      } catch {
        console.warn(
          '[home-variant-runtime-dir.test] 目录联接/符号链接建不了（权限或非 NTFS）——跳过并说明',
        )
        return
      }
      const realForge = realpathSync.native(join(target, 'forge'))
      // 反例（纯字符串事实）：入口拼写与真实路径未经规范化的拼接结果不相等
      expect(join(entry, 'forge')).not.toBe(realForge)
      const dirs = await deriveRuntimeDir(join(entry, 'forge'), ws)
      expect(dirs['forge.home']).toBe(realForge)
      const runtimeDir = dirs['task_loop.runtime_dir']!
      expect(
        runtimeDir.startsWith(realForge + sep),
        `应为真实路径写法：${runtimeDir}`,
      ).toBe(true)
      // 反例：未规范化按入口拼写派生的 runtime_dir 与注册表输出不相等
      expect(join(entry, 'forge', 'projects')).not.toBe(
        runtimeDir.slice(0, join(entry, 'forge', 'projects').length),
      )
      // 同一变体两次解析稳定
      expect(await deriveRuntimeDir(join(entry, 'forge'), ws)).toEqual(dirs)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('场景二：短名/大小写变体拼写下发 → 解析结果与标准写法字符串相等，派生以标准真实 forge 根开头，两次解析稳定', async () => {
    const root = mkdtempSync(join(tmpdir(), 'task-loop-dir-variant-case-'))
    const ws = mkdtempSync(join(tmpdir(), 'task-loop-dir-variant-ws2-'))
    try {
      let form = root
      if (process.platform === 'win32') {
        const short = shortPathOf(root)
        if (short === undefined) {
          console.warn(
            '[home-variant-runtime-dir.test] 本卷禁用 8.3 短文件名（ShortPath 展开与原路径相同）——短名分支跳过，仅测大小写变体',
          )
        } else {
          form = short
        }
      } else if (caseSensitiveFs(root)) {
        console.warn(
          '[home-variant-runtime-dir.test] 文件系统大小写敏感——大小写变体指向不同目录，跳过并说明',
        )
        return
      }
      const standardForge = canonicalizePath(join(form, 'forge'))
      const variantForge = caseSwap(join(form, 'forge'))
      if (variantForge === standardForge) return // 路径无字母段，变体构造不了——跳过并说明
      // 反例（纯字符串事实）：变体拼写与标准写法未经规范化的拼接结果不相等
      expect(variantForge).not.toBe(standardForge)
      const dirs = await deriveRuntimeDir(variantForge, ws)
      expect(dirs['forge.home']).toBe(standardForge)
      const runtimeDir = dirs['task_loop.runtime_dir']!
      expect(
        runtimeDir.startsWith(standardForge + sep),
        `应为标准写法真实路径：${runtimeDir}`,
      ).toBe(true)
      // 同一变体两次解析稳定
      expect(await deriveRuntimeDir(variantForge, ws)).toEqual(dirs)
    } finally {
      rmSync(ws, { recursive: true, force: true })
      rmSync(root, { recursive: true, force: true })
    }
  })
})
