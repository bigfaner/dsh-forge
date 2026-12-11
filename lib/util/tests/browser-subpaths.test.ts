import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { build, type BuildResult } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { asRecord } from '../src/as-record.js'
import { remoteValueOf } from '../src/remote-envelope.js'

const LIB_UTIL_DIR =
  'Z:/project/dsh/dsh-forge/.forge/worktrees/plugins/lib/util'

type AsRecordModule = { asRecord: typeof asRecord }
type RemoteEnvelopeModule = { remoteValueOf: typeof remoteValueOf }

const bundleBrowser = async (specifier: string): Promise<BuildResult> =>
  build({
    stdin: {
      contents: `export * from ${JSON.stringify(specifier)}`,
      resolveDir: LIB_UTIL_DIR,
    },
    write: false,
    platform: 'browser',
    bundle: true,
    format: 'esm',
    logLevel: 'silent',
  })

const bundleTextOf = (result: BuildResult): string => {
  const outputFiles = result.outputFiles
  if (outputFiles === undefined) {
    throw new Error('esbuild bundle produced no output files')
  }
  const file = outputFiles[0]
  if (file === undefined) {
    throw new Error('esbuild bundle produced no output files')
  }
  return file.text
}

const importBundle = async <T>(result: BuildResult): Promise<T> => {
  const text = bundleTextOf(result)
  const dataUrl = `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
  return (await import(dataUrl)) as T
}

describe('lib-util 浏览器安全子路径（esbuild platform: browser）', () => {
  it('./as-record 打包成功且产物零 node: 依赖', async () => {
    const result = await bundleBrowser('@dsh-forge/lib-util/as-record')
    const text = bundleTextOf(result)
    expect(text).toContain('asRecord')
    expect(text).not.toContain('node:')
    expect(text).not.toContain('require("node:')
  })

  it('./remote-envelope 打包成功且产物零 node: 依赖', async () => {
    const result = await bundleBrowser('@dsh-forge/lib-util/remote-envelope')
    const text = bundleTextOf(result)
    expect(text).toContain('remoteValueOf')
    expect(text).not.toContain('node:')
    expect(text).not.toContain('require("node:')
  })

  it('asRecord 打包后与 src 直连行为等价', async () => {
    const result = await bundleBrowser('@dsh-forge/lib-util/as-record')
    const bundled = await importBundle<AsRecordModule>(result)
    const value = { a: 1 }
    expect(bundled.asRecord(value)).toBe(asRecord(value))
    expect(bundled.asRecord(value)).toBe(value)
    expect(bundled.asRecord(null)).toBe(asRecord(null))
    expect(bundled.asRecord(null)).toBeUndefined()
    expect(bundled.asRecord(42)).toBe(asRecord(42))
    expect(bundled.asRecord('raw')).toBe(asRecord('raw'))
    expect(bundled.asRecord(false)).toBe(asRecord(false))
  })

  it('remoteValueOf 打包后与 src 直连行为等价', async () => {
    const result = await bundleBrowser('@dsh-forge/lib-util/remote-envelope')
    const bundled = await importBundle<RemoteEnvelopeModule>(result)
    const ok = { ok: true, value: 5 }
    const failed = { ok: false, error: 'x' }
    expect(bundled.remoteValueOf(ok)).toBe(remoteValueOf(ok))
    expect(bundled.remoteValueOf(ok)).toBe(5)
    expect(bundled.remoteValueOf(failed)).toBe(remoteValueOf(failed))
    expect(bundled.remoteValueOf(failed)).toBeUndefined()
    expect(bundled.remoteValueOf(42)).toBe(remoteValueOf(42))
    expect(bundled.remoteValueOf('raw')).toBe(remoteValueOf('raw'))
    expect(bundled.remoteValueOf(null)).toBe(remoteValueOf(null))
    expect(bundled.remoteValueOf(null)).toBeUndefined()
  })

  it('esbuild 解析到 devDependencies pin 的 0.24.2', () => {
    const requireFromLibUtil = createRequire(
      pathToFileURL(`${LIB_UTIL_DIR}/package.json`),
    )
    expect(
      (requireFromLibUtil('esbuild/package.json') as { version: string })
        .version,
    ).toBe('0.24.2')
  })
})
