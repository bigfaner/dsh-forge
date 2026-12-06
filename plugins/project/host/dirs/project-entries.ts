// project 插件目录键登记条目（目录键就近归属使用它的插件——forge-dirs-unification §2.2/§2.5）：
// project.* 四键 = 项目运行时产物目录（按项目主检出派生，task_loop.* 的基目录）+ 工作区三个
// 分区目录（.forge 初始化/审计的分区允许集由本键表派生——workspacePartitionsOf）。
// 键与 host/forge-dirs.d.ts 声明合并逐一相同（satisfies Partial<ForgeDirs> 编译期受检）；
// description 与 forge_dirs 输出同源；resolve 纯函数零 IO，deps 由注册表先解析。
// 本插件即 forge_dirs / forge_resolve_path 汇总工具所在——四键经 FORGE_DIRS_BASE_DECLARATION
// 之后的第二条声明直接并入（anchors.ts mergeDeclarations），不走 dirKeys.* 反射拉取。
import { join } from 'node:path'
import { deriveDirName, type ForgeDirs } from '@dsh-forge/lib-path'

export const PROJECT_DIR_ENTRIES = {
  'project.runtime_dir': {
    description: '项目运行时产物根目录',
    deps: ['forge.home', 'projectRoot'],
    resolve: (deps: { 'forge.home': string; projectRoot: string }): string =>
      join(deps['forge.home'], 'projects', deriveDirName(deps.projectRoot)),
  },
  'project.docs_dir': {
    description: '文档位置',
    deps: ['workspaceRoot'],
    resolve: (deps: { workspaceRoot: string }): string =>
      join(deps.workspaceRoot, '.forge', 'docs'),
  },
  'project.probes_dir': {
    description:
      '探针目录（一次性验证脚本与取证产物；先检索知识库已有结论再探索，探索只读求证、不改产品代码；适用：复现缺陷、判别根因、核验外部或官方机械的承重假设、走查取证，回答「事实是什么」；按 <bugId>（缺陷链）或 <主题> 分子目录；顶层须有 .md 结论文件——验证了什么、怎么验、结论、证据引用；不入 git；需长期保留的结论经 learn 技能进知识库）',
    deps: ['workspaceRoot'],
    resolve: (deps: { workspaceRoot: string }): string =>
      join(deps.workspaceRoot, '.forge', 'probes'),
  },
  'project.spikes_dir': {
    description:
      'Spike 目录（方案级不确定时的探索验证结论与脚本；适用：对接外部系统、引入第三方库或新机制之前，回答「可不可行、什么形态、代价多大」；按 <主题> 分子目录；须有 README.md——问题、结论（可行 / 不可行 / 条件可行）、关键取舍、证据，脚本仅作佐证；不入 git；需长期保留的结论经 learn 技能进知识库）',
    deps: ['workspaceRoot'],
    resolve: (deps: { workspaceRoot: string }): string =>
      join(deps.workspaceRoot, '.forge', 'spikes'),
  },
  'project.tmp_dir': {
    description: '工作区临时区',
    deps: ['workspaceRoot'],
    resolve: (deps: { workspaceRoot: string }): string =>
      join(deps.workspaceRoot, '.forge', 'tmp'),
  },
  'project.worktrees_dir': {
    description: 'Worktree根目录',
    deps: ['workspaceRoot'],
    resolve: (deps: { workspaceRoot: string }): string =>
      join(deps.workspaceRoot, '.forge', 'worktrees'),
  },
} as const satisfies Partial<ForgeDirs>

/** project.* 键清单（登记序） */
export const PROJECT_DIR_KEYS = [
  'project.runtime_dir',
  'project.docs_dir',
  'project.probes_dir',
  'project.spikes_dir',
  'project.tmp_dir',
  'project.worktrees_dir',
] as const

/** project 声明（汇总工具合并序第二位——基座之后、dirKeys.* 拉取声明之前） */
export const PROJECT_DIRS_DECLARATION = {
  source: 'project 插件（@dsh-forge/project）',
  entries: PROJECT_DIR_ENTRIES,
} as const
