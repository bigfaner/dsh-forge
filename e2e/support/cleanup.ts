// e2e 清理面（fix-37 ① 收编——rmDirBestEffort ×3 / 4 种清理写法单源）。
// Node24 Windows 环境坑：单文件删除一律 unlinkSync（rmSync 单文件对 CJK 文件名/父目录
// 静默失效——实测坑，见 memory）；目录递归 rmSync 对只读文件（git init+commit 的松散
// 对象/packfile 恒 0444）恒 EPERM——rmSync 的 maxRetries 只重试不摘属性，须先清只读
// 位再删（fix-5 环境族 E1 根因，复现探针在案）。
import { chmodSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

/** 同步短等待（Atomics.wait——主线程可阻塞 250ms；worker/主线程均可用） */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** 递归摘除 dir 子树内全部只读位（文件 0o666 / 目录 0o777——Windows 属性删除许可面）。
 *  读失败项跳过（缺席/占用竞态——交给 rmSync 层语义）。 */
function clearReadonlyRecursively(dir: string): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    try {
      const st = statSync(full)
      if (st.isDirectory()) {
        clearReadonlyRecursively(full)
        if ((st.mode & 0o300) !== 0o300) chmodSync(full, 0o777)
      } else if ((st.mode & 0o200) !== 0o200) {
        chmodSync(full, 0o666)
      }
    } catch {
      /* 缺席/占用竞态——rmSync 层兜底 */
    }
  }
}

/**
 * 同步递归删除（e2e finally 面单源——替代裸 rmSync recursive）：首轮直删（常态零开销；
 * 无只读面不引入行为差异）；EPERM 时摘只读位整树重删（git 夹具工作区族）；仍败按
 * EBUSY/句柄释放竞态短重试。终态失败上抛由调用侧裁定（best-effort 形态用 rmDirBestEffort）。
 */
export function rmRfResilient(dir: string, retries = 3): void {
  for (let i = 0; ; i++) {
    try {
      rmSync(dir, { recursive: true, force: true })
      return
    } catch (error) {
      if (i >= retries) throw error
      if ((error as NodeJS.ErrnoException)?.code === 'EPERM') clearReadonlyRecursively(dir)
      sleepSync(250)
    }
  }
}

/** 目录删除重试（句柄释放竞态；终态兜底不掩盖用例结论——mkdtemp 唯一名不外溢） */
export async function rmDirBestEffort(dir: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    try {
      rmRfResilient(dir, 0)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_000))
    }
  }
  try {
    rmRfResilient(dir, 0)
  } catch {
    // 残留兜底（句柄长期占用）——不掩盖用例结论
  }
}

/** 单文件删除（unlinkSync——force 等值：缺席静默；CJK 名安全） */
export function rmFileBestEffort(file: string): void {
  try {
    unlinkSync(file)
  } catch {
    // 缺席/占用——叠层清理不掩盖用例结论
  }
}
