// host/assembly · task-cards-face.ts —— 跨插件任务卡守卫窄面（spec-discard-and-delete §7.1）：
// 删除前的 fail-closed 守卫读 task-loop 的容器任务卡。零 task-loop import——取数经
// forge/task-cards-query serial 查询事件（plugin-interaction-contract：forgeTasks 具名
// 服务键已在 M2 退役——域服务本体保留在 services.tasks、不再 provide，具名服务取法恒
// 缺席）；依赖倒置边界 = SpecVerbDeps.taskCardsOf（装配期注入本闭包，服务域零
// reflect.get、零 task-loop 类型）。
// 现发不缓存（AGENTS 1.6 检测永不缓存）：每次 listTasks 调用期现发查询——ctx.serial
// 缺席、无应答、应答劣形三种都归 undefined → 守卫的 service-absent 分支语义不变
// （fail-closed 宁拒勿删）。
//
// 范围声明（接口优先设计）：本窄面属进程内替身契约——测试以接口级替身（实现本接口的
// 桩对象）在测试侧组合根注入 SpecVerbDeps.taskCardsOf，不在 spec 测试进程内组装真实
// task-loop；e2e 协议级拦截不进本清单，生产装配路径零测试配置切换。

import {
  queryForgeTaskCards,
  type PluginEventEmit,
  type TaskCardsQueryInput,
} from '@dsh-forge/lib-api/plugin-events'

/** task-loop 容器任务卡查询窄面（forge/task-cards-query 应答的消费切片）。
 *  卡片形对 spec 域不透明（unknown[]——守卫只判非空，零字段消费）；undefined =
 *  查询面缺席/无应答/劣形（守卫按 service-absent fail-closed）。 */
export interface ForgeTasksContainerCardsFace {
  listTasks(query: {
    readonly projectKey: string
    readonly slug: string
  }): Promise<readonly unknown[] | undefined>
}

/**
 * forge/task-cards-query 现发闭包（face 恒在场——取数降级收敛在 listTasks 返回值上）：
 * ctx.serial 缺席（非 cordis 宿主）与无应答同口径 undefined 降级，不抛错不外泄。
 */
export function taskCardsFaceOf(
  ctx: unknown,
): () => ForgeTasksContainerCardsFace {
  return () => ({
    listTasks: (query) => {
      const emit: PluginEventEmit = (event, payload) => {
        const serial = (ctx as { serial?: unknown }).serial
        if (typeof serial !== 'function') return undefined
        return (serial as (e: string, p: unknown) => unknown).call(
          ctx,
          event,
          payload,
        )
      }
      const input: TaskCardsQueryInput = {
        projectKey: query.projectKey,
        slug: query.slug,
      }
      return queryForgeTaskCards(emit, input)
    },
  })
}
