// host/assembly · task-cards-face.ts —— 跨插件任务卡守卫窄面（spec-discard-and-delete §7.1）：
// 删除前的 fail-closed 守卫读 task-loop 的容器任务卡。零 task-loop import——接口形态本地
// 定义（窄能力面：只有 listTasks），服务经 ctx.forgeTasks 防御读取进入；依赖倒置边界 =
// SpecVerbDeps.taskCardsOf（装配期注入本闭包，服务域零 reflect.get、零 task-loop 类型）。
// 在场性每个消费点调用期现查（AGENTS 1.6 检测永不缓存——闭包每次调用重新求值，不 memoize）。
//
// 范围声明（接口优先设计）：本窄面属进程内替身契约——测试以接口级替身（实现本接口的
// 桩对象）在测试侧组合根注入 SpecVerbDeps.taskCardsOf，不在 spec 测试进程内组装真实
// task-loop；e2e 协议级拦截不进本清单，生产装配路径零测试配置切换。

/** task-loop 容器任务卡查询窄面（ForgeTasksService.listTasks 的删除守卫消费切片）。
 *  卡片形对 spec 域不透明（unknown[]——守卫只判非空，零字段消费）。 */
export interface ForgeTasksContainerCardsFace {
  listTasks(query: {
    readonly projectKey: string
    readonly slug: string
  }): Promise<readonly unknown[]>
}

/** ctx.reflect 具名服务取法窄形（cordis reflect.get——防御读取只依赖此最小面）。 */
interface NamedServiceReflection {
  readonly get?: (name: string) => unknown
}

/** forgeTasks 具名服务键（cordis reflect.get 取法；常量本地单源——跨插件零 import）。 */
const FORGE_TASKS_SERVICE_KEY = 'forgeTasks'

/**
 * ctx.forgeTasks 防御读取闭包（AGENTS 1.6——每个消费点调用期现查，缺席/劣形/抛错 =
 * undefined 诚实降级，fail-closed 判定归服务层守卫）：
 *   - ctx.reflect 缺席或 get 非函数 → undefined（非 cordis 宿主）；
 *   - 服务不在场（get 回 undefined）→ undefined；
 *   - 服务劣形（listTasks 非函数）→ undefined；
 *   - 取法抛错（卸载竞态等）→ undefined。
 * 返回值恒为新建闭包的稳定引用（闭包本身不缓存服务快照——每次调用重新求值）。
 */
export function taskCardsFaceOf(
  ctx: unknown,
): () => ForgeTasksContainerCardsFace | undefined {
  return () => {
    try {
      const reflect = (ctx as { reflect?: NamedServiceReflection }).reflect
      const get = reflect?.get
      if (typeof get !== 'function') return undefined
      const service: unknown = get.call(reflect, FORGE_TASKS_SERVICE_KEY)
      if (typeof service !== 'object' || service === null) return undefined
      const face = service as ForgeTasksContainerCardsFace
      if (typeof face.listTasks !== 'function') return undefined
      return face
    } catch {
      return undefined
    }
  }
}
