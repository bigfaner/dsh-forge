// 归属键派生单源（service keyOf 与 tool-service specProjectKeyOf 合流——worktree cwd 归拢主根键；归拢/回退经诊断留痕，零 git 调用常态零噪声）。
import { resolveProjectKey } from '@dsh-forge/lib-path'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'

export function specProjectKeyOf(
  cwd: string,
  gitPorcelain?: GitPorcelainRunner,
  diag?: (line: string) => void,
): string {
  const rollup = resolveProjectKey(cwd, {
    registryQuery: () => undefined,
    ...(gitPorcelain !== undefined ? { gitRunner: gitPorcelain } : {}),
  })
  if (rollup.rolledUp) {
    diag?.(
      `[spec] 归属键归拢：worktree cwd 归拢主根键 cwd=${cwd} key=${rollup.key}`,
    )
  } else if (rollup.fallbackReason !== undefined) {
    diag?.(
      `[spec] 归属键归拢 fail-soft 回退 cwd 键：${rollup.fallbackReason}（cwd=${cwd}）`,
    )
  }
  return rollup.key
}
