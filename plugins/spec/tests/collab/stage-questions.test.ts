// 阶段问题模板与取值映射契约（roadmap-prompt-and-review-hint §二/§三）。
// 三段组合：题干常量 typeof string；执行后 ask 调用入参的题干 = fillSpecTitle(常量, 夹具
// 标题)；夹具 specTitleOf 替身返回固定标题，题干含该标题。取值映射逐选项表驱动核对。
// 题型与选项：送审单选三选项 → 选第二项追加多选（multiSelect: true）恰含四个固定方面；
// 批准单选三选项，文案恒定、不随 tier 变化。
// 替身（fake ask face + 固定标题查询缝）仅在测试侧组合根注入。
import { describe, expect, it } from "vitest";
import {
  DESIGN_PROCEED_OPTIONS,
  DESIGN_PROCEED_QUESTION_ID,
  DESIGN_PROCEED_QUESTION_TEMPLATE,
  REVIEW_DIMENSIONS,
  REVIEW_DIMENSIONS_QUESTION,
  REVIEW_DIMENSIONS_QUESTION_ID,
  REVIEW_DISPATCH_OPTIONS,
  REVIEW_DISPATCH_QUESTION_ID,
  REVIEW_DISPATCH_QUESTION_TEMPLATE,
  SPEC_TITLE_PLACEHOLDER,
  askDesignStageQuestion,
  askReviewStageQuestions,
  StageQuestionUnansweredError,
  designNextFromChoice,
  fillSpecTitle,
  isStageQuestionUnanswered,
  reviewDimensionValue,
  reviewNextFromChoice,
  reviewNextFromDimensionLabels,
} from "../../host/collab/stage-questions.js";
import type { SpecAskFace, SpecAskQuestion } from "../../host/faces.js";

const FIXTURE_TITLE = "登录失效修复";
const FIXTURE_SLUG = "login-expiry-fix";

/** 题面事实（逐字文案——验收条件的字面锚，不从实现常量取）。 */
const REVIEW_DISPATCH_LABELS = [
  "派评审，评审方面按 spec 内容确定",
  "派评审，我来指定重点评审哪些方面",
  "不派评审，等我自己审阅",
] as const;
const REVIEW_ASPECTS_QUESTION = "重点评审哪些方面";
const REVIEW_ASPECT_LABELS = ["架构与设计", "自洽性", "可测试性", "量级与拆批"] as const;
const DESIGN_PROCEED_LABELS = [
  "做设计，范围按 spec 内容确定",
  "做设计，只出设计文档（只写 design.md，不做线框图、原型和接口手册）",
  "不做设计",
] as const;

/** 夹具 spec 标题查询替身：返回固定标题（生产为程序内 spec 表现查）。 */
const specTitleOf = (slug: string): string | undefined => (slug === FIXTURE_SLUG ? FIXTURE_TITLE : undefined);

/** 记录到的单次问询条目（题面事实：题干、题型、选项）。 */
interface AskedQuestion {
  id: string;
  question: string;
  multiSelect: boolean | undefined;
  options: readonly { label: string }[];
}

/** fake ask face：记录每次 ask 的问询条目，按问询 id 回放预置应答。 */
function fakeAsk(byId: Record<string, { selected?: string[]; custom?: string }>): {
  ask: SpecAskFace;
  requests: AskedQuestion[];
} {
  const requests: AskedQuestion[] = [];
  const ask: SpecAskFace = {
    async ask(request) {
      const q = request.questions[0]!;
      requests.push({ id: q.id, question: q.question, multiSelect: q.multiSelect, options: q.options });
      const canned = byId[q.id];
      return { answers: [{ id: q.id, selected: canned?.selected, custom: canned?.custom }] };
    },
  };
  return { ask, requests };
}

const labelsOf = (question: AskedQuestion): readonly string[] => question.options.map((o) => o.label);

describe("题干常量（结构 pin：字符串模板非函数，占位单点）", () => {
  it("三段题干常量 typeof 均为 string", () => {
    expect(typeof REVIEW_DISPATCH_QUESTION_TEMPLATE).toBe("string");
    expect(typeof REVIEW_DIMENSIONS_QUESTION).toBe("string");
    expect(typeof DESIGN_PROCEED_QUESTION_TEMPLATE).toBe("string");
  });

  it("题干含 <spec 标题> 占位（标题由程序填入，不写死）", () => {
    expect(REVIEW_DISPATCH_QUESTION_TEMPLATE).toContain(SPEC_TITLE_PLACEHOLDER);
    expect(DESIGN_PROCEED_QUESTION_TEMPLATE).toContain(SPEC_TITLE_PLACEHOLDER);
  });
});

describe("送审阶段问题（执行后 ask 入参题干 = fillSpecTitle(常量, 夹具标题)）", () => {
  const ctx = { slug: FIXTURE_SLUG };

  it("第一问题干含夹具标题且等于占位填入结果", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.AUTO] } });
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests).toHaveLength(1);
    expect(t.requests[0]!.question).toContain(FIXTURE_TITLE);
    expect(t.requests[0]!.question).toBe(fillSpecTitle(REVIEW_DISPATCH_QUESTION_TEMPLATE, FIXTURE_TITLE));
  });

  it("第一问为单选，三个选项文案逐字固定", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.DECLINE] } });
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests).toHaveLength(1);
    expect(t.requests[0]!.multiSelect).not.toBe(true);
    expect(labelsOf(t.requests[0]!)).toEqual(REVIEW_DISPATCH_LABELS);
  });

  it("选第二项后追加一道多选题「重点评审哪些方面」，恰含四个固定方面", async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_LABELS[1]] },
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: ["架构与设计", "可测试性"] },
    });
    const next = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests).toHaveLength(2);
    expect(t.requests[1]!.id).toBe(REVIEW_DIMENSIONS_QUESTION_ID);
    expect(t.requests[1]!.question).toBe(REVIEW_ASPECTS_QUESTION);
    expect(t.requests[1]!.multiSelect).toBe(true);
    expect(labelsOf(t.requests[1]!)).toEqual(REVIEW_ASPECT_LABELS);
    expect(next).toEqual({ review: { dispatch: true, dimensions: ["architecture-and-design", "testability"] } });
  });

  it("不选第二项时不追问多选题", async () => {
    for (const label of [REVIEW_DISPATCH_LABELS[0], REVIEW_DISPATCH_LABELS[2]]) {
      const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [label] } });
      await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
      expect(t.requests).toHaveLength(1);
    }
  });

  it("选项 → dispatch 映射 true/true/false/false（不派/其他经映射收束）", async () => {
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.AUTO)).toEqual({ review: { dispatch: true, dimensions: "auto" } });
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.SPECIFY)).toEqual({ review: { dispatch: true, dimensions: "auto" } });
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.DECLINE)).toEqual({ review: { dispatch: false, dimensions: "auto" } });
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.OTHER)).toEqual({ review: { dispatch: false, dimensions: "auto" } });
  });

  it("自由输入（官方单选：custom 覆盖选项、selected 为空）进 note，dispatch=false", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [], custom: "只看安全面" } });
    const next = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(next).toEqual({ review: { dispatch: false, dimensions: "auto", note: "只看安全面" } });
  });

  it("题面只给三个可作答的单选项——不提供「其他（自由输入）」项（自由输入由官方弹框自带）", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.AUTO] } });
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests[0]!.options).toHaveLength(3);
    expect(labelsOf(t.requests[0]!)).not.toContain(REVIEW_DISPATCH_OPTIONS.OTHER);
  });

  it("用户跳过未作答（selected 空、无 custom）：抛 StageQuestionUnanswered（指明去弹框单选），不判非法应答", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: {} });
    const cause = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx).catch((e: unknown) => e);
    expect(cause).toBeInstanceOf(StageQuestionUnansweredError);
    expect((cause as Error).message).toContain(REVIEW_DISPATCH_QUESTION_ID);
    expect((cause as Error).message).toContain("单选");
    expect((cause as Error).message).not.toContain("非单选");
    expect(isStageQuestionUnanswered(cause)).toBe(true);
  });

  it("选第二项后多选题被跳过（零选择）：同样判未作答", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.SPECIFY] } });
    const cause = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx).catch((e: unknown) => e);
    expect(isStageQuestionUnanswered(cause)).toBe(true);
  });

  it("单选题多命中仍是非法应答（fail-loud，与未作答区分）", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.AUTO, REVIEW_DISPATCH_OPTIONS.DECLINE] } });
    const cause = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx).catch((e: unknown) => e);
    expect((cause as Error).message).toContain("应答非单选");
    expect(isStageQuestionUnanswered(cause)).toBe(false);
  });

  it("多选题映射：文案 → 枚举值（单点映射函数同径）", () => {
    const labels = REVIEW_DIMENSIONS.map((d) => d.label);
    expect(labels).toEqual(REVIEW_ASPECT_LABELS);
    expect(reviewNextFromDimensionLabels(labels)).toEqual({
      review: {
        dispatch: true,
        dimensions: REVIEW_DIMENSIONS.map((d) => d.value),
      },
    });
    expect(reviewDimensionValue("自洽性")).toBe("self-consistency");
  });

  it("未知选项 / 未知方面 fail-loud 抛错", () => {
    expect(() => reviewNextFromChoice("自造选项")).toThrow(/自造选项/);
    expect(() => reviewDimensionValue("不存在的方面")).toThrow(/未知的评审方面文案/);
    expect(() => reviewNextFromDimensionLabels([])).toThrow(/零命中/);
  });

  it("specTitleOf 查不到标题时回退锚 slug", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.DECLINE] } });
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, { slug: "ghost-slug" });
    expect(t.requests[0]!.question).toContain("ghost-slug");
  });
});

describe("批准阶段问题", () => {
  const ctx = { slug: FIXTURE_SLUG, tierHasUiOrApi: true };

  it("题干含夹具标题且等于占位填入结果", async () => {
    const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_OPTIONS.AUTO] } });
    await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests).toHaveLength(1);
    expect(t.requests[0]!.question).toContain(FIXTURE_TITLE);
    expect(t.requests[0]!.question).toBe(fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, FIXTURE_TITLE));
  });

  it("为单选，三个选项文案逐字固定", async () => {
    const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_OPTIONS.DECLINE] } });
    await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests[0]!.multiSelect).not.toBe(true);
    expect(labelsOf(t.requests[0]!)).toEqual(DESIGN_PROCEED_LABELS);
  });

  it("三个选项文案不随 spec 的 tier 变化", async () => {
    const tiers = [true, false];
    const optionSets = [];
    for (const tierHasUiOrApi of tiers) {
      const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_OPTIONS.DECLINE] } });
      await askDesignStageQuestion({ ask: t.ask, specTitleOf }, { ...ctx, tierHasUiOrApi });
      optionSets.push(labelsOf(t.requests[0]!));
    }
    expect(optionSets).toHaveLength(tiers.length);
    for (const labels of optionSets) expect(labels).toEqual(DESIGN_PROCEED_LABELS);
  });

  it("选项 → { proceed, scope } 映射（自由输入不 proceed，进 note）", () => {
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.AUTO)).toEqual({ design: { proceed: true, scope: "auto" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DOC_ONLY)).toEqual({ design: { proceed: true, scope: "doc-only" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DECLINE)).toEqual({ design: { proceed: false, scope: "auto" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.OTHER, "只补 wireframe")).toEqual({ // OTHER = 自由输入映射键（题面不提供）

      design: { proceed: false, scope: "auto", note: "只补 wireframe" },
    });
    expect(() => designNextFromChoice("自造选项")).toThrow(/自造选项/);
  });

  it("按题面文案作答可收束为 next（第二项 → doc-only）", async () => {
    const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_LABELS[1]] } });
    expect(await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx)).toEqual({
      design: { proceed: true, scope: "doc-only" },
    });
  });

  it("用户跳过未作答：抛 StageQuestionUnanswered；自由输入进 note（proceed=false）", async () => {
    const skipped = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: {} });
    const cause = await askDesignStageQuestion({ ask: skipped.ask, specTitleOf }, ctx).catch((e: unknown) => e);
    expect(isStageQuestionUnanswered(cause)).toBe(true);
    const typed = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [], custom: "只补 wireframe" } });
    expect(await askDesignStageQuestion({ ask: typed.ask, specTitleOf }, ctx)).toEqual({
      design: { proceed: false, scope: "auto", note: "只补 wireframe" },
    });
  });
});

// SpecAskQuestion 的 multiSelect 为可选布尔：缺省单选，置真即多选（官方 AskUserQuestionItem 同形）。
const multiSelectShape: SpecAskQuestion = { id: "probe", question: "q", options: [], multiSelect: true };
void multiSelectShape;
