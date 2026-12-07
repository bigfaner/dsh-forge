// spec 插件装配面（plugin-spec 1.8 提示段 + 1.4 域服务/工具族 cordis 注册）。
// A1 自含形态：提示段注册恒在（段注册无条件、text 运行期按装配求值——同构
// forge:doc-style 三先例）；presetBinding 注入判据由段 text 回调现求值承担
// （核销报告 research/official-verification.md §3）。包本体零预设知识——
// presetBinding 仅作不透明字符串透传。
// 1.4 起 host/index.ts 兼作 cordis 装配入口（loader 只认 default 导出函数，
// 组合层 cordis.patch.yml 单行 insert 挂载）：
//   ① 单装缺省装配：assembleSpecServices（db 缺省路径 / forgeSpecs 服务常驻 / 文档写缝
//      真实现三件单源，assembly/default-assembly.ts）；
//   ② 具名服务 provide：forgeSpecs（cordis reflect.provide 官方面——域逻辑唯一事实源）；
//   ③ 单装工具族注册：六动词经官方 ctx.tools.register 正门逐枚注册（unmount 全撤回；
//      注册三态可观测——完成/缺席降级/注销三径诊断留痕）；
//   ④ AC 投影现查缝：task-loop forgeTasks 每次调用期防御读取（AGENTS 1.6 不缓存）。
import { consoleDiagFallback, type DiagLevel } from '@dsh-forge/lib-diag'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { FORGE_SPECS_SERVICE_KEY } from '../shared/contract-constants.js'
import {
  assembleSpecServices,
  type SpecAssembly,
  type SpecAssemblyConfig,
} from './assembly/default-assembly.js'
import {
  acSettlementsFaceOf,
  assembleSpecToolFamily,
} from './assembly/tool-family.js'
import {
  forgeProjectsIdentityOf,
  lazyWorktreesFace,
  registerSpecTypertRemotes,
  type TypertAssemblyCtxFace,
} from './assembly/typert-remotes.js'
import { CORDIS_ROOT } from '@dsh-forge/lib-util'
import {
  emitForgeSpecTransitioned,
  onForgeLoopStarted,
  onForgeSpecAnchorQuery,
  onForgeSpecListQuery,
  onForgeTaskSettled,
  onSpecTiersQuery,
  type LoopStartedPayload,
  type PluginEventEmit,
  type PluginEventOn,
  type TaskSettledPayload,
} from '@dsh-forge/lib-api/plugin-events'
import type { ForgeServicePresence } from '@dsh-forge/lib-api/plugin-contracts'
import { SPEC_HANDOFF_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import type { SpecHandoffEventPayload } from '@dsh-forge/lib-api/dto/forge'
import { normalizeTiers } from '@dsh-forge/lib-api/delivery-tiers'
import { isSpecError } from './domain/specs/errors.js'
import { startSpecImpl } from './domain/specs/spec-lifecycle.js'
import {
  advanceGoalsIfDue,
  type GoalVerbDeps,
} from './domain/specs/goal-advance.js'
import type { TransitionActor } from './db/row-types.js'
import {
  SPEC_DIR_ENTRIES,
  SPEC_DIR_KEYS_SERVICE_NAME,
} from './forge-dir-entries.js'
import { createForgeToolServices } from './domain/specs/tool-service.js'
import type { SpecAssembleContext, SpecContextFace } from './faces.js'
import {
  FORGE_PIPELINE_SECTION_NAME,
  FORGE_PIPELINE_SECTION_ORDER,
  resolveSpecsDirOf,
  sessionCwdOf,
  specPipelineSectionText,
} from './prompt/index.js'
import {
  makeSpecCollabSection,
  makeSpecStageSection,
  renderStageSectionInto,
  type SpecCollabSectionDeps,
  type SpecStageAssemblyFace,
} from './collab/sections.js'
import {
  ERR_SPEC_STATE_UNAVAILABLE,
  PendingSpecIntents,
  createSpecPreStepListener,
  type AgentsTurnBoundaryFace,
  type SpecIntentDeps,
} from './collab/pending.js'
import {
  initForgeSpecState,
  registerForgeSpecProjection,
  registerSpecEventVocabulary,
  SPEC_STAGE_LABELS,
  type ForgeSpecProjectionHandle,
  type ForgeSpecState,
  type SessionProjectionsFace,
  type SpecStageLookup,
} from './collab/projection.js'
import { createForgeSpecDefinition } from './commands/forge-spec.js'
import { createEnterSpecTool } from './tools/enter-spec.js'
import { createExitSpecTool } from './tools/exit-spec.js'
import type { SpecToolDefinition } from './tools/faces.js'
import type { SpecAskFace } from './faces.js'
import type { SpecAnchorSnapshot } from './domain/specs/service.js'
import type { SpecStatus } from './db/row-types.js'

// docs 读域（plugin-spec 1.10 收编——forgeDocs 双锚兼容读域出口；装配层 consume）
export { createDocsService, type DocsServiceDeps } from './docs/index.js'
export { DocPathInvalidError, type DocPathInvalidData } from './docs/errors.js'

import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'

/** spec 插件装配入参（spec 行 config；presetBinding 缺省 = 无条件注入） */
export interface SpecPluginConfig {
  /** forge 组合器（M5）经 config 约定缝下发的预设绑定值；缺省 = 无条件注入 */
  readonly presetBinding?: string
  /** INV-3 组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键） */
  readonly comboMark?: boolean
}

/** host 装配 config（全部可选——缺省面 = DSH_HOME + 缺省 db 落点；同 task-loop 形态）。 */
export interface SpecHostConfig extends SpecAssemblyConfig, SpecPluginConfig {
  /** 诊断缝（缺省 console 按级分流兜底——lib-diag consoleDiagFallback 单面）。 */
  readonly diag?: (line: string, level?: DiagLevel) => void
}

/** cordis 插件装载形态（loader 只认 default 导出函数）。 */
interface SpecCordisPlugin {
  (ctx: unknown, config?: SpecHostConfig): () => void
  inject: readonly string[]
}

/** 插件 ctx 结构化消费面（真 Context 结构兼容——provide 具名服务 + 可选 emit/防御 get） */
interface SpecPluginCtx {
  /** 服务注册官方面（cordis reflect.provide——Service 基类同径） */
  readonly reflect?: {
    provide?(name: string, value?: unknown): unknown
    get?(name: string): unknown
  }
  /** cordis 事件混入（diag/log 事件域诊断埋点；缺席 = console 兜底） */
  readonly emit?: (event: string, payload: Record<string, unknown>) => void
  /** 官方 dsh tools 注册缝（单装工具族注册正门——inject 名单显式声明，缺席 = 零注册降级） */
  readonly tools?: {
    register?(definition: unknown): () => void
    /** 按注册名取 tool 定义（官方 get(name, scope?)——缺席/未注册 = undefined；在场性现查用） */
    get?(name: string): unknown
  }
  /** 宿主事件总线订阅面（internal/service 迟到补偿挂点；缺席 = 补偿通道降级跳过） */
  readonly on?:
    | ((
        event: string,
        listener: (...args: unknown[]) => unknown,
      ) => () => unknown)
    | undefined
  /** 宿主 effect 面（补偿监听 disposer 消费——cordis effect 契约，卸载级联摘除） */
  readonly effect?: ((dispose: () => unknown) => unknown) | undefined
}

/**
 * 注册 spec 提示词面（forge:pipeline 单段——prompt-consolidation sp1a 撤 doc-style 注册，
 * 该段归 project 插件；collabDeps 提供时另注册 forge:spec / forge:spec-state 两新段——
 * spec-review-and-design 3.1/3.3，text(context) 函数形态经 effectiveState 叠加读求值；
 * 返回注销器——插件卸载级联摘除）。
 */
export function registerSpecPromptSections(
  ctx: Pick<SpecContextFace, 'systemPrompt'>,
  config: SpecPluginConfig = {},
  collabDeps?: SpecCollabSectionDeps,
): () => void {
  const disposePipeline = ctx.systemPrompt.section({
    name: FORGE_PIPELINE_SECTION_NAME,
    order: FORGE_PIPELINE_SECTION_ORDER,
    text: (context) =>
      specPipelineSectionText(context, { presetBinding: config.presetBinding }),
  })
  const disposers: (() => void)[] = [disposePipeline]
  if (collabDeps !== undefined) {
    // 两新段共享装配单源：pending / stateOf 必传——本函数不得自建第二个挂起槽或恒
    // 初始态桩（cordis 装配恒传入 assembleCollabStateSource 的单例槽，与工具写入同一
    // 实例）；未传 = 协作两段零注册（结构 pin：非测试代码 new PendingSpecIntents 恰一处）。
    const deps: SpecCollabSectionDeps = {
      pending: collabDeps.pending,
      stateOf: collabDeps.stateOf,
      querySpec: collabDeps.querySpec,
      queryAnchor: collabDeps.queryAnchor,
    }
    disposers.push(ctx.systemPrompt.section(makeSpecCollabSection(deps)))
    disposers.push(ctx.systemPrompt.section(makeSpecStageSection(deps)))
  }
  return () => {
    for (const dispose of disposers) dispose()
  }
}

/**
 * 锚 slug → spec 状态现查桥（spec.db 单装直读，调用期现查零缓存）。
 * services 缺席（整体降级）/ 查询抛错 = undefined（段面按「查不到」行渲染，不阻载）。
 * 注：桥形态按 slug 全局取最近行——投影句柄接线任务（sessionProjections 注册 +
 * projectKey 语境）落地时替换为 project-aware 查询缝。
 */
function querySpecStatusBridge(
  services: SpecAssembly | undefined,
  slug: string,
): SpecStatus | undefined {
  if (services === undefined) return undefined
  try {
    const row = services.db.db
      .prepare<
        unknown[],
        { spec_status: string }
      >(`SELECT spec_status FROM ${services.db.tables.specs} WHERE slug = ? ORDER BY updated_at DESC LIMIT 1`)
      .get(slug)
    return row === undefined ? undefined : (row.spec_status as SpecStatus)
  } catch {
    return undefined
  }
}

/**
 * 锚 slug → 状态段头原料现查桥（spec-stage-handoff 12；调用期现查零缓存）：
 * 经域服务 getSpecAnchor 取状态 / 挂链 / 进入时间，spec 归属键由会话 cwd 派生
 * （与工具面 cwd 路由同一来源——不另造取法）。cwd 缺席 / services 缺失（整体降级）/
 * 查询抛错 = undefined（段面按「锚已失效」一行渲染，不阻载）。
 */
function specAnchorBridge(
  services: SpecAssembly | undefined,
  slug: string,
  cwd: string | undefined,
): SpecAnchorSnapshot | undefined {
  if (services === undefined || cwd === undefined || cwd === '')
    return undefined
  try {
    return services.specs.getSpecAnchor({ cwd, slug })
  } catch {
    return undefined
  }
}

/**
 * 阶段查询缝：按 slug 同步现查 spec 表取中文阶段名。services 缺席 / 查不到 /
 * 表内状态不在六态值域 = null（视图按无阶段名渲染，不阻载）。
 */
function specStageLookup(services: SpecAssembly | undefined): SpecStageLookup {
  return (slug) => {
    const status = querySpecStatusBridge(services, slug)
    return status !== undefined && status in SPEC_STAGE_LABELS
      ? SPEC_STAGE_LABELS[status]
      : null
  }
}

/** forgeSpecs 在场标记 provide（常驻 provider——装配期一次）。M1 服务面收窄：跨插件
 *  交互只走事件（plugin-interaction-contract），域服务不再经服务键流转，本键只剩
 *  `{ present: true }` 在场标记（生命周期门消费——typert injectKey 判据）。 */
function provideSpecsService(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  const reflect = (ctx as SpecPluginCtx).reflect
  if (typeof reflect?.provide !== 'function') {
    diag(
      '[spec] ctx.reflect.provide 缺席（非 cordis 宿主）——forgeSpecs 零 provide（降级不阻载）',
      'warn',
    )
    return
  }
  try {
    // 方法调用形态（receiver = reflect 官方面——cordis 4 Proxy 方法解绑 this 即崩判例同避）
    reflect.provide(FORGE_SPECS_SERVICE_KEY, {
      present: true,
    } satisfies ForgeServicePresence)
    diag(
      '[spec] forgeSpecs 在场标记 provide 完成（服务面收窄——跨插件交互只走事件）',
      'info',
    )
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(`[spec] 域服务 provide 失败——降级不阻载：${message}`, 'error')
  }
}

/**
 * spec 目录键声明登记（根 scope `reflect.provide('dirKeys.spec', entries)`——project 汇总
 * 工具 forge_dirs / forge_resolve_path 查询时枚举 dirKeys.* 现取；plugins/knowledge 同款）。
 * reflect/provide 缺席或抛 = 声明零生效零抛（fail-soft，不阻载本插件）。
 * @returns 注销器（未登记时 no-op）——并入插件 disposer。
 */
function declareSpecDirKeys(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  const reflect = (ctx as SpecPluginCtx).reflect
  if (typeof reflect?.provide !== 'function') {
    diag(
      '[spec] ctx.reflect.provide 缺席——目录键 spec.dir / spec.dossier_dir 未登记（forge_dirs 两键缺席，降级不阻载）',
      'warn',
    )
    return () => {}
  }
  try {
    const dispose = reflect.provide(
      SPEC_DIR_KEYS_SERVICE_NAME,
      SPEC_DIR_ENTRIES,
    )
    return typeof dispose === 'function' ? () => void dispose() : () => {}
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[spec] 目录键声明登记失败（spec.dir / spec.dossier_dir 零生效零抛）：${message}`,
      'warn',
    )
    return () => {}
  }
}

/** 官方 tools 缝防御读取（cordis inject 门：属性访问未被 inject 声明即抛——try/catch fail-soft） */
function toolsFaceOf(ctx: unknown): SpecPluginCtx['tools'] | undefined {
  try {
    const face = (ctx as SpecPluginCtx).tools
    return face !== null && typeof face === 'object' ? face : undefined
  } catch {
    return undefined
  }
}

/**
 * validate_mermaid 工具注册名（markdown-kit 提供方——字面量本地单源，插件间零 import：
 * 在场性判据只认官方 tools 面按名取用的结果，不依赖提供方包）。
 */
const MERMAID_VALIDATE_TOOL_NAME = 'validate_mermaid'

/**
 * validate_mermaid 工具在场性现查（官方 tools 面按名取用——每次调用期重求值零缓存，
 * AGENTS 1.6；tools 缝/get 缺席、查询抛 = 按缺席 false，fail-soft 不外抛）。
 */
function mermaidToolPresentOf(ctx: unknown): boolean {
  try {
    const get = toolsFaceOf(ctx)?.get
    if (typeof get !== 'function') return false
    return get.call(toolsFaceOf(ctx), MERMAID_VALIDATE_TOOL_NAME) !== undefined
  } catch {
    return false
  }
}

/**
 * Typert 遥控器装配缝（plugin-spec 1.5——forgeSpecs host 半根 ctx plugin 注册，三态
 * 可观测 registered/degraded/pending；fail-soft 不阻载，诊断留痕分级分流）。
 */
function registerSpecTypertFromCordis(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  // 工具面动词实例单点组装（actor 注入缝——tool/UI 两径，闭包零域逻辑重复）
  const makeTypertVerbs = (actor: TransitionActor | undefined) =>
    createForgeToolServices({
      db: services.db.db,
      repos: services.db.repos,
      specs: services.specs,
      ...(actor !== undefined ? { actor } : {}),
      acSettlementsOf: acSettlementsFaceOf(ctx),
      onDiag: (payload) =>
        diag(`[${payload.event}] ${payload.message}`, payload.level),
    })
  try {
    // 根 ctx 取法走符号键（bug 2801eeeb 同族复发——source.root 属性访问触发 cordis 1.1.0
    // inject 门控；face 携符号键指向树根，typert-remotes 侧 rootCtxOf 同键消费）
    const source = ctx as { plugin?: unknown; inject?: unknown }
    const rootValue = (ctx as Record<PropertyKey, unknown>)[CORDIS_ROOT]
    const face: TypertAssemblyCtxFace = {
      ...(rootValue !== undefined ? { [CORDIS_ROOT]: rootValue } : {}),
      ...(typeof source.plugin === 'function'
        ? { plugin: source.plugin as TypertAssemblyCtxFace['plugin'] }
        : {}),
      ...(typeof source.inject === 'function'
        ? { inject: source.inject as TypertAssemblyCtxFace['inject'] }
        : {}),
    }
    const result = registerSpecTypertRemotes(face, {
      specs: () => services.specs,
      // M4a 五端点族缝（1.9）：工具面动词双实例——tool 径（actor 缺省 plugin-tool）+
      // UI 径（actor='ui'，human-only 写边审计锚）；goalBoard 台账/复核现读走 repo 缝。
      tools: () => makeTypertVerbs(undefined),
      uiTools: () => makeTypertVerbs('ui'),
      repos: () => services.db.repos,
      acSettlementsOf: acSettlementsFaceOf(ctx),
      identity: forgeProjectsIdentityOf(ctx, (line) => diag(line, 'warn')),
      worktrees: lazyWorktreesFace(ctx),
      diag: (line) =>
        diag(line, /失败|缺席|降级|抛错/.test(line) ? 'warn' : 'info'),
    })
    diag(
      `[spec-typert] 装配完成：registered=[${result.registered.join(', ')}] degraded=[${result.degraded.join(', ')}] pending=[${result.pending.join(', ')}]`,
      'info',
    )
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[spec-typert] Typert 遥控器装配异常（fail-soft 不阻载）：${message}`,
      'error',
    )
  }
}

/**
 * 单装工具族注册缝：官方 ctx.tools.register 正门逐枚注册六动词（unmount 全撤回）；
 * 单枚注册抛错不静默截断（loud 缝——失败 error 留痕其余照常）。缝缺席/劣形 = 工具面
 * 零注册 + warn 留痕（降级诚实不阻载）。
 */
export function registerSpecToolFamily(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
  collab?: CollabStateSource,
): { dispose: () => void } {
  const toolsFace = toolsFaceOf(ctx)
  const register =
    typeof toolsFace?.register === 'function'
      ? toolsFace.register.bind(toolsFace)
      : undefined
  if (register === undefined) {
    diag(
      '[spec] ctx.tools.register 缺席（官方 tools 缝缺失）——spec 工具面零注册（22 动词对本宿主不可达，降级不阻载）',
      'warn',
    )
    return { dispose: () => {} }
  }
  const family = assembleSpecToolFamily({
    services,
    ctx,
    diag,
    // transition_spec 协作缝（roadmap-prompt-and-review-hint §二装配层）：协作状态单源
    // 两半 + 提问通道现查缝（AGENTS 1.6 检测永不缓存——userQuestions 引用不在装配期捕获，
    // execute 调用时点经 userQuestionsFaceOf 现取；现查抛错按缺席降级 + warn 留痕）。
    // 协作单源缺席 = 独立调用（既有单测）形态——工具面非协作态直通。
    ...(collab !== undefined
      ? {
          collabSeams: {
            pending: collab.pending,
            loggedOf: collab.loggedOf,
            askOf: () => {
              try {
                return userQuestionsFaceOf(ctx)
              } catch (cause) {
                diag(
                  `[spec] userQuestions 现查抛错——确认通道按缺席降级：${cause instanceof Error ? cause.message : String(cause)}`,
                  'warn',
                )
                return undefined
              }
            },
          },
        }
      : {}),
  })
  const disposers: (() => void)[] = []
  for (const definition of family.tools) {
    try {
      disposers.push(register(definition))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[spec] tool register failed (${definition.name}): ${message}`,
        'error',
      )
    }
  }
  diag(
    `[spec] 单装工具族注册完成：${String(family.tools.length)} 员经官方 ctx.tools.register（unmount 全撤回）`,
    'info',
  )
  return {
    dispose: () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // 宿主注销面异常隔离——卸载收口不外抛
        }
      }
      diag('[spec] 工具族注销收口：22 动词注册全量撤回', 'info')
    },
  }
}

/** 官方 commands 缝消费子面（dsh-commands CommandRuntime.register——零上游 import，结构兼容） */
interface SpecCommandsRegisterFace {
  register(definition: unknown): () => void
}

/**
 * /forge-spec 指令注册挂接（roadmap-prompt-and-review-hint 1.4——运行期挂接照 task-loop
 * 的 /stop-dag-tasks 先例）：经 cordis 运行期 inject(['commands'], …) 生命周期缝挂接——
 * commands 服务在场即同步注册、后到补注册、撤回随 fiber 退；注册 disposer 并入插件
 * disposer。服务真缺席（inject 永不激活）= 指令零注册 + warn 留痕（诚实降级，不阻载）。
 * 定义体由 createForgeSpecDefinition 单源（commands/forge-spec.ts——handler 与
 * input.attachments 声明同文件）；intent 经 createSpecIntentDeps 与协作两工具共享同一
 * 构建（挂起槽单例）。ctx.inject 缝整体缺席（非 cordis 宿主）= 同样降级零注册不阻载。
 */
function registerForgeSpecCommand(
  ctx: unknown,
  collab: CollabStateSource,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  let disposeCommand: (() => void) | undefined
  const inject = (
    ctx as {
      inject?: (
        deps: readonly string[],
        cb: (scope: { readonly commands?: SpecCommandsRegisterFace }) => void,
      ) => unknown
    }
  ).inject
  if (typeof inject !== 'function') {
    diag(
      '[spec] ctx.inject 缝缺席（非 cordis 宿主）——/forge-spec 指令零注册（降级不阻载）',
      'warn',
    )
    return () => {}
  }
  inject.call(ctx, ['commands'], (scope) => {
    const commands = scope.commands
    if (commands === undefined || typeof commands.register !== 'function') {
      diag(
        '[spec] commands.register 缺席（劣形）——/forge-spec 指令零注册（降级不阻载）',
        'warn',
      )
      return
    }
    // 必须以方法形态调用：官方 CommandRuntime.register 读 this.layers，拆下脱钩调用
    // 在真宿主抛 TypeError 且被 inject fiber 静默吞掉（指令零注册、零留痕）。
    disposeCommand = commands.register(
      createForgeSpecDefinition({
        intent: createSpecIntentDeps(ctx, collab),
        // 提问通道现查缝（AGENTS 1.6 检测永不缓存）：exit 分支零调用（用户亲手开关不确认），
        // 声明供测试夹具断言零提问；现查抛错按缺席降级 + warn 留痕（与 exit_spec 同径）。
        askOf: () => {
          try {
            return userQuestionsFaceOf(ctx)
          } catch (cause) {
            diag(
              `[spec] userQuestions 现查抛错——确认通道按缺席降级：${cause instanceof Error ? cause.message : String(cause)}`,
              'warn',
            )
            return undefined
          }
        },
      }),
    )
    diag('[spec] /forge-spec 指令经官方 ctx.commands.register 注册', 'info')
  })
  return () => {
    try {
      disposeCommand?.()
    } catch {
      // 宿主注销面异常隔离
    }
  }
}

/** 失败码字面量已收敛至 collab/pending.ts 单点导出（ERR_SPEC_STATE_UNAVAILABLE） */

/** 投影服务未就绪 typed-ish Error（message 前缀 + code 属性承载判据；callToolFace 无码成员不吞——fail-loud 重抛） */
function specStateUnavailableError(cause: string): Error {
  const error = new Error(
    `${ERR_SPEC_STATE_UNAVAILABLE}: 投影服务未就绪——${cause}`,
  )
  ;(error as { code?: string }).code = ERR_SPEC_STATE_UNAVAILABLE
  return error
}

/** sessionProjections 官方缝防御读取（register 方法在场的对象；缺席/劣形/抛错 = undefined） */
function sessionProjectionsFaceOf(
  ctx: unknown,
): SessionProjectionsFace | undefined {
  try {
    const face = (ctx as { sessionProjections?: unknown }).sessionProjections
    if (
      face !== null &&
      typeof face === 'object' &&
      typeof (face as SessionProjectionsFace).register === 'function'
    ) {
      return face as SessionProjectionsFace
    }
    return undefined
  } catch {
    return undefined
  }
}

/** agents 回合边界官方缝防御读取（turnBoundaryOf 方法在场的对象；缺席/劣形/抛错 = undefined） */
function agentsTurnBoundaryFaceOf(
  ctx: unknown,
): AgentsTurnBoundaryFace | undefined {
  try {
    const face = (ctx as { agents?: unknown }).agents
    if (
      face !== null &&
      typeof face === 'object' &&
      typeof (face as AgentsTurnBoundaryFace).turnBoundaryOf === 'function'
    ) {
      return face as AgentsTurnBoundaryFace
    }
    return undefined
  } catch {
    return undefined
  }
}

/**
 * 协作状态单源（装配级单点——参考官方 dsh-plan-mode selectedActive：段与工具读同一份
 * 投影句柄与挂起槽）：全插件只在此注册一次 forgeSpec 投影、只建一个 PendingSpecIntents；
 * 提示词段与两协作工具经本单源共享同一组引用。
 * stateOf = 叠加读的日志侧（fail-soft：句柄就绪前/注册失败 = 初始态，两段按未激活渲染）；
 * loggedOf = 工具侧同读（fail-loud：未就绪抛 ERR_SPEC_STATE_UNAVAILABLE，拒在调用期）。
 */
export interface CollabStateSource {
  readonly pending: PendingSpecIntents
  readonly stateOf: (session: object) => ForgeSpecState
  readonly loggedOf: (session: object) => ForgeSpecState
}

export function assembleCollabStateSource(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
  stageOf?: SpecStageLookup,
): CollabStateSource {
  const pending = new PendingSpecIntents()
  let projection: ForgeSpecProjectionHandle | undefined
  let unavailableCause = '投影句柄尚未就绪'
  const sessionProjections = sessionProjectionsFaceOf(ctx)
  if (sessionProjections === undefined) {
    unavailableCause = 'sessionProjections 服务缺席'
    diag(
      '[spec] sessionProjections 缝缺席——协作状态投影未接线（enter_spec/exit_spec 调用将以 ERR_SPEC_STATE_UNAVAILABLE 拒绝）',
      'warn',
    )
  } else {
    registerForgeSpecProjection(sessionProjections, stageOf)
      .then((handle) => {
        projection = handle
      })
      .catch((cause: unknown) => {
        unavailableCause = `投影注册失败：${cause instanceof Error ? cause.message : String(cause)}`
        diag(
          `[spec] forgeSpec 投影注册失败——enter_spec/exit_spec 将以 ERR_SPEC_STATE_UNAVAILABLE 拒绝：${unavailableCause}`,
          'error',
        )
      })
  }
  return {
    pending,
    stateOf: (session) =>
      projection !== undefined
        ? projection.stateOf(session)
        : initForgeSpecState(),
    loggedOf: (session) => {
      if (projection === undefined)
        throw specStateUnavailableError(unavailableCause)
      try {
        return projection.stateOf(session)
      } catch (cause) {
        throw specStateUnavailableError(
          cause instanceof Error ? cause.message : String(cause),
        )
      }
    },
  }
}

/**
 * userQuestions 提问通道缝防御读取（官方 exit_plan_mode 同径——ctx.reflect.get('userQuestions')，
 * 点分键合法径；ask 方法在场才注入，缺席 = exit_spec 走 ERR_SPEC_CONFIRM_UNAVAILABLE 分支）。
 */
function userQuestionsFaceOf(ctx: unknown): SpecAskFace | undefined {
  try {
    const face = (ctx as SpecPluginCtx).reflect?.get?.('userQuestions') as
      | { ask?: unknown }
      | undefined
    if (face !== undefined && face !== null && typeof face.ask === 'function') {
      return face as unknown as SpecAskFace
    }
    return undefined
  } catch {
    return undefined
  }
}

/**
 * agent/pre-step 监听挂接缝（官方 plan 模式同径）：把 createSpecPreStepListener 的产物
 * 挂到 ctx.on('agent/pre-step')——被接受的边界写入挂起意图、观察点发现回合终止丢弃残留。
 * 事件总线缺席 / 订阅抛错 = 挂接零生效 + warn 留痕（装配不失败，降级不阻载）。
 * @returns 退订器（并入 unmount 收口）；挂接零生效时 undefined。
 */
function registerSpecPreStepListener(
  ctx: unknown,
  intent: SpecIntentDeps,
  diag: (line: string, level?: DiagLevel) => void,
): (() => void) | undefined {
  const on = (ctx as SpecPluginCtx).on
  if (typeof on !== 'function') {
    diag(
      '[spec] ctx.on 缺席——agent/pre-step 挂接缺失：回合内挂起的意图不在边界写入、回合终止不丢弃（降级不阻载）',
      'warn',
    )
    return undefined
  }
  try {
    const listener = createSpecPreStepListener(intent) as (
      ...args: unknown[]
    ) => unknown
    const off = on.call(ctx, 'agent/pre-step', listener)
    diag(
      '[spec] agent/pre-step 监听挂接完成（被接受边界写入挂起意图 + 回合终止丢弃残留）',
      'info',
    )
    return typeof off === 'function' ? () => void off() : () => {}
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[spec] agent/pre-step 订阅抛——挂接零生效（降级不阻载）：${message}`,
      'warn',
    )
    return undefined
  }
}

/**
 * forge/spec-tiers-query 监听挂接缝（delivery-tiers-unification——design §3「forge/spec-tiers-query
 * 监听」）：经 lib/api plugin-events 的 onSpecTiersQuery 类型化挂接（插件源码零事件名字面量）。
 * handler 按 projectKey+slug 现查 specs 服务（getSpecByKey 不归拢纯键读通道——worktree 成员键可达），
 * 返回归一后的 tiers；slug 不是 spec / 查不到 = `{ tiers: [] }`（调用方判空——子集门不拦）。
 * ctx.on 缝缺席 / 挂接抛错 = warn 留痕不挂接（装配不失败，降级不阻载）。
 * @returns 注销器（并入 unmount 收口）；挂接零生效时 undefined。
 */
function registerSpecTiersQueryListener(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): (() => void) | undefined {
  const on = (ctx as SpecPluginCtx).on
  if (typeof on !== 'function') {
    diag(
      '[spec] ctx.on 缺席——forge/spec-tiers-query 监听挂接缺失：add_tasks 子集门按无人应答降级不拦（降级不阻载）',
      'warn',
    )
    return undefined
  }
  try {
    const dispose = onSpecTiersQuery(
      (event, handler) => {
        const off = on.call(
          ctx,
          event,
          handler as (...args: unknown[]) => unknown,
        )
        return typeof off === 'function' ? () => void off() : () => {}
      },
      (payload) => {
        const chain = services.specs.getSpecByKey({
          projectKey: payload.projectKey,
          slug: payload.slug,
        })
        // normalizeTiers 幂等（getSpecByKey 读侧已归一）——类型面 DeliveryTier[] 收口
        return { tiers: normalizeTiers(chain?.spec.tiers ?? []) }
      },
    )
    diag(
      '[spec] forge/spec-tiers-query 监听挂接完成（add_tasks 子集门按 projectKey+slug 现查 spec tiers）',
      'info',
    )
    return dispose
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[spec] forge/spec-tiers-query 订阅抛——挂接零生效（降级不阻载）：${message}`,
      'warn',
    )
    return undefined
  }
}

/**
 * GoalVerbDeps 现查组装（forge 告知事件监听体三步共用——每次事件现建零绑定态；
 * acSettlementsOf 走 forge/task-settlements-query 发射闭包现查，AGENTS 1.6）。
 */
function forgeGoalVerbDepsOf(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): GoalVerbDeps {
  return {
    db: services.db.db,
    repos: services.db.repos,
    acSettlementsOf: acSettlementsFaceOf(ctx),
    onDiag: (payload) =>
      diag(`[${payload.event}] ${payload.message}`, payload.level),
  }
}

/**
 * forge/spec-handoff 交接事件写点（M1——写入方由 task-loop 迁 spec 侧，方案段裁决：
 * 写点在装配层监听体内，不放同步的域函数）。经 spec 已注入的 agents 注册表按会话 id 取
 * 会话对象（task-loop progress/adaptSessionProgressAppend 同径：get 抛错/会话无 append 面
 * = 跳过）；会话头 origin 为 subagent 时不写；append 抛错留警告不重试（fail-soft）。
 */
function writeSpecHandoffEvent(
  ctx: unknown,
  sessionId: string,
  slug: string,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  let agent: unknown
  try {
    const agents = (ctx as { agents?: { get?: (id: string) => unknown } })
      .agents
    if (typeof agents?.get !== 'function') return
    agent = agents.get(sessionId)
  } catch {
    return // 会话注册表读取抛错（无活根等）——跳过不重试
  }
  const session = (
    agent as
      | {
          session?: {
            header?: { origin?: unknown }
            append?: (type: string, data: unknown) => unknown
          }
        }
      | null
      | undefined
  )?.session
  if (session === undefined) return
  if (session.header?.origin === 'subagent') return // 子代理会话不写交接
  const append = session.append
  if (typeof append !== 'function') return
  try {
    append.call(session, SPEC_HANDOFF_EVENT_TYPE, {
      slug,
    } satisfies SpecHandoffEventPayload)
  } catch (cause) {
    diag(
      `[spec] forge/spec-handoff 会话写入失败（不重试）：${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
  }
}

/**
 * forge 告知事件统一处理函数（方案段裁决：forge/loop-started 与 forge/task-settled 同一
 * 处理函数，顺序固定三步——①startSpecImpl 幂等开工 → ②approved→in_progress 确实发生
 * 且载荷带会话 id 时写 forge/spec-handoff → ③advanceGoalsIfDue 推进）。
 * 监听体一律不向发射方抛错：slug 不是 spec 容器（ERR_SPEC_NOT_FOUND）静默跳过不留诊断；
 * 其它异常（含草稿/待评审/待验收现值被 startSpecImpl typed 拒绝）留警告诊断，spec 状态不变。
 */
function makeForgeNotifyHandler(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): (payload: LoopStartedPayload | TaskSettledPayload) => Promise<void> {
  return async (payload) => {
    try {
      const sessionId =
        'sessionId' in payload && typeof payload.sessionId === 'string'
          ? payload.sessionId
          : undefined
      const deps = forgeGoalVerbDepsOf(ctx, services, diag)
      // ① 幂等开工（已 in_progress 返回 null 零写；非 approved/in_progress 现值 typed 拒绝）
      const started = startSpecImpl(deps, {
        projectKey: payload.projectKey,
        specSlug: payload.containerSlug,
        ...(sessionId !== undefined ? { sessionId } : {}),
      })
      // ② 交接事件只在 approved → in_progress 确实发生且载荷带会话 id 时写
      if (started !== null && sessionId !== undefined && sessionId !== '') {
        writeSpecHandoffEvent(ctx, sessionId, payload.containerSlug, diag)
      }
      // ③ Goal 推进（丢失收敛：同容器下一次任务事件按任务数据对齐）
      await advanceGoalsIfDue(deps, {
        projectKey: payload.projectKey,
        specSlug: payload.containerSlug,
        ...(sessionId !== undefined ? { sessionId } : {}),
      })
    } catch (cause) {
      if (isSpecError(cause) && cause.code === 'ERR_SPEC_NOT_FOUND') return
      diag(
        `[spec] forge 告知事件监听体异常（不向发射方抛，留痕）：${cause instanceof Error ? cause.message : String(cause)}`,
        'warn',
      )
    }
  }
}

/**
 * forge/spec-transitioned 流转事实发射（M1——design §3.3）：装配层对唯一合法写径
 * SpecRepo.updateStatus 做一次性包装——写前经 getById 取现值，实际发生状态变更（写前
 * 现值 ≠ 目标态）即经 ctx.emit 发射类型化事件（载荷 projectKey/specSlug/from/to）。
 * 覆盖全部六处域写点而零改域函数；装饰发生在任何消费 repos 之前（同一对象引用共享）。
 */
function decorateSpecTransitionedEmitter(
  ctx: unknown,
  services: SpecAssembly,
): void {
  const repo = services.db.repos.specs
  const inner = repo.updateStatus.bind(repo)
  const rawEmit = (ctx as { emit?: unknown }).emit
  const emit: PluginEventEmit = (event, payload) =>
    typeof rawEmit === 'function'
      ? (rawEmit as (e: string, p: unknown) => unknown).call(
          ctx,
          event,
          payload,
        )
      : undefined
  repo.updateStatus = (id: string, to: SpecStatus, updatedAt: string) => {
    const before = repo.getById(id)
    inner(id, to, updatedAt)
    if (before !== undefined && before.specStatus !== to) {
      emitForgeSpecTransitioned(emit, {
        projectKey: before.projectKey,
        specSlug: before.slug,
        from: before.specStatus,
        to,
      })
    }
  }
}

/**
 * forge 告知事件监听挂接缝（plugin-interaction-contract M1——design §3.1）：两个告知事件
 * 经 lib/api plugin-events 类型化挂接（插件源码零事件名字面量）挂到插件自身 ctx，同一
 * 处理函数三步；退订器并入 unmount 收口链（与 forge/spec-tiers-query 监听同链同型）。
 * 同缝并列挂 forge/spec-list-query / forge/spec-anchor-query 两个 serial 查询提供方
 * 监听（§3.2——fix-4 起经 lib 类型化挂接函数，与告知事件 onForge* 同形）。
 * ctx.on 缝缺席 / 挂接抛错 = warn 留痕不挂接（装配不失败，降级不阻载）；流转发射
 * 装饰（decorateSpecTransitionedEmitter）无条件安装——发射只依赖 ctx.emit，ctx.on
 * 缺席不阻装饰（M1 复核修正：原先装在 on 在场分支内，缺席时流转事件静默丢失）。
 * @returns 注销器（并入 unmount 收口）；挂接零生效时 undefined。
 */
export function registerForgeEventListeners(
  ctx: unknown,
  services: SpecAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): (() => void) | undefined {
  // 流转发射装饰无条件安装（先于 on 缺席分支——任何形态下 updateStatus 写径都发事件）
  decorateSpecTransitionedEmitter(ctx, services)
  const on = (ctx as SpecPluginCtx).on
  if (typeof on !== 'function') {
    diag(
      '[spec] ctx.on 缺席——forge 告知事件监听挂接缺失：循环启动与结算不再触发 spec 开工/推进（降级不阻载，收敛条件见 spec 丢失处理表）',
      'warn',
    )
    return undefined
  }
  try {
    const onFace: PluginEventOn = (event, handler) => {
      const off = on.call(
        ctx,
        event,
        handler as (...args: unknown[]) => unknown,
      )
      return typeof off === 'function' ? () => void off() : () => {}
    }
    const handle = makeForgeNotifyHandler(ctx, services, diag)
    const disposeStarted = onForgeLoopStarted(onFace, handle)
    const disposeSettled = onForgeTaskSettled(onFace, handle)
    // 两个 serial 查询提供方监听（plugin-interaction-contract M1——fix-4 改经 lib 类型化
    // 挂接函数，与告知事件 onForge* 同形）：与告知事件同点同退订链；载荷字段、排序与过滤
    // 口径 = 域服务既有实现（cwd → projectKey 归拢由域服务 keyOf 单点承担，监听体零派生）；
    // 监听体不吞错——typed 拒绝按 serial 语义抛给发射方，由 lib 查询函数捕获降级。
    const disposeSpecList = onForgeSpecListQuery(onFace, (input) => {
      const rows = services.specs.listSpecs({
        cwd: input.cwd,
        ...(input.statusFilter !== undefined
          ? { statusFilter: input.statusFilter }
          : {}),
      })
      return rows.map((row) => ({ slug: row.slug, status: row.specStatus }))
    })
    const disposeSpecAnchor = onForgeSpecAnchorQuery(onFace, (input) => {
      // 锚失效（undefined）：serial 取首个非空应答——undefined 应答即发射方降级口径
      return services.specs.getSpecAnchor({ cwd: input.cwd, slug: input.slug })
    })
    diag(
      '[spec] forge 告知事件监听挂接完成（forge/loop-started、forge/task-settled 同一处理函数三步：开工 → 写交接 → 推进）',
      'info',
    )
    diag(
      '[spec] forge/spec-list-query、forge/spec-anchor-query 提供方监听挂接完成（/forge-schedule 问询回程：spec 清单与锚快照）',
      'info',
    )
    return () => {
      disposeStarted()
      disposeSettled()
      disposeSpecList()
      disposeSpecAnchor()
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[spec] forge 告知事件订阅抛——挂接零生效（降级不阻载）：${message}`,
      'warn',
    )
    return undefined
  }
}

/**
 * SpecIntentDeps 单源工厂（协作两工具与 /forge-spec 指令共享同一构建——挂起槽取协作单源
 * 单例、回合边界现查缝与 sink 切片同构，全插件零第二份构建体）。
 */
function createSpecIntentDeps(
  ctx: unknown,
  source: CollabStateSource,
): SpecIntentDeps {
  return {
    // 会话显式入参：写入发生在工具 execute / pre-step 边界 / 指令 handler 三个时点，
    // 会话由调用方（工具面 / 监听体入参 / 指令 invocation.agent.session）各自传递，无装配侧绑定态。
    sink: {
      append: (session, type, data) => {
        ;(session as { append(type: string, data: unknown): void }).append(
          type,
          data,
        )
      },
    },
    agentsOf: () => agentsTurnBoundaryFaceOf(ctx),
    pending: source.pending,
    loggedOf: source.loggedOf,
  }
}

/**
 * 协作状态两工具装配缝（spec-review-and-design 6.2——工具表「常驻注册」）：
 * enter_spec / exit_spec 不按协作状态动态放行——激活与未激活两种投影下注册清单恒含两员。
 * 投影读缝：sessionProjections.register(forgeSpec) 句柄（Promise-like——await 后取 stateOf）；
 * 句柄就绪前 / sessionProjections 缝缺席 / 注册失败 = 投影服务未就绪，两工具 execute 调用期
 * 以 ERR_SPEC_STATE_UNAVAILABLE 拒绝（fail-loud 拒在调用期，注册本身不受影响）。
 * 回合边界现查缝：官方 agents 服务 turnBoundaryOf 每次消费时点经 ctx 现取（AGENTS 1.6 检测永不
 * 缓存，不在装配期捕获）；缺席 = 降级为无开启回合（意图立即写入）——warn 留痕不阻载。
 * 会话日志写入缝：官方 session.append——会话由调用时点显式传递（recordSpecIntent 的
 * sink 切片以会话为首参；工具面取 exec.agent.session，pre-step 监听体取入参 agent.session）。
 * 提问通道现查缝：execute 调用时点现取 ctx.reflect.get('userQuestions').ask（官方 exit_plan_mode
 * 同径；AGENTS 1.6 检测永不缓存，缺席按确认通道不可用拒绝）。
 * pre-step 挂接缝：ctx.on('agent/pre-step', createSpecPreStepListener(intent))（官方 plan 模式
 * 同径——next() 返回接受且未中止后写入挂起；观察点同时承担回合终止丢弃）；事件总线缺席 =
 * 挂接零生效 + warn 留痕（装配不失败）。
 * @returns 注册的两工具定义（测试面）与注销器（unmount 全撤回，含 pre-step 退订）。
 */
export function registerCollabTools(
  ctx: unknown,
  services: SpecAssembly | undefined,
  diag: (line: string, level?: DiagLevel) => void,
  collab?: CollabStateSource,
): { dispose: () => void; tools: readonly SpecToolDefinition[] } {
  const toolsFace = toolsFaceOf(ctx)
  const register =
    typeof toolsFace?.register === 'function'
      ? toolsFace.register.bind(toolsFace)
      : undefined
  if (register === undefined) {
    diag(
      '[spec] ctx.tools.register 缺席——协作状态两工具零注册（降级不阻载）',
      'warn',
    )
    return { dispose: () => {}, tools: [] }
  }

  // 协作状态单源：装配传入共享句柄槽（全插件单例）；独立调用（既有单测）就地自建。
  const source = collab ?? assembleCollabStateSource(ctx, diag)
  const loggedOf = source.loggedOf

  // 回合边界现查缝（AGENTS 1.6 检测永不缓存）：agents 服务引用不在装配期捕获——每次消费
  // 时点经 ctx 防御读取现取；装配期缺席仅 warn 留痕一次（降级不阻载），调用期缺席/抛错
  // = 无开启回合降级（协作意图恒立即写入）。
  if (agentsTurnBoundaryFaceOf(ctx) === undefined) {
    diag(
      '[spec] agents 缝缺席——回合边界退化为无开启回合（协作意图恒立即写入，降级不阻载）',
      'warn',
    )
  }

  const intent: SpecIntentDeps = createSpecIntentDeps(ctx, source)

  // pre-step 挂接（官方 plan 模式同径）：挂起意图在被接受的边界写入 + 回合终止丢弃；
  // 返回退订器并入 disposer 链（unmount 级联摘除）。
  const preStepDispose = registerSpecPreStepListener(ctx, intent, diag)

  const tools: readonly SpecToolDefinition[] = [
    createEnterSpecTool({
      loggedOf,
      intent,
      querySpec: (slug) => querySpecStatusBridge(services, slug),
      queryAnchor: (slug, cwd) => specAnchorBridge(services, slug, cwd),
    }),
    createExitSpecTool({
      loggedOf,
      intent,
      diag,
      // 提问通道现查缝（AGENTS 1.6 检测永不缓存）：userQuestions 服务引用不在装配期捕获——
      // execute 调用时点现取；现查抛错按缺席降级 + warn 留痕（fail-soft）。
      askOf: () => {
        try {
          return userQuestionsFaceOf(ctx)
        } catch (cause) {
          diag(
            `[spec] userQuestions 现查抛错——确认通道按缺席降级：${cause instanceof Error ? cause.message : String(cause)}`,
            'warn',
          )
          return undefined
        }
      },
    }),
  ]
  const registered: SpecToolDefinition[] = []
  const disposers: (() => void)[] = []
  if (preStepDispose !== undefined) disposers.push(preStepDispose)
  for (const definition of tools) {
    try {
      disposers.push(register(definition))
      registered.push(definition)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[spec] collab tool register failed (${definition.name}): ${message}`,
        'error',
      )
    }
  }
  diag(
    '[spec] 协作状态两工具注册完成：enter_spec / exit_spec（常驻注册——不按协作状态放行）',
    'info',
  )
  return {
    tools: registered,
    dispose: () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // 宿主注销面异常隔离——卸载收口不外抛
        }
      }
      diag(
        '[spec] 协作状态两工具注销收口：enter_spec / exit_spec 全量撤回',
        'info',
      )
    },
  }
}

// 类型出口（装配面锚——宿主/测试消费：六动词定义组与注册名单单源）
export { createSpecTools, FORGE_SPEC_TOOL_NAMES } from './tools/index.js'
export type { SpecTools, SpecToolDeps } from './tools/index.js'
export type { SpecToolDefinition } from './tools/faces.js'
export {
  assembleSpecServices,
  createSpecDocWriter,
  resolveSpecHome,
} from './assembly/default-assembly.js'
export {
  assembleSpecToolFamily,
  acSettlementsFaceOf,
} from './assembly/tool-family.js'
export type {
  SpecAssembly,
  SpecAssemblyConfig,
} from './assembly/default-assembly.js'

/** 随包 experts/ 目录解析（源 host/index.ts 深包根 1 级、dist bundle dist/host/index.js 深
 * 2 级——双候选取在场目录；均缺席 = undefined 由注册面 warn 留痕）。 */
function bundledExpertsRoot(
  moduleUrl: string = import.meta.url,
): string | undefined {
  for (const rel of ['../../experts/', '../experts/'] as const) {
    const dir = fileURLToPath(new URL(rel, moduleUrl))
    if (existsSync(dir)) return dir
  }
  return undefined
}

/** 本包包名（experts.registerRoot 的 pluginName 实参——专家实例 ID 前缀 `@dsh-forge/spec#键`）。 */
export const SPEC_PACKAGE_NAME = '@dsh-forge/spec' as const

/**
 * 随包内置专家档案注册（experts.registerRoot 装配行——AGENTS 1.6 配方）：惰性
 * reflect.get('experts') + try/catch 现查、检测结果零缓存；expert-squad 缺席 =
 * fail-soft + warn 留痕（不阻载本插件）。registerRoot 侧已主动触发全部已建 registry
 * 换代（plugins/expert-squad host/index.ts registerRoot 注记）——本面零 refresh 调用。
 * 迟到补偿（builtin-redistribution 裁决①，修复 t-1.2 真机证伪的静默零注册）：
 * apply 期 experts 缺席时挂接官方 cordis 内建 `internal/service` 事件（官方同语义机械
 * 核销——cordis src/events.ts Events 声明「service events observe dependency
 * registration」；src/reflect.ts `notify()` 在 provide/ACTIVE 换代时 emit；零新机械），
 * experts 服务上场即幂等补注册一次。补偿态（已注册/已终止布尔）是装配事实可缓存；
 * experts 服务引用永不 memoize——每次补触发现查 reflect.get（AGENTS 1.6）。
 * 另有裁决②装配序修正治当前形态，本补偿治一切未来序漂移（含 expert-squad async
 * apply 晚 provide——knowledge 同案）。dev 形态 expert-squad 经 dsh.profile.bundles
 * bundle 层装载；打包形态经用户层 insert 行——序漂移均由本补偿兜底。
 */
export function registerBuiltinExpertsRoot(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  const on = (ctx as SpecPluginCtx).on
  const effect = (ctx as SpecPluginCtx).effect
  // 补偿态 = 装配事实（已注册/已终止即不再补触发）；experts 服务引用每次现查。
  let settled = false
  const attempt = (phase: '在场' | '迟到补偿'): boolean => {
    let experts: unknown
    try {
      experts = (ctx as SpecPluginCtx).reflect?.get?.('experts')
    } catch {
      experts = undefined // 反射异常视同缺席（fail-soft）
    }
    const register = (experts as { registerRoot?: unknown } | undefined)
      ?.registerRoot
    if (typeof register !== 'function') return false
    const dir = bundledExpertsRoot()
    if (dir === undefined) {
      diag(
        '[spec] 随包 experts/ 目录解析缺席——内置专家档案零注册（fail-soft 不阻载）',
        'warn',
      )
      return true // 目录缺席与序无关，终止补偿
    }
    try {
      register.call(experts, ctx, dir, SPEC_PACKAGE_NAME)
      diag(
        `[spec] 随包内置专家档案注册完成（${phase}）：${dir}（experts.registerRoot——换代由 expert-squad 侧承担）`,
        'info',
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[spec] experts.registerRoot 调用失败——随包专家档案零注册（fail-soft 不阻载）：${message}`,
        'warn',
      )
    }
    return true // 已注册或已确认失败——均终止补偿
  }
  if (attempt('在场')) {
    settled = true
    return
  }
  diag(
    '[spec] experts 服务缺席（expert-squad 未装/未供或晚于本件上场）——随包专家档案暂零注册（fail-soft 不阻载；internal/service 迟到补偿已挂接）',
    'warn',
  )
  if (typeof on !== 'function') return // 事件总线缺席 = 补偿通道不可用（warn 已留痕）
  let off: (() => unknown) | undefined
  off = on.call(ctx, 'internal/service', (name: unknown) => {
    if (settled || name !== 'experts') return
    if (attempt('迟到补偿')) {
      settled = true
      if (typeof off === 'function') off() // 补偿完成摘除监听（一次性装配事实）
    }
  })
  if (typeof effect === 'function') effect.call(ctx, () => () => off?.())
}

const specCordisPlugin: SpecCordisPlugin = (
  ctx: unknown,
  config: SpecHostConfig = {},
): (() => void) => {
  // INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——任何装配副作用之前首查。
  assertInstallMutex(ctx, config, '@dsh-forge/spec')
  // 读侧词汇注册：forge/spec 与 forge/spec-handoff 登入官方会话事件词汇表（幂等）
  registerSpecEventVocabulary()
  const diag = config.diag ?? consoleDiagFallback
  // 随包内置专家档案注册（experts.registerRoot 装配行——experts 缺席 fail-soft 不阻载）
  registerBuiltinExpertsRoot(ctx, diag)
  // 单装缺省装配（home 缺席/db 打开失败 = 整体降级零 provide）——先装配，两新段的
  // spec 状态现查桥消费 services.db（缺席 = 桥恒 undefined，两段按查不到/空渲染）
  const services = assembleSpecServices(config, diag)
  // 协作状态单源（全插件单点——投影注册一次、挂起槽单例）：提示词段与工具共享同一组引用
  // （官方 dsh-plan-mode selectedActive 同构——段与工具读同一份状态）；投影视图的阶段名
  // 经阶段查询缝按锚 slug 现查 spec 表（services 缺席 = stage 恒 null）
  const collabState = assembleCollabStateSource(
    ctx,
    diag,
    specStageLookup(services),
  )
  // /forge-spec 指令注册挂接（1.4——经 cordis inject(['commands'], …)；缺席降级不阻载，
  // 恒挂接不依赖 services——指令 handler 的挂起槽与回合边界均不读 db）
  const disposeForgeSpecCommand = registerForgeSpecCommand(
    ctx,
    collabState,
    diag,
  )
  // 提示段注册恒在（A1 自含——1.8 面零变化；段注册无条件、text 运行期按装配求值）
  // + forge:spec / forge:spec-state 两新段（3.7：text(context) 函数形态注册）
  const disposePromptSections = registerSpecPromptSectionsFromCordis(
    ctx,
    config,
    diag,
    collabState,
    services,
  )
  // 目录键声明登记（spec.dir / spec.dossier_dir——纯声明不依赖 db，恒登记）
  const disposeDirKeys = declareSpecDirKeys(ctx, diag)
  let disposeToolFamily: (() => void) | undefined
  let disposeCollabTools: (() => void) | undefined
  let disposeTiersQuery: (() => void) | undefined
  let disposeForgeEvents: (() => void) | undefined
  if (services !== undefined) {
    provideSpecsService(ctx, diag)
    disposeToolFamily = registerSpecToolFamily(
      ctx,
      services,
      diag,
      collabState,
    ).dispose
    registerSpecTypertFromCordis(ctx, services, diag)
    // 协作状态两工具常驻注册（spec-review-and-design 6.2——不按协作状态放行；
    // 投影未就绪拒在调用期 ERR_SPEC_STATE_UNAVAILABLE）
    disposeCollabTools = registerCollabTools(
      ctx,
      services,
      diag,
      collabState,
    ).dispose
    // forge/spec-tiers-query 监听（delivery-tiers-unification——add_tasks 子集门应答面）
    disposeTiersQuery = registerSpecTiersQueryListener(ctx, services, diag)
    // forge 告知事件监听（plugin-interaction-contract M1——开工/交接/推进三步 +
    // spec-transitioned 流转发射装饰）
    disposeForgeEvents = registerForgeEventListeners(ctx, services, diag)
  }
  return () => {
    // 指令注册注销 + 工具族注销（官方 tools 缝 disposer 全量回收）+ 目录键声明撤回 + 提示段摘除 + 库句柄关闭
    disposeForgeSpecCommand()
    disposeCollabTools?.()
    disposeToolFamily?.()
    disposeTiersQuery?.()
    disposeForgeEvents?.()
    disposeDirKeys()
    disposePromptSections()
    services?.dispose()
    diag('[spec] 插件卸载收口完成（工具族/目录键声明/提示段/db 句柄）', 'info')
  }
}

/**
 * 提示段注册的 cordis ctx 适配（systemPrompt 缝防御读取——缺席 = 零注册降级留痕）。
 * forge:spec-state 成文位置行的目录事实挂点：官方 `system-prompt/assemble` waterfall
 * （段 text 回调同步、目录事实现查异步——prompt-consolidation design 4.4 收窄：监听
 * 只服务 spec-state 的 specsDir 单值，forge:pipeline 段 text 回调即终态零重渲染）；
 * 事件面缺席/订阅抛 = 不挂（状态段不出成文位置行 + warn 留痕，不阻载）。
 */
function registerSpecPromptSectionsFromCordis(
  ctx: unknown,
  config: SpecPluginConfig,
  diag: (line: string, level?: DiagLevel) => void,
  collab: CollabStateSource,
  services?: SpecAssembly,
): () => void {
  try {
    const systemPrompt = (
      ctx as { systemPrompt?: SpecContextFace['systemPrompt'] }
    ).systemPrompt
    if (
      systemPrompt !== undefined &&
      typeof systemPrompt.section === 'function'
    ) {
      const collabDeps: SpecCollabSectionDeps = {
        pending: collab.pending,
        stateOf: collab.stateOf,
        querySpec: (slug) => querySpecStatusBridge(services, slug),
        queryAnchor: (slug, cwd) => specAnchorBridge(services, slug, cwd),
        // validate_mermaid 在场性缝：官方 tools 面按名现查（每次求值期调用零缓存，AGENTS 1.6；
        // tools 缝缺席/查询抛 = 按缺席 fail-soft——半句不出现，不阻渲染）。
        mermaidToolPresent: () => mermaidToolPresentOf(ctx),
      }
      // 生产装配不注入 specsDirOf：同步 text 回调不发异步请求，成文位置基目录由
      // waterfall 按 await 后的目录事实重渲染时给入。
      const disposeSections = registerSpecPromptSections(
        { systemPrompt },
        config,
        collabDeps,
      )
      const disposeDirs = registerPipelineDirsRender(ctx, diag, collabDeps)
      return () => {
        disposeSections()
        disposeDirs()
      }
    }
  } catch {
    // inject 门拒（未声明环境）= 降级零注册
  }
  diag('[spec] ctx.systemPrompt 缝缺席——提示段零注册（降级不阻载）', 'warn')
  return () => {}
}

/**
 * waterfall 监听体：先过下游（改写只落自有段名、不截断其它监听），再按现查目录事实
 * 重渲染 forge:spec-state 段（成文位置行 specsDir 单值——prompt-consolidation design 4.4；
 * forge:pipeline 段无目录占位符，text 回调即终态）；目录事实未解析/渲染异常 = 段文本
 * 原样（成文位置行省略）+ warn 留痕（下游结果照常返回）。
 */
async function renderPipelineDirsFromWaterfall(
  ctx: unknown,
  assembly: unknown,
  context: unknown,
  next: () => Promise<unknown>,
  diag: (line: string, level?: DiagLevel) => void,
  collabDeps: SpecCollabSectionDeps,
): Promise<unknown> {
  const result = await next()
  try {
    const assembleContext = context as SpecAssembleContext | undefined
    const specsDir = await resolveSpecsDirOf(
      ctx,
      sessionCwdOf(assembleContext),
      (line) => diag(line, 'warn'),
    )
    renderStageSectionInto(
      assembly as SpecStageAssemblyFace,
      collabDeps,
      assembleContext,
      specsDir,
    )
  } catch (cause) {
    diag(
      `[spec] 提示段目录事实渲染异常（成文位置行省略）：${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
  }
  return result
}

/** spec-state 成文位置目录预渲染（官方 system-prompt/assemble waterfall 监听；返回退订器） */
function registerPipelineDirsRender(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
  collabDeps: SpecCollabSectionDeps,
): () => void {
  const on = (ctx as SpecPluginCtx).on
  if (typeof on !== 'function') {
    diag(
      '[spec] 事件总线缺席——spec-state 成文位置目录零预渲染（状态段不出成文位置行，降级不阻载）',
      'warn',
    )
    return () => {}
  }
  // 事件总线回调位按 (...args) 声明——官方 waterfall 实参 (assembly, context, next) 结构兼容
  const listener = (...args: unknown[]): Promise<unknown> => {
    const [assembly, context, next] = args as [
      unknown,
      unknown,
      () => Promise<unknown>,
    ]
    return renderPipelineDirsFromWaterfall(
      ctx,
      assembly,
      context,
      next,
      diag,
      collabDeps,
    )
  }
  try {
    const off = on.call(ctx, 'system-prompt/assemble', listener)
    return () => {
      if (typeof off === 'function') off()
    }
  } catch (cause) {
    diag(
      `[spec] system-prompt/assemble 订阅抛——提示段目录事实零预渲染：${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
    return () => {}
  }
}

// inject 名单：tools = 单装工具族注册缝 + systemPrompt = 提示段注册缝（bug fefd5149 缝①，
// 同缝先例 plugins/knowledge/host/index.ts:341——名单缺席 = ctx 属性访问被 cordis inject
// 门拒恒 undefined，两段提示段零注册）+ workspaceRegistry = identity 回落源具名服务取法门
// （bug b990aa94——纯官方 workspaceId 语境承担）+ forge.projects = identity 正源缝显式入
// 名单（bug ac27ab1a——签发 projectId 的生态正源，点分键 reflect.get 合法径；task-loop
// host/index.ts:309 先例同径，缺席 fail-soft 降级 + 诊断留痕）。
// reflect/emit 经防御读取消费（try/catch fail-soft），不入名单（task-loop 同型——具名服务
// provide 与事件混入为宿主根面）。sessionProjections = 协作状态投影注册正门 + agents =
// 回合边界读缝（spec-review-and-design 6.2——两缝缺席时协作面在装配期降级留痕、
// 工具调用期 ERR_SPEC_STATE_UNAVAILABLE 拒绝）。
specCordisPlugin.inject = [
  'tools',
  'systemPrompt',
  'workspaceRegistry',
  'forge.projects',
  'sessionProjections',
  'agents',
] as const

export default specCordisPlugin
