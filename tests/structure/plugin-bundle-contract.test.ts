// plugin-bundle.mjs 契约测试（bug c146dec8 回归守卫）：
//   a. 配置/参数失败形态——经子进程 spawnSync 跑 CLI 断 exit code 与 stderr（node 直呼，零 cmd 壳）；
//   b. 直接 import 共享脚本已 export 的审计函数，对 tmp 目录人造违规 dist 逐类命中；
//   c. auditTarballManifest / auditTarballTree 对人造违规各报违规；
//   d. self-check CLI 对人造违规 dist exit 非 0 且 stderr 含违规信息。
// 所有夹具在测试内用 tmp 目录构造，用完清理；不触碰正式装配。
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..')
const CLI = resolve(ROOT, 'scripts/plugin-bundle.mjs')

const pb = (await import(CLI)) as {
  auditDist(
    pkgDir: string,
    options?: {
      requireDist?: boolean
      exportsPrefixes?: string[]
      allowMissing?: string[]
      allowPrivate?: string[]
      buildTimeExternals?: { specifiers: string[]; prefixes: string[] } | null
    },
  ): string[]
  auditTarballManifest(manifest: {
    dependencies?: Record<string, string>
  }): string[]
  auditTarballTree(rootDir: string): string[]
  BUILD_TIME_EXTERNALS: { specifiers: string[]; prefixes: string[] }
  inlinedPlatformModules(source: string): string[]
}
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

// ── tmp 夹具 ────────────────────────────────────────────────────────────────

let scratch: string[] = []
afterEach(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
  scratch = []
})

const FIXTURE_ID = '@dsh-forge/fixture'

/** fixture package.json 叠加片段（dependencies 族 + exports/scripts/files 子集） */
interface PluginPkgFragment {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  scripts?: Record<string, string>
  files?: string[]
  exports?: Record<
    string,
    { types?: string; import?: string; default?: string }
  >
}

/** tmp 插件目录：package.json + scripts/bundle.config.mjs（configSource 省略 = 不写配置）。 */
function tmpPlugin(
  name: string,
  configSource?: string,
  pkgExtra: PluginPkgFragment = {},
): string {
  const dir = mkdtempSync(join(tmpdir(), `dshf-bundle-contract-${name}-`))
  scratch.push(dir)
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: FIXTURE_ID, version: '0.0.0', ...pkgExtra }),
  )
  if (configSource !== undefined)
    writeFileSync(join(dir, 'scripts', 'bundle.config.mjs'), configSource)
  return dir
}

/** node 直呼 CLI（零 cmd 壳，windowsHide）。 */
function runCli(args: string[]): { status: number | null; stderr: string } {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  })
  return { status: r.status, stderr: r.stderr ?? '' }
}

const configOf = (body: string) => `export default { ${body} }\n`

// ── a. 配置/参数失败形态 ────────────────────────────────────────────────────

describe('plugin-bundle CLI 配置/参数受控失败（bug c146dec8）', () => {
  it('配置文件缺席 → exit 非 0 且 stderr 含配置路径', () => {
    const dir = tmpPlugin('no-config')
    const r = runCli(['clean', dir])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('配置缺席')
    expect(r.stderr).toContain(dir)
  })

  it('default export 缺 → exit 非 0', () => {
    const dir = tmpPlugin('no-default', 'export const x = 1\n')
    const r = runCli(['clean', dir])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('default export')
    expect(r.stderr).toContain(dir)
  })

  it('id 非 string → exit 非 0 且 stderr 指名 id', () => {
    const dir = tmpPlugin('id-non-string', configOf('id: 42'))
    const r = runCli(['clean', dir])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('id')
    expect(r.stderr).toContain(dir)
  })

  it('id ≠ package.json name → exit 非 0 且报不一致', () => {
    const dir = tmpPlugin('id-mismatch', configOf(`id: '@dsh-forge/other'`))
    const r = runCli(['clean', dir])
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('不一致')
    expect(r.stderr).toContain(dir)
  })

  it.each([
    ['entries 非数组', 'client: { entries: 42, external: [] }'],
    ['entries 空数组', 'client: { entries: [], external: [] }'],
    [
      'entries 含非 string 元素',
      `client: { entries: ['src/x.ts', 42], external: [] }`,
    ],
  ])('%s → exit 非 0 且 stderr 含 configPath 与字段名', (_label, body) => {
    const dir = tmpPlugin(
      'bad-entries',
      configOf(`id: '${FIXTURE_ID}', ${body}`),
    )
    const r = runCli(['clean', dir])
    expect(r.status, `stderr: ${r.stderr}`).not.toBe(0)
    expect(r.stderr).toContain('entries')
    expect(r.stderr).toContain(dir)
  })

  it('host.entries 非法同样受控失败', () => {
    const dir = tmpPlugin(
      'bad-host-entries',
      configOf(
        `id: '${FIXTURE_ID}', host: { entries: 'src/index.ts', external: [] }`,
      ),
    )
    const r = runCli(['clean', dir])
    expect(r.status, `stderr: ${r.stderr}`).not.toBe(0)
    expect(r.stderr).toContain('host.entries')
    expect(r.stderr).toContain(dir)
  })

  it('未知顶层字段 → exit 非 0 且指名字段名', () => {
    const dir = tmpPlugin(
      'unknown-field',
      configOf(`id: '${FIXTURE_ID}', bogus: {}`),
    )
    const r = runCli(['clean', dir])
    expect(r.status, `stderr: ${r.stderr}`).not.toBe(0)
    expect(r.stderr).toContain('bogus')
  })

  it('--tarball 缺值 → 受控失败而非 TypeError', () => {
    const dir = tmpPlugin(
      'tarball-no-value',
      configOf(
        `id: '${FIXTURE_ID}', selfCheck: { audit: { requireDist: true }, tarball: true }`,
      ),
    )
    const r = runCli(['self-check', dir, '--tarball'])
    expect(r.status, `stderr: ${r.stderr}`).not.toBe(0)
    expect(r.stderr).toContain('--tarball')
    expect(r.stderr).not.toContain('TypeError')
  })

  it('合法最小配置（clean 子命令）exit 0——校验不误伤合法配置', () => {
    const dir = tmpPlugin('ok-config', configOf(`id: '${FIXTURE_ID}'`))
    const r = runCli(['clean', dir])
    expect(r.status, `stderr: ${r.stderr}`).toBe(0)
  })
})

// ── b. auditDist 直接 import 审计（tmp 人造违规 dist）─────────────────────────

/** tmp dist 夹具：写 package.json（含 exports 可选）+ dist 内 .js 文件。 */
function tmpDist(
  name: string,
  files: Record<string, string>,
  pkg: PluginPkgFragment = {},
): string {
  const dir = tmpPlugin(name, undefined, pkg)
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel)
    mkdirSync(resolve(p, '..'), { recursive: true })
    writeFileSync(p, content)
  }
  return dir
}

describe('auditDist 人造违规 dist 逐类命中（直接 import 共享脚本）', () => {
  it('悬空相对引用 → 违规', () => {
    const dir = tmpDist('dangling', {
      'dist/host/x.js': `import './missing'\n`,
    })
    const v = pb.auditDist(dir, { requireDist: true })
    expect(v.some((s) => s.includes('悬空') && s.includes('./missing'))).toBe(
      true,
    )
  })

  it('@dsh-forge/* 裸名 → 违规', () => {
    const dir = tmpDist('private-bare', {
      'dist/host/x.js': `import '@dsh-forge/project'\n`,
    })
    const v = pb.auditDist(dir, { requireDist: true })
    expect(v.some((s) => s.includes('@dsh-forge/project'))).toBe(true)
  })

  it('裸模块不在 dependencies → 违规', () => {
    const dir = tmpDist('bare-dep', { 'dist/host/x.js': `import 'left-pad'\n` })
    const v = pb.auditDist(dir, { requireDist: true })
    expect(
      v.some((s) => s.includes('left-pad') && s.includes('dependencies')),
    ).toBe(true)
  })

  it('exports 声明路径缺席 → 违规', () => {
    const dir = tmpDist(
      'exports-missing',
      { 'dist/host/x.js': `import 'node:path'\n` },
      { exports: { '.': { import: './dist/host/index.js' } } },
    )
    const v = pb.auditDist(dir, { requireDist: true })
    expect(v.some((s) => s.includes('./dist/host/index.js'))).toBe(true)
  })

  it('allowMissing 正例（豁免清单内 → 零违规）/ 反例（清单外 → 仍违规）', () => {
    const pkg = { exports: { '.': { import: './dist/host/index.js' } } }
    const withFile = tmpDist(
      'allow-missing-hit',
      { 'dist/host/x.js': `import 'node:path'\n` },
      pkg,
    )
    expect(
      pb.auditDist(withFile, {
        requireDist: true,
        allowMissing: ['./dist/host/index.js'],
      }),
    ).toEqual([])
    expect(
      pb.auditDist(withFile, {
        requireDist: true,
        allowMissing: ['./dist/host/other.js'],
      }).length,
    ).toBeGreaterThan(0)
  })

  it('allowPrivate 正例（白名单 ∧ file: 双条件成立 → 零违规）/ 反例（任一条件缺失 → 违规）', () => {
    const src = { 'dist/host/x.js': `import '@dsh-forge/project'\n` }
    const ok = tmpDist('allow-private-ok', src, {
      dependencies: { '@dsh-forge/project': 'file:../project' },
    })
    expect(
      pb.auditDist(ok, {
        requireDist: true,
        allowPrivate: ['@dsh-forge/project'],
      }),
    ).toEqual([])
    const noFileDep = tmpDist('allow-private-no-file', src, {
      dependencies: { '@dsh-forge/project': '^1.0.0' },
    })
    expect(
      pb.auditDist(noFileDep, {
        requireDist: true,
        allowPrivate: ['@dsh-forge/project'],
      }).length,
    ).toBeGreaterThan(0)
    const notWhitelisted = tmpDist('allow-private-no-name', src, {
      dependencies: { '@dsh-forge/project': 'file:../project' },
    })
    expect(
      pb.auditDist(notWhitelisted, {
        requireDist: true,
        allowPrivate: ['@dsh-forge/spec'],
      }).length,
    ).toBeGreaterThan(0)
    expect(
      pb.auditDist(notWhitelisted, { requireDist: true, allowPrivate: [] })
        .length,
    ).toBeGreaterThan(0)
  })

  it('buildTimeExternals 正例（声明面内 → 零违规）/ 反例（null → 违规）', () => {
    const files = { 'dist/ui/index.js': `import 'mermaid'\n` }
    const dir = tmpDist('build-time-ext', files)
    expect(
      pb.auditDist(dir, {
        requireDist: true,
        buildTimeExternals: pb.BUILD_TIME_EXTERNALS,
      }),
    ).toEqual([])
    expect(
      pb.auditDist(dir, { requireDist: true, buildTimeExternals: null }).length,
    ).toBeGreaterThan(0)
  })
})

// ── c. tarball 审计 ─────────────────────────────────────────────────────────

describe('auditTarballManifest / auditTarballTree 人造违规', () => {
  it('workspace 协议依赖 → 违规；实体版本 → 零违规', () => {
    expect(
      pb.auditTarballManifest({ dependencies: { x: 'workspace:*' } }).length,
    ).toBeGreaterThan(0)
    expect(
      pb.auditTarballManifest({
        dependencies: { '@dsh-forge/fixture': 'file:../fixture' },
      }).length,
    ).toBeGreaterThan(0)
    expect(pb.auditTarballManifest({ dependencies: { x: '^1.0.0' } })).toEqual(
      [],
    )
  })

  it('临时树 symlink → 违规；无链接树 → 零违规', () => {
    const dir = tmpPlugin('tree-symlink')
    mkdirSync(join(dir, 'tree/real'), { recursive: true })
    symlinkSync(join(dir, 'tree/real'), join(dir, 'tree/link'), 'junction')
    expect(pb.auditTarballTree(join(dir, 'tree')).length).toBeGreaterThan(0)

    const clean = tmpPlugin('tree-clean')
    mkdirSync(join(clean, 'tree/real'), { recursive: true })
    writeFileSync(join(clean, 'tree/real/a.js'), 'export {}\n')
    expect(pb.auditTarballTree(join(clean, 'tree'))).toEqual([])
  })
})

// ── d. self-check CLI 对人造违规 dist ───────────────────────────────────────

describe('self-check CLI 人造违规 dist 受控失败', () => {
  it('dist 含 @dsh-forge/* 裸名 → exit 非 0 且 stderr 含违规信息', () => {
    const dir = tmpDist(
      'self-check-violation',
      { 'dist/host/bad.js': `import '@dsh-forge/project'\n` },
      {},
    )
    // 覆写 config：tmpPlugin 已写 package.json；补配置文件
    writeFileSync(
      join(dir, 'scripts', 'bundle.config.mjs'),
      configOf(
        `id: '${FIXTURE_ID}', selfCheck: { audit: { requireDist: true } }`,
      ),
    )
    const r = runCli(['self-check', dir])
    expect(r.status, `stderr: ${r.stderr}`).not.toBe(0)
    expect(r.stderr).toContain('违规')
  })

  it('合规 dist（node: 内建引用 + exports 在位）→ exit 0', () => {
    const dir = tmpDist(
      'self-check-clean',
      { 'dist/host/index.js': `import 'node:path'\n` },
      { exports: { '.': { import: './dist/host/index.js' } } },
    )
    writeFileSync(
      join(dir, 'scripts', 'bundle.config.mjs'),
      configOf(
        `id: '${FIXTURE_ID}', selfCheck: { audit: { requireDist: true } }`,
      ),
    )
    const r = runCli(['self-check', dir])
    expect(r.status, `stderr: ${r.stderr}`).toBe(0)
  })
})

// ── e. 平台家族内联守卫（bug 7d5a64c9）──────────────────────────────────────
// react / react-dom 只能外置取宿主种子表单例；审计只扫残留说明符，内联后说明符消失
// 即不可见——内联的 react-dom@18 在 React 19 前端宿主求值期读 __SECRET_INTERNALS… 崩。

describe('inlinedPlatformModules 按路径注释识别内联 react 家族', () => {
  const pnpmReactDom = `// ../../node_modules/.pnpm/react-dom@18.3.1_react@18.3.1/node_modules/react-dom/cjs/react-dom.development.js`
  const plainReact = `// ../node_modules/react/index.js`

  it('内联 react-dom（pnpm 布局）→ 指名该模块路径', () => {
    const hits = pb.inlinedPlatformModules(
      `var x = 1\n${pnpmReactDom}\nvar React = require("react");\n`,
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('react-dom')
  })

  it('内联 react（普通布局）→ 违规', () => {
    expect(
      pb.inlinedPlatformModules(`${plainReact}\nmodule.exports = {}`),
    ).toHaveLength(1)
  })

  it('外置 require 与同名前缀第三方包 → 零违规', () => {
    const source = [
      `// ../node_modules/react-qr-code/lib/index.js`,
      `var import_react = __toESM(require("react"));`,
      `var import_jsx_runtime = require("react/jsx-runtime");`,
      `var createPortal = require("react-dom").createPortal;`,
    ].join('\n')
    expect(pb.inlinedPlatformModules(source)).toEqual([])
  })

  it('runClient 构建期挂载内联守卫（命中即硬失败）', () => {
    const script = read('scripts/plugin-bundle.mjs')
    expect(script).toContain('platformInlineGuard(pluginDir)')
  })
})

// 夹具自证：tmpPlugin 确实在盘（避免假绿——夹具没建成时断言全空过）
describe('夹具自证', () => {
  it('tmp 夹具目录在盘且含 package.json', () => {
    const dir = tmpPlugin('sanity', configOf(`id: '${FIXTURE_ID}'`))
    expect(existsSync(join(dir, 'package.json'))).toBe(true)
    expect(existsSync(join(dir, 'scripts', 'bundle.config.mjs'))).toBe(true)
  })
})
