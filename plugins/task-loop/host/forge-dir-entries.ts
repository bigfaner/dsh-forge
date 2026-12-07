// task-loop 插件目录键登记条目（目录键就近归属使用它的插件——forge-dirs-unification
// §2.2/§2.5）：task_loop.* 两键 = 某 spec 的任务循环运行时目录 + 其下的单个任务目录
// （基目录 project.runtime_dir 归 plugins/project——跨插件依赖经注册表解析，本插件不复制
// 项目键派生）。键与 host/forge-dirs.d.ts 声明合并逐一相同（satisfies Partial<ForgeDirs>
// 编译期受检）；description 与 forge_dirs 输出同源；resolve 纯函数零 IO。
// 装配期经 forge/dir-keys-declared 广播登记（M2 dirKeys 握手事件——host/index.ts）；
// 消费方（project/task-loop 自身）在声明表内维护，未装载 = 两键缺席。
import { join } from 'node:path'
import type { ForgeDirs } from '@dsh-forge/lib-path'

/** 目录键声明方标识（dir-keys-declared 载荷 declarer 实参——本包包名） */
export const TASK_LOOP_DIR_DECLARER = '@dsh-forge/task-loop'

export const TASK_LOOP_DIR_ENTRIES = {
  'task_loop.runtime_dir': {
    description: '任务循环运行时目录',
    deps: ['project.runtime_dir'],
    params: ['slug'],
    resolve: (
      deps: { 'project.runtime_dir': string },
      params: { slug: string },
    ): string => join(deps['project.runtime_dir'], params.slug),
  },
  'task_loop.task_dir': {
    description: '任务目录',
    deps: ['task_loop.runtime_dir'],
    params: ['slug', 'localId'],
    resolve: (
      deps: { 'task_loop.runtime_dir': string },
      params: { slug: string; localId: string },
    ): string => join(deps['task_loop.runtime_dir'], params.localId),
  },
} as const satisfies Partial<ForgeDirs>
