// resolveSourceHome 单测（test-host-toolchain——源 home 解析积木）。
// 解析序 TEST_HOST_SOURCE_HOME > DSH_HOME > ~/.dsh，逐级验 profiles/web 在场；
// fixture = 临时目录 + env 注入（homedir 同样注入，不触真实用户目录）。正例断言
// 三级各自命中与优先级；反例断言三级皆不可用时抛错且说明逐级原因。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { realDeps, resolveSourceHome } from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 造带 web profile 的 home 夹具 */
function makeHome(label: string, opts: { withWebProfile: boolean }): string {
  const dir = mkdtempSync(join(tmpdir(), `test-host-src-${label}-`))
  tempRoots.push(dir)
  if (opts.withWebProfile) {
    mkdirSync(join(dir, 'profiles', 'web'), { recursive: true })
    writeFileSync(join(dir, 'profiles', 'web', 'marker.txt'), 'web-profile')
  }
  return dir
}

/** 组装注入 deps：env 逐项置空以隔离宿主环境，homedir 指向夹具 */
function depsWith(env: Record<string, string | undefined>, home?: string) {
  return {
    fs: realDeps.fs,
    env: { TEST_HOST_SOURCE_HOME: undefined, DSH_HOME: undefined, ...env },
    homedir: () => home ?? join(tempRoots[0] ?? '.', 'no-such-home'),
  }
}

describe('resolveSourceHome（TEST_HOST_SOURCE_HOME > DSH_HOME > ~/.dsh 逐级验 profiles/web）', () => {
  it('TEST_HOST_SOURCE_HOME 置位且有 web profile → 返回该级（最高优先）', () => {
    const home = makeHome('tsh', { withWebProfile: true })
    expect(resolveSourceHome(depsWith({ TEST_HOST_SOURCE_HOME: home }))).toBe(
      home,
    )
  })

  it('TEST_HOST_SOURCE_HOME 缺席、DSH_HOME 有 web profile → 返回 DSH_HOME', () => {
    const home = makeHome('dshhome', { withWebProfile: true })
    expect(resolveSourceHome(depsWith({ DSH_HOME: home }))).toBe(home)
  })

  it('两级 env 皆缺席 → 回落 ~/.dsh（注入 homedir，不读真实用户目录）', () => {
    const parent = mkdtempSync(join(tmpdir(), 'test-host-src-userhome-'))
    tempRoots.push(parent)
    mkdirSync(join(parent, '.dsh', 'profiles', 'web'), { recursive: true })
    writeFileSync(
      join(parent, '.dsh', 'profiles', 'web', 'marker.txt'),
      'web-profile',
    )
    expect(resolveSourceHome(depsWith({}, parent))).toBe(join(parent, '.dsh'))
  })

  it('高级有 web profile → 优先于低级可用级（序不变）', () => {
    const tsh = makeHome('tsh', { withWebProfile: true })
    const dshHome = makeHome('dshhome', { withWebProfile: true })
    expect(
      resolveSourceHome(
        depsWith({ TEST_HOST_SOURCE_HOME: tsh, DSH_HOME: dshHome }, dshHome),
      ),
    ).toBe(tsh)
  })

  it('显式置位级无 web profile → 跳级到下一可用级（逐级验在场，不提前失败）', () => {
    const bare = makeHome('bare', { withWebProfile: false })
    const dshHome = makeHome('dshhome', { withWebProfile: true })
    expect(
      resolveSourceHome(
        depsWith({ TEST_HOST_SOURCE_HOME: bare, DSH_HOME: dshHome }),
      ),
    ).toBe(dshHome)
  })

  it('三级皆未置位/缺席 → 抛错且逐级说明原因', () => {
    expect(() => resolveSourceHome(depsWith({}))).toThrow(
      /TEST_HOST_SOURCE_HOME[\s\S]*DSH_HOME[\s\S]*\.dsh/,
    )
  })

  it('置位但 web profile 全缺 → 抛错且说明 profiles/web 缺席', () => {
    const bare = makeHome('bare', { withWebProfile: false })
    const userHome = makeHome('userhome', { withWebProfile: false })
    expect(() =>
      resolveSourceHome(depsWith({ TEST_HOST_SOURCE_HOME: bare }, userHome)),
    ).toThrow(/profiles\/web 缺席/)
  })
})
