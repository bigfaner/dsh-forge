// generate-typert 生成链契约测试：
//   1. 脚本源取材面：shared/ 复制分支 + 落空工件占位分支（骨架阶段生效路径）；
//   2. 冒烟执行一次生成脚本：五件占位工件在场且非空（测试跑批不依赖先 build）；
//   3. package.json 契约：exports（./typert + ./remote）、files（dist/typert.* 五件）、
//      build 链（生成步插在 tsc -b 之前）、typert 依赖与 dsh.client.external。
// 配方正本 = plugins/spec/scripts/generate-typert.mjs（shared/ 复制分支与占位分支同源）。
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const scriptPath = join(pkgDir, 'scripts', 'generate-typert.mjs')
const packageJsonPath = join(pkgDir, 'package.json')

const readScriptSource = (): string => readFileSync(scriptPath, 'utf8')

const readPackageJson = (): {
  exports: Record<string, { types: string; default: string }>
  files: string[]
  scripts: { build: string }
  devDependencies: Record<string, string>
  dependencies: Record<string, string>
  dsh: { client: { platform: string; external?: string[] } }
} => JSON.parse(readFileSync(packageJsonPath, 'utf8'))

const PLACEHOLDER_ARTIFACTS = [
  'dist/typert.host.js',
  'dist/typert.host.d.ts',
  'dist/typert.remote-client.js',
  'dist/typert.remote-client.d.ts',
  'dist/typert.remote-client.d.ts.map',
]

describe('knowledge generate-typert 生成链', () => {
  it('脚本源含 shared/ 复制分支', () => {
    const source = readScriptSource()
    expect(source).toContain(
      "copyTree(join(pkgDir, 'shared'), join(stagingPkg, 'shared'))",
    )
    expect(source).toContain("existsSync(join(pkgDir, 'shared'))")
    // ui 对 shared 的 import 是复制分支的存在理由（锚：kit-types）。
    expect(source).toContain("join(stagingPkg, 'ui')")
  })

  it('脚本源含落空工件占位分支（五件：typert.host + typert.remote-client + map）', () => {
    const source = readScriptSource()
    expect(source).toContain('PLACEHOLDER_ARTIFACTS')
    for (const name of [
      'typert.host.js',
      'typert.host.d.ts',
      'typert.remote-client.js',
      'typert.remote-client.d.ts',
      'typert.remote-client.d.ts.map',
    ]) {
      expect(source).toContain(`'${name}'`)
    }
    expect(source).toContain('if (!remoteSurface)')
  })

  it('冒烟执行生成脚本：五件工件在场且非空', () => {
    const run = spawnSync(process.execPath, [scriptPath], {
      cwd: pkgDir,
      encoding: 'utf8',
      windowsHide: true,
    })
    expect(run.status, run.stderr).toBe(0)
    for (const rel of PLACEHOLDER_ARTIFACTS) {
      const stat = readFileSync(join(pkgDir, rel), 'utf8')
      expect(stat.length, `${rel} 应非空`).toBeGreaterThan(0)
    }
  })

  it('remote 工件含 TYPERT_REMOTE 具名导出（.js/.d.ts 声明一致）+ 九端点取材', () => {
    const run = spawnSync(process.execPath, [scriptPath], {
      cwd: pkgDir,
      encoding: 'utf8',
      windowsHide: true,
    })
    expect(run.status, run.stderr).toBe(0)
    const js = readFileSync(
      join(pkgDir, 'dist/typert.remote-client.js'),
      'utf8',
    )
    const dts = readFileSync(
      join(pkgDir, 'dist/typert.remote-client.d.ts'),
      'utf8',
    )
    // .js：具名导出 + 默认导出 + 真实贡献形态（forgeKnowledge 九端点逐一入 methods）。
    expect(js).toContain('export const TYPERT_REMOTE = createTypertRemoteInfo(')
    expect(js).toContain(`package: '@dsh-forge/knowledge'`)
    for (const method of [
      'browse',
      'listEntries',
      'entryDetail',
      'heat',
      'sessionRecall',
      'entryAction',
      'recallFeedback',
      'listNamespaces',
      'getNamespace',
    ]) {
      expect(js).toContain(`forgeKnowledge/${method}`)
    }
    expect(js).toContain('export default TYPERT_REMOTE')
    // .d.ts：同名具名声明 + 默认导出，与 .js 导出面一致。
    expect(dts).toContain(
      'export declare const TYPERT_REMOTE: TypertRemoteInfo',
    )
    expect(dts).toContain('export default TYPERT_REMOTE')
    // 生成工件面不落 any/unknown 逃逸（显式类型化口径）。
    expect(js).not.toMatch(/\bany\b/)
    expect(dts).not.toMatch(/\bany\b/)
  })

  it('package.json：exports 含 ./typert 与 ./remote（dist/typert.* 工件形）', () => {
    const pkg = readPackageJson()
    expect(pkg.exports['./typert']).toEqual({
      types: './dist/typert.host.d.ts',
      default: './dist/typert.host.js',
    })
    expect(pkg.exports['./remote']).toEqual({
      types: './dist/typert.remote-client.d.ts',
      default: './dist/typert.remote-client.js',
    })
  })

  it('package.json：files 含 dist/typert.* 五件', () => {
    const pkg = readPackageJson()
    for (const rel of PLACEHOLDER_ARTIFACTS) {
      expect(pkg.files).toContain(rel)
    }
  })

  it('package.json：build 链生成步插在 tsc -b 之前', () => {
    const build = readPackageJson().scripts.build
    const generateIdx = build.indexOf('node scripts/generate-typert.mjs')
    const tscIdx = build.indexOf('tsc -b')
    expect(generateIdx).toBeGreaterThan(-1)
    expect(tscIdx).toBeGreaterThan(-1)
    expect(generateIdx).toBeLessThan(tscIdx)
  })

  it('package.json：typert 依赖与 typescript、zod 版本与 spec 包一致', () => {
    const pkg = readPackageJson()
    const specPkg = JSON.parse(
      readFileSync(join(pkgDir, '..', 'spec', 'package.json'), 'utf8'),
    ) as {
      devDependencies: Record<string, string>
      dependencies: Record<string, string>
    }
    expect(pkg.devDependencies['@deepseek-ai/dsh-typert-generator']).toBe(
      specPkg.devDependencies['@deepseek-ai/dsh-typert-generator'],
    )
    expect(pkg.devDependencies['@deepseek-ai/dsh-typert-protocol']).toBe(
      specPkg.devDependencies['@deepseek-ai/dsh-typert-protocol'],
    )
    expect(pkg.devDependencies['typescript']).toBe('6.0.3')
    expect(pkg.dependencies['zod']).toBe(specPkg.dependencies['zod'])
  })

  it('package.json：dsh.client.external 含 dsh-api-gateway/client；旧运输面依赖 dsh-client-connection 随退役删除（dependencies 与 devDependencies 均不在）', () => {
    const pkg = readPackageJson()
    expect(pkg.dsh.client.external).toContain(
      '@deepseek-ai/dsh-api-gateway/client',
    )
    expect(
      pkg.dependencies,
      '旧运输面依赖不得回 dependencies',
    ).not.toHaveProperty('@deepseek-ai/dsh-client-connection')
    expect(
      pkg.devDependencies,
      '旧运输面依赖不得回 devDependencies（源码零引用）',
    ).not.toHaveProperty('@deepseek-ai/dsh-client-connection')
  })
})
