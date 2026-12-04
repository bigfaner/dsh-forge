// conversation.sidebar directoryFlow 缝注册面（定位：装配——spec
// sidebar-official-workspace-browser Goal 2 / architect §2.1/2.4/2.5）：官方
// `sidebar.workspaces.directoryFlow` single 槽 -100 影子占用——官方 picker 条目留注册表
// 落选（SlotCore.register 仅追加条目按 priority 升序排序、选举面取第一个——hero-picker-face
// 同语义 audit §5 单源字面量），影子共存零抛错；「+」按钮 / Cmd/Ctrl+O / 菜单 Add 项
// 激活转接 AddProjectFlow（headless 缝组件 + 官方 Modal 承载，向导 UI 不侵入官方 sidebar
// 布局——B4）。
// 两根注入缝（architect §2.2）：observable factory prop（ctx.workspaces.list 经插件闭包
// ——inject 边 'workspaces' 已在 ui/index.ts 主 inject 声明，闭包消费合法）与 RPC 工厂
// （createForgeRpcClient().projects.register，flow-actions.ts rpcRegisterSource 同径）。
// t 取词 = ctx.locale.bind('workspace')（locale.bind 稳定引用随 active locale 逐读；
// 'locale' 边已声明）。注册时序纪律（同 hero-picker-face）：插件 apply 期官方
// workspaces/locale 尚未入座——现查收敛进 slots.inject 声明缝 cb 内（AGENTS 1.6 检测
// 永不缓存），cb 内缺席 = 不注册（官方 picker 保持），fail-soft 不炸装配。
import type { Translate } from '@deepseek-ai/dsh-client-locale/client'
import { createForgeRpcClient, type RpcClientFactory } from './rpc.js'
import { registerKeyedSection, type SectionSlotsFace } from './keyed-section.js'
import {
  DirectoryFlowSeam,
  type NativeChannelsSource,
} from './directory-flow/DirectoryFlowSeam.js'
import type { AttachDeps, WorkspaceSourceLike } from './directory-flow/attach.js'

/** 洞名：官方 sidebar 工作区浏览区 directoryFlow single 缝（官方 SlotMap 单源字面量） */
export const DIRECTORY_FLOW_SLOT = 'sidebar.workspaces.directoryFlow'
/** 影子优先级（single 槽 lowest renders；官方 picker 占用者缺省 0 → -100 = 产品缝替换） */
export const DIRECTORY_FLOW_SHADOW_PRIORITY = -100

/** apply ctx 窄面（官方服务现查消费切片——hero-picker-face HeroPickerFaceCtx 同型） */
export interface DirectoryFlowFaceCtx {
  get(name: 'workspaces' | 'locale' | 'remoteAccess' | 'uiWorkspace'): unknown
}

/** 注册面诊断（registered = 实际落座面；e2e/排障锚——hero-picker-face 同型） */
export interface DirectoryFlowFaceDiagnostics {
  readonly registered: readonly string[]
}

/** 官方 locale 服务消费切片（bind 稳定引用——@deepseek-ai/dsh-client-locale 结构同型镜像） */
interface LocaleBindFace {
  bind?: (ns: string) => unknown
}

/**
 * sidebar.workspaces.directoryFlow 影子注册（apply 编排）：两段式——slots.inject 声明缝
 * cb 内现查官方两服务（workspaces.list 快照源 / locale.bind 缺席 = warn 不注册，官方
 * picker 保持）→ registerKeyedSection 落座（priority -100 影子；inject = t + AttachDeps 三根
 * 依赖闭包——快照源 + RPC 工厂 + canonicalize host 通道）。返回值 = 声明缝诊断（随插件 fiber 级联撤销）。
 */
export function registerDirectoryFlowFace(
  ctx: DirectoryFlowFaceCtx,
  slots: SectionSlotsFace,
): DirectoryFlowFaceDiagnostics {
  const registered: string[] = []
  if (typeof slots.inject !== 'function') {
    throw new Error('ctx.slots.inject absent——directoryFlow 缝不注册（官方 picker 保持）')
  }
  slots.inject(DIRECTORY_FLOW_SLOT, () => {
    // 声明缝 cb（官方 ui-workspace children 声明落地时点）：现查不缓存（AGENTS 1.6）。
    const workspaces = ctx.get('workspaces') as { list?: WorkspaceSourceLike } | undefined
    const locale = ctx.get('locale') as LocaleBindFace | undefined
    const list = workspaces?.list
    if (
      list === undefined ||
      typeof list.getSnapshot !== 'function' ||
      typeof list.subscribe !== 'function' ||
      typeof locale?.bind !== 'function'
    ) {
      console.warn('[dsh-forge/project] workspaces/locale absent at slot seating——directoryFlow 缝不注册（官方 picker 保持）')
      return undefined
    }
    const t = locale.bind('workspace') as Translate
    const makeClient: RpcClientFactory = () => createForgeRpcClient()
    const workspacesSource = (): WorkspaceSourceLike => list
    // canonical 化走插件自有 host 通道（bug 9d2905a4——forgeFs.canonicalize，lib-path 单源；
    // 不经 forgeProjects 服务键），经 AttachDeps 三根注入缝递达 attach 判据。
    const deps: AttachDeps = {
      workspacesSource,
      makeClient,
      canonicalize: (dirPath) => makeClient().fs.canonicalize(dirPath),
    }
    // remoteAccess/uiWorkspace 通道现查器（spec sidebar-official-followups Goal 2——可选
    // 服务消费，AGENTS 1.6：检测永不缓存，每次调用重新现查 + 形状守卫，不进硬 inject 边；
    // expert-squad uiWorkspaceOf 判例同径）。authorized = remoteAccess.whenAccess(
    // 'directoryPicker/pick')（官方 native picker 注册门同判据；fail-closed：非 boolean
    // true 一律未授权——Promise 等劣形不放大为授权）；workspacePicker =
    // uiWorkspace.pickDirectory 成员访问调用保 receiver（this 不脱绑——bug 9d9d1bd3 同径）。
    // 缺席/异常 = undefined → 缝组件 browse 回退。
    const channels: NativeChannelsSource = () => {
      try {
        const remoteAccess = ctx.get('remoteAccess') as { whenAccess?: unknown } | undefined
        const whenAccess = remoteAccess?.whenAccess
        const authorized =
          typeof whenAccess === 'function' &&
          whenAccess.call(remoteAccess, 'directoryPicker/pick') === true
        const uiWorkspace = ctx.get('uiWorkspace') as { pickDirectory?: unknown } | undefined
        const pickDirectory = uiWorkspace?.pickDirectory
        const workspacePicker =
          typeof pickDirectory === 'function'
            ? (startDir?: string) =>
                pickDirectory.call(uiWorkspace, startDir) as Promise<string | null>
            : undefined
        return { authorized, workspacePicker }
      } catch {
        return undefined
      }
    }
    const dispose = registerKeyedSection(slots, {
      slot: DIRECTORY_FLOW_SLOT,
      priority: DIRECTORY_FLOW_SHADOW_PRIORITY,
      inject: (): Record<string, unknown> => ({ t, deps, channels }),
      component: DirectoryFlowSeam,
    })
    if (dispose !== undefined) registered.push(DIRECTORY_FLOW_SLOT)
    return dispose
  })
  return { registered }
}
