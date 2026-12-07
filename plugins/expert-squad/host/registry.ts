// registry —— 内存索引 + 取用 API（服务键 `experts`，tech-design §7 / AD1 / AD2 / AD3）。
// 取用 = 同步读内存快照（AD1 裁决）：scanExpertRoots 产出的一代冻结索引 + 启停状态
// 合成 ExpertRecord（origin/enabled 由本层附加）。fail-loud 错误语义：get(key) 对
// 不存在键抛 `expert not found: <key>`、对已禁用专家抛 `expert disabled: <key>`
// （消息含键名，供使用方分支）；list({ includeDisabled }) 默认只返回启用项。
// 热刷新：watch 层失效回调触发 refresh() 整体换代（重新扫描），换代后 get 立即
// 可见新内容；禁用状态独立于快照，换代不丢失。启停状态经 ExpertsStateFace
// （ExpertSquadState 的结构最小面，工作区隔离由 state 层 key 前缀承担，AD2/D4）；
// state 缺席 → FMEA 降级为内存态 + 重启回全启用。

import type { Context } from '@deepseek-ai/cordis'
import { resolve } from 'node:path'
import { EXPERT_BUILTIN_QUERY_TOOLS } from '../shared/constants.js'
import {
  INSTANCE_ID_PLUGIN_FALLBACK,
  ORIGIN_PRIORITY,
  scanExpertRoots,
  type ExpertOrigin,
  type ExpertRoot,
  type ExpertSnapshot,
} from './store/scan.js'
import type { ExpertRecord, ExpertReasoning } from './store/frontmatter.js'

/** 路由三元组配置形状（Config 与档案 overlay 共用；各字段可缺省）。 */
export interface ExpertAgentOptionsConfig {
  provider?: string
  model?: string
  reasoning?: ExpertReasoning
}

/**
 * experts 配置条目（cordis Config `experts` 映射值；键 = 专家实例 ID）。
 * 各字段可缺省 = 该项不覆写（V5：空壳条目等价无配置）；`disabled` 布尔位 =
 * 来源级禁用（对所有工作区生效，无工作区维度）。
 */
export interface ExpertConfigEntry {
  agentOptions?: ExpertAgentOptionsConfig
  tools?: string[]
  skills?: string[]
  disabled?: boolean
}

/** 插件 Config 二字段的 volatile 现读面（volatile 引用 `.get()` 快照——热刷新现读，零缓存）。 */
export interface ExpertsConfigFace {
  defaultAgentOptions?: () => ExpertAgentOptionsConfig | undefined
  experts?: () => Readonly<Record<string, ExpertConfigEntry>> | undefined
}

/** 诊断发射面（host 侧接线 = `diag/log` 事件域 emitDiag；缺席 = 装配层 console 兜底）。
 * 级别类型单源 @dsh-forge/lib-api/diag DiagLevel（diag-milestone-coverage——本地重复定义收编）。 */
export type DiagEmit = (
  level: import('@dsh-forge/lib-api/diag').DiagLevel,
  event: string,
  message: string,
) => void

/** 取用 API 业务错基类：消息恒含专家键名（AD1 fail-loud）。 */
export class ExpertAccessError extends Error {
  constructor(
    readonly key: string,
    message: string,
  ) {
    super(message)
    this.name = 'ExpertAccessError'
  }
}

/** 键不存在。 */
export class ExpertNotFoundError extends ExpertAccessError {
  constructor(key: string) {
    super(key, `expert not found: ${key}`)
    this.name = 'ExpertNotFoundError'
  }
}

/** 键存在但已禁用（派发组装点禁用档案不可误用——AD1）。 */
export class ExpertDisabledError extends ExpertAccessError {
  constructor(key: string) {
    super(key, `expert disabled: ${key}`)
    this.name = 'ExpertDisabledError'
  }
}

/** 启停状态面（ExpertSquadState 结构最小面；工作区隔离语义由实现承担）。 */
export interface ExpertsStateFace {
  isDisabled(workspacePath: string, expertId: string): Promise<boolean>
  setEnabled(
    workspacePath: string,
    expertId: string,
    enabled: boolean,
  ): Promise<void>
}

/** 取用记录：档案半 + origin/enabled/updatedAt（§7 ExpertRecord 全字段）。 */
export type ExpertEntry = ExpertRecord & {
  origin: ExpertOrigin
  enabled: boolean
  /** 来源文件 mtime（ISO-8601——面板卡片更新时间页脚数据源）。 */
  updatedAt: string
  /** 来源文件绝对路径——同键同 origin 可有多份（多插件注册同键内置），条目身份键。 */
  sourcePath: string
  /**
   * 专家实例 ID（D6/D7：`插件名#键` / `layer:user#键` / `layer:project#键`）——
   * experts 配置映射的寻址键；list/get 应答直接透出，写侧零手拼。
   */
  instanceId: string
}

/**
 * 展示层全层条目（1.60 用户裁决：同名专家 UI 全层聚组展示）：ExpertEntry +
 * effective 位——true = 该键遮蔽胜出层（取用即它）；false = 被遮蔽层（只读展示）。
 * 仅面板 list 路由消费；取用语义（get/compose/启停）零改动。
 */
export type LayeredExpertEntry = ExpertEntry & {
  readonly effective: boolean
}

/** 服务键 `experts` 契约面（§7）。 */
export interface ExpertsService {
  /** 不存在 → ExpertNotFoundError；禁用 → ExpertDisabledError（消息含键名）。 */
  get(key: string): ExpertEntry
  /** 默认只返回启用项；includeDisabled 显式开启才含禁用（enabled 标记如实）。 */
  list(opts?: { includeDisabled?: boolean }): ExpertEntry[]
  /** 追加上层内置专家目录（plugin 内置层），下次 refresh 生效；pluginName = 实例 ID 前缀。 */
  registerRoot(ctx: Context, dir: string, pluginName?: string): void
  /**
   * 启停切换（工作区隔离由 state 层承担，AD2）；对不存在键 fail-loud。
   * bug 950b845c：Dialog 面已退役此径（启停写 experts.<实例ID>.disabled 位——来源级，
   * settings revisioned 缝）；现役消费方 = enable_expert/disable_expert 工具。
   */
  setEnabled(key: string, enabled: boolean): Promise<void>
}

export interface ExpertsRegistryOptions {
  /** root 清单供给（函数形态：registerRoot 追加后重扫取最新）。 */
  roots: () => readonly ExpertRoot[]
  /** 启停状态（缺席 → 内存态降级，FMEA）。 */
  state?: ExpertsStateFace
  /** 工作区路径（state 隔离键取值点，D4——tool 面/路由侧传入）。 */
  workspace?: string
  /** 插件 Config 二字段现读面（缺席 = 未配置形态——settings/ctx.config 缺席照常取用）。 */
  config?: ExpertsConfigFace
  /** 诊断发射面（悬空键 error 日志；缺席 = 悬空仅静默跳过）。 */
  diag?: DiagEmit
}

export class ExpertsRegistry implements ExpertsService {
  private snapshot: ExpertSnapshot | null = null
  private readonly extraRoots: ExpertRoot[] = []
  /** 本次 registry 生命周期内的禁用键集（state 缺席时的降级存储 + 同步读缓存）。 */
  private readonly disabledKeys = new Set<string>()
  /** 悬空键报告去重（每代快照每键至多一次；换代重置——恢复后再消失须重报）。 */
  private readonly danglingReported = new Set<string>()

  constructor(private readonly options: ExpertsRegistryOptions) {}

  /** Config 二字段现读快照（volatile 引用 .get() 每次现取——热刷新零接线生效）。 */
  private readConfig(): {
    defaults: ExpertAgentOptionsConfig | undefined
    experts: Readonly<Record<string, ExpertConfigEntry>> | undefined
  } {
    return {
      defaults: this.options.config?.defaultAgentOptions?.(),
      experts: this.options.config?.experts?.(),
    }
  }

  /** 配置条目查取（实例 ID 寻址——字符串等值命中）。 */
  private configEntryOf(instanceId: string): ExpertConfigEntry | undefined {
    return this.readConfig().experts?.[instanceId]
  }

  /** 来源级禁用判定：工作区启停 ∨ experts 条目 disabled 位（或运算、两层独立）。 */
  private isDisabled(name: string, instanceId: string): boolean {
    if (this.disabledKeys.has(name)) return true
    return this.configEntryOf(instanceId)?.disabled === true
  }

  /** 索引整体换代：重扫全部 root + 重载启停态（watch 失效回调的落点）。 */
  async refresh(): Promise<void> {
    const roots = orderScanRoots([...this.options.roots(), ...this.extraRoots])
    const snapshot = await scanExpertRoots(roots)
    const workspace = this.options.workspace
    if (this.options.state !== undefined && workspace !== undefined) {
      const disabled = new Set<string>()
      for (const name of snapshot.experts.keys()) {
        if (await this.options.state.isDisabled(workspace, name))
          disabled.add(name)
      }
      this.disabledKeys.clear()
      for (const name of disabled) this.disabledKeys.add(name)
    }
    this.danglingReported.clear()
    this.snapshot = snapshot
  }

  /**
   * 悬空键对账（proposal D4：配置在场档案缺席 = bug，emitDiag error 点名键，无 UI 面）。
   * 不漏报 = dom(experts) \ 全层在场键集；不误报前置门：快照空代（未首刷）不判
   * （V4-EX2）；被遮蔽层在场算在场（V3：present = ⋃ layers）。每代快照每键至多报一次。
   */
  private reportDanglingConfigKeys(): void {
    const experts = this.readConfig().experts
    if (experts === undefined) return
    const snapshot = this.snapshot
    if (snapshot === null) return // 空代不判悬空
    const present = new Set<string>()
    for (const scanned of snapshot.experts.values())
      present.add(scanned.instanceId)
    for (const layerEntries of snapshot.layers.values()) {
      for (const scanned of layerEntries) present.add(scanned.instanceId)
    }
    for (const key of Object.keys(experts)) {
      if (present.has(key) || this.danglingReported.has(key)) continue
      this.danglingReported.add(key)
      this.options.diag?.(
        'error',
        'expert-squad-dangling-expert-config',
        `experts 配置键悬空（配置在场而专家档案缺席）：${key}`,
      )
    }
  }

  /** 面板 ErrorBar / 诊断：本代快照的降级 warnings（root 级/文件级）。 */
  get warnings(): readonly string[] {
    return this.snapshot?.warnings ?? []
  }

  get(key: string): ExpertEntry {
    this.reportDanglingConfigKeys()
    const scanned = this.snapshot?.experts.get(key)
    if (scanned === undefined) throw new ExpertNotFoundError(key)
    if (this.isDisabled(key, scanned.instanceId))
      throw new ExpertDisabledError(key)
    return buildEntry(
      scanned,
      true,
      this.configEntryOf(scanned.instanceId),
      this.readConfig().defaults,
    )
  }

  list(opts?: { includeDisabled?: boolean }): ExpertEntry[] {
    this.reportDanglingConfigKeys()
    const defaults = this.readConfig().defaults
    const entries: ExpertEntry[] = []
    for (const scanned of this.snapshot?.experts.values() ?? []) {
      const disabled = this.isDisabled(scanned.name, scanned.instanceId)
      if (visible(disabled, opts?.includeDisabled)) {
        entries.push(
          buildEntry(
            scanned,
            !disabled,
            this.configEntryOf(scanned.instanceId),
            defaults,
          ),
        )
      }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name))
  }

  /**
   * 展示层全层列表（1.60 用户裁决）：同键返回全部层条目（effective 位标记遮蔽
   * 胜出层），供面板聚组对比。语义：
   * - 生效条目沿用 list 启停可见性（禁用默认不可见，includeDisabled 显式开启才含）；
   * - 被遮蔽条目恒在场（展示层全量；只读——无任何取用/操作语义附丽）；
   * - 排序：键名字典序；同键内生效条目首张，其后按 origin 高→低（project > user > plugin）。
   */
  listLayered(opts?: { includeDisabled?: boolean }): LayeredExpertEntry[] {
    this.reportDanglingConfigKeys()
    const snapshot = this.snapshot
    if (snapshot === null) return []
    const defaults = this.readConfig().defaults
    const out: LayeredExpertEntry[] = []
    for (const [name, layerEntries] of snapshot.layers) {
      // 生效位 = 该键最高优先级层（project > user > plugin——与 experts 取用单点同源：
      // 扫描覆盖序决定 experts.get 恒为最高层；启停只影响可见性，不改层位）。
      // 禁用判定并入来源级 experts 条目 disabled 位——layers 低→高序，末位即生效
      // 实例，以其 instanceId 判定。
      const effectiveId =
        layerEntries[layerEntries.length - 1]?.instanceId ?? name
      const disabled = this.isDisabled(name, effectiveId)
      // 升序排好后倒序索引遍历：末位即生效层，免二次拷贝与恒等比较。
      const ordered = [...layerEntries].sort(
        (a, b) =>
          ORIGIN_PRIORITY.indexOf(a.origin) - ORIGIN_PRIORITY.indexOf(b.origin),
      )
      const last = ordered.length - 1
      for (let i = last; i >= 0; i--) {
        const scanned = ordered[i]!
        const effective = i === last
        if (effective && !visible(disabled, opts?.includeDisabled)) continue
        out.push({
          ...buildEntry(
            scanned,
            !disabled,
            this.configEntryOf(scanned.instanceId),
            defaults,
          ),
          effective,
        })
      }
    }
    return out.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        Number(b.effective) - Number(a.effective),
    )
  }

  /**
   * registerRoot(ctx, dir, pluginName?)：ctx 为调用方上下文（§7 签名正本，本层不消费）。
   * 幂等键 = pluginName + resolve 归一化目录（M2 experts 事件化）：同一声明方对同一目录
   * 的重复登记短路；两个插件声明同一目录各登记一条（spec 裁决明文接受）。
   */
  registerRoot(_ctx: Context, dir: string, pluginName?: string): void {
    const normalized = resolve(dir)
    if (
      this.extraRoots.some(
        (root) =>
          root.pluginName === pluginName && resolve(root.dir) === normalized,
      )
    )
      return
    this.extraRoots.push({ origin: 'plugin', dir: normalized, pluginName })
  }

  async setEnabled(key: string, enabled: boolean): Promise<void> {
    if (this.snapshot?.experts.has(key) !== true)
      throw new ExpertNotFoundError(key)
    const { state, workspace } = this.options
    if (state !== undefined && workspace !== undefined) {
      await state.setEnabled(workspace, key, enabled)
    }
    if (enabled) this.disabledKeys.delete(key)
    else this.disabledKeys.add(key)
  }
}

/** 启停可见性单点谓词：禁用默认不可见，includeDisabled 显式开启才含。 */
function visible(disabled: boolean, includeDisabled?: boolean): boolean {
  return !disabled || includeDisabled === true
}

/**
 * 跨插件同键定序（ORDER_RULE）：多插件内置层（plugin origin root）同键冲突时按
 * 插件名稳定字典序取后者——与 root 注册/装配序无关。落点在本层（refresh 进
 * scanExpertRoots 前）：scan 层同层同键先扫者胜出（后者跳过并 warning），故把
 * plugin root 按插件名降序排列——字典序大者先扫即胜出，排序总序使结果与装配序
 * 无关。无名 plugin root 回退 `plugin` 前缀参与定序（与实例 ID 同源）；同插件名
 * 多 root 保持注册相对序（退化形态，先注册胜出）。project/user root 不参与本
 * 排序（比较器返 0，相对序稳定；层间定序仍由 scan 层 ORIGIN_PRIORITY 承担）。
 */
function orderScanRoots(roots: readonly ExpertRoot[]): ExpertRoot[] {
  // 全序比较器（跨源对返 0 会使 sort 结果未定义——plugin root 前置 + 原始下标兜底，
  // 保证与 scan 层 ORIGIN_PRIORITY 稳定排序组合后语义确定）。
  return [...roots]
    .map((root, index) => ({ root, index }))
    .sort((a, b) => {
      const aPlugin = a.root.origin === 'plugin' ? 0 : 1
      const bPlugin = b.root.origin === 'plugin' ? 0 : 1
      if (aPlugin !== bPlugin) return aPlugin - bPlugin // plugin root 前置，其余保持相对序
      if (aPlugin === 0) {
        const an = a.root.pluginName ?? INSTANCE_ID_PLUGIN_FALLBACK
        const bn = b.root.pluginName ?? INSTANCE_ID_PLUGIN_FALLBACK
        if (bn < an) return -1 // 降序：字典序后者（大者）先扫胜出
        if (bn > an) return 1
      }
      return a.index - b.index // 同插件名（或非 plugin root）退化：注册序
    })
    .map((item) => item.root)
}

/**
 * 档案工具清单并入内置查询集（用户裁决 2026-12-06，查询类工具所有专家一律自带）：
 * 保持档案原序，档案未写的内置项按内置集定义序追加，去重。清单正本 = lib-api
 * EXPERT_BUILTIN_QUERY_TOOLS；档案非空校验在此之前已做。
 */
function withExpertBuiltinQueryTools(tools: readonly string[]): string[] {
  const out = [...tools]
  for (const name of EXPERT_BUILTIN_QUERY_TOOLS) {
    if (!out.includes(name)) out.push(name)
  }
  return out
}

/**
 * ScannedExpert → ExpertEntry（附加 enabled + instanceId；sourcePath 透传为条目身份键），
 * 并叠加 experts 配置条目（proposal D7 / verification V1·V5 收口）：
 * - tools/skills：条目在场即换源，缺席回落档案（过滤语义换源；管线必备并集保底由
 *   消费侧承担——plugin-forge deriveWorkerToolFilter 单源）；
 * - provider/model：优先级链折叠——① experts 条目 agentOptions（整组同给同缺；仅配
 *   model/provider 时该位并入基座，V1-EX1）> ② 档案 provider+model 成对 > ③
 *   defaultAgentOptions（基座）；
 * - reasoning：① 条目 reasoning > ② 档案 frontmatter > ③ defaultAgentOptions.reasoning
 *   > 缺省不下发。
 */
function buildEntry(
  scanned: ExpertSnapshot['experts'] extends ReadonlyMap<string, infer V>
    ? V
    : never,
  enabled: boolean,
  cfgEntry?: ExpertConfigEntry,
  defaults?: ExpertAgentOptionsConfig,
): ExpertEntry {
  // 基座 = ② 档案成对（整组语义，a599db30），不成对回落 ③ defaultAgentOptions；
  // 档案单边位（不成对）保留为末位回退（既有裸透传行为——无配置时零变化）。
  const profilePaired =
    scanned.provider !== undefined && scanned.model !== undefined
  const base = {
    provider: profilePaired
      ? scanned.provider
      : (defaults?.provider ?? scanned.provider),
    model: profilePaired ? scanned.model : (defaults?.model ?? scanned.model),
  }
  const ov = cfgEntry?.agentOptions
  const provider = ov?.provider ?? base?.provider
  const model = ov?.model ?? base?.model
  const reasoning = ov?.reasoning ?? scanned.reasoning ?? defaults?.reasoning
  return {
    name: scanned.name,
    title: scanned.title,
    description: scanned.description,
    personaMd: scanned.personaMd,
    // 所见即所得（用户裁决 2026-12-06）：查询类工具所有专家一律自带——登记时并入，不分档案层；
    // 展示面（list_experts）与派发面（白名单求交）读同一份并集，档案不再逐份手写这些名。
    tools: withExpertBuiltinQueryTools(cfgEntry?.tools ?? scanned.tools),
    skills: cfgEntry?.skills ?? scanned.skills,
    model,
    provider,
    ...(reasoning !== undefined ? { reasoning } : {}),
    origin: scanned.origin,
    enabled,
    updatedAt: scanned.updatedAt,
    sourcePath: scanned.filePath,
    instanceId: scanned.instanceId,
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** experts 取用服务（本插件 provide；缺席 = 插件未装载） */
    experts: ExpertsService
  }
}
