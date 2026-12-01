// forge:spec 提示段渲染（spec-stage-handoff prompt-sections 第一节）：
// 协作总纲——处于协作状态时非空、否则空串；正文是不含阶段参数的常量文本，只有段首行
// 随有无锚变化（无锚「当前无锚」/ 有锚「当前锚 <slug>」）；状态信息一律不进本段。
// 段以 text(context) 函数形态注册——每步求值时经 effectiveState 叠加读（挂起意图优先，
// 否则投影折叠态）取会话的生效状态。
// 渲染本体为纯函数（renderSpecCollabSection）：输入生效状态，输出段文本；
// 求值体（makeSpecCollabSection）只做 context → 生效状态的胶水，零探测零判据。
import type { SpecStatus } from "../domain/status-machines.js";
import type { SpecAnchorSnapshot } from "../domain/specs/service.js";
import type { SpecAssembleContext, SpecPromptSection } from "../faces.js";
import type { ForgeSpecState } from "./projection.js";
import { SPEC_STAGE_LABELS } from "./projection.js";
import type { PendingSpecIntents } from "./pending.js";
import { effectiveState } from "./effective-state.js";
import { isSubagentAssembly, sessionCwdOf } from "../prompt/index.js";

/** forge:spec 段名（协作总纲）。 */
export const SPEC_SECTION_NAME = "forge:spec";

/** forge:spec 段序（forge:pipeline 510 之后）。 */
export const SPEC_SECTION_ORDER = 511;

/** spec 表查询缝：按锚 slug 现查该 spec 的状态——查不到返回 undefined。 */
export type SpecStatusQuery = (slug: string) => SpecStatus | undefined;

/**
 * 状态段查询缝：按锚 slug 现查状态头原料（状态 / 挂链 / 进入时间）——查不到返回 undefined。
 * cwd = 会话工作区根（spec 归属键由它派生，与 forge_dirs 工具路由同一读取位）；缺席由装配方
 * 自行处理——生产桥缺 cwd 即查不到（不猜归属）。
 */
export type SpecAnchorQuery = (slug: string, cwd: string | undefined) => SpecAnchorSnapshot | undefined;

/**
 * 状态段头渲染纯函数（prompt-sections 第二节）：三行依次为当前锚、挂链、中文阶段名与进入时间。
 * 锚查不到 → 只有「已失效」一行。文本由模板字符串现拼，不注册系统提示词变量。
 */
export function renderSpecStatusHeader(slug: string, snapshot: SpecAnchorSnapshot | undefined): string {
  if (snapshot === undefined) {
    return `【Spec 状态】当前锚 ${slug} 已失效（spec 表中查不到）。`;
  }
  const linkLine =
    snapshot.milestone === null
      ? "独立 Spec，不隶属于任何 roadmap 或 milestone；"
      : `属于 roadmap「${snapshot.milestone.roadmapTitle}」的 milestone「${snapshot.milestone.title}」（序号 ${snapshot.milestone.seq}）；`;
  const stage = SPEC_STAGE_LABELS[snapshot.specStatus];
  const stageLine = stage === undefined
    ? snapshot.specStatus
    : `${stage}（${snapshot.specStatus}）`;
  return [
    `【Spec 状态】当前锚 ${slug}；`,
    linkLine,
    `当前阶段：${stageLine}，自 ${formatEnteredAt(snapshot.enteredAt)} 起；`,
  ].join("\n");
}

/** 进入时间按宿主本地时区呈现为「YYYY-MM-DD HH:mm」（prompt-sections 示例形态）；不可解析则原样呈现库内值。 */
function formatEnteredAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 协作总纲四条（prompt-sections 6.1、6.2 逐字——段首行之后的常量文本，六阶段逐字相等）。
 * 探索与成文的方法归 grilling 技能，这里只留一句原则指向技能，不复述步骤。
 */
const SPEC_COLLAB_RULES = [
  "- 需求探索与成文按 grilling 技能进行：广泛探索，深度追问，直至能用一句话说清真实需求和怎样算做完。",
  "- 事实自己查，决策才问人：代码、文档、目录这些事实自己去查，不拿去问用户；需要用户取舍的才问。",
  "- 需求粒度与 AC 原子性：需求按单一可交付的 Spec 成文；AC 判据只承诺一件事、可独立判定、能指认证据，不用连接词合并承诺。",
  "- 用户未在消息中明确要求流转或退出时，不得声明 user_granted——退出协作状态一律由工具弹框征得用户同意。",
].join("\n");

/**
 * forge:spec 段渲染纯函数。
 * 非协作态 → 空串（官方 system-prompt 对空串 section 整体过滤）；
 * 协作态 → 段首行只写当前锚的有无，其后为不随阶段变化的协作总纲。
 */
export function renderSpecCollabSection(state: ForgeSpecState): string {
  if (!state.active) return "";
  const anchorLine =
    state.slug === null ? "【Spec 协作】当前无锚" : `【Spec 协作】当前锚 ${state.slug}`;
  return `${anchorLine}\n${SPEC_COLLAB_RULES}`;
}

/** text(context) 求值体的依赖切片（生产装配由 host/index.ts 接线；测试传替身）。 */
export interface SpecCollabSectionDeps {
  /** 单槽挂起意图存储（挂起意图优先读法的内存侧）。 */
  readonly pending: PendingSpecIntents;
  /** 投影折叠态读取缝（await 后的就绪句柄 stateOf 同签名）。 */
  readonly stateOf: (session: object) => ForgeSpecState;
  /** spec 表查询缝（每步现查零缓存——状态段按锚取当前阶段）。 */
  readonly querySpec: SpecStatusQuery;
  /** 状态段头查询缝（每步现查零缓存——状态段按锚取状态 / 挂链 / 进入时间）。 */
  readonly queryAnchor: SpecAnchorQuery;
}

/** forge:spec-state 段名（状态段头 + 当前阶段规则）。 */
export const SPEC_STATE_SECTION_NAME = "forge:spec-state";

/** forge:spec-state 段序（forge:spec 511 之后）。 */
export const SPEC_STATE_SECTION_ORDER = 512;

/**
 * forge:spec-state 段渲染纯函数 = 状态段头 + 当前阶段规则。
 * 非协作态 → 空串；无锚（起步）→ 不出段头，只出起步规则（档位判定、按可持续交付的增量拆批、
 * Roadmap → Milestone → Spec 挂链与工具用法、Milestone 达成判定与验收动作——文案自常驻段与
 * grilling 迁入）；有锚 → 先出状态段头（锚查不到 = 仅「已失效」一行、不接规则），
 * 再接阶段专属规则（awaiting_approval = 送审评审规则；approved = 设计规则；其余阶段无规则）。
 */
export function renderSpecStageSection(state: ForgeSpecState, anchor: SpecAnchorSnapshot | undefined): string {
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
  // 有锚：段头恒出（查不到 = 仅失效一行）；规则部分按阶段取，拼在段头之后
  const header = renderSpecStatusHeader(state.slug, anchor);
  const rules = renderSpecStageRules(anchor?.specStatus);
  return rules === "" ? header : `${header}\n${rules}`;
}

/** 阶段专属规则（纯规则部分，不含段头）：awaiting_approval 送审评审 / approved 设计；其余阶段无规则。 */
function renderSpecStageRules(specStatus: SpecStatus | undefined): string {
  if (specStatus === "awaiting_approval") {
    return [
      "【Spec 阶段】送审评审规则：",
      "- 按 transition_spec 返回的 next.review 执行：dispatch 为 true 则派专家评审，维度为 \"auto\" 时按 spec 内容确定；不自行决定。",
      "- 评审维度按 spec 内容确定：从 spec 的验收条件与改动范围提取维度，不套固定清单。",
      "- 专家按维度挑选：每个维度挑一位对口的专家，不按人头凑数。",
      "- 评审结论在对话中汇总，不落盘；用户点名留档才留档。",
    ].join("\n");
  }
  if (specStatus === "approved") {
    return [
      "【Spec 阶段】设计规则：",
      "- 按 transition_spec 返回的 next.design 执行：spec 处于 approved 时按其指示做设计，不自行决定；用户拒绝则不做设计。技能：to-design。",
      "- 产物路径：design.md、design/wireframe.md、design/prototype/index.html、design/api-handbook.md。",
    ].join("\n");
  }
  return "";
}

/**
 * forge:spec-state 段（text(context) 函数形态）：
 * 与 forge:spec 同一条叠加读缝（挂起意图优先，否则投影折叠态），有锚时先出状态段头
 * 再按阶段接规则；无锚只出起步规则。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecStageSection(deps: SpecCollabSectionDeps): SpecPromptSection {
  return {
    name: SPEC_STATE_SECTION_NAME,
    order: SPEC_STATE_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string => {
      // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
      // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
      if (isSubagentAssembly(context)) return "";
      const session = context?.agent?.session as object | undefined;
      const logged = deps.stateOf(session ?? {});
      const pending = session !== undefined ? deps.pending.get(session) : undefined;
      const state = effectiveState(pending ?? null, logged);
      if (state.slug === null) return renderSpecStageSection(state, undefined);
      // 会话 cwd 供 spec 归属键派生（与 forge_dirs 工具路由同一读取位 session.header.cwd）
      return renderSpecStageSection(state, deps.queryAnchor(state.slug, sessionCwdOf(context)));
    },
  };
}

/**
 * forge:spec 段（text(context) 函数形态）：
 * 每步按 context.agent 对应会话取生效状态（经 effectiveState 叠加读）后委托纯渲染；
 * 总纲不随 spec 状态变化，故不查 spec 表。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecCollabSection(deps: SpecCollabSectionDeps): SpecPromptSection {
  return {
    name: SPEC_SECTION_NAME,
    order: SPEC_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string => {
      // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
      // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
      if (isSubagentAssembly(context)) return "";
      const session = context?.agent?.session as object | undefined;
      const logged = deps.stateOf(session ?? {});
      const pending = session !== undefined ? deps.pending.get(session) : undefined;
      const state = effectiveState(pending ?? null, logged);
      return renderSpecCollabSection(state);
    },
  };
}
