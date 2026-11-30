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
      const session = context?.agent?.session as object | undefined;
      const logged = deps.stateOf(session ?? {});
      const pending = session !== undefined ? deps.pending.get(session) : undefined;
      const state = effectiveState(pending ?? null, logged);
      const specStatus = state.slug !== null ? deps.querySpec(state.slug) : undefined;
      return renderSpecCollabSection(state, specStatus);
    },
  };
}
