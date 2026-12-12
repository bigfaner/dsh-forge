// @dsh-forge/knowledge 插件定义（定位：装配——3.4；1.7 A2 服务切换：自有服务面）。
// 形态：Cordis Plugin.Function（loader 取 default 导出）：
//   inject = ['tools', 'systemPrompt', 'workspaceRegistry'] —— 零 core 依赖（SC-2）：三通道
//   供数 = 自有 'knowledge' 服务（reflect.provide；core 八法随迁 service/，自持库 storage/
//   供数），tools / systemPrompt 为 dsh 官方面；workspaceRegistry = 官方宿主数据源边
//   （具名服务消费以 inject 声明承担——project host 同款先例；严格直取劣形即崩）：
//   装载期回填链 + workspacePathOf 归一步 + forgeKnowledge 命名空间投影三处消费。
// 装配：自持存储自启（失败/锚缺席 fail-soft 降级零注册）→ 'knowledge' 服务 provide →
// 六 tool 注册（tools/register——search/readAbstract/write/read/supersede/reinstate，
// 裁决 #1 修订 2026-11-05：supersede/reinstate 开为 agent tool）+ 提示词两段装配（均全局
// 注册，随插件 fiber 注销）：静态段 forge:knowledge(910)（fix-11 裁决 B 侧 Interface 3——
// plugin load 时点先于一切会话装配，首轮请求即在场；bug be4bac44 判例）+ 动态段
// forge:knowledge-domains(911)（text(context) 同步读按 cwd 的提前计算结果表——
// agent/created 预热 + agent/pre-step 每步重算写入，miss 回落同步两级——
// service/session-prompt.ts）+ forgeKnowledge Typert 遥控器根 ctx 注册（typert-remotes，
// 控制器 fiber 归宿主管辖；fail-soft 注册失败不阻载）+
// knowledge 目录键声明（root/global 两键——forge/dir-keys-declared 广播登记，M2 dirKeys
// 握手事件，卸载广播 withdrawn）；交出合并 disposer。
// projectId 解析缝（用户裁决 Q19）：纯 config 静态注入——config.projects 绑定表为唯一
// 数据源；服务面两级解析 projectId→wsPath→注册行。
import {
  createKnowledgeTools,
  createProjectResolver,
  createWsPathResolver,
} from './tools/index.js'
import { withUnknownKeyDrop } from './tools/register.js'
// 声明合并文件随源引入（跨程序编译——tests/e2e 传递包含本文件时不经包级 include，
// 不引入则 ForgeDirs 增强缺席 satisfies 受检失效）
import type {} from './forge-dirs.js'
import {
  KNOWLEDGE_DOMAINS_SECTION_NAME,
  KNOWLEDGE_DOMAINS_SECTION_ORDER,
  KNOWLEDGE_SECTION_NAME,
  KNOWLEDGE_SECTION_ORDER,
  renderKnowledgeStaticSection,
} from './prompt/index.js'
import type {
  ProjectIdResolver,
  ProjectIdResolverAsync,
  WsPathResolver,
} from './tools/index.js'
import { domainTreeIndexOf } from './service/internal.js'
import {
  createKnowledgeDomainsText,
  cwdOfAgentPayload,
  type KnowledgeAssembleContext,
  type KnowledgePromptBindDeps,
} from './service/session-prompt.js'
import { createKnowledgeService } from './service/index.js'
import {
  startSelfHostedStorage,
  resolveForgeRootOf,
  globalKnowledgeDir,
  type DshHomePathProbe,
} from './storage/index.js'
import { canonicalWsPath } from './storage/registry.js'
import { rebuildKnowledgeIndex } from './storage/rebuild.js'
import { dirReachable, orphanWsPaths } from './loader-reconcile.js'
import { FRONTMATTER_DOMAIN_MAX_DEPTH } from '@dsh-forge/lib-api/frontmatter'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { joinDirSegment } from '@dsh-forge/lib-path'
import {
  canonicalizePath,
  projectKeyOf,
  resolveProjectKey,
  type ForgeDirs,
} from '@dsh-forge/lib-path'
import {
  defaultKnowledgeDirOf,
  resolveKnowledgeDir,
  type KnowledgeDirSetting,
} from './knowledge-dir.js'
import {
  registerKnowledgeTypertRemotes,
  type KnowledgeNamespaceSource,
  type KnowledgeTypertDiag,
  type TypertAssemblyCtxFace,
} from './assembly/typert-remotes.js'
import type { KnowledgeNamespace } from '@dsh-forge/lib-api/dto/knowledge'
import type { BackflowConfig } from './service/types.js'
import type { BrowseKnowledgeService } from './service/types.js'
import type { KnowledgeContextFace } from './tools/index.js'

import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'
import { CORDIS_ROOT, rootCtxOf } from '@dsh-forge/lib-util'
import {
  answerForgePluginPresenceQueries,
  declareDirKeysHandshake,
  emitForgeExpertRootDeclared,
  forgePresenceProbeOf,
  onForgeExpertRootsRequest,
  queryForgeProjectPorts,
  type DirKeysHandshakeDiagLine,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** 插件配置（profile cordis.patch.yml 行 config；应用装配期路径经 boot overlay 注入） */
export interface KnowledgePluginConfig {
  /**
   * 会话 cwd → projectId 绑定表（纯 config 静态注入——Q19 裁决；wsPath 与自持注册表
   * ws_path 同口径 canonical path）。服务面两级解析第一级（反向：projectId → wsPath）。
   */
  projects?: readonly import('./tools/index.js').ProjectBinding[]
  /**
   * 自持库文件路径（config 可配——裁决① 2026-11-19）；缺席按宿主数据域子目录缺省解析
   * （dsh-forge → 数据域根/knowledge/，dsh desktop → DSH_HOME/knowledge/）。
   * 自启缺席（裸环境）/开库失败 = fail-soft 零注册零供数（不向 ~/.dsh 静默落盘）。
   */
  dbFile?: string
  /**
   * 旧 core state.db 路径（种子迁移源——host 装配注入；缺席 = 常规路径零迁移）。
   * 轻量种子迁移（裁决 2026-11-19）：注册行唯一种子 / entries 零迁 / recall_logs best-effort。
   */
  legacyStateDb?: string
  /**
   * 回流配置面（stage② §2.4：阈值归插件 config，非代码常量——0.4/0.2 两档轻量索引
   * 回流的检索分阈 + 滞回（每对限次 + 冷却窗））。
   */
  backflow?: BackflowConfig
  /**
   * 项目知识目录覆盖面（1.5 提案项 4）：字面量（全项目单目录）或 per-project map
   * （键 = 项目工作区目录 projectDir/wsPath）。缺席 = 缺省 {projectDir}/.knowledge；
   * 非法值 = 消费点 fail-soft 回退缺省 + warn 埋点（不静默）。物化在消费点（读时
   * mkdir recursive——不在 apply 期预建，WYSIWYG + ACL 时序；解析纯函数见
   * host/knowledge-dir.ts）。
   */
  knowledgeDir?: KnowledgeDirSetting
  /** INV-3 组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键） */
  comboMark?: boolean
}

/** 函数插件形状（Plugin.Function + inject 元数据） */
export interface KnowledgePlugin {
  (ctx: KnowledgeContextFace, config?: KnowledgePluginConfig): () => void
  /** 依赖声明：dsh 官方面齐备才加载（零 core 面） */
  readonly inject: readonly string[]
}

// ─────────────────── knowledge 目录键声明（forge-dirs-unification §2.2/§2.5） ───────────────────

/**
 * knowledge 两个目录键（声明合并 host/forge-dirs.d.ts 的运行期登记面——键与声明逐一
 * 相同，satisfies Partial<ForgeDirs> 编译期受检；description 与 forge_dirs 输出同源；
 * resolve 纯函数零 IO，deps 由注册表先解析）。
 */
export const KNOWLEDGE_DIR_ENTRIES = {
  'knowledge.root': {
    description:
      '项目知识库（.knowledge/——conventions/lessons/examples 三类沉淀所在）',
    deps: ['workspaceRoot'],
    // resolve 依赖位按 lib DirKeysEntryLocal 松散档记录（运行期 deps 只含 deps 声明的键）
    resolve(deps: Record<string, string>): string {
      return joinDirSegment(deps['workspaceRoot'] ?? '', '.knowledge')
    },
  },
  'knowledge.global': {
    description:
      '全局知识库目录（{forge.home}/knowledge/global——只随 forge 根，不随库文件路径）',
    deps: ['forge.home'],
    resolve(deps: Record<string, string>): string {
      return joinDirSegment(
        joinDirSegment(deps['forge.home'] ?? '', 'knowledge'),
        'global',
      )
    },
  },
} as const satisfies Partial<ForgeDirs>

/**
 * 目录键声明段诊断措辞（lib 单点帮助函数诊断缝——event 名与文案归本插件，
 * bug cbf848a4 收敛后逐条保留）。
 */
function knowledgeDirKeysDiag(
  line: DirKeysHandshakeDiagLine,
  emit?: (payload: DiagEventPayload) => void,
): void {
  const message = ((): string => {
    switch (line.kind) {
      case 'declared':
        return `目录键声明广播完成（${line.phase}）：knowledge.root / knowledge.global`
      case 'emit-absent':
        return 'ctx.emit 缺席——目录键声明广播未发出（knowledge.* 零登记，fail-soft 不阻载）'
      case 'declare-fail':
        return `目录键声明广播失败（knowledge.* 零生效零抛）：${String(line.cause)}`
      case 'on-absent':
        return 'ctx.on 缺席——dir-keys-request 补发监听未挂接（消费方后装场景零收敛）'
      case 'withdraw-fail':
        return `目录键撤回广播失败（消费方表内残留，重载收敛）：${String(line.cause)}`
    }
  })()
  emit?.({
    event: 'forge-dirs-declare',
    level: line.level,
    message,
    process: 'main',
  })
}

/**
 * 装配期声明（M2 dirKeys 握手事件——lib 单点帮助函数 declareDirKeysHandshake 组装，
 * bug cbf848a4 收敛）：启动广播 declared + request 补发监听 + 卸载撤回收口单点。
 * 声明段同在守卫放行后的同步段（不跨 await——两序收敛的机械保证）。全程 fail-soft：
 * emit/on 面缺席或广播抛错 = warn 留痕零声明，不阻载本插件；请求监听随本插件 fiber
 * 卸载级联摘除。
 *
 * @returns 撤回发射器（并入插件 unmount 收口——卸载函数真实执行时才广播 withdrawn，
 * 消费方目录事实不再含本件条目；缺席环境 no-op；总线 effect 面在场时帮助函数已随
 * fiber 卸载级联登记，撤回幂等一次）。
 */
const KNOWLEDGE_DIR_DECLARER = '@dsh-forge/knowledge'

/** knowledge 服务 provide 名（A2 服务切换：去 forge 前缀——host 在场判定/通道句柄同键） */
export const KNOWLEDGE_SERVICE_NAME = 'knowledge'

/** 命名空间未注册 owner 码错误（getNamespace 未命中——端点零映射直透，failureOf 折叠） */
class WorkspaceNamespaceNotRegisteredError extends Error {
  readonly code = 'ERR_WORKSPACE_NOT_REGISTERED' as const
  constructor(id: string) {
    super(`命名空间未注册（官方 workspaceRegistry 无对应项目行）：${id}`)
  }
}

function declareKnowledgeRootDirKey(
  ctx: KnowledgeContextFace,
  emit?: (payload: DiagEventPayload) => void,
): () => void {
  return declareDirKeysHandshake({
    declarer: KNOWLEDGE_DIR_DECLARER,
    entries: KNOWLEDGE_DIR_ENTRIES,
    bus: ctx,
    diag: (line) => knowledgeDirKeysDiag(line, emit),
  })
}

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

/** 本包包名（expert-root-declared 的 pluginName 实参——专家实例 ID 前缀 `@dsh-forge/knowledge#键`）。 */
export const KNOWLEDGE_PACKAGE_NAME = '@dsh-forge/knowledge' as const

/**
 * 随包内置专家档案声明广播（M2 experts 事件化——knowledge 只声明档案不消费 experts
 * 服务，SC-2 零依赖红线不变）：解析随包 experts/ 目录后经 forge/expert-root-declared
 * 广播（pluginName = 本包包名），登记与去重归 expert-squad 侧（其 apply 同步段挂
 * expert-root-declared 监听——两序均收敛）。同时挂 forge/expert-roots-request 监听：
 * expert-squad 后装时启动广播请求，本面幂等补发一次（取代旧 internal/service 迟到
 * 补偿——双向握手事件正门承担一切装载序漂移，含 expert-squad async apply 晚登记）。
 * 全程 fail-soft：目录/emit 面缺席或广播抛错 = warn 留痕零声明，不阻载本插件；
 * 请求监听随本插件 fiber 卸载级联摘除（cordis ctx.on 登记面）。
 */
export function declareBuiltinExpertsRoot(
  ctx: KnowledgeContextFace,
  emit?: (payload: DiagEventPayload) => void,
): void {
  const warn = (message: string): void => {
    emit?.({
      event: 'knowledge-experts-register',
      level: 'warn',
      message,
      process: 'main',
    })
  }
  const dir = bundledExpertsRoot()
  if (dir === undefined) {
    warn('随包 experts/ 目录解析缺席——内置专家档案零声明（fail-soft 不阻载）')
    return
  }
  const busEmit = (ctx as { emit?: PluginEventEmit }).emit
  if (typeof busEmit !== 'function') {
    warn('ctx.emit 缺席——随包专家档案声明广播未发出（fail-soft 不阻载）')
    return
  }
  const declare = (phase: string): void => {
    try {
      emitForgeExpertRootDeclared(busEmit.bind(ctx), {
        pluginName: KNOWLEDGE_PACKAGE_NAME,
        dir,
      })
      emit?.({
        event: 'knowledge-experts-register',
        level: 'info',
        message: `随包内置专家档案声明广播完成（${phase}）：${dir}（登记与换代归 expert-squad 侧）`,
        process: 'main',
      })
    } catch (cause) {
      warn(
        `专家档案声明广播失败——随包专家档案零登记（fail-soft 不阻载）：${String(cause)}`,
      )
    }
  }
  declare('启动')
  const busOn = (ctx as { readonly on?: PluginEventOn }).on
  if (typeof busOn !== 'function') {
    warn(
      'ctx.on 缺席——expert-roots-request 补发监听未挂接（expert-squad 后装场景零收敛）',
    )
    return
  }
  onForgeExpertRootsRequest(busOn.bind(ctx), () =>
    declare('roots-request 补发'),
  )
}

/**
 * 归属解析三级查询（knowledge-worktree-multi-checkout §3.1——整体异步，装配期构造一次的
 * 闭包工厂：serial 发射面 + registryQuery 缝 + 诊断面；先例 task-loop bugs-face
 * queryPorts 闭包）：
 * ① forge/project-ports-query 现取 project 端口调 mainPathOf(cwd)（每次消费现查——
 *    AGENTS 1.6；归拢成功零 git 调用），命中则 key = projectKeyOf(canonical(mainPath))；
 * ② 自有注册表回落——registryQuery（整串相等 / 保留段子树取父项目行）命中即采信零 git；
 * ③ 两级未命中交 lib-path resolveProjectKey 同步兜底（registryQuery 传空），保留段外
 *    worktree 回退 cwd 键并带 fallbackReason。归拢成功（主检出 ≠ cwd）发 info 诊断；
 * 回退（fallbackReason）发 warn。
 */
export interface ProjectKeyResolverDeps {
  /** serial 查询发射面（① 级 project 端口——缺席 = 该级跳过，直接走 ②③ 兜底） */
  readonly portsQueryEmit?: PluginEventEmit
  /** ② 级自持注册表回落查询面（命中 = 返回父项目行 wsPath，未命中 = undefined） */
  readonly registryQuery: (cwd: string) => string | undefined
  /** 诊断发射面（归拢 info / 回退 warn / 端口查询失败 warn——缺席 = 零发射） */
  readonly emit?: (payload: DiagEventPayload) => void
}

/** 归属解析器（键形态 + 路径形态——service ④ 兜底与装载期回填消费路径形态） */
export interface ProjectOwnershipResolver {
  /** cwd → 主检出 wsPath（canonical；零归拢 = cwd canonical 原样——恒有值） */
  readonly resolveMainPath: (cwd: string) => Promise<string>
  /** cwd → 主检出 project_key（空 cwd = undefined——工具面 ProjectIdResolverAsync 形态） */
  readonly resolveKey: (cwd: string) => Promise<string | undefined>
}

export function createOwnershipResolver(
  deps: ProjectKeyResolverDeps,
): ProjectOwnershipResolver {
  const emitOwnershipDiag = (
    level: 'info' | 'warn',
    message: string,
    cwd: string,
  ): void => {
    deps.emit?.({
      event: 'knowledge-ownership',
      level,
      message,
      process: 'main',
      cwd,
    })
  }
  const resolveMainPath = async (cwd: string): Promise<string> => {
    if (deps.portsQueryEmit !== undefined) {
      try {
        const ports = await queryForgeProjectPorts(deps.portsQueryEmit)
        const project = ports?.['forge.projects']
        const mainPathOf = project?.mainPathOf
        if (typeof mainPathOf === 'function') {
          const mainPath = mainPathOf.call(project, canonicalizePath(cwd))
          if (typeof mainPath === 'string' && mainPath !== '') {
            const main = canonicalizePath(mainPath)
            if (main !== canonicalizePath(cwd)) {
              emitOwnershipDiag(
                'info',
                `worktree 会话归属归拢到主检出库（project 端口 mainPathOf 命中）：${cwd} → ${main}`,
                cwd,
              )
            }
            return main
          }
        }
      } catch (cause) {
        emitOwnershipDiag(
          'warn',
          `project 端口查询失败（回落自有注册表——fail-soft 不阻归属解析）：${String(cause)}`,
          cwd,
        )
      }
    }
    // ② 自有注册表回落（knowledge-worktree-multi-checkout §3.1 第②级——registry.ts
    // registryQuery：整串相等 / 保留段子树取父项目行；命中即采信零 git）
    const registryHit = deps.registryQuery(cwd)
    if (registryHit !== undefined) {
      const main = canonicalizePath(registryHit)
      if (main !== canonicalizePath(cwd)) {
        emitOwnershipDiag(
          'info',
          `worktree 会话归属归拢到主检出库（注册表回落命中）：${cwd} → ${main}`,
          cwd,
        )
      }
      return main
    }
    // ③ lib-path resolveProjectKey 同步兜底（registryQuery 传空——② 级已查完）：保留段
    // 外 worktree 回退 cwd 键并带 fallbackReason，发 warn（AGENTS §7）。
    const resolution = resolveProjectKey(cwd, {
      registryQuery: () => undefined,
    })
    const main = resolution.mainRoot
    if (
      resolution.rolledUp &&
      main !== undefined &&
      canonicalizePath(main) !== canonicalizePath(cwd)
    ) {
      emitOwnershipDiag(
        'info',
        `worktree 会话归属归拢到主检出库（注册表回落命中）：${cwd} → ${main}`,
        cwd,
      )
    }
    if (resolution.fallbackReason !== undefined) {
      emitOwnershipDiag(
        'warn',
        `归属解析回退 cwd 键（${resolution.fallbackReason}）：${cwd}`,
        cwd,
      )
    }
    return resolution.rolledUp && main !== undefined
      ? canonicalizePath(main)
      : canonicalizePath(cwd)
  }
  return {
    resolveMainPath,
    resolveKey: async (cwd) =>
      cwd.trim() === '' ? undefined : projectKeyOf(await resolveMainPath(cwd)),
  }
}

export function createProjectKeyResolver(
  deps: ProjectKeyResolverDeps,
): ProjectIdResolverAsync {
  return createOwnershipResolver(deps).resolveKey
}

/**
 * 动态域段提前计算监听挂接缝（knowledge-worktree-multi-checkout design §1.5）：官方时序
 * 每步先 systemPrompt.assemble（段 text() 同步读结果表）后派 agent/pre-step——钩子里算的
 * 结果供下一步读，故挂两监听把完整三级归属解析提前跑：
 * ① `agent/created`（serial 事件，先于首步装配已核实）会话创建时预热落表；serial 监听
 *    抛错会令会话创建失败——落表 catch 后 fail-soft 不阻断创建；
 * ② `agent/pre-step`（waterfall）每步重算覆盖——监听体必须调 next() 委托，否则卡死整条
 *    waterfall。
 * cwd 从 payload.agent 现取（禁闭包绑单会话——同进程多会话各按自己的 cwd 写表）；缓存的是
 * 路径解析结果，端口在场性仍每步现查（AGENTS 1.6 边界）。监听随插件 fiber 注册与回收。
 * @returns 退订器（并入 unmount 收口）；总线挂接面缺席 = 挂接零生效 + warn 留痕。
 */
export interface KnowledgePromptPrecomputeDeps {
  /** 事件总线挂接面（cordis on 同形） */
  readonly busOn: PluginEventOn
  /** 完整三级归属解析（cwd → 主检出 wsPath——createOwnershipResolver.resolveMainPath） */
  readonly resolveMainPath: (cwd: string) => Promise<string>
  /** 结果表（键 = cwd 原串；预热与每步重算共用一表，读侧 text() 同步现读） */
  readonly table: Map<string, string>
  /** 诊断发射面（提前计算失败 warn——缺席 = 零发射） */
  readonly emit?: (payload: DiagEventPayload) => void
}

export function registerKnowledgePromptPrecompute(
  deps: KnowledgePromptPrecomputeDeps,
): () => void {
  const warn = (message: string, cwd?: string, cause?: Error): void => {
    deps.emit?.({
      event: 'knowledge-domains',
      level: 'warn',
      message,
      process: 'main',
      ...(cwd !== undefined ? { cwd } : {}),
      ...(cause instanceof Error ? { stack: cause.stack } : {}),
    })
  }
  const precompute = async (
    payload: KnowledgeAssembleContext,
  ): Promise<void> => {
    const cwd = cwdOfAgentPayload(payload)
    if (cwd === undefined) return
    try {
      deps.table.set(cwd, await deps.resolveMainPath(cwd))
    } catch (cause) {
      warn(
        `动态域段提前计算失败（结果表不更新，读侧回落同步两级）：${cwd}：${String(cause)}`,
        cwd,
        cause instanceof Error ? cause : new Error(String(cause)),
      )
    }
  }
  let offCreated: (() => void) | undefined
  let offPreStep: (() => void) | undefined
  try {
    offCreated = deps.busOn('agent/created', (payload) =>
      precompute(payload as KnowledgeAssembleContext),
    )
  } catch (cause) {
    warn(
      `agent/created 预热监听挂接抛错（首步退回落两级，降级不阻载）：${String(cause)}`,
      undefined,
      cause instanceof Error ? cause : new Error(String(cause)),
    )
  }
  const preStepHandler = (
    payload: KnowledgeAssembleContext,
    next?: () => Promise<void>,
  ): Promise<void> =>
    precompute(payload).then(() => next?.() ?? Promise.resolve())
  try {
    offPreStep = deps.busOn(
      'agent/pre-step',
      preStepHandler as Parameters<PluginEventOn>[1],
    )
  } catch (cause) {
    warn(
      `agent/pre-step 重算监听挂接抛错（每步读表退回落两级，降级不阻载）：${String(cause)}`,
      undefined,
      cause instanceof Error ? cause : new Error(String(cause)),
    )
  }
  return () => {
    offCreated?.()
    offPreStep?.()
  }
}

// ─────────────────── 插件装配分阶段（工厂段 < 120 行——各阶段模块级函数） ───────────────────

/** 自持存储自启段产出（storage 或降级早退标记） */
interface StorageSetup {
  readonly storage: ReturnType<typeof startSelfHostedStorage>
}

/**
 * dshHomePath 服务取法（forge 根消费点现查——AGENTS 1.6；缺席 catch 收口 undefined）。
 */
function dshHomePathProbeOf(ctx: KnowledgeContextFace): DshHomePathProbe {
  return (): string | undefined => {
    try {
      const svc = ctx.get?.('dshHomePath', false)
      if (svc === undefined) return undefined
      const p = svc('forge')
      return typeof p === 'string' ? p : undefined
    } catch {
      return undefined
    }
  }
}

/**
 * 自持存储自启 + 全局库装配期自启注册段（SC-1——boot 时序先于服务消费：判例 5e5592dc）。
 * forge 根消费点现查；dshHomePath 服务缺席 = 降级 ~/.dsh/forge + warn（经诊断发射面）；
 * 全局注册失败 fail-soft + error 埋点，不阻载插件。
 */
function setupStorageAndGlobalRegistry(
  ctx: KnowledgeContextFace,
  config: KnowledgePluginConfig,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): StorageSetup {
  const dshHomePathOf = dshHomePathProbeOf(ctx)
  if (dshHomePathOf() === undefined) {
    diagEmit?.({
      event: 'knowledge-forge-root-fallback',
      level: 'warn',
      message: `dshHomePath 缺席——knowledge forge 根降级 ~/.dsh/forge（${resolveForgeRootOf(dshHomePathOf)}）`,
      process: 'main',
    })
  }
  const storage = startSelfHostedStorage({
    dbFile: config.dbFile,
    legacyStateDb: config.legacyStateDb,
    emit: diagEmit,
    dshHomePathOf,
  })
  if (storage === undefined) return { storage }
  try {
    const forgeRoot = dshHomePathOf() // 消费点现查（不缓存——AGENTS 1.6）
    if (forgeRoot !== undefined) {
      // 全局注册消费点规范化（forge-home-path-canonicalization，forge 根层级）——与服务腿、降级腿同径。
      storage.registry.registerGlobalIfAbsent(
        globalKnowledgeDir(canonicalizePath(forgeRoot)),
        diagEmit,
      )
    } else {
      diagEmit?.({
        event: 'knowledge-register',
        level: 'warn',
        message:
          'dshHomePath 缺席——全局知识库目录降级缺省 ~/.dsh/forge/knowledge/global，本装配零全局注册（不向兜底路径落盘）',
        process: 'main',
      })
    }
  } catch (cause) {
    diagEmit?.({
      event: 'knowledge-register',
      level: 'error',
      message: `全局库自启注册意外异常（fail-soft 不阻载）：${String(cause)}`,
      process: 'main',
      stack: cause instanceof Error ? cause.stack : undefined,
    })
  }
  return { storage }
}

/** 解析器装配段产出（两级解析 + 归属归拢 + workspace 域归一步 + 缺省知识目录缝） */
interface ResolverSetup {
  readonly resolveProjectId: ProjectIdResolver
  readonly resolveWsPath: WsPathResolver
  readonly ownershipResolver: ProjectOwnershipResolver
  readonly resolveDefaultKnowledgeDir: (projectDir: string) => string
  readonly workspacePathOf: (workspaceId: string) => Promise<string | undefined>
}

/**
 * 两级解析器装配（config 静态绑定表 + 注册表行回退径——服务面第一级 + scoped 提示词接线
 * 共用）。回退径：注册表行（ws_path realpath canonical 键 → project_id）为动态事实源——
 * 静态表优先（显式 config 注入仍是第一正径），miss 时回查注册表。
 */
function createServiceResolvers(
  ctx: KnowledgeContextFace,
  config: KnowledgePluginConfig,
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): ResolverSetup {
  const staticResolveProjectId = createProjectResolver(config.projects ?? [])
  const staticResolveWsPath = createWsPathResolver(config.projects ?? [])
  const resolveProjectId: ProjectIdResolver = (cwd) =>
    staticResolveProjectId(cwd) ??
    storage.registry.findByWsPath(cwd)?.projectId ??
    undefined
  const resolveWsPath: WsPathResolver = (projectId) =>
    staticResolveWsPath(projectId) ??
    storage.registry.findByProjectId(projectId)?.wsPath ??
    undefined
  // 归属解析三级查询（§3.1——工厂见 createProjectKeyResolver；装配期构造一次闭包）。
  // serial 发射面取法沿 declareBuiltinExpertsRoot 同款未知→PluginEventEmit 收窄。
  const busEmit = (ctx as { emit?: PluginEventEmit }).emit
  const portsQueryEmit: PluginEventEmit | undefined =
    typeof busEmit === 'function'
      ? (busEmit as PluginEventEmit).bind(ctx)
      : undefined
  const ownershipResolver = createOwnershipResolver({
    portsQueryEmit,
    registryQuery: (queryCwd) => storage.registry.registryQuery(queryCwd),
    emit: diagEmit,
  })
  // workspace 域 id 归一步（fix-10——bug bb11c53e）：官方宿主 projects 行 id = workspaceId
  // （workspaceRegistry 投影），不在绑定表/注册行 project_id 域——经 ctx.workspaceRegistry
  // 逐调用现查回查 workspace 行 path（AGENTS 1.6 检测永不缓存）。workspaceRegistry 为
  // inject 硬声明，直接取成员零缺席分支；行缺席 = undefined（服务面注册行缺席统一
  // fail-loud）；卸载竞态窗口自然抛错由调用点外层既有兜底留痕。
  const workspacePathOf = async (
    workspaceId: string,
  ): Promise<string | undefined> => {
    const registry = ctx.workspaceRegistry
    return (await registry.get(workspaceId))?.path
  }
  // 项目知识目录解析缝（1.5 提案项 4）：注册/收编消费点的缺省派生改经 config 纯解析
  // （host/knowledge-dir.ts resolveKnowledgeDir）；非法回退缺省 + warn 埋点（不静默）。
  const resolveDefaultKnowledgeDir = (projectDir: string): string => {
    const dir = resolveKnowledgeDir(config, projectDir)
    if (dir !== undefined) return dir
    diagEmit?.({
      event: 'knowledge-dir',
      level: 'warn',
      message: `config.knowledgeDir 非法（回退缺省 {projectDir}/.knowledge）：projectDir=${projectDir}`,
      process: 'main',
    })
    return defaultKnowledgeDirOf(projectDir)
  }
  return {
    resolveProjectId,
    resolveWsPath,
    ownershipResolver,
    resolveDefaultKnowledgeDir,
    workspacePathOf,
  }
}

/** 动态域段接线产出（结果表 + bindDeps + 提前计算监听退订器） */
interface PromptWiring {
  readonly promptWsPathTable: Map<string, string>
  readonly promptBindDeps: KnowledgePromptBindDeps
  readonly promptPrecomputeOff: (() => void) | undefined
}

/** 动态域段提前计算结果表 + 监听挂接（agent/created 预热 + agent/pre-step 每步重算——design §1.5） */
function assemblePromptWiring(
  ctx: KnowledgeContextFace,
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
  ownershipResolver: ProjectOwnershipResolver,
  resolveProjectId: ProjectIdResolver,
  resolveWsPath: WsPathResolver,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): PromptWiring {
  const promptWsPathTable = new Map<string, string>()
  /** 注册库在场判定 + 顶域实时聚合（动态段每步求值供数面——两段均全局注册） */
  const promptBindDeps: KnowledgePromptBindDeps = {
    resolvePrecomputedWsPath: (cwd) => promptWsPathTable.get(cwd),
    // 同步两级回落（结果表 miss 时——design §1.5）：① config 静态绑定表/注册表整串
    // ② registryQuery 保留段子树命中父项目行（② 级同径，钩子缺席的降级正径）
    resolveWsPathSync: (cwd) => {
      const projectId = resolveProjectId(cwd)
      const viaId =
        projectId === undefined ? undefined : resolveWsPath(projectId)
      return viaId ?? storage.registry.registryQuery(cwd)
    },
    isRegistered: (wsPath) =>
      storage.registry.findByWsPath(wsPath) !== undefined,
    topDomains: (wsPath) => domainTreeIndexOf(storage.db, wsPath),
  }
  // 提前计算监听挂接（随插件 fiber 注册与回收——退订器并入 disposers 收口）。
  const promptPrecomputeBusOn = (ctx as { readonly on?: PluginEventOn }).on
  const promptPrecomputeOff =
    typeof promptPrecomputeBusOn === 'function'
      ? registerKnowledgePromptPrecompute({
          busOn: promptPrecomputeBusOn.bind(ctx),
          resolveMainPath: ownershipResolver.resolveMainPath,
          table: promptWsPathTable,
          emit: diagEmit,
        })
      : undefined
  if (promptPrecomputeOff === undefined) {
    diagEmit?.({
      event: 'knowledge-domains',
      level: 'warn',
      message:
        'ctx.on 缺席——动态域段提前计算监听未挂接：首步/每步域段退回同步两级回落（降级不阻载）',
      process: 'main',
    })
  }
  return { promptWsPathTable, promptBindDeps, promptPrecomputeOff }
}

/**
 * 项目行装载期回填（提案裁决 6——bug d927e8dc）：官方宿主 registerProject 零调用方致
 * registry 零项目行——workspaceRegistry face 在座即枚举其注册行，按 wsPath 幂等回填。
 * 一项目一行口径（§3.2/design §4）：官方行先经归属解析归拢到主检出，主检出行才落行
 * （worktree 行不注册），主检出行的 project_id 写主检出的 project_key；孤儿判定喂入侧
 * 同口径（残留 worktree 行判孤儿，注销侧对账与迁移双保险）。异步 fire-and-forget：
 * 失败 fail-soft + knowledge-register diag，不阻载。
 */
function runLoadTimeBackfill(
  ctx: KnowledgeContextFace,
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
  service: BrowseKnowledgeService,
  ownershipResolver: ProjectOwnershipResolver,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): void {
  // 装载时点注册行快照（同步段取——装载之后经服务面 registerProject 落行的行不是
  // 本轮装载期孤儿，不参与对账；对账只对齐装载时点两侧状态）
  const registryKeysAtLoad = loadTimeRegistryKeys(storage)
  void (async () => {
    // workspaceRegistry 为 inject 硬声明——直接取成员零缺席分支（bug 0c2c543c 类型化窄面）。
    const officialRows = await ctx.workspaceRegistry.list()
    // 一项目一行口径：官方行先经归属解析归拢到主检出，主检出行才落行（worktree 自己的
    // 行不注册）；同主检出多行归一去重。
    const officialMainPaths: string[] = []
    for (const row of officialRows) {
      const mainPath = await ownershipResolver.resolveMainPath(row.path)
      if (
        !officialMainPaths.some(
          (p) => canonicalWsPath(p) === canonicalWsPath(mainPath),
        )
      )
        officialMainPaths.push(mainPath)
    }
    for (const mainPath of officialMainPaths) {
      try {
        if (storage.registry.findByWsPath(mainPath) !== undefined) continue
        await service.registerProject({
          wsPath: mainPath,
          projectId: projectKeyOf(canonicalWsPath(mainPath)),
          skipMaterialize: true,
        })
      } catch (cause) {
        diagEmit?.({
          event: 'knowledge-register',
          level: 'error',
          message: `项目行装载期回填失败（fail-soft 不阻载）：${mainPath}：${String(cause)}`,
          process: 'main',
          stack: cause instanceof Error ? cause.stack : undefined,
        })
      }
    }
    // 反面（同次枚举——spec §2.1）：注销孤儿注册行——官方 registry 无同路径行（两侧
    // canonicalWsPath 归一平键差集，不做嵌套路径豁免；判定调 loader-reconcile 纯函数）。
    // 全局库注册行（project_id 空）不清；单行抛错不阻断其余行（fail-soft）。
    const orphans = orphanWsPaths(registryKeysAtLoad, officialMainPaths)
    for (const orphan of orphans) {
      await revokeOrphanRow(storage, orphan, diagEmit)
    }
    // fix-2（bug 984e1fc2）：回填段收尾触发一次索引全集再生——注册行新落与既有行两态都
    // 收敛存量条目。rebuild 对目录缺席行按零条目容错；失败 fail-soft error 埋点不阻载。
    try {
      rebuildKnowledgeIndex(storage.db, { emit: diagEmit, silent: true })
    } catch (cause) {
      diagEmit?.({
        event: 'knowledge-register',
        level: 'error',
        message: `装载期存量条目索引收敛失败（fail-soft 不阻载）：${String(cause)}`,
        process: 'main',
        stack: cause instanceof Error ? cause.stack : undefined,
      })
    }
  })().catch((cause) => {
    diagEmit?.({
      event: 'knowledge-register',
      level: 'error',
      message: `项目行装载期回填枚举失败（fail-soft 不阻载）：${String(cause)}`,
      process: 'main',
      stack: cause instanceof Error ? cause.stack : undefined,
    })
  })
}

/** 装载时点注册行快照（同步段取——装载之后经服务面 registerProject 落行的行不是
 *  本轮装载期孤儿，不参与对账；对账只对齐装载时点两侧状态）。 */
function loadTimeRegistryKeys(
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
): string[] {
  return storage.registry
    .list()
    .filter((registryRow) => registryRow.projectId !== null)
    .map((registryRow) => registryRow.wsPath)
}

/** 注销前探目录（spec §2.1）：路径不可达 = 跳过该行不注销 + warn 留痕——瞬时不可达时
 *  路径归一已退化，不以此判孤儿，待下次装载对账。 */
async function revokeOrphanRow(
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
  orphan: string,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): Promise<void> {
  try {
    if (!dirReachable(orphan)) {
      diagEmit?.({
        event: 'knowledge-register',
        level: 'warn',
        message: `装载期注销跳过——注册行路径目录不可达（不判孤儿，保留该行）：${orphan}`,
        process: 'main',
      })
      return
    }
    if (storage.registry.remove(orphan)) {
      diagEmit?.({
        event: 'knowledge-register',
        level: 'info',
        message: `装载期注销孤儿注册行（官方 registry 无同路径行）：${orphan}`,
        process: 'main',
      })
    }
  } catch (cause) {
    diagEmit?.({
      event: 'knowledge-register',
      level: 'error',
      message: `装载期孤儿注册行注销失败（fail-soft 不阻断其余行）：${orphan}：${String(cause)}`,
      process: 'main',
      stack: cause instanceof Error ? cause.stack : undefined,
    })
  }
}

/** Typert 命名空间数据源（forgeKnowledge namespace 两法供数——design 1.4）：官方
 *  workspaceRegistry 行经归属解析归拢到主检出（一项目一行口径，与装载期回填同径），
 *  行 → KnowledgeNamespace 投影。每次调用期现查不缓存（AGENTS 1.6）。 */
function buildNamespaceSource(
  ctx: KnowledgeContextFace,
  ownershipResolver: ProjectOwnershipResolver,
): KnowledgeNamespaceSource {
  const namespaces: KnowledgeNamespaceSource = {
    listNamespaces: async () => {
      const rows = await ctx.workspaceRegistry.list()
      const byKey = new Map<string, KnowledgeNamespace>()
      for (const row of rows) {
        const mainPath = await ownershipResolver.resolveMainPath(row.path)
        const id = projectKeyOf(canonicalWsPath(mainPath))
        if (!byKey.has(id))
          byKey.set(id, {
            id,
            name: row.title,
            workspaceDir: mainPath,
            workspaceId: row.id,
            kind: 'dsh-workspace',
          })
      }
      return [...byKey.values()]
    },
    getNamespace: async (id) => {
      const all = await namespaces.listNamespaces()
      const hit = all.find((ns) => ns.id === id)
      if (hit === undefined) throw new WorkspaceNamespaceNotRegisteredError(id)
      return hit
    },
  }
  return namespaces
}

/** Typert 遥控器注册（forgeKnowledge namespace——根 ctx plugin 缝；fail-soft 由
 *  registerKnowledgeTypertRemotes 内部承接；注册三态经 diagEmit 留痕）。 */
function registerTypertRemotes(
  ctx: KnowledgeContextFace,
  service: BrowseKnowledgeService,
  namespaces: KnowledgeNamespaceSource,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): void {
  const typertDiag = (payload: KnowledgeTypertDiag): void => {
    diagEmit?.({
      event: 'knowledge-typert',
      level: payload.level,
      message: payload.message,
      process: 'main',
    })
  }
  const pluginSource = ctx as { plugin?: TypertAssemblyCtxFace['plugin'] }
  const rootTagged: Record<symbol, KnowledgeContextFace> = {
    [CORDIS_ROOT]: rootCtxOf(ctx),
  }
  const typertFace: TypertAssemblyCtxFace = {
    ...rootTagged,
    ...(typeof pluginSource.plugin === 'function'
      ? { plugin: pluginSource.plugin }
      : {}),
  }
  registerKnowledgeTypertRemotes(typertFace, {
    service: () => service,
    namespaces: () => namespaces,
    diag: typertDiag,
  })
}

/** 装配收口 disposer 组装（fiber 级资源按注册序回收面——数组序即执行序）。 */
function assembleDisposers(
  ctx: KnowledgeContextFace,
  storage: NonNullable<ReturnType<typeof startSelfHostedStorage>>,
  service: BrowseKnowledgeService,
  resolveProjectKeyAsync: ProjectIdResolverAsync,
  promptBindDeps: KnowledgePromptBindDeps,
  disposeDirKeys: () => void,
  promptPrecomputeOff: (() => void) | undefined,
  diagEmit: ((payload: DiagEventPayload) => void) | undefined,
): () => void {
  /** 'knowledge' 服务 provide（host servicesFace.get 消费；缺席 reflect 面 = 零供数不阻载） */
  const provideKnowledgeService = (): (() => void) => {
    const reflect = ctx.reflect
    const provide = reflect?.provide
    if (typeof provide !== 'function') return () => {}
    try {
      const dispose = provide.call(reflect, KNOWLEDGE_SERVICE_NAME, service)
      return typeof dispose === 'function' ? () => dispose() : () => {}
    } catch {
      return () => {} // provide 抛（同名已注册等）= 零生效零抛（fail-soft）
    }
  }
  const disposers = [
    () => storage.close(),
    provideKnowledgeService(),
    disposeDirKeys,
    ...(promptPrecomputeOff !== undefined ? [promptPrecomputeOff] : []),
    // 静态段全局注册（fix-11 裁决 B 侧 Interface 3——能力性指引固定文本零会话信息，
    // plugin load 时点注册先于一切会话装配，首轮请求即在场；bug be4bac44 判例）。
    ctx.systemPrompt.section({
      name: KNOWLEDGE_SECTION_NAME,
      order: KNOWLEDGE_SECTION_ORDER,
      text: renderKnowledgeStaticSection({
        maxDepth: FRONTMATTER_DOMAIN_MAX_DEPTH,
      }),
    }),
    // 动态域段：全局注册，text(context) 每步按 context.agent 现取会话 cwd 求值（规则段
    // 紧前于域段，同 turn 相邻在场）。求值抛错只让本段缺席，诊断留痕不炸整轮装配。
    ctx.systemPrompt.section({
      name: KNOWLEDGE_DOMAINS_SECTION_NAME,
      order: KNOWLEDGE_DOMAINS_SECTION_ORDER,
      text: createKnowledgeDomainsText(promptBindDeps, (cause) => {
        diagEmit?.({
          event: 'knowledge-domains',
          level: 'warn',
          message: `域树段求值失败（本段缺席，不阻装配）：${String(cause)}`,
          process: 'main',
          stack: cause instanceof Error ? cause.stack : undefined,
        })
      }),
    }),
  ]
  // 七员逐枚套未知键丢弃包装（tools/register.ts withUnknownKeyDrop——含未知键的
  // 调用不拒绝，执行体入参只含 parameters.properties 已声明键；丢弃层即最外层）
  const tools = createKnowledgeTools({
    knowledge: service,
    resolveProjectId: resolveProjectKeyAsync,
    emit: diagEmit,
  })
  disposers.push(
    ctx.tools.register(withUnknownKeyDrop(tools.search)),
    ctx.tools.register(withUnknownKeyDrop(tools.browse)),
    ctx.tools.register(withUnknownKeyDrop(tools.readAbstract)),
    ctx.tools.register(withUnknownKeyDrop(tools.write)),
    ctx.tools.register(withUnknownKeyDrop(tools.read)),
    ctx.tools.register(withUnknownKeyDrop(tools.supersede)),
    ctx.tools.register(withUnknownKeyDrop(tools.reinstate)),
  )
  return () => {
    for (const dispose of disposers) dispose()
  }
}

const knowledgePlugin: KnowledgePlugin = Object.assign(
  (
    ctx: KnowledgeContextFace,
    config: KnowledgePluginConfig = {},
  ): (() => void) => {
    // INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——任何装配副作用之前首查。
    // 守卫段同步完成（M2 在场问询双向）：先挂本件应答监听（按被问名字自证在场），
    // 再经 bail 问询 forge 裁决——全程不跨 await。
    const presenceOn = (ctx as { readonly on?: PluginEventOn }).on
    if (typeof presenceOn === 'function') {
      answerForgePluginPresenceQueries(presenceOn.bind(ctx), 'knowledge')
    }
    assertInstallMutex(
      ctx,
      config,
      '@dsh-forge/knowledge',
      forgePresenceProbeOf(ctx),
    )
    // 诊断发射面（埋点经装配期注入——DIAG_EVENT 类型化 emit，host main 进程位）
    const diagEmit =
      typeof ctx.emit === 'function'
        ? (payload: DiagEventPayload) =>
            ctx.emit!(DIAG_EVENT, { ...payload, process: 'main' })
        : undefined
    // 随包内置专家档案声明广播（M2 experts 事件化——fail-soft 不阻载；
    // 先于自持存储装配：存储降级早退不吞声明）
    declareBuiltinExpertsRoot(ctx, diagEmit)
    // 目录键声明广播（M2 dirKeys 握手事件——纯声明不依赖存储；先于自持存储装配：
    // 存储降级早退路径也必须在 unmount 撤回）
    const disposeDirKeys = declareKnowledgeRootDirKey(ctx, diagEmit)
    // 自持存储自启 + 首启轻量种子迁移 + 全局库装配期自启注册（开库失败 fail-soft
    // 降级零注册——dbFile 显式与 dshHomePath 服务双缺（裸环境）不自启，不向 ~/.dsh
    // 静默落盘）。
    const { storage } = setupStorageAndGlobalRegistry(ctx, config, diagEmit)
    if (storage === undefined)
      return () => {
        disposeDirKeys()
      }

    // 两级解析器（config 静态绑定表 + 注册表行回退径——服务面第一级 + scoped 提示词接线共用）
    const resolvers = createServiceResolvers(ctx, config, storage, diagEmit)
    // A2 服务切换：八法服务面 + stage② 写门三法（自持库供数 + 两级解析第一级 config 静态绑定表）
    const service = createKnowledgeService({
      db: storage.db,
      resolveWsPath: resolvers.resolveWsPath,
      resolveWorkspacePath: resolvers.workspacePathOf,
      resolveMainWsPath: resolvers.ownershipResolver.resolveMainPath,
      emit: diagEmit,
      resolveDefaultKnowledgeDir: resolvers.resolveDefaultKnowledgeDir,
      ...(config.backflow !== undefined ? { backflow: config.backflow } : {}),
    })
    // 动态域段提前计算结果表 + 监听挂接（agent/created 预热 + agent/pre-step 每步重算）
    const { promptBindDeps, promptPrecomputeOff } = assemblePromptWiring(
      ctx,
      storage,
      resolvers.ownershipResolver,
      resolvers.resolveProjectId,
      resolvers.resolveWsPath,
      diagEmit,
    )
    // 项目行装载期回填（同步段内启动——SC-1 全局库注册同段；异步 fire-and-forget fail-soft）
    runLoadTimeBackfill(
      ctx,
      storage,
      service,
      resolvers.ownershipResolver,
      diagEmit,
    )
    // Typert 命名空间数据源 + 遥控器注册（根 ctx plugin 缝，控制器 fiber 归宿主管辖）
    const namespaces = buildNamespaceSource(ctx, resolvers.ownershipResolver)
    registerTypertRemotes(ctx, service, namespaces, diagEmit)
    return assembleDisposers(
      ctx,
      storage,
      service,
      resolvers.ownershipResolver.resolveKey,
      promptBindDeps,
      disposeDirKeys,
      promptPrecomputeOff,
      diagEmit,
    )
  },
  {
    inject: ['tools', 'systemPrompt', 'workspaceRegistry'] as const,
  },
)

export default knowledgePlugin
export {
  KNOWLEDGE_DOMAINS_MAX_ROWS,
  KNOWLEDGE_DOMAINS_ROWS_PER_TOP,
  KNOWLEDGE_DOMAINS_SECTION_NAME,
  KNOWLEDGE_DOMAINS_SECTION_ORDER,
  KNOWLEDGE_SECTION_NAME,
  KNOWLEDGE_SECTION_ORDER,
  renderKnowledgeDomainsSection,
  renderKnowledgeStaticSection,
} from './prompt/index.js'
export { createKnowledgeDomainsText } from './service/session-prompt.js'
export type {
  KnowledgeAssembleContext,
  KnowledgePromptBindDeps,
} from './service/session-prompt.js'
export {
  createKnowledgeTools,
  createProjectResolver,
  createWsPathResolver,
} from './tools/index.js'
export type {
  KnowledgeTools,
  KnowledgeToolDeps,
  ProjectBinding,
  ProjectIdResolver,
  WsPathResolver,
} from './tools/index.js'
export type { KnowledgeDirKeyDeclaration } from './tools/faces.js'
export {
  defaultKnowledgeDirOf,
  KNOWLEDGE_DIR_DEFAULT_SEGMENT,
  resolveKnowledgeDir,
} from './knowledge-dir.js'
export type { KnowledgeDirSetting } from './knowledge-dir.js'
export {
  createKnowledgeService,
  EntryNotFoundError,
  IndexStaleError,
  InvalidKnowledgeDirError,
} from './service/index.js'
export type {
  BackflowConfig,
  BrowseKnowledgeService,
  EntryAbstract,
  IndexReport,
  KnowledgeConfirmOutcome,
  KnowledgeConfirmQuery,
  KnowledgeReadOutcome,
  KnowledgeReadQuery,
  KnowledgeRegistryWriter,
  KnowledgeService,
  KnowledgeServiceDeps,
  KnowledgeWriteOutcome,
  KnowledgeWriteQuery,
  MergeSuggestion,
  NecessityAnswers,
  ReadAbstractQuery,
  RegisterProjectWrite,
  SearchHit,
  SearchQuery,
} from './service/index.js'
export {
  ForgeKnowledgeRemote,
  registerKnowledgeTypertRemotes,
  type ForgeKnowledgeRemoteDeps,
  type KnowledgeCreateDomainReceipt,
  type KnowledgeNamespaceSource,
  type KnowledgeTypertRegistration,
  type TypertAssemblyCtxFace,
} from './assembly/typert-remotes.js'
