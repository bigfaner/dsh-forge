// 阶段问题模板与取值映射（roadmap-prompt-and-review-hint §二/§三 + spec-stage-handoff 方案一）：
// transition_spec 流转确认同意后的第二次提问——送审（draft → awaiting_approval）与
// 批准（awaiting_approval → approved）两处阶段问题。问题的结构、选项的取值、取值到
// next 的映射固定在程序里（本模块单点），不做成插件配置；agent 不能在工具调用时
// 生成题目——transition_spec 不接受题干入参，题干中的「<spec 标题>」占位由程序内
// spec 查询缝（specTitleOf）填入，标题不来自工具入参。
//
// 接口优先：本模块不直连官方问询服务与 spec 表，两处外部依赖以最小切片注入——
//   - SpecAskFace：官方 userQuestions.ask 消费切片（host/faces.ts，与 exit_spec 同缝）；
//   - specTitleOf：spec 标题查询缝（查不到回退锚 slug）。
// 正式装配由 transition_spec 的装配任务接线；替身仅在测试侧组合根注入。
// 未作答是正常结果而非异常：ask 函数返回「next | 未作答」判别联合，由工具面决定不流转
// 与原话回传。取消判别不落本模块（官方 ASK_CANCELLED → exec.concludeTurn() 收束回合，
// 与 exit_spec 同码，归 transition_spec 工具面）；ask 抛错原样上抛。
import type { SpecAskFace, SpecAskQuestion } from "../faces.js";

/** 题干占位（程序内 spec 查询填入——不接受工具入参）。 */
export const SPEC_TITLE_PLACEHOLDER = "<spec 标题>";

/** 占位填入：题干模板 + 标题 → 最终题干（全量替换，单点）。 */
export function fillSpecTitle(template: string, title: string): string {
  return template.split(SPEC_TITLE_PLACEHOLDER).join(title);
}

// ────────────────────────── 题干常量（字符串模板，非函数） ──────────────────────────

/** 送审第一问：是否派专家评审。 */
export const REVIEW_DISPATCH_QUESTION_TEMPLATE = `是否为「${SPEC_TITLE_PLACEHOLDER}」派专家评审？`;

/** 送审第二问：重点评审的方面（多选，上一题选第二项才追问）。 */
export const REVIEW_DIMENSIONS_QUESTION = "重点评审哪些方面";

/** 批准问：是否做设计。 */
export const DESIGN_PROCEED_QUESTION_TEMPLATE = `是否为「${SPEC_TITLE_PLACEHOLDER}」做设计？`;

/** 问询 id（answers 回读键）。 */
export const REVIEW_DISPATCH_QUESTION_ID = "forge-spec-review-dispatch";
export const REVIEW_DIMENSIONS_QUESTION_ID = "forge-spec-review-dimensions";
export const DESIGN_PROCEED_QUESTION_ID = "forge-spec-design-proceed";

// ────────────────────────── 选项文案 ──────────────────────────

/**
 * 送审第一问的三个可选项（顺序即题面顺序）。
 * 题面不提供「其他（自由输入）」项：官方问询弹框对每道题自带自由输入与「跳过」，
 * 再列一项只会在选中而无输入时产出语义重叠的应答。自由输入按应答归属表算未作答。
 */
export const REVIEW_DISPATCH_OPTIONS = {
  AUTO: "派评审，评审方面按 spec 内容确定",
  SPECIFY: "派评审，我来指定重点评审哪些方面",
  DECLINE: "不派评审，等我自己审阅",
} as const;
/** 题面实际呈现的选项（顺序即题面顺序）。 */
export const REVIEW_DISPATCH_CHOICE_LABELS: readonly string[] = [
  REVIEW_DISPATCH_OPTIONS.AUTO,
  REVIEW_DISPATCH_OPTIONS.SPECIFY,
  REVIEW_DISPATCH_OPTIONS.DECLINE,
];
export type ReviewDispatchOption = (typeof REVIEW_DISPATCH_OPTIONS)[keyof typeof REVIEW_DISPATCH_OPTIONS];

/** 重点评审方面：题面文案 → next 取值枚举（多选映射的单一事实源，恰四项）。 */
export const REVIEW_DIMENSIONS = [
  { label: "架构与设计", value: "architecture-and-design" },
  { label: "自洽性", value: "self-consistency" },
  { label: "可测试性", value: "testability" },
  { label: "量级与拆批", value: "size-and-split" },
] as const;
export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number]["value"];

/** 批准问的三个可选项（自由输入语义同送审第一问）。 */
export const DESIGN_PROCEED_OPTIONS = {
  AUTO: "做设计，范围按 spec 内容确定",
  DOC_ONLY: "做设计，只出设计文档（只写 design.md，不做线框图、原型和接口手册）",
  DECLINE: "不做设计",
} as const;
export type DesignProceedOption = (typeof DESIGN_PROCEED_OPTIONS)[keyof typeof DESIGN_PROCEED_OPTIONS];

/** 批准问题面实际呈现的选项（顺序即题面顺序；文案恒定，不随 spec 的 tier 变化）。 */
export const DESIGN_PROCEED_CHOICE_LABELS: readonly string[] = [
  DESIGN_PROCEED_OPTIONS.AUTO,
  DESIGN_PROCEED_OPTIONS.DOC_ONLY,
  DESIGN_PROCEED_OPTIONS.DECLINE,
];

// ────────────────────────── next 取值类型与映射 ──────────────────────────

/** 送审流转的阶段裁决（dimensions 为 "auto" 或枚举数组）。 */
export interface StageReviewDecision {
  readonly review: {
    readonly dispatch: boolean;
    readonly dimensions: "auto" | readonly ReviewDimension[];
  };
}

/** 批准流转的阶段裁决（scope 为 "auto" 或 "doc-only"）。 */
export interface StageDesignDecision {
  readonly design: {
    readonly proceed: boolean;
    readonly scope: "auto" | "doc-only";
  };
}

/**
 * next 的扩展参数位：按动作分型的参数对象，键与 next 的阶段键同名。
 * 多选题勾选加打字时，勾选的方面落在这里；note（用户原话）位于 extra 之外。
 */
export interface StageExtra {
  readonly review: {
    readonly dimensions: readonly ReviewDimension[];
  };
}

/** next 的公共尾部位（两种阶段裁决共用）：note = 用户原话，位于 extra 之外。 */
interface StageNextTail {
  readonly extra?: StageExtra;
  readonly note?: string;
}

export type StageReviewNext = StageReviewDecision & StageNextTail;
export type StageDesignNext = StageDesignDecision & StageNextTail;
export type StageNext = StageReviewNext | StageDesignNext;

/** 送审选项 → dispatch 取值（true / true / false——spec 题表定死）。 */
const REVIEW_DISPATCH_BY_OPTION: Record<ReviewDispatchOption, boolean> = {
  [REVIEW_DISPATCH_OPTIONS.AUTO]: true,
  [REVIEW_DISPATCH_OPTIONS.SPECIFY]: true,
  [REVIEW_DISPATCH_OPTIONS.DECLINE]: false,
};

/** 批准选项 → { proceed, scope } 取值。 */
const DESIGN_NEXT_BY_OPTION: Record<DesignProceedOption, { proceed: boolean; scope: "auto" | "doc-only" }> = {
  [DESIGN_PROCEED_OPTIONS.AUTO]: { proceed: true, scope: "auto" },
  [DESIGN_PROCEED_OPTIONS.DOC_ONLY]: { proceed: true, scope: "doc-only" },
  [DESIGN_PROCEED_OPTIONS.DECLINE]: { proceed: false, scope: "auto" },
};

/** 方面题面文案 → 枚举值（单点映射，未知文案 fail-loud）。 */
export function reviewDimensionValue(label: string): ReviewDimension {
  const hit = REVIEW_DIMENSIONS.find((entry) => entry.label === label);
  if (hit === undefined) throw new Error(`未知的评审方面文案：${label}`);
  return hit.value;
}

/** 送审第一问选项 → next（dimensions 落 "auto"；「我来指定重点评审哪些方面」经第二问覆盖为枚举数组）。 */
export function reviewNextFromChoice(option: string): StageReviewNext {
  const dispatch = REVIEW_DISPATCH_BY_OPTION[option as ReviewDispatchOption];
  if (dispatch === undefined) throw new Error(`未知的送审选项文案：${option}`);
  return { review: { dispatch, dimensions: "auto" } };
}

/** 「我来指定重点评审哪些方面」的第二问勾选 → next（dispatch 恒 true，方面为枚举数组）。 */
export function reviewNextFromDimensionLabels(labels: readonly string[]): StageReviewNext {
  const dimensions = labels.map(reviewDimensionValue);
  if (dimensions.length === 0) throw new Error("重点评审方面多选零命中——方面问题应答缺少 selected。");
  return { review: { dispatch: true, dimensions } };
}

/** 批准问选项 → next。 */
export function designNextFromChoice(option: string): StageDesignNext {
  const mapped = DESIGN_NEXT_BY_OPTION[option as DesignProceedOption];
  if (mapped === undefined) throw new Error(`未知的批准选项文案：${option}`);
  return { design: { ...mapped } };
}

// ────────────────────────── ask 执行缝 ──────────────────────────

/** 阶段问题依赖切片（生产装配接官方问询服务与 spec 表；测试传替身）。 */
export interface StageQuestionDeps {
  /** 官方 userQuestions.ask 消费切片（与 exit_spec 确认同缝）。 */
  readonly ask: SpecAskFace;
  /** 程序内 spec 标题查询缝：按锚 slug 现查标题——查不到回退锚 slug。 */
  readonly specTitleOf: (slug: string) => string | undefined;
}

interface StageAskContext {
  readonly slug: string;
  readonly agent?: unknown;
  readonly signal?: AbortSignal;
}

/**
 * 未作答（应答归属表：既没勾选也没文字，或单选题只有文字）——用户未决，不是非法应答。
 * text 为用户在弹框里打的原话（跳过时无），由工具面回传。
 */
export interface StageUnanswered {
  readonly unanswered: {
    readonly id: string;
    readonly text?: string;
  };
}

/** 阶段问询结果：next 裁决，或未作答（判别联合——工具面按 `unanswered` 键分流）。 */
export type StageQuestionOutcome<T> = T | StageUnanswered;

export function isStageUnanswered<T>(outcome: StageQuestionOutcome<T> | unknown): outcome is StageUnanswered {
  return typeof outcome === "object" && outcome !== null && "unanswered" in outcome;
}

// ────────────────────────── 应答形态（官方弹框提交形状的穷举） ──────────────────────────
// 依据官方 QuestionComposer.submitDrafts：「跳过」回传 selected 空；有文字时单选题清空
// selected 只回 custom，多选题保留 selected 并附 custom。

type AnswerShape =
  | { readonly kind: "skipped" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "picked"; readonly labels: readonly string[] }
  | { readonly kind: "picked-with-text"; readonly labels: readonly string[]; readonly text: string };

/** 应答回读：本问询条目 → 应答形态（selected 非字符串项与空 custom 一律视同无）。 */
function answerShapeOf(answer: unknown, id: string): AnswerShape {
  const item = (answer as { answers?: readonly { id?: unknown; selected?: unknown; custom?: unknown }[] } | undefined)?.answers?.find(
    (entry) => entry?.id === id,
  );
  const labels: readonly string[] = Array.isArray(item?.selected)
    ? item.selected.filter((s): s is string => typeof s === "string")
    : [];
  const text = typeof item?.custom === "string" && item.custom !== "" ? item.custom : undefined;
  if (labels.length === 0) {
    return text === undefined ? { kind: "skipped" } : { kind: "text", text };
  }
  return text === undefined ? { kind: "picked", labels } : { kind: "picked-with-text", labels, text };
}

/** 多选题的勾选与原话（两者至少有其一是有效作答的前提）。 */
interface MultiChoice {
  readonly labels: readonly string[];
  readonly text: string | undefined;
}

/**
 * 单选题收束（应答归属表·单选列）：点选 → 选项文案（多命中 fail-loud）；
 * 只有文字 = 未作答（带回原话）；勾选加文字官方弹框不会产出，出现即 fail-loud。
 */
function settleSingleChoice(answer: unknown, id: string): { readonly choice: string } | StageUnanswered {
  const shape = answerShapeOf(answer, id);
  switch (shape.kind) {
    case "picked":
      if (shape.labels.length !== 1) {
        throw new Error(`问询 ${id} 应答非单选（selected ${shape.labels.length} 项）。`);
      }
      return { choice: shape.labels[0]! };
    case "skipped":
      return { unanswered: { id } };
    case "text":
      return { unanswered: { id, text: shape.text } };
    case "picked-with-text":
      throw new Error(`问询 ${id} 为单选题，应答不应同时带勾选与文字。`);
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

/** 多选题收束：跳过 = 未作答；其余按勾选 + 原话带回（归属由调用方按题型映射）。 */
function settleMultiChoice(answer: unknown, id: string): MultiChoice | StageUnanswered {
  const shape = answerShapeOf(answer, id);
  switch (shape.kind) {
    case "skipped":
      return { unanswered: { id } };
    case "text":
      return { labels: [], text: shape.text };
    case "picked":
      return { labels: shape.labels, text: undefined };
    case "picked-with-text":
      return { labels: shape.labels, text: shape.text };
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

/**
 * 送审阶段问题（流转确认同意后发起）：先问是否派评审——
 *   - 「我来指定重点评审哪些方面」→ 追问方面多选：只勾选落枚举数组；只打字照常流转、
 *     原话进 note、不落方面枚举；勾选加打字则勾选进 extra、原话进 note；
 *   - 其余选项按映射收束。
 * ask 抛错（含取消）原样上抛，由 transition_spec 工具面判别收束回合。
 */
export async function askReviewStageQuestions(
  deps: StageQuestionDeps,
  ctx: StageAskContext,
): Promise<StageQuestionOutcome<StageReviewNext>> {
  const title = deps.specTitleOf(ctx.slug) ?? ctx.slug;
  const first = await deps.ask.ask({
    questions: [
      {
        id: REVIEW_DISPATCH_QUESTION_ID,
        header: "专家评审",
        question: fillSpecTitle(REVIEW_DISPATCH_QUESTION_TEMPLATE, title),
        options: REVIEW_DISPATCH_CHOICE_LABELS.map((label) => ({ label })),
      },
    ],
    agent: ctx.agent,
    signal: ctx.signal,
  });
  const firstChoice = settleSingleChoice(first, REVIEW_DISPATCH_QUESTION_ID);
  if (isStageUnanswered(firstChoice)) return firstChoice;
  if (firstChoice.choice !== REVIEW_DISPATCH_OPTIONS.SPECIFY) {
    return reviewNextFromChoice(firstChoice.choice);
  }
  const second = await deps.ask.ask({ questions: [reviewDimensionsQuestion()], agent: ctx.agent, signal: ctx.signal });
  const multi = settleMultiChoice(second, REVIEW_DIMENSIONS_QUESTION_ID);
  if (isStageUnanswered(multi)) return multi;
  return reviewNextFromDimensions(multi);
}

/**
 * 重点评审方面多选的应答 → next：
 *   - 有勾选：勾选的方面落枚举数组；带文字时同一组方面另进 extra（动作参数位）、原话进 note；
 *   - 只打字：算文字提议，评审照常派、方面不落枚举（"auto"），原话进 note。
 */
function reviewNextFromDimensions(choice: MultiChoice): StageReviewNext {
  if (choice.labels.length === 0) {
    return { review: { dispatch: true, dimensions: "auto" }, note: choice.text };
  }
  const next = reviewNextFromDimensionLabels(choice.labels);
  if (choice.text === undefined) return next;
  // review.dimensions 与 extra.review.dimensions 同值：前者是阶段裁决记录，后者是动作参数位
  //（后续 action/hint 由此取参）——两处读者不同，不以一方推另一方。
  return { ...next, extra: { review: { dimensions: next.review.dimensions as readonly ReviewDimension[] } }, note: choice.text };
}

/**
 * 批准阶段问题（流转确认同意后发起）：是否做设计。
 * 选项文案恒定，不随 spec 的 tier 变化；ctx.tierHasUiOrApi 仅为调用方签名兼容而保留，
 * 不参与题面——应答归属与调用方收口归后续任务。
 */
export async function askDesignStageQuestion(
  deps: StageQuestionDeps,
  ctx: StageAskContext & { readonly tierHasUiOrApi: boolean },
): Promise<StageQuestionOutcome<StageDesignNext>> {
  const title = deps.specTitleOf(ctx.slug) ?? ctx.slug;
  const answer = await deps.ask.ask({
    questions: [
      {
        id: DESIGN_PROCEED_QUESTION_ID,
        header: "设计",
        question: fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, title),
        options: DESIGN_PROCEED_CHOICE_LABELS.map((label) => ({ label })),
      },
    ],
    agent: ctx.agent,
    signal: ctx.signal,
  });
  const settled = settleSingleChoice(answer, DESIGN_PROCEED_QUESTION_ID);
  return isStageUnanswered(settled) ? settled : designNextFromChoice(settled.choice);
}

// 重点评审方面多选问询条目构造（送审第二问单点形状；multiSelect 置真才是多选题）。
function reviewDimensionsQuestion(): SpecAskQuestion {
  return {
    id: REVIEW_DIMENSIONS_QUESTION_ID,
    header: "重点评审方面",
    multiSelect: true,
    question: REVIEW_DIMENSIONS_QUESTION,
    options: REVIEW_DIMENSIONS.map((entry) => ({ label: entry.label })),
  };
}
