// e2e 进程树 TMP 自愈单源（原 globalSetup 壳 dist 前置与 readiness 就绪门已随壳池退役——
// spec host-and-packages-retirement 2.4；dsh web 套件本体不需要这道门）。
// 壳池退役后本文件仅存 applyE2eTmpRedirect：被 playwright.bundle-serial.config.ts（dsh web
// 装包套件唯一合法入口）在 config 模块加载期调用。
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * e2e 进程树 TMP 自愈（fix-10——fix-9 的全树收口，recurrence of 0e4d2f2a）：
 *  - 触发条件与 fix-9 指纹同源：DSH_SHELL === '1'（dispatch worker 会话 env 实测在案）
 *    且未显式置 E2E_TMP_ROOT 时，把 TMP/TEMP/TMPDIR 重定向至 <ROOT>/.e2e-tmp
 *    （ensure 存在）——os.tmpdir() 在 e2e 进程树全体（runner/workers/子进程）随之
 *    解析到工作区可写路径；真实终端（无指纹）零变化；E2E_TMP_ROOT 显式覆盖优先。
 *  - 落点层级：模块顶层执行 + bundle-serial config 顶层显式调用——config 模块加载期
 *    早于 worker spawn，runner 侧 mutate 的 env 随子进程继承下沉；两处共用同一实现
 *    （幂等，仅首个生效）。
 */
export function applyE2eTmpRedirect(): void {
  const override = process.env.E2E_TMP_ROOT
  const derived = process.env.DSH_SHELL === '1'
  if (override === undefined && !derived) return
  const root =
    override !== undefined && override !== ''
      ? override
      : join(ROOT, '.e2e-tmp')
  const marker = process.env.__E2E_TMP_REDIRECTED__
  if (marker === root) return // 幂等：config 顶层与模块顶层双入口只落一次
  mkdirSync(root, { recursive: true })
  process.env.TMP = root
  process.env.TEMP = root
  process.env.TMPDIR = root
  process.env.__E2E_TMP_REDIRECTED__ = root
}

/** 仓库根（e2e/ 上级） */
const ROOT = join(fileURLToPath(import.meta.url), '..', '..')

// 模块加载期即生效：本文件无论被 config import 还是直接加载，本行都先于任何 worker/spec 执行。
applyE2eTmpRedirect()
