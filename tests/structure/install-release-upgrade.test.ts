// scripts/install-release.mjs 升级径回归：已装 file: 装法指向别的发布目录时必须走卸载重装，
// 指向本 bundle 目录时才走「不重装仅校验」。经 --dry-run 驱动真实脚本（零安装副作用），
// profile 与发布目录均为临时夹具。
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const SCRIPT = join(ROOT, 'scripts', 'install-release.mjs')

const tmpRoots: string[] = []
afterEach(() => {
  for (const dir of tmpRoots.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

/** 夹具：隔离 DSH_HOME（desktop profile 已初始化）+ 可按名建出的伪发布目录 */
function fixture(installedSpec: string): { home: string; bundle: string } {
  const home = mkdtempSync(join(tmpdir(), 'install-release-'))
  tmpRoots.push(home)
  const profile = join(home, 'profiles', 'desktop')
  mkdirSync(profile, { recursive: true })
  writeFileSync(
    join(profile, 'package.json'),
    JSON.stringify({
      name: 'dsh-profile-desktop',
      dependencies: { '@dsh-forge/forge': installedSpec },
    }),
  )
  return { home, bundle: makeBundle(home, '0.38.1') }
}

function makeBundle(home: string, version: string): string {
  const dir = join(home, 'release', version, 'bundle')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@dsh-forge/forge', version }),
  )
  writeFileSync(join(dir, 'cordis.patch.yml'), '')
  return dir
}

function run(home: string, bundle: string): string {
  // 「不重装仅校验」径在夹具 profile 上按设计以「成员不可解析」非零退出，故不断言退出码，只读输出
  const r = spawnSync(
    process.execPath,
    [SCRIPT, '--bundle', bundle, '--dry-run'],
    {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: home },
      windowsHide: true,
    },
  )
  return `${r.stdout ?? ''}${r.stderr ?? ''}`
}

describe('install-release · file: 装法在场的升级径', () => {
  it('已装 file: 指向别的发布目录（上一版）→ 卸载后按本目录重装', () => {
    const old = makeBundle(
      mkdtempSync(join(tmpdir(), 'install-release-old-')),
      '0.37.1',
    )
    tmpRoots.push(resolve(old, '..', '..'))
    const { home, bundle } = fixture(`file:${old.replaceAll('\\', '/')}`)
    const out = run(home, bundle)
    expect(out).toContain('按升级处理')
    expect(out).toContain(`remove @dsh-forge/forge`)
    expect(out).toContain(`add file:${bundle.replaceAll('\\', '/')}`)
  })

  it('已装 file: 指向本 bundle 目录（相对形态写法）→ 不重装，仅校验', () => {
    const home = mkdtempSync(join(tmpdir(), 'install-release-'))
    tmpRoots.push(home)
    const bundle = makeBundle(home, '0.38.1')
    const profile = join(home, 'profiles', 'desktop')
    mkdirSync(profile, { recursive: true })
    // 相对路径 + 正斜杠：与脚本内部的绝对形态写法不同，须判为同一目录
    const relSpec = `file:${relative(profile, bundle).replaceAll('\\', '/')}`
    writeFileSync(
      join(profile, 'package.json'),
      JSON.stringify({
        name: 'dsh-profile-desktop',
        dependencies: { '@dsh-forge/forge': relSpec },
      }),
    )
    const out = run(home, bundle)
    expect(out).toContain('不重装，仅校验')
    expect(out).not.toContain('remove @dsh-forge/forge')
  })
})
