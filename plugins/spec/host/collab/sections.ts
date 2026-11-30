// forge:spec-collab 提示段渲染（spec-review-and-design 3.1）：
// 处于协作状态时非空、否则空串；段首写明当前锚与该 spec 的状态（按 slug 现查 spec 表，
// 查不到在段首标注锚已失效）。段以 text(context) 函数形态注册——每步求值时经 2.3 的
// effectiveState 叠加读（挂起意图优先，否则投影折叠态）取会话的生效状态。
// 渲染本体为纯函数（renderSpecCollabSection）：输入生效状态与 spec 查询结果，输出段文本；
// 求值体（makeSpecCollabSection）只做 context → 生效状态/spec 查询的胶水，零探测零判据。
import type { SpecStatus } from "../domain/status-machines.js";
import type { SpecAssembleContext, SpecPromptSection } from "../faces.js";
import type { ForgeSpecState } from "./projection.js";
import type { PendingSpecIntents } from "./pending.js";
import { effectiveState } from "./effective-state.js";
import { isSubagentAssembly } from "../prompt/index.js";

/** forge:spec-collab 段名（spec-review-and-design「提示词段」表定死）。 */
export const SPEC_COLLAB_SECTION_NAME = "forge:spec-collab";

/** forge:spec-collab 段序（forge:pipeline 510 之后）。 */
export const SPEC_COLLAB_SECTION_ORDER = 511;

/** spec 表查询缝：按锚 slug 现查该 spec 的状态——查不到返回 undefined。 */
export type SpecStatusQuery = (slug: string) => SpecStatus | undefined;

/**
 * forge:spec-collab 段渲染纯函数。
 * 非协作态 → 空串（官方 system-prompt 对空串 section 整体过滤）；
 * 协作态 → 段首为「【Spec 协作】当前锚 + 该 spec 状态」行（无锚写明无锚起步；
 * 有锚查不到标注锚已失效），其后为协作规则条目。
 */
export function renderSpecCollabSection(state: ForgeSpecState, specStatus: SpecStatus | undefined): string {
  if (!state.active) return "";
  const anchorLine =
    state.slug === null
      ? "【Spec 协作】当前无锚——起步阶段（档位判定与大需求档操作见阶段段）。"
      : specStatus === undefined
        ? `【Spec 协作】当前锚 ${state.slug} 已失效（spec 表中查不到该 spec）。`
        : `【Spec 协作】当前锚 ${state.slug}；该 spec 当前状态：${specStatus}。`;
  return [
    anchorLine,
    "协作规则：",
    "- 需求粒度与 AC 原子性：需求按单一可交付的 Spec 成文；AC 判据只承诺一件事、可独立判定、能指认证据，不用连接词合并承诺。",
    "- 事实自己查，决策才问人：目录、代码、文档等事实用工具现查；取舍与裁决才经提问问用户。",
    "- 用户未在消息中明确要求流转或退出时，不得声明 user_granted——退出协作状态一律由工具弹框征得用户同意。",
    "- 是否派专家评审与是否做设计，须经 ask_user_question 征询用户，不自行决定。",
  ].join("\n");
}

/** text(context) 求值体的依赖切片（生产装配由 host/index.ts 接线；测试传替身）。 */
export interface SpecCollabSectionDeps {
  /** 单槽挂起意图存储（挂起意图优先读法的内存侧）。 */
  readonly pending: PendingSpecIntents;
  /** 投影折叠态读取缝（await 后的就绪句柄 stateOf 同签名）。 */
  readonly stateOf: (session: object) => ForgeSpecState;
  /** spec 表查询缝（每步现查零缓存）。 */
  readonly querySpec: SpecStatusQuery;
}

/** forge:spec-stage 段名（spec-review-and-design「提示词段」表定死）。 */
export const SPEC_STAGE_SECTION_NAME = "forge:spec-stage";

/** forge:spec-stage 段序（forge:spec-collab 511 之后）。 */
export const SPEC_STAGE_SECTION_ORDER = 512;

/**
 * forge:spec-stage 段渲染纯函数（骨架）。
 * 非协作态 → 空串；无锚（起步）→ 起步规则（档位判定、按可持续交付的增量拆批、
 * Roadmap → Milestone → Spec 挂链与工具用法、Milestone 达成判定与验收动作——文案自常驻段与
 * grilling 迁入）；有锚 → 阶段专属规则（awaiting_approval = 送审评审规则；approved = 设计规则，
 * 本任务交付第一条「经 ask_user_question 征询是否做设计」）。
 */
export function renderSpecStageSection(state: ForgeSpecState, specStatus: SpecStatus | undefined): string {
  if (!state.active) return "";
  if (state.slug === null) {
    return [
      "【Spec 阶段】起步规则：",
      "- 档位判定：先判单次成文能否承载全部验收——能（验收判据一批发得下）= 单 Spec 档，照常走完全流程；验收需拆两批以上 Spec 承载 = 走大需求档：拆 Milestone 逐批挂 Spec，不硬塞单 Spec。档位取舍是决策，拿不准即问用户裁决。",
      "- 按可持续交付的增量拆批：大需求档不走单 Spec 注册——共识落档 create_roadmap，按可持续交付的增量逐批 create_milestone，每批单次成文一个 Spec 以 milestone_id 挂链，各走既有评审/流转/终审全程。",
      "- Roadmap → Milestone → Spec 挂链与工具用法：先 create_roadmap 成档（承载大需求全貌），再按增量 create_milestone 建里程碑（query_roadmap 现查挂链与达成情况，move_milestone 调整批次归属），Spec 以 milestone_id 挂到所属里程碑，三层自上而下单向挂链。",
      "- 不按技术主题归类：批次按可持续交付的增量划分，不按技术主题归类。",
      "- 批间修订与排序：条目修订用 update_roadmap / update_milestone；优先级调整用 move_milestone（before / after 锚点互斥二选一）。",
      "- 里程查询：query_roadmap（include=`achievement`）看达成聚合派生——查询期现算，零人工勾对。",
      "- Milestone 达成判定与验收动作：达成判定 = 该 Milestone 挂链的全部 Spec 状态均为 completed；达成后经 transition_milestone 验收里程碑、全部里程碑达成后经 transition_roadmap 验收 Roadmap——两者均 human-only，须用户在消息中明确下令方可声明 user_granted，不代用户判定。",
    ].join("\n");
  }
  if (specStatus === "awaiting_approval") {
    return [
      "【Spec 阶段】送审评审规则：",
      "- 经 ask_user_question 征询用户是否派专家评审：spec 处于 awaiting_approval 时，先问用户是否派专家评审，不自行决定。",
      "- 评审维度按 spec 内容确定：从 spec 的验收条件与改动范围提取维度，不套固定清单。",
      "- 专家按维度挑选：每个维度挑一位对口的专家，不按人头凑数。",
      "- 评审结论在对话中汇总，不落盘；用户点名留档才留档。",
    ].join("\n");
  }
  if (specStatus === "approved") {
    return [
      "【Spec 阶段】设计规则：",
      "- 经 ask_user_question 征询用户是否做设计：spec 处于 approved 时，先问用户是否做设计，用户拒绝则不做设计，不自行决定。",
      "- 产物路径：design.md、design/wireframe.md、design/prototype/index.html、design/api-handbook.md。",
    ].join("\n");
  }
  void specStatus;
  return "";
}

/**
 * forge:spec-stage 段（text(context) 函数形态）：
 * 与 forge:spec-collab 同一条叠加读缝（挂起意图优先，否则投影折叠态），按锚有无取
 * 起步规则或阶段专属规则。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecStageSection(deps: SpecCollabSectionDeps): SpecPromptSection {
  return {
    name: SPEC_STAGE_SECTION_NAME,
    order: SPEC_STAGE_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string => {
      // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
      // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
      if (isSubagentAssembly(context)) return "";
      const session = context?.agent?.session as object | undefined;
      const logged = deps.stateOf(session ?? {});
      const pending = session !== undefined ? deps.pending.get(session) : undefined;
      const state = effectiveState(pending ?? null, logged);
      const specStatus = state.slug !== null ? deps.querySpec(state.slug) : undefined;
      return renderSpecStageSection(state, specStatus);
    },
  };
}

/**
 * forge:spec-collab 段（text(context) 函数形态）：
 * 每步按 context.agent 对应会话取生效状态（经 effectiveState 叠加读），按锚现查 spec
 * 状态后委托纯渲染。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecCollabSection(deps: SpecCollabSectionDeps): SpecPromptSection {
  return {
    name: SPEC_COLLAB_SECTION_NAME,
    order: SPEC_COLLAB_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string => {
      // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
      // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
      if (isSubagentAssembly(context)) return "";
      const session = context?.agent?.session as object | undefined;
      const logged = deps.stateOf(session ?? {});
      const pending = session !== undefined ? deps.pending.get(session) : undefined;
      const state = effectiveState(pending ?? null, logged);
      const specStatus = state.slug !== null ? deps.querySpec(state.slug) : undefined;
      return renderSpecCollabSection(state, specStatus);
    },
  };
}
