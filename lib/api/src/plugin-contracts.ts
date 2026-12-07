// 跨插件服务键单源（plugin-interaction-contract §1.3——契约归属：键名与接口类型在 lib 单源，
// 插件之间零 import，对方不存在也能编译）。M1 只落 forgeSpecs / forgeTasks 两个键，
// 其余键随后续里程碑迁入。
//
// **在场标记接口**：M1 第二批把两插件的服务面收窄为在场标记（设计 §2.4）——forge 守卫只做
// `reflect.get(key) != null`，`{ present: true }` 保证空对象 falsy 判例不复发。

/** spec 插件 forgeSpecs 具名服务键（cordis reflect.provide/get） */
export const FORGE_SPECS_SERVICE_KEY = 'forgeSpecs'

/** task-loop 插件 forgeTasks 具名服务键（cordis reflect.provide/get） */
export const FORGE_TASKS_SERVICE_KEY = 'forgeTasks'

/** 服务收窄后的在场标记（provide 值域——只证在场，不承载服务方法） */
export interface ForgeServicePresence {
  readonly present: true
}
