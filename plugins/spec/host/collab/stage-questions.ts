// 阶段问题模板与取值映射（roadmap-prompt-and-review-hint §二/§三）：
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
// 取消判别不落本模块（官方 ASK_CANCELLED → exec.concludeTurn() 收束回合，与
// exit_spec 同码，归 transition_spec 工具面）；ask 抛错原样上抛。
import type { SpecAskFace, SpecAskOption, SpecAskQuestion } from "../faces.js";

/** 题干占位（程序内 spec 查询填入——不接受工具入参）。 */
export const SPEC_TITLE_PLACEHOLDER = "<spec 标题>";

/** 占位填入：题干模板 + 标题 → 最终题干（全量替换，单点）。 */
export function fillSpecTitle(template: string, title: string): string {
  return template.split(SPEC_TITLE_PLACEHOLDER).join(title);
}

// ────────────────────────── 题干常量（字符串模板，非函数） ──────────────────────────

/** 送审第一问：是否派专家评审。 */
export const REVIEW_DISPATCH_QUESTION_TEMPLATE = `是否为「${SPEC_TITLE_PLACEHOLDER}」派专家评审？`;

/** 送审第二问：评审维度（多选，上一题选「我来指定维度」才有效）。 */
export const REVIEW_DIMENSIONS_QUESTION = "评审哪些维度？（多选，上一题选「我来指定维度」才有效）";

/** 批准问：是否做设计。 */
export const DESIGN_PROCEED_QUESTION_TEMPLATE = `是否为「${SPEC_TITLE_PLACEHOLDER}」做设计？`;

/** 问询 id（answers 回读键）。 */
export const REVIEW_DISPATCH_QUESTION_ID = "forge-spec-review-dispatch";
export const REVIEW_DIMENSIONS_QUESTION_ID = "forge-spec-review-dimensions";
export const DESIGN_PROCEED_QUESTION_ID = "forge-spec-design-proceed";

// ────────────────────────── 选项文案 ──────────────────────────

/**
 * 送审第一问的三个可选项（顺序即题面顺序）+ 自由输入映射键。
 * 题面不提供「其他（自由输入）」项：官方问询弹框对每道题自带自由输入与「跳过」
 * （单选下自由输入回传 selected 空 + custom 文本），再列一项只会在选中而无输入时
 * 产出无法映射的应答。OTHER 仅作自由输入 → next 的映射键，不进题面。
 */
export const REVIEW_DISPATCH_OPTIONS = {
  AUTO: "派评审，维度按 spec 内容自动确定（推荐）",
  SPECIFY: "我来指定维度",
  DECLINE: "不派，直接等我审",
  OTHER: "其他（自由输入）",
} as const;
/** 题面实际呈现的选项（不含自由输入映射键）。 */
export const REVIEW_DISPATCH_CHOICE_LABELS: readonly string[] = [
  REVIEW_DISPATCH_OPTIONS.AUTO,
  REVIEW_DISPATCH_OPTIONS.SPECIFY,
  REVIEW_DISPATCH_OPTIONS.DECLINE,
];
export type ReviewDispatchOption = (typeof REVIEW_DISPATCH_OPTIONS)[keyof typeof REVIEW_DISPATCH_OPTIONS];

/** 评审维度：题面文案 → next 取值枚举（多选映射的单一事实源）。 */
export const REVIEW_DIMENSIONS = [
  { label: "架构与设计", value: "architecture-and-design" },
  { label: "自洽性", value: "self-consistency" },
  { label: "可测试性", value: "testability" },
  { label: "量级与拆批", value: "size-and-split" },
] as const;
export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number]["value"];

/** 批准问的三个可选项 + 自由输入映射键（OTHER 不进题面，语义同送审第一问）。 */
export const DESIGN_PROCEED_OPTIONS = {
  AUTO: "做设计，范围按 tier 自动确定（推荐）",
  DOC_ONLY: "只做部分，只出设计正文",
  DECLINE: "不做设计，直接拆解",
  OTHER: "其他（自由输入）",
} as const;
export type DesignProceedOption = (typeof DESIGN_PROCEED_OPTIONS)[keyof typeof DESIGN_PROCEED_OPTIONS];

/** tier 既不含 ui 也不含 api 时，推荐项替换文案（roadmap-prompt-and-review-hint 题下注）。 */
export const DESIGN_AUTO_LABEL_WITHOUT_TIER = "做设计，只出设计正文";

// ────────────────────────── next 取值类型与映射 ──────────────────────────

/** 送审流转的 next 载荷（dimensions 为 "auto" 或枚举数组；自由输入进 note）。 */
export interface StageReviewNext {
  readonly review: {
    readonly dispatch: boolean;
    readonly dimensions: "auto" | readonly ReviewDimension[];
    readonly note?: string;
  };
}

/** 批准流转的 next 载荷（scope 为 "auto" 或 "doc-only"；自由输入进 note）。 */
export interface StageDesignNext {
  readonly design: {
    readonly proceed: boolean;
    readonly scope: "auto" | "doc-only";
    readonly note?: string;
  };
}

export type StageNext = StageReviewNext | StageDesignNext;

/** 送审选项 → dispatch 取值（true / true / false / false——spec 题表定死）。 */
const REVIEW_DISPATCH_BY_OPTION: Record<ReviewDispatchOption, boolean> = {
  [REVIEW_DISPATCH_OPTIONS.AUTO]: true,
  [REVIEW_DISPATCH_OPTIONS.SPECIFY]: true,
  [REVIEW_DISPATCH_OPTIONS.DECLINE]: false,
  [REVIEW_DISPATCH_OPTIONS.OTHER]: false,
};

/** 批准选项 → { proceed, scope } 取值（自由输入同样不 proceed，note 承载输入）。 */
const DESIGN_NEXT_BY_OPTION: Record<
  DesignProceedOption | typeof DESIGN_AUTO_LABEL_WITHOUT_TIER,
  { proceed: boolean; scope: "auto" | "doc-only" }
> = {
  [DESIGN_PROCEED_OPTIONS.AUTO]: { proceed: true, scope: "auto" },
  [DESIGN_AUTO_LABEL_WITHOUT_TIER]: { proceed: true, scope: "auto" },
  [DESIGN_PROCEED_OPTIONS.DOC_ONLY]: { proceed: true, scope: "doc-only" },
  [DESIGN_PROCEED_OPTIONS.DECLINE]: { proceed: false, scope: "auto" },
  [DESIGN_PROCEED_OPTIONS.OTHER]: { proceed: false, scope: "auto" },
};

/** 维度题面文案 → 枚举值（单点映射，未知文案 fail-loud）。 */
export function reviewDimensionValue(label: string): ReviewDimension {
  const hit = REVIEW_DIMENSIONS.find((entry) => entry.label === label);
  if (hit === undefined) throw new Error(`未知的评审维度文案：${label}`);
  return hit.value;
}

/**
 * 送审第一问选项 → next（dimensions 落 "auto"；「我来指定维度」经第二问覆盖为枚举数组，
 * 见 askReviewStageQuestions；未派评审时 dimensions 不参与判断，恒 "auto"）。
 */
export function reviewNextFromChoice(option: string, note?: string): StageReviewNext {
  const dispatch = REVIEW_DISPATCH_BY_OPTION[option as ReviewDispatchOption];
  if (dispatch === undefined) throw new Error(`未知的送审选项文案：${option}`);
  return {
    review: {
      dispatch,
      dimensions: "auto",
      ...(note !== undefined && note !== "" ? { note } : {}),
    },
  };
}

/** 「我来指定维度」的第二问应答 → next（dispatch 恒 true，维度为枚举数组）。 */
export function reviewNextFromDimensionLabels(labels: readonly string[]): StageReviewNext {
  if (labels.length === 0) throw new Error("评审维度多选零命中——维度问题应答缺少 selected。");
  return { review: { dispatch: true, dimensions: labels.map(reviewDimensionValue) } };
}

/** 批准问选项 → next（自由输入进 note）。 */
export function designNextFromChoice(option: string, note?: string): StageDesignNext {
  const mapped = DESIGN_NEXT_BY_OPTION[option as DesignProceedOption];
  if (mapped === undefined) throw new Error(`未知的批准选项文案：${option}`);
  return {
    design: {
      ...mapped,
      ...(note !== undefined && note !== "" ? { note } : {}),
    },
  };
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

/** 应答回读：本问询条目的 selected（官方 ask 返回 answers 数组，与 exit_spec 同径）。 */
function selectedLabelsOf(answer: unknown, id: string): readonly string[] {
  const item = (answer as { answers?: readonly { id?: unknown; selected?: unknown }[] } | undefined)?.answers?.find(
    (entry) => entry?.id === id,
  );
  return Array.isArray(item?.selected) ? item.selected.filter((s): s is string => typeof s === "string") : [];
}

/** 应答回读：本问询条目的 custom（自由输入——「其他」选项的 note 承载）。 */
function customOf(answer: unknown, id: string): string | undefined {
  const item = (answer as { answers?: readonly { id?: unknown; custom?: unknown }[] } | undefined)?.answers?.find(
    (entry) => entry?.id === id,
  );
  return typeof item?.custom === "string" && item.custom !== "" ? item.custom : undefined;
}

/**
 * 阶段问询未作答（官方弹框「跳过」：selected 空且无 custom）——用户未决，不是非法应答。
 * 工具面判别（isStageQuestionUnanswered）后收束回合、不流转。
 */
export class StageQuestionUnansweredError extends Error {
  constructor(id: string) {
    super(`问询 ${id} 未作答——用户未在弹框中单选一项，阶段决定未定。`);
    this.name = "StageQuestionUnansweredError";
  }
}

/** 未作答判别（结构判别，不绑类——跨包/序列化后仍可识别）。 */
export function isStageQuestionUnanswered(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "StageQuestionUnansweredError";
}

/** 单选收束：{ choice, note }——selected 唯一命中；selected 空而有 custom = 官方单选的自由输入
 *  （custom 覆盖选项），收束为自由输入映射键 + note；零选择零输入 = 未作答；多命中 fail-loud。 */
function singleChoiceOf(
  answer: unknown,
  id: string,
  freeTextKey: string,
): { choice: string; note: string | undefined } {
  const labels = selectedLabelsOf(answer, id);
  const note = customOf(answer, id);
  if (labels.length === 0) {
    if (note !== undefined) return { choice: freeTextKey, note };
    throw new StageQuestionUnansweredError(id);
  }
  if (labels.length !== 1) {
    throw new Error(`问询 ${id} 应答非单选（selected ${labels.length} 项）。`);
  }
  return { choice: labels[0]!, note };
}

/**
 * 送审阶段问题（流转确认同意后发起）：先问是否派评审——
 *   - 「我来指定维度」→ 追问维度多选，dimensions 落枚举数组；
 *   - 其余选项按映射收束，自由输入进 note。
 * ask 抛错（含取消）原样上抛，由 transition_spec 工具面判别收束回合。
 */
export async function askReviewStageQuestions(deps: StageQuestionDeps, ctx: StageAskContext): Promise<StageReviewNext> {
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
  const firstChoice = singleChoiceOf(first, REVIEW_DISPATCH_QUESTION_ID, REVIEW_DISPATCH_OPTIONS.OTHER);
  if (firstChoice.choice !== REVIEW_DISPATCH_OPTIONS.SPECIFY) {
    return reviewNextFromChoice(firstChoice.choice, firstChoice.note);
  }
  const second = await deps.ask.ask({ questions: [reviewDimensionsQuestion()], agent: ctx.agent, signal: ctx.signal });
  const labels = selectedLabelsOf(second, REVIEW_DIMENSIONS_QUESTION_ID);
  if (labels.length === 0) throw new StageQuestionUnansweredError(REVIEW_DIMENSIONS_QUESTION_ID);
  return reviewNextFromDimensionLabels(labels);
}

/**
 * 批准阶段问题（流转确认同意后发起）：是否做设计。
 * tier 既不含 ui 也不含 api 时推荐项文案替换为「做设计，只出设计正文」（取值映射不变）。
 */
export async function askDesignStageQuestion(
  deps: StageQuestionDeps,
  ctx: StageAskContext & { readonly tierHasUiOrApi: boolean },
): Promise<StageDesignNext> {
  const title = deps.specTitleOf(ctx.slug) ?? ctx.slug;
  const autoLabel = ctx.tierHasUiOrApi ? DESIGN_PROCEED_OPTIONS.AUTO : DESIGN_AUTO_LABEL_WITHOUT_TIER;
  const options: readonly SpecAskOption[] = [
    { label: autoLabel },
    { label: DESIGN_PROCEED_OPTIONS.DOC_ONLY },
    { label: DESIGN_PROCEED_OPTIONS.DECLINE },
  ];
  const answer = await deps.ask.ask({
    questions: [
      {
        id: DESIGN_PROCEED_QUESTION_ID,
        header: "设计",
        question: fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, title),
        options,
      },
    ],
    agent: ctx.agent,
    signal: ctx.signal,
  });
  const { choice, note } = singleChoiceOf(answer, DESIGN_PROCEED_QUESTION_ID, DESIGN_PROCEED_OPTIONS.OTHER);
  return designNextFromChoice(choice, note);
}

// 维度多选问询条目构造（送审第二问单点形状）。
function reviewDimensionsQuestion(): SpecAskQuestion {
  return {
    id: REVIEW_DIMENSIONS_QUESTION_ID,
    header: "评审维度",
    question: REVIEW_DIMENSIONS_QUESTION,
    options: REVIEW_DIMENSIONS.map((entry) => ({ label: entry.label })),
  };
}
