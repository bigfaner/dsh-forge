// runDsh 结算形状单测（bug 36064ba7 回归钉）——成功与非零退出两支都必须给出字符串型
// stdout/stderr，且与 windows-hide-console 预载是否替换 execFile 无关。
//
// 背景：scripts/test-host.mjs 的模块图经 package-release.mjs → freshness.mjs 触达
// scripts/lib/windows-hide-console.mjs，加载即替换 child_process.execFile 且不透传
// util.promisify.custom；runCliProc 若用 promisify(execFile)，成功支会解构出 undefined
// （bundle-* 五套件 15 连红的根因）。
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { runDsh } from '../../../scripts/test-host.mjs'

// platform 报 linux：走非壳分支——被测面是结算形状，不是 shell 包装；壳分支由 bundle-* 真机套件覆盖
const deps = {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  execFile,
  platform: 'linux' as NodeJS.Platform,
}
// extraEnv：消毒会剥 ELECTRON_RUN_AS_NODE——agent 会话里的 node 可能是 Electron 的 node 模式，剥掉即起 GUI；真 node 不受影响
const extraEnv = { ELECTRON_RUN_AS_NODE: '1' }

describe('runDsh 结算形状（bug 36064ba7）', () => {
  it('前置：本进程的 execFile 已被 windows-hide 预载替换（无 promisify.custom）', () => {
    // 该断言红 = 预载行为变了，本文件的回归面随之失效，需重新评估而非删用例
    expect(
      process.platform === 'win32' &&
        typeof (execFile as unknown as Record<symbol, unknown>)[
          promisify.custom
        ] === 'function',
    ).toBe(false)
  })

  it('成功支：code 0 + 字符串型 stdout/stderr', async () => {
    const r = await runDsh(
      deps,
      process.execPath,
      ['-e', 'console.log("out-1"); console.error("err-1")'],
      process.env.DSH_HOME ?? '',
      extraEnv,
    )
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('out-1')
    expect(r.stderr).toContain('err-1')
  })

  it('失败支：非零退出码 + 错误输出落到 stderr 字符串', async () => {
    const r = await runDsh(
      deps,
      process.execPath,
      ['-e', 'console.error("boom-1"); process.exit(3)'],
      process.env.DSH_HOME ?? '',
      extraEnv,
    )
    expect(r.code).toBe(3)
    expect(typeof r.stdout).toBe('string')
    expect(r.stderr).toContain('boom-1')
  })
})
