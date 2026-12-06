// 转出关系单测（test-host-toolchain——e2e 支撑层五类函数单源）：
// ① 五类函数在仓内只有一个实现定义站点，位于 scripts/test-host.mjs（全仓源码扫描
//    function 声明——转出层为箭头/直转出，不再出现 function 声明）；
// ② 转出面与 mjs 实现指向同一函数引用（纯函数直转出恒等；deps 包装层逐名核销
//    「转出体调用 Impl」+ 行为等价样本）；
// ③ scripts/test-host.mjs 源文本零 @dsh-forge/lib-db / apps/host import。
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as forgeCombo from '../../../e2e/support/forge-combo.js'
import * as webBootAuth from '../../../e2e/support/web-boot-auth.js'
import {
  BOOT_URL_LINE,
  extractBootToken,
  generationMarker,
  sanitizedCliEnv,
  versionPairs,
} from '../../../scripts/test-host.mjs'

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..')
const MJS = 'scripts/test-host.mjs'

const tempRoots: string[] = []
afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 五类函数全集（起 dsh web / 上线行解析 / 取安装源 / 版本比对 / 世代标记 + 冷启动解析） */
const NAMES = [
  'sanitizedCliEnv',
  'runDsh',
  'forgeInstallSource',
  'versionPairs',
  'resolveInstalledPkgDir',
  'generationMarker',
  'generationDriftViolations',
  'extractBootToken',
] as const

const SCAN_DIRS = ['scripts', 'e2e', 'lib', 'plugins', 'tests'] // apps 扫描根随壳退役（1.7）；packages 根随整体退役出表（host-and-packages-retirement 1.15）
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'release',
  'coverage',
  '.git',
  'profile.dev',
])
const EXTS = new Set(['.ts', '.tsx', '.mts', '.mjs', '.cjs', '.js'])

/** 仓内源码文件清单（相对 POSIX 路径） */
function collectSources(): string[] {
  const out: string[] = []
  const walk = (abs: string, rel: string): void => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue
      const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(join(abs, entry.name), childRel)
      else if (EXTS.has(entry.name.slice(entry.name.lastIndexOf('.'))))
        out.push(childRel)
    }
  }
  for (const dir of SCAN_DIRS) walk(join(REPO_ROOT, dir), dir)
  return out
}

describe('五类函数实现单源（scripts/test-host.mjs 唯一定义站点）', () => {
  const sources = collectSources().map((rel) => ({
    rel,
    text: readFileSync(join(REPO_ROOT, rel), 'utf8'),
  }))

  it('逐名 function 声明恰一且落在 scripts/test-host.mjs', () => {
    for (const name of NAMES) {
      const declHits = sources
        .filter(({ text }) =>
          new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(text),
        )
        .map(({ rel }) => rel)
      expect(declHits, `${name} 的实现定义站点`).toEqual([MJS])
    }
  })

  it('逐名在 mjs 导出面为函数（纯函数）或可调用实现', () => {
    const mod = readFileSync(join(REPO_ROOT, MJS), 'utf8')
    for (const name of NAMES) {
      expect(mod).toMatch(
        new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b`),
      )
    }
  })

  it('转出层不再持有实现（deps 包装/直转出形态）', () => {
    const combo =
      sources.find(({ rel }) => rel === 'e2e/support/forge-combo.ts')?.text ??
      ''
    const auth =
      sources.find(({ rel }) => rel === 'e2e/support/web-boot-auth.ts')?.text ??
      ''
    for (const name of [
      'sanitizedCliEnv',
      'runDsh',
      'forgeInstallSource',
      'versionPairs',
      'generationDriftViolations',
    ] as const) {
      expect(combo, `${name} 转出体须调用 ${name}Impl`).toMatch(
        new RegExp(`\\b${name}Impl\\s*\\(`),
      )
    }
    expect(auth).toMatch(
      /export\s*\{\s*BOOT_URL_LINE,\s*extractBootToken\s*\}\s*from\s*'\.\.\/\.\.\/scripts\/test-host\.mjs'/,
    )
  })
})

describe('转出面与 mjs 实现同一引用 / 行为等价', () => {
  it('纯函数直转出——引用恒等', () => {
    expect(forgeCombo.generationMarker).toBe(generationMarker)
  })

  it('deps 包装层行为等价样本（sanitizedCliEnv / forgeInstallSource / versionPairs）', () => {
    expect(forgeCombo.sanitizedCliEnv('X:\\home')).toEqual(
      sanitizedCliEnv({ env: process.env }, 'X:\\home'),
    )
    expect(forgeCombo.forgeInstallSource({ forgeDir: 'X:\\forge' })).toBe(
      'X:\\forge',
    )
    const fakeNodeModules = mkdtempSync(join(tmpdir(), 'test-host-reexport-'))
    tempRoots.push(fakeNodeModules)
    mkdirSync(join(fakeNodeModules, '@dsh-forge', 'forge'), { recursive: true })
    writeFileSync(
      join(fakeNodeModules, '@dsh-forge', 'forge', 'package.json'),
      JSON.stringify({ version: '0.0.0' }),
      'utf8',
    )
    const pluginsRoot = join(REPO_ROOT, 'plugins')
    expect(
      forgeCombo.versionPairs(fakeNodeModules, ['@dsh-forge/forge']),
    ).toEqual(
      versionPairs(
        {
          fs: {
            readFileSync: (p: string, e?: string): string =>
              readFileSync(p, (e ?? 'utf8') as BufferEncoding),
          },
          pluginsRoot,
        },
        fakeNodeModules,
        ['@dsh-forge/forge'],
      ),
    )
  })

  it('extractBootToken——web-boot-auth 转出引用恒等 + 端口定向行为', () => {
    expect(webBootAuth.extractBootToken).toBe(extractBootToken)
    const stdout =
      'starting…\ndsh web: http://127.0.0.1:19831/?token=abc.123-def\n'
    expect(webBootAuth.extractBootToken(stdout, 19831)).toBe('abc.123-def')
    expect(webBootAuth.extractBootToken(stdout, 1)).toBeUndefined()
    expect(webBootAuth.extractBootToken('starting…\n', 19831)).toBeUndefined()
    expect(BOOT_URL_LINE).toBeInstanceOf(RegExp)
  })
})

describe('scripts/test-host.mjs 禁区 import', () => {
  it('源文本零 @dsh-forge/lib-db 与 apps/host import', () => {
    const mod = readFileSync(join(REPO_ROOT, MJS), 'utf8')
    expect(mod).not.toMatch(/import\s[^;]*(@dsh-forge\/lib-db|apps\/host)/)
  })
})

describe('e2e/support 转出层消费者清单 pin（既有消费者零改动锚）', () => {
  it('引用 forge-combo.js / web-boot-auth.js 的仓内测试文件集合恰好为既有清单', () => {
    const consumers = collectSources()
      .filter((rel) =>
        /from\s+'[^']*e2e\/support\/(forge-combo|web-boot-auth)\.js'/.test(
          readFileSync(join(REPO_ROOT, rel), 'utf8'),
        ),
      )
      .sort()
    expect(consumers).toEqual([
      'tests/forge/bundle/support.ts',
      'tests/forge/forge-npm-profile-minchain/build-approval.test.ts',
      'tests/forge/forge-npm-profile-minchain/copy-variant.test.ts',
      'tests/forge/forge-npm-profile-minchain/forge-npm-profile-minchain.spec.ts',
      'tests/forge/forge-npm-profile-minchain/generation-drift.test.ts',
      'tests/forge/forge-npm-profile-minchain/install-source.test.ts',
      'tests/forge/forge-npm-profile-minchain/runtime-shadow.test.ts',
      'tests/forge/forge-npm-profile-minchain/web-boot-auth.test.ts',
      'tests/forge/test-host/reexport.test.ts',
    ])
  })
})
