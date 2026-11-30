// @dsh-forge/lib-path · canonical-path —— 路径规范化单源。
// realpath native 收敛真实路径与大小写（junction/subst/8.3 同径）；不可达原样返回。
import { realpathSync } from 'node:fs'

/** 默认规范化（bug 3467e146 写行口径复用单源）：realpath 收敛真实路径与大小写（junction/subst/8.3 同径）；不可达原样返回 */
export function canonicalizePath(p: string): string {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}
