// spec 插件目录键登记条目（目录键就近归属使用它的插件——forge-dirs-unification §2.2/§2.5）：
// spec.* 两键 = 规格目录 + 其下的任务卷宗目录（task-loop 结算回收钩子经注册表取同一路径）。
// 键与 host/forge-dirs.d.ts 声明合并逐一相同（satisfies Partial<ForgeDirs> 编译期受检）；
// description 与 forge_dirs 输出同源；resolve 纯函数零 IO，deps 由注册表先解析。
// 装配期经 forge/dir-keys-declared 广播登记（M2 dirKeys 握手事件——host/index.ts
// declareSpecDirKeys）；消费方（project/task-loop）在声明表内维护，未装载 = 两键缺席。
import { join } from 'node:path'
import type { ForgeDirs } from '@dsh-forge/lib-path'
// 声明合并文件随本编译单元显式入程序（tests tsconfig 不自动收录同目录 d.ts——augmentation 缺席即 satisfies 受检红）
import type {} from './forge-dirs.js'

/** 目录键声明方标识（dir-keys-declared 载荷 declarer 实参——本包包名） */
const SPEC_DIR_DECLARER = '@dsh-forge/spec'

function requireDep(deps: Record<string, string>, key: string): string {
  const value = deps[key]
  if (value === undefined) throw new Error(`目录键依赖缺席：${key}`)
  return value
}

function requireParam(params: Record<string, string>, key: string): string {
  const value = params[key]
  if (value === undefined) throw new Error(`目录键参数缺席：${key}`)
  return value
}

export const SPEC_DIR_ENTRIES = {
  'spec.dir': {
    description: '规格目录',
    deps: ['workspaceRoot'],
    params: ['slug'],
    resolve: (
      deps: Record<string, string>,
      params: Record<string, string>,
    ): string =>
      join(
        requireDep(deps, 'workspaceRoot'),
        '.forge',
        'specs',
        requireParam(params, 'slug'),
      ),
  },
  'spec.dossier_dir': {
    description: '任务卷宗目录',
    deps: ['spec.dir'],
    params: ['slug', 'localId'],
    resolve: (
      deps: Record<string, string>,
      params: Record<string, string>,
    ): string =>
      join(
        requireDep(deps, 'spec.dir'),
        'issues',
        requireParam(params, 'localId'),
      ),
  },
} as const satisfies Partial<ForgeDirs>

/** spec.* 键清单（登记序） */
export const SPEC_DIR_KEYS = ['spec.dir', 'spec.dossier_dir'] as const

/** spec 声明（dir-keys-declared 载荷 entries 的声明行形态——source = 声明方标识） */
export const SPEC_DIRS_DECLARATION = {
  source: SPEC_DIR_DECLARER,
  entries: SPEC_DIR_ENTRIES,
} as const
