// conversation.sidebar directoryFlow 缝注册面（定位：装配——spec
// -browser）：官方
// `sidebar.workspaces.directoryFlow` single 槽 -100 影子占用——官方 picker 条目留注册表
// 落选（SlotCore.register 仅追加条目按 priority 升序排序、选举面取第一个），影子共存
// 零抛错；「+」按钮 / Cmd/Ctrl+O / 菜单 Add 项激活转接 AddProjectFlow（headless 缝组件
// + 官方 Modal 承载，向导 UI 不侵入官方 sidebar 布局）。
// 两根注入缝：observable factory prop（ctx.workspaces.list 经插件闭包——inject 边
// 'workspaces' 已在 ui/index.ts 主 inject 声明，闭包消费合法）与 RPC 工厂
// （createForgeRpcClient().projects.register，flow-actions.ts rpcRegisterSource 同径）。
// t 取词 = ctx.locale.bind('workspace')（稳定引用随 active locale 逐读；'locale' 边
// 已声明）。注册时序纪律（同 hero-picker-face）：现查收敛进 slots.inject 声明缝 cb 内
// （AGENTS 1.6 永不缓存），cb 内缺席 = 不注册（官方 picker 保持）。
// 服务面取法：官方类型 type-only import，零本地镜像。
import type { Context } from '@deepseek-ai/cordis'
// Type-only：拉官方 workspaces/locale/uiWorkspace 插件的 Context 声明合并进本程序。
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { Translate } from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { createForgeRpcClient, type RpcClientFactory } from './rpc.js'
import {
  officialStartSessionSourceOf,
  type StartSessionSource,
} from './add-project/flow-actions.js'
import {
  registerKeyedSection,
  type SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import {
  DirectoryFlowSeam,
  type NativeChannelsSource,
} from './directory-flow/DirectoryFlowSeam.js'
import type {
  AttachDeps,
  WorkspaceSourceLike,
} from './directory-flow/attach.js'

/** 洞名：官方 sidebar 工作区浏览区 directoryFlow single 缝（官方 SlotMap 单源字面量） */
export const DIRECTORY_FLOW_SLOT = 'sidebar.workspaces.directoryFlow'
/** 影子优先级（single 槽 lowest renders；官方 picker 占用者缺省 0 → -100 = 产品缝替换） */
export const DIRECTORY_FLOW_SHADOW_PRIORITY = -100

export interface DirectoryFlowOwnerProps {
  t: Translate
  deps: AttachDeps
  channels: NativeChannelsSource
  startSessionSource: StartSessionSource
}

/** 注册面诊断（registered = 实际落座面；e2e/排障锚——hero-picker-face 同型） */
export interface DirectoryFlowFaceDiagnostics {
  readonly registered: readonly string[]
}

/**
 * sidebar.workspaces.directoryFlow 影子注册（apply 编排）：两段式——slots.inject 声明缝
 * cb 内现查官方两服务（workspaces.list 快照源 / locale.bind 缺席 = warn 不注册，官方
 * picker 保持）→ registerKeyedSection 落座（priority -100 影子；inject = t + AttachDeps 三根
 * 依赖闭包——快照源 + RPC 工厂 + canonicalize host 通道）。返回值 = 声明缝诊断（随插件 fiber 级联撤销）。
 */
export function registerDirectoryFlowFace(
  ctx: Context,
  slots: SectionSlotsFace,
): DirectoryFlowFaceDiagnostics {
  const registered: string[] = []
  if (typeof slots.inject !== 'function') {
    throw new Error(
      'ctx.slots.inject absent——directoryFlow 缝不注册（官方 picker 保持）',
    )
  }
  slots.inject(DIRECTORY_FLOW_SLOT, () => {
    // 声明缝 cb（官方 ui-workspace children 声明落地时点）：现查不缓存（AGENTS 1.6）。
    const workspaces = ctx.get('workspaces')
    const locale = ctx.get('locale')
    const list = workspaces?.list
    if (
      workspaces === undefined ||
      list === undefined ||
      typeof list.getSnapshot !== 'function' ||
      typeof list.subscribe !== 'function' ||
      locale?.bind === undefined
    ) {
      console.warn(
        '[dsh-forge/project] workspaces/locale absent at slot seating——directoryFlow 缝不注册（官方 picker 保持）',
      )
      return undefined
    }
    const t = locale.bind('workspace') as Translate
    const makeClient: RpcClientFactory = () => createForgeRpcClient()
    const workspacesSource = (): WorkspaceSourceLike => list
    // canonical 化走插件自有 host 通道（forgeFs.canonicalize，lib-path 单源；
    // 不经 forgeProjects 服务键），经 AttachDeps 三根注入缝递达 attach 判据。
    const deps: AttachDeps = {
      workspacesSource,
      makeClient,
      canonicalize: (dirPath) => makeClient().fs.canonicalize(dirPath),
    }
    // 官方 remoteAccess.whenAccess 订阅（官方 native picker 同径：callback 在授权期间
    // 安装、返回 disposer 于撤销时调用；返回值是观察面 disposer 而非布尔）。授权态经
    // 闭包位随官方 access 快照翻转（owner 恒 true；remote 按 grant），channels 现查器
    // 每次读取该位——不缓存检测、不自造判据。0.2.2-rc.5 官方包对 'remoteAccess' 服务键
    // 无 Context 声明合并（官方 ui-workspace navigation 仅以语义注记引用该键——升版
    // 声明合并到场即改 type-only 取法），消费切片按消费点在场检查消费。
    // 订阅 effect 归调用方 ctx 的 fiber（插件卸载级联撤销）；缺席/劣形/抛错 = 未授权。
    let accessAllowed = false
    const remoteAccess = ctx.get('remoteAccess') as
      | {
          whenAccess?: (action: string, callback: () => () => void) => void
        }
      | undefined
    const whenAccess = remoteAccess?.whenAccess
    if (typeof whenAccess === 'function') {
      try {
        whenAccess.call(remoteAccess, 'directoryPicker/pick', () => {
          accessAllowed = true
          return () => {
            accessAllowed = false
          }
        })
      } catch {
        accessAllowed = false // fail-soft：订阅失败 = 未授权（browse 回退，不炸装配）
      }
    }
    const channels: NativeChannelsSource = () => {
      try {
        const uiWorkspace = ctx.get('uiWorkspace')
        const pickDirectory =
          uiWorkspace === undefined ? undefined : uiWorkspace.pickDirectory
        const workspacePicker =
          typeof pickDirectory === 'function'
            ? (): Promise<string | null> => pickDirectory.call(uiWorkspace)
            : undefined
        return { authorized: accessAllowed, workspacePicker }
      } catch {
        return undefined
      }
    }
    const startSessionSource = officialStartSessionSourceOf(ctx)
    const dispose = registerKeyedSection(slots, {
      slot: DIRECTORY_FLOW_SLOT,
      priority: DIRECTORY_FLOW_SHADOW_PRIORITY,
      inject: (): DirectoryFlowOwnerProps => ({
        t,
        deps,
        channels,
        startSessionSource,
      }),
      component: DirectoryFlowSeam,
    })
    if (dispose !== undefined) registered.push(DIRECTORY_FLOW_SLOT)
    return dispose
  })
  return { registered }
}
