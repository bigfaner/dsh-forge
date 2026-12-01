// 阶段问题模板与取值映射契约（roadmap-prompt-and-review-hint §二/§三）。
// 三段组合：题干常量 typeof string；执行后 ask 调用入参的题干 = fillSpecTitle(常量, 夹具
// 标题)；夹具 specTitleOf 替身返回固定标题，题干含该标题。取值映射逐选项表驱动核对。
// 替身（fake ask face + 固定标题查询缝）仅在测试侧组合根注入。
import { describe, expect, it } from "vitest";
import {
  DESIGN_AUTO_LABEL_WITHOUT_TIER,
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
import type { SpecAskFace } from "../../host/faces.js";

const FIXTURE_TITLE = "登录失效修复";
const FIXTURE_SLUG = "login-expiry-fix";

/** 夹具 spec 标题查询替身：返回固定标题（生产为程序内 spec 表现查）。 */
const specTitleOf = (slug: string): string | undefined => (slug === FIXTURE_SLUG ? FIXTURE_TITLE : undefined);

/** fake ask face：记录每次 ask 入参，按问询 id 回放预置应答。 */
function fakeAsk(byId: Record<string, { selected?: string[]; custom?: string }>): {
  ask: SpecAskFace;
  requests: { id: string; question: string; options: readonly { label: string }[] }[];
} {
  const requests: { id: string; question: string; options: readonly { label: string }[] }[] = [];
  const ask: SpecAskFace = {
    async ask(request) {
      const q = request.questions[0]!;
      requests.push({ id: q.id, question: q.question, options: q.options });
      const canned = byId[q.id];
      return { answers: [{ id: q.id, selected: canned?.selected, custom: canned?.custom }] };
    },
  };
  return { ask, requests };
}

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

  it("选「我来指定维度」追问维度多选题（题干 = 维度常量，四维度选项）", async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.SPECIFY] },
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: ["架构与设计", "可测试性"] },
    });
    const next = await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests).toHaveLength(2);
    expect(t.requests[1]!.question).toBe(REVIEW_DIMENSIONS_QUESTION);
    expect(t.requests[1]!.options.map((o) => o.label)).toEqual(REVIEW_DIMENSIONS.map((d) => d.label));
    expect(next).toEqual({ review: { dispatch: true, dimensions: ["architecture-and-design", "testability"] } });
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

  it("题面只给可作答的单选项——不提供「其他（自由输入）」项（自由输入由官方弹框自带）", async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_OPTIONS.AUTO] } });
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests[0]!.options.map((o) => o.label)).toEqual([
      REVIEW_DISPATCH_OPTIONS.AUTO,
      REVIEW_DISPATCH_OPTIONS.SPECIFY,
      REVIEW_DISPATCH_OPTIONS.DECLINE,
    ]);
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

  it("「我来指定维度」后维度多选被跳过（零选择）：同样判未作答", async () => {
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

  it("维度多选映射：文案 → 枚举值（单点映射函数同径）", () => {
    const labels = REVIEW_DIMENSIONS.map((d) => d.label);
    expect(reviewNextFromDimensionLabels(labels)).toEqual({
      review: {
        dispatch: true,
        dimensions: REVIEW_DIMENSIONS.map((d) => d.value),
      },
    });
    expect(reviewDimensionValue("自洽性")).toBe("self-consistency");
  });

  it("未知选项 / 未知维度 fail-loud 抛错", () => {
    expect(() => reviewNextFromChoice("自造选项")).toThrow(/自造选项/);
    expect(() => reviewDimensionValue("不存在的维度")).toThrow(/不存在的维度/);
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

  it("选项 → { proceed, scope } 映射（自由输入不 proceed，进 note）", () => {
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.AUTO)).toEqual({ design: { proceed: true, scope: "auto" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DOC_ONLY)).toEqual({ design: { proceed: true, scope: "doc-only" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DECLINE)).toEqual({ design: { proceed: false, scope: "auto" } });
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.OTHER, "只补 wireframe")).toEqual({ // OTHER = 自由输入映射键（题面不提供）

      design: { proceed: false, scope: "auto", note: "只补 wireframe" },
    });
    expect(() => designNextFromChoice("自造选项")).toThrow(/自造选项/);
  });

  it("tier 含 ui/api：推荐项为「范围按 tier 自动确定（推荐）」", async () => {
    const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_OPTIONS.AUTO] } });
    await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx);
    expect(t.requests[0]!.options[0]!.label).toBe(DESIGN_PROCEED_OPTIONS.AUTO);
    // 题面不提供「其他（自由输入）」项
    expect(t.requests[0]!.options.map((o) => o.label)).toEqual([
      DESIGN_PROCEED_OPTIONS.AUTO,
      DESIGN_PROCEED_OPTIONS.DOC_ONLY,
      DESIGN_PROCEED_OPTIONS.DECLINE,
    ]);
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

  it("tier 既不含 ui 也不含 api：推荐项替换为「做设计，只出设计正文」（取值映射不变）", async () => {
    const t = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_AUTO_LABEL_WITHOUT_TIER] } });
    const next = await askDesignStageQuestion({ ask: t.ask, specTitleOf }, { ...ctx, tierHasUiOrApi: false });
    expect(t.requests[0]!.options[0]!.label).toBe(DESIGN_AUTO_LABEL_WITHOUT_TIER);
    expect(next).toEqual({ design: { proceed: true, scope: "auto" } });
  });
});
