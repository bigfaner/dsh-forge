// resolveDshBin 单测（test-host-toolchain——dsh 入口解析积木）。
// 规则：TEST_HOST_DSH_BIN 置位即取该值；否则取 PATH 上的 dsh（win32 按 PATHEXT
// 垫片解析）。fixture = 临时目录 + env 注入，platform 注入不触真实平台分支。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { realDeps, resolveDshBin } from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 造 PATH 目录夹具，写入指定垫片文件 */
function makePathDir(files: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'test-host-bin-'))
  tempRoots.push(dir)
  for (const file of files) writeFileSync(join(dir, file), 'shim')
  return dir
}

/** 组装注入 deps：env 逐项置空以隔离宿主环境 */
function depsWith(
  env: Record<string, string | undefined>,
  platform: 'win32' | 'linux',
) {
  return {
    fs: realDeps.fs,
    env: {
      TEST_HOST_DSH_BIN: undefined,
      PATH: undefined,
      PATHEXT: undefined,
      ...env,
    },
    platform,
  }
}

describe('resolveDshBin（TEST_HOST_DSH_BIN > PATH 上的 dsh）', () => {
  it('TEST_HOST_DSH_BIN 置位 → 原样取该值，不查 PATH', () => {
    expect(
      resolveDshBin(
        depsWith({ TEST_HOST_DSH_BIN: 'X:\\bin\\dsh.cmd' }, 'win32'),
      ),
    ).toBe('X:\\bin\\dsh.cmd')
  })

  it('override 置位且 PATH 无 dsh → 仍取 override（PATH 缺席不打扰）', () => {
    expect(
      resolveDshBin(
        depsWith(
          { TEST_HOST_DSH_BIN: '/usr/local/bin/dsh', PATH: '' },
          'linux',
        ),
      ),
    ).toBe('/usr/local/bin/dsh')
  })

  it('win32：PATH 目录含 dsh.cmd → 返回垫片绝对路径（存在性判定与大小写无关）', () => {
    const dir = makePathDir(['dsh.cmd'])
    const resolved = resolveDshBin(
      depsWith(
        { PATH: `${dir}${delimiter}Z:\\absent`, PATHEXT: '.cmd' },
        'win32',
      ),
    )
    expect(resolved.toLowerCase()).toBe(join(dir, 'dsh.cmd').toLowerCase())
  })

  it('win32：PATHEXT 序决定命中（.exe 先于 .cmd）', () => {
    const dir = makePathDir(['dsh.cmd', 'dsh.exe'])
    const resolved = resolveDshBin(
      depsWith({ PATH: dir, PATHEXT: '.exe;.cmd' }, 'win32'),
    )
    expect(resolved.toLowerCase().endsWith('.exe')).toBe(true)
  })

  it('非 win32：PATH 目录含 dsh → 返回该路径', () => {
    const dir = makePathDir(['dsh'])
    expect(resolveDshBin(depsWith({ PATH: dir }, 'linux'))).toBe(
      join(dir, 'dsh'),
    )
  })

  it('PATH 全程无 dsh → 抛错并提示 TEST_HOST_DSH_BIN 可覆盖', () => {
    expect(() =>
      resolveDshBin(depsWith({ PATH: makePathDir([]) }, 'win32')),
    ).toThrow(/TEST_HOST_DSH_BIN/)
  })
})
