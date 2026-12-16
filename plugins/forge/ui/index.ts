// @dsh-forge/forge client 入口：五件 client 各自带 apply 半侧、经 client-modules 逐件扫描装载；
// 官方 web client-modules 要求 module.exports 携带 apply，esbuild CJS namespace 丢 `inject` 声明，
// default 导出经 unwrapExports 还原插件对象本体、`apply` 具名导出为宿主判定面兜底（产物形状守卫归 plugin-bundle.mjs）。
// 装配序约束：工作台服务可选。注册放进 ctx.inject 子 fiber——同批启动时提供方 fiber 尚未 active，
// 子 fiber 在服务 active 时被重新评估；成员视图装配不进该回调。本 apply 内只做骨架注册。
import type { Context } from '@deepseek-ai/cordis'
import { ForgeWorkbenchEntry } from './workbench/skeleton/entry.js'
import { registerForgeWorkbench } from './workbench/skeleton/register.js'

const forgeClient = {
  /** cordis 装载契约：消费服务注入边声明（可选服务经 ctx.inject 子 fiber 现查 = 零静态 inject 边）。 */
  inject: [] as string[],
  /** 官方组合正门：唯一宿主依赖入口——注册逻辑只从 ctx 取服务；返回值铁律 = undefined；
   *  正式装配不读任何测试开关（register.test.ts 结构 pin）。 */
  apply(ctx: Context): void {
    ctx.inject(['desktopWorkbenches'], (scoped) => {
      registerForgeWorkbench(scoped, ForgeWorkbenchEntry)
    })
  },
}

export default forgeClient
export const apply = forgeClient.apply.bind(forgeClient)
