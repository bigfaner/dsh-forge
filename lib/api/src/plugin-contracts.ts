// 跨插件契约单源（plugin-interaction-contract-m2——契约归属：键名与接口类型在 lib 单源，
// 插件之间零 import）。M1 的 forgeSpecs / forgeTasks 在场标记键与 ForgeServicePresence
// 已随 bail 问询事件（forge/plugin-presence-query）退役删除；M2 迁入 project 五缝键名
// 单源，供查询事件应答与 inject 名单契约测试对账。

/**
 * project 五缝服务键单源（原 plugins/project/host/assembly/seams.ts 常量迁入——
 * M2 后仅供契约测试对账与 seam 注释引用，provide/inject 面已退役）。
 */
export const PROJECT_SEAM_KEYS = {
  projects: 'forge.projects',
  worktrees: 'forge.worktrees',
  projectResolution: 'forge.projectResolution',
  bugs: 'forge.bugs',
  dirFacts: 'forge.dirFacts',
} as const
