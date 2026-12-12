// knowledge 族面注册面（注册归插件域单写源——project 包无本域注册行）。三面：① main keyed 'dswf-knowledge'（知识视图面板）；② sidebar.panellist 行 'dswf-knowledge'（官方 PanelRow 行——label 经本插件 NS 词典
// thunk）；③ conversation.view 'dswf-recall'（知识召回页签——ui-trajectory 同型先例）。
// 1.5 增第四面：④ 项目台 keyed 'project.section.knowledge-dir'「知识库目录」只读节
// （registerKnowledgeDirSection——gate 复用 + safeRegister 降级只降本节）。
//
// 门控语义（fix-3 修订——bug ad88e0f5）：knowledgeGateOf 官方形态 bundle 在场即挂载——
//   官方形态：client bundle 在场 = 挂载态本体（官方装载协议 apply 期无条件注册，inject =
//       ['slots','locale']；上游 fixture-live-client 正本核销；plugin remove 即移除 bundle，
//       卸载态无需门控感知）——壳缝缺席 → 无条件 true；
//   G-A dsh-forge 集成态：壳 bootShell 发布 __DSH_FORGE_HOST_PLUGINS__.knowledge——true
//       → true（恒 true 路径不变）；false → false（集成态显式关闭——fail-closed 路径一：
//       壳掌舵让位 + 零登记零异常）。
//   G-B 壳 boot 缝失效态：boot 缝整体缺席而壳发布面 __DSH_FORGE_VIEWS__ 在场（集成态
//       形态判别）→ false——fail-closed 路径二：集成态不宽判半挂载（零登记零异常）。
//   G-B reflect 现查分支已删除（fix-3 裁决）：官方宿主 client isolate 里 Node 侧服务经桥
//       到达、不经 cordis reflect——ctx.reflect.get('knowledge') 结构性恒 false（run3 真机
//       事实），缝选错非迟到问题；fix-2 迟到补偿订阅（internal/service 事件）随之裁撤——
//       该事件在官方宿主永不携带 Node 服务，订阅即死代码。
// 集成态显式 false = 整组知识面零登记零异常；单面注册异常 = fail-soft 降级不阻宿主
// （CT-M1 修订：官方形态无「服务缺席」分支，fail-soft 只保留 slots/locale 劣形降级）。
//
// Typert 装配（knowledge-typert-data-path——project/ui/index.ts 同型，单命名空间收窄）：
// apply 期 ①官方 remote 贡献挂载（reset 终态锚 → remote.$mount(KNOWLEDGE_REMOTE_CONTRIBUTION)
// ——$mount 前复位锚，重载双代际交错竞速窗口才成立；$mount promise 提升为 mountDone 供
// 子 fiber 缺席分支等待）；②ctx.inject(['remote','remote.forgeKnowledge']) 子 fiber——
// namespace 边不入主插件 inject（namespace 由本插件 $mount 自供，主插件声明 =
// 「等待自身 apply 产物」自锁死锁，project w33 真机实证）。注册本体移入子 fiber 激活回调：
// 先装解析缝（installKnowledgeRemoteFace——逐调用现查不缓存，照 project 形态缝不判缺席）；
// 面在场 → 标记 mount 终态 + 注册现有四面（门控与 locale 词典登记顺序不变）；面缺席 →
// 不固化永久零注册，等 mountDone 终态后重查一次：重查到场即注册；mount 终态后仍缺席
// （$mount 失败 / namespace 真未落座）→ 标终态 + 零注册（面板不挂——诚实降级 diag 留痕）。
//
// 桥消费（M3 收敛终态）：知识面板已零桥消费（桥死面清理——抽屉开关态面板本地自持，
// 不经工作台桥），注册面不再递桥；桥类型/取面/订阅单源 = @dsh-forge/lib-ui/workbench-service。
// bundle 自含纪律：keyed-section 单源 = @dsh-forge/lib-ui/keyed-section-component；locale / 小件均本包自含。
import {
  registerKeyedSection,
  KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT,
  type SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import {
  FORGE_KNOWLEDGE_LOCALE_DICTS,
  FORGE_KNOWLEDGE_LOCALE_NS,
  type LocaleServiceFace,
} from './locale.js'
import { ForgeKnowledgeGlyph } from './KnowledgeGlyph.js'
import { ForgeKnowledgePanel } from './KnowledgePanel.js'
import { ForgeRecallView } from './RecallTab.js'
import {
  KnowledgeDirSection,
  KNOWLEDGE_DIR_SECTION_KEY,
  KNOWLEDGE_DIR_SECTION_LABEL,
} from './knowledge-dir-section.js'
import { type RpcClientFactory, createKnowledgeRpcClient } from './rpc.js'
import { TYPERT_REMOTE as KNOWLEDGE_REMOTE_CONTRIBUTION } from '../dist/typert.remote-client.js'
import type {
  ForgeViewsMap,
  ForgeHostPluginsMap,
} from '@dsh-forge/lib-ui/forge-globals'
import {
  knowledgeRemoteFaceOf,
  installKnowledgeRemoteFace,
  markKnowledgeRemoteMountSettled,
  resetKnowledgeRemoteMountSettled,
} from './rpc.js'

/** 缺省工厂（client 单源 = ui/rpc.ts createKnowledgeRpcClient——Typert 遥控器真身；页内可变缺省缝已退役） */
const defaultClientFactory: RpcClientFactory = () => createKnowledgeRpcClient()

/** 官方 main 面板 keyed 槽名（ui-layout AppFrame root——官方全局面板径） */
export const MAIN_SLOT = 'main'
/** 产品知识面板 key（= main keyed 登记键 = sidebar.panellist 行 id；壳 panel-model 同源字面量） */
export const KNOWLEDGE_PANEL_KEY = 'dswf-knowledge'
/** 官方 sidebar 全局面板行 roster（官方 PanelRow 行语言——知识入口载体） */
export const SIDEBAR_PANELLIST_SLOT = 'sidebar.panellist'
/** 官方会话视图 roster（页签行 + 视图区 only:id 消费） */
export const CONVERSATION_VIEW_SLOT = 'conversation.view'
/** 产品知识召回页签登记 id（order 20——官方 chat/trajectory 之后） */
export const RECALL_VIEW_ID = 'dswf-recall'
/** 召回页签登记序 */
export const RECALL_VIEW_ORDER = 20
/** panellist 行登记序 */
export const KNOWLEDGE_PANEL_ROW_ORDER = 20

/** 宿主插件位门页内缝类型（全局声明单源 = @dsh-forge/lib-ui/forge-globals） */
type HostPluginsSeam = ForgeHostPluginsMap

/** 门控读入的全局面（boot 缝 + 壳发布面两页内缝——纯读不缓存） */
export interface KnowledgeGateGlobal {
  readonly __DSH_FORGE_HOST_PLUGINS__?: HostPluginsSeam
  readonly __DSH_FORGE_VIEWS__?: ForgeViewsMap
}

/**
 * 门控纯函数：壳缝在场以壳缝为终裁——knowledge:false（集成态显式关闭）→ false（唯一
 * fail-closed 分支）；knowledge:true/缺省 → true（恒 true 路径不变）。壳缝整体缺席时按
 * 形态判别：集成态（壳发布面 __DSH_FORGE_VIEWS__ 在场而 boot 缝缺席 = 壳 boot 缝失效）
 * → fail-closed false（集成态不宽判半挂载）；官方宿主（无壳页内缝族）→ true——client
 * bundle 在场即挂载态本体。纯读页内缝、无缓存、无 ctx 依赖。
 */
export function knowledgeGateOf(
  globalObject: KnowledgeGateGlobal = globalThis,
): boolean {
  const seam = globalObject.__DSH_FORGE_HOST_PLUGINS__
  if (seam !== undefined) return seam.knowledge !== false
  return globalObject.__DSH_FORGE_VIEWS__ === undefined
}

/** 注册面诊断（registered = 实际落座面） */
export interface KnowledgeFacesDiagnostics {
  readonly registered: string[]
  /** 门控读数（e2e/排障锚——false 时 registered 恒空） */
  readonly knowledgeEnabled: boolean
}

/**
 * knowledge 族三面注册（apply 编排）：门控 fail-closed 在前（集成态显式 false = 零登记
 * 零异常）；逐面 try/catch fail-soft。
 */
export function registerKnowledgeFaces(
  slots: SectionSlotsFace,
  locale: LocaleServiceFace,
  globalObject: KnowledgeGateGlobal = globalThis,
  makeClient: RpcClientFactory = defaultClientFactory,
): KnowledgeFacesDiagnostics {
  const registered: string[] = []
  const knowledgeEnabled = knowledgeGateOf(globalObject)
  if (!knowledgeEnabled) return { registered, knowledgeEnabled }
  const t = locale.bind(FORGE_KNOWLEDGE_LOCALE_NS)
  const face = (name: string, registerFace: () => void): void => {
    try {
      registerFace()
      registered.push(name)
    } catch (error) {
      console.warn(
        `[dsh-forge/knowledge] knowledge face '${name}' registration failed——降级不注册`,
        error,
      )
    }
  }

  // ① 知识视图面板（main keyed——运输面 factory：makeClient = fix-9 装配期选定面——
  // 缺省单源 createKnowledgeRpcClient，消费面签名不动。零桥依赖：
  // M3 桥死面清理后面板本体不消费工作台桥）
  face(KNOWLEDGE_PANEL_KEY, () => {
    if (
      registerKeyedSection(slots, {
        slot: MAIN_SLOT,
        key: KNOWLEDGE_PANEL_KEY,
        inject: () => ({ makeClient }),
        component: ForgeKnowledgePanel,
      }) === undefined
    )
      throw new Error('slots face unavailable')
  })

  // ② 左栏知识入口行（官方 PanelRow 行语言——label locale thunk）
  face(`panellist:${KNOWLEDGE_PANEL_KEY}`, () => {
    if (
      registerKeyedSection(slots, {
        slot: SIDEBAR_PANELLIST_SLOT,
        id: KNOWLEDGE_PANEL_KEY,
        order: KNOWLEDGE_PANEL_ROW_ORDER,
        locale: FORGE_KNOWLEDGE_LOCALE_NS,
        label: (): string => t('panel.knowledge'),
        component: ForgeKnowledgeGlyph,
      }) === undefined
    )
      throw new Error('slots face unavailable')
  })

  // ③ 知识召回页签（conversation.view list 行——ui-trajectory 同型先例；inject 携运输面 factory）
  face(RECALL_VIEW_ID, () => {
    if (
      registerKeyedSection(slots, {
        slot: CONVERSATION_VIEW_SLOT,
        id: RECALL_VIEW_ID,
        order: RECALL_VIEW_ORDER,
        locale: FORGE_KNOWLEDGE_LOCALE_NS,
        label: (): string => t('view.recall'),
        inject: () => ({ makeClient }),
        component: ForgeRecallView,
      }) === undefined
    )
      throw new Error('slots face unavailable')
  })

  return { registered, knowledgeEnabled }
}

/**
 * 项目台「知识库目录」只读节注册（knowledge-plugin-migration 1.5 提案项 4——单向零写面）：
 * 官方缝 = project.section.knowledge-dir（槽名/行协议单源 = @dsh-forge/lib-ui
 * keyed-section-component）。门控复用
 * knowledgeGateOf（fix-3 官方形态 bundle 在场即挂载——集成态显式 false 与壳 boot 缝失效
 * 形态判别为两条 fail-closed 关断分支）；
 * 降级 = registerKeyedSection 内 safeRegisterSection 单行守卫——异常只降本节，不阻宿主不阻
 * 其余三面；缺席路径（gate false / slots 劣形 / 同 cell 占用）diag 留痕不静默（AGENTS §7）。
 */
export function registerKnowledgeDirSection(
  slots: SectionSlotsFace,
  globalObject: KnowledgeGateGlobal = globalThis,
  makeClient: RpcClientFactory = defaultClientFactory,
): { registered: boolean; knowledgeEnabled: boolean } {
  const knowledgeEnabled = knowledgeGateOf(globalObject)
  if (!knowledgeEnabled) {
    console.info(
      '[dsh-forge/knowledge] knowledge-dir section gate=false——零登记（缺席路径 diag 可观测）',
    )
    return { registered: false, knowledgeEnabled }
  }
  const dispose = registerKeyedSection(slots, {
    slot: KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT,
    key: KNOWLEDGE_DIR_SECTION_KEY,
    label: KNOWLEDGE_DIR_SECTION_LABEL,
    // fix-9：inject 携运输面 factory——projects.list 经装配期分流选定面送达（消费面签名不动）
    inject: () => ({ makeClient }),
    component: KnowledgeDirSection,
  })
  if (dispose === undefined) {
    console.warn(
      '[dsh-forge/knowledge] knowledge-dir section not mounted——slots face unavailable / register 降级（fail-soft 只降本节）',
    )
    return { registered: false, knowledgeEnabled }
  }
  return { registered: true, knowledgeEnabled }
}

/**
 * knowledge 词典登记（门控在场才登记；重复登记抛错 fail-soft 降级）：disposer 经
 * ctx.effect 承接（官方 dsh-client-locale 自用同型 `ctx.effect(() => locale.register(...))`）
 * ——裸调丢弃 disposer = fiber reload 重跑 apply 时旧登记残留，恒抛 already has locale。
 */
function registerKnowledgeLocale(
  locale: LocaleServiceFace,
  ctx: Record<string, unknown>,
): void {
  if (typeof locale.register !== 'function') return
  try {
    const register = (): void => {
      locale.register(FORGE_KNOWLEDGE_LOCALE_NS, FORGE_KNOWLEDGE_LOCALE_DICTS)
    }
    const effect = ctx['effect'] as
      | ((setup: () => unknown) => unknown)
      | undefined
    if (typeof effect === 'function') effect.call(ctx, register)
    else register()
  } catch (error) {
    console.warn(
      '[dsh-forge/knowledge] locale dict register failed——label 回退 ns 键名呈现',
      error,
    )
  }
}

/** faces 注册本体（子 fiber 激活回调 face 在场路径：词典登记 + 三面 + 项目台知识目录节） */
function applyKnowledgeFaces(ctx: unknown): void {
  const rec = ctx as Record<string, unknown> | undefined
  const slots = rec?.['slots'] as SectionSlotsFace | undefined
  const locale = rec?.['locale'] as LocaleServiceFace | undefined
  if (slots === undefined || typeof slots.inject !== 'function') {
    console.warn(
      '[dsh-forge/knowledge] ctx.slots.inject absent; knowledge faces not mounted',
    )
    return
  }
  if (locale === undefined || typeof locale.bind !== 'function') {
    console.warn(
      '[dsh-forge/knowledge] ctx.locale absent; knowledge faces not mounted',
    )
    return
  }
  registerKnowledgeLocale(locale, rec ?? {})
  // client 取面（单源 = createKnowledgeRpcClient——Typert forgeKnowledge 遥控器真身；
  // 页内可变缺省缝已退役——faces inject 递达各数据消费面，显式 props 注入为唯一换面径）。
  const makeClient = defaultClientFactory
  try {
    const kn = registerKnowledgeFaces(slots, locale, undefined, makeClient)
    console.info(
      `[dsh-forge/knowledge] knowledge faces registered=[${kn.registered.join(', ')}] enabled=${kn.knowledgeEnabled}`,
    )
  } catch (error) {
    console.warn(
      '[dsh-forge/knowledge] knowledge faces registration interrupted',
      error,
    )
  }
  // ④ 项目台知识目录只读节（1.5 提案项 4——project.section.knowledge-dir 官方缝；
  // 注册异常 = fail-soft 降级只降本节，缺席 diag 留痕不静默）
  try {
    const kd = registerKnowledgeDirSection(slots, undefined, makeClient)
    console.info(
      `[dsh-forge/knowledge] knowledge-dir section registered=${kd.registered} enabled=${kd.knowledgeEnabled}`,
    )
  } catch (error) {
    console.warn(
      '[dsh-forge/knowledge] knowledge-dir section registration interrupted',
      error,
    )
  }
}

/**
 * knowledge client face 组合插件对象（client-modules 装载契约——expert-squad 同型判例）：
 * apply 期先挂官方 Typert remote 贡献（$mount），再开 ctx.inject(['remote','remote.forgeKnowledge'])
 * 子 fiber；注册本体（词典 + 四面）移入子 fiber 激活回调——面当场缺席等 $mount 终态后重查
 * 一次（瞬时缺席不固化成永久零注册），终态后仍缺席 = 零注册 = 面板不挂（诚实降级）。返回值铁律：必须返回 undefined（cordis 组合把返回值当 effect
 * 消费）。inject = ['slots', 'locale', 'remote']（remote 边 = 官方 client-ui-forge 同型
 * mount.ts inject = ['remote', ...]；namespace 边不在主插件声明：namespace 由本插件 $mount
 * 自供，主插件声明 = 「等待自身 apply 产物」自锁死锁——w33 真机实证）。
 */
export const knowledgeClient = {
  inject: ['slots', 'locale', 'remote'] as string[],
  apply(ctx: unknown): void {
    // 门控 fail-closed 在前（集成态壳缝 false → 零登记零异常零 mount，diag info 留痕；
    // 官方形态壳缝缺席 → 无条件装配——bundle 在场即挂载态本体）
    if (!knowledgeGateOf()) {
      console.info(
        '[dsh-forge/knowledge] gate=false（集成态壳缝 knowledge:false）——faces 零登记（壳掌舵让位同源 fail-closed）',
      )
      return
    }
    const rec = ctx as Record<string, unknown> | undefined
    try {
      const reflect = rec?.['reflect'] as
        | { get?: (key: string) => unknown }
        | undefined
      const readReflect = (key: string): unknown => {
        try {
          return typeof reflect?.get === 'function'
            ? reflect.get(key)
            : undefined
        } catch {
          return undefined
        }
      }
      // ① 官方 Typert remote 贡献挂载：ctx.remote 缺席宿主（宿主形状漂移）= 不挂载——
      //    RPC 调用期诚实降级（diag 留痕 + typed Error），不炸组合。
      const remote = readReflect('remote') as
        | { $mount?: (contribution: unknown) => Promise<unknown> }
        | undefined
      let mountDone: Promise<void> = Promise.resolve()
      if (remote !== undefined && typeof remote.$mount === 'function') {
        // 重载会重跑 $mount：先复位上一代终态锚，落座前的面缺席才算竞速窗口
        resetKnowledgeRemoteMountSettled()
        mountDone = Promise.resolve(
          remote.$mount(KNOWLEDGE_REMOTE_CONTRIBUTION),
        ).then(
          () => {
            console.info(
              '[dsh-forge/knowledge] forge knowledge remote contribution mounted',
            )
          },
          (error: unknown) => {
            console.warn(
              '[dsh-forge/knowledge] forge knowledge remote contribution mount failed——RPC 调用期诚实降级',
              error,
            )
          },
        )
      } else {
        console.warn(
          '[dsh-forge/knowledge] ctx.remote.$mount absent——forge knowledge 面不挂载（诚实降级）',
        )
      }
      // ② namespace 边子 fiber（官方 client-ui-forge mount.ts 同型）：子 fiber 停驻至
      //    $mount 提供 namespace 服务后激活，激活回调内现查面——面缺席 = 零注册（面板不挂）；
      //    面在场 = 装配取面缝（缝持子 fiber ctx 逐调用现查；fiber 随主插件卸载级联拆卸，
      //    此后缝读取 throw = 诚实降级 undefined）+ 标记终态 + 注册现有四面。
      const injectFn = (
        rec as
          | {
              inject?: (
                deps: readonly string[],
                mixin: (c: unknown) => unknown,
              ) => unknown
            }
          | undefined
      )?.['inject']
      if (typeof injectFn === 'function') {
        injectFn.call(rec, ['remote', 'remote.forgeKnowledge'], (fiberCtx) => {
          // 解析缝装配（缝持子 fiber ctx 逐调用现查不缓存；fiber 随主插件卸载级联拆卸，
          // 此后缝读取 throw = 诚实降级 undefined）。照 project 形态：激活回调不做同步
          // 缺席判定——面是否就绪只在装配缝后现查。
          installKnowledgeRemoteFace(
            () => knowledgeRemoteFaceOf(fiberCtx),
            (line) => console.warn(line),
          )
          const face = knowledgeRemoteFaceOf(fiberCtx)
          if (face !== undefined) {
            // mount 终态 = 缝装配 + 面在场确认（非 $mount resolve——缝装配在其后的 inject
            // 子 fiber 激活，二者间微任务隙内终态早翻会让消费方「落座后重取一次」落空）。
            markKnowledgeRemoteMountSettled()
            applyKnowledgeFaces(rec)
            return undefined
          }
          // 面缺席 ≠ 永久零注册：$mount 子 fiber 激活与 face 挂载间有装配时序隙（$mount
          // promise 未 resolve 前命名空间服务可能已登记而面未挂）——等 mount 终态后重查
          // 一次，重查到场即注册；终态后仍缺席才诚实零注册（判据「面缺席时面板不挂」不变）。
          void mountDone.then(() => {
            if (knowledgeRemoteFaceOf(fiberCtx) !== undefined) {
              markKnowledgeRemoteMountSettled()
              applyKnowledgeFaces(rec)
            } else {
              markKnowledgeRemoteMountSettled()
              console.warn(
                '[dsh-forge/knowledge] remote.forgeKnowledge 面缺席——知识面板不挂载（零注册）',
              )
            }
          })
          return undefined
        })
      } else {
        markKnowledgeRemoteMountSettled()
        console.warn(
          '[dsh-forge/knowledge] ctx.inject absent——forge knowledge face fiber 不开（诚实降级）',
        )
      }
    } catch (error) {
      console.warn(
        '[dsh-forge/knowledge] forge knowledge remote face install failed——调用期诚实降级',
        error,
      )
    }
    return undefined
  },
}

/**
 * 装载器正门（client-modules 装载契约）：materialize 后的 module.exports 项本身为
 * cordis 插件面——function 或含 apply 方法的对象（expert-squad 同型判例）。
 * default 导出经 unwrapExports（__esModule → default）还原插件对象本体。
 */
export default knowledgeClient
export const apply = knowledgeClient.apply.bind(knowledgeClient)
