// project 侧工作台桥实现件（M3「window 全局替换为 ctx 服务键」收敛后）：
// 桥接口、快照类型、服务键、取面/登记/订阅助手单源 @dsh-forge/lib-ui/workbench-service
// （任务 1）——本件只剩 project 侧桥的创建工厂（最小 store 实现）与概览上下文初值。
// 导航方法（showKnowledge/showSession）、知识抽屉条目态（drawerEntryId）与 window 全局
// 发布面（publishWorkbenchBridge / DshForgeWorkbenchGlobal）已随 M3 桥死面清理删除：
// 桥经 forgeWorkbench 服务键 provide，消费方经 lib-ui 取面函数现取（AGENTS 1.6 现查纪律）。
import type {
  ForgeOverviewContext,
  ForgeWorkbenchBridge,
  ForgeWorkbenchSnapshot,
} from '@dsh-forge/lib-ui/workbench-service'

/** 概览上下文缺省（锚定生效前/桥刚创建——无锚不猜首个） */
export function initialOverviewContext(): ForgeOverviewContext {
  return { projectId: null, workspaceId: null }
}

/**
 * 创建工作台桥（project 侧唯一桥工厂——ForgeWorkbenchBridge 最小 store 实现；快照身份
 * 稳定、订阅同步通知）。登记归 overview-dock-face 装配期的 provideWorkbenchBridge
 * （lib-ui 带身份判别），本工厂不触碰任何全局或服务注册。
 */
export function createWorkbenchBridge(): ForgeWorkbenchBridge {
  let snapshot: ForgeWorkbenchSnapshot = {
    overview: initialOverviewContext(),
    taskFocus: null,
    drawerTaskId: null,
    transitionFocus: null,
  }
  let focusNonce = 0
  let transitionNonce = 0
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  const bridge: ForgeWorkbenchBridge = {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: (): ForgeWorkbenchSnapshot => snapshot,
    setOverviewContext: (context: ForgeOverviewContext): void => {
      if (
        snapshot.overview.projectId === context.projectId &&
        snapshot.overview.workspaceId === context.workspaceId &&
        snapshot.overview.sessionCount === context.sessionCount
      ) {
        return
      }
      snapshot = { ...snapshot, overview: context }
      notify()
    },
    openTaskFocus: (payload: {
      readonly taskId: string
      readonly featureSlug: string
    }): void => {
      focusNonce += 1
      snapshot = { ...snapshot, taskFocus: { ...payload, nonce: focusNonce } }
      notify()
    },
    openTaskDrawer: (taskId: string): void => {
      if (snapshot.drawerTaskId === taskId) return
      snapshot = { ...snapshot, drawerTaskId: taskId }
      notify()
    },
    closeTaskDrawer: (): void => {
      if (snapshot.drawerTaskId === null) return
      snapshot = { ...snapshot, drawerTaskId: null }
      notify()
    },
    openTaskTransition: (
      payload: Parameters<ForgeWorkbenchBridge['openTaskTransition']>[0],
    ): void => {
      transitionNonce += 1
      snapshot = {
        ...snapshot,
        transitionFocus: {
          ...payload,
          featureSlug: '',
          nonce: transitionNonce,
        },
      }
      notify()
    },
  }
  return bridge
}
