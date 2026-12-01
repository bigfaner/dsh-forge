// transition_spec 非协作路径零差异钉（roadmap-prompt-and-review-hint §二 五、范围）：
// 会话不处于协作状态且未声明 user_granted 时——不发起任何提问、流转成功、回执文本钉住
// 字面量「spec transitioned: <slug> → [<状态>]」、成功输出的键集合恰为 spec（零 next 键）。
// 另钉会话上下文缺席分支：拒绝，码为 ERR_SPEC_SESSION_ABSENT（照 exit_spec，单点复用）。
// 单元级：specs 服务与协作缝全部以进程内替身注入，替身仅在测试侧组合根装配。
import { describe, expect, it } from "vitest";
import { createTransitionSpecTool } from "../../host/tools/transition-spec.js";
import type { SpecRow, SpecStatus } from "../../host/db/row-types.js";
import { initForgeSpecState } from "../../host/collab/projection.js";
import type { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecAskFace, SpecAskQuestion } from "../../host/faces.js";
import type { SpecToolExecFace } from "../../host/tools/faces.js";
import {
  AskCancelledStub,
  REVIEW_AUTO_ANSWER,
  TRANSITION_AGREE_LABEL,
  makeTransitionSpecFixture,
} from "./exit-spec.test.js";

const CWD = "Z:\\probe\\project";

/** 目标行替身（draft 流转到 awaiting_approval 的两端各一行） */
function rowOf(status: SpecStatus): SpecRow {
  return {
    id: "row-1",
    slug: "probe",
    title: "探针",
    specStatus: status,
    tiers: [],
    projectKey: "pk",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

/** specs 服务替身：getSpec 返回 draft 行，transitionSpec 落到目标状态并记录调用 */
function makeSpecsService(to: SpecStatus) {
  const calls: { slug: string; to: SpecStatus }[] = [];
  return {
    calls,
    getSpec() {
      return { spec: rowOf("draft") };
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to });
      return rowOf(to);
    },
  };
}

/** 提问通道替身：只记录提问次数——非协作路径断言「零提问」的靶 */
function makeAskFace() {
  const asked: unknown[] = [];
  const face: SpecAskFace = {
    ask: async (request: unknown) => {
      asked.push(request);
      throw new Error("非协作路径不应发起提问");
    },
  };
  return { face, asked };
}

/** 协作缝替身：投影折叠态恒为非协作（pending 单槽空 + loggedOf 返回初始态） */
function inactiveCollabDeps(ask: SpecAskFace) {
  const pending: PendingSpecIntents = { get: () => undefined } as unknown as PendingSpecIntents;
  return {
    pending,
    loggedOf: () => initForgeSpecState(),
    askOf: () => ask,
  };
}

function makeExec(): SpecToolExecFace {
  return { agent: { session: { header: { cwd: CWD } } } };
}

describe("transition_spec 非协作路径零差异", () => {
  it("未处于协作状态且未声明 user_granted：不发起任何提问，流转成功", async () => {
    const ask = makeAskFace();
    const specs = makeSpecsService("awaiting_approval");
    const tool = createTransitionSpecTool({
      specs: specs as never,
      collab: inactiveCollabDeps(ask.face),
    });

    const result = (await tool.execute(
      { slug: "probe", to: "awaiting_approval" },
      makeExec(),
    )) as { spec: SpecRow };

    expect(ask.asked.length).toBe(0);
    expect(specs.calls).toEqual([{ slug: "probe", to: "awaiting_approval" }]);
    expect(result.spec.specStatus).toBe("awaiting_approval");
  });

  it("回执文本钉住字面量「spec transitioned: <slug> → [<状态>]」，且不出现 next", async () => {
    const ask = makeAskFace();
    const tool = createTransitionSpecTool({
      specs: makeSpecsService("awaiting_approval") as never,
      collab: inactiveCollabDeps(ask.face),
    });

    const result = (await tool.execute(
      { slug: "probe", to: "awaiting_approval" },
      makeExec(),
    )) as { spec: SpecRow };
    const [block] = tool.output.render({}, result);

    expect(block?.text).toContain("spec transitioned: probe → [awaiting_approval]");
    expect(block?.text).not.toContain("next");
  });

  it("成功输出的键集合恰为 spec（零 next 键）", async () => {
    const ask = makeAskFace();
    const tool = createTransitionSpecTool({
      specs: makeSpecsService("approved") as never,
      collab: inactiveCollabDeps(ask.face),
    });

    const result = (await tool.execute(
      { slug: "probe", to: "approved" },
      makeExec(),
    )) as Record<string, unknown>;

    expect(Object.keys(result).sort()).toEqual(["spec"]);
  });

  it("会话上下文缺席：拒绝，码为 ERR_SPEC_SESSION_ABSENT", async () => {
    const ask = makeAskFace();
    const specs = makeSpecsService("awaiting_approval");
    const tool = createTransitionSpecTool({
      specs: specs as never,
      collab: inactiveCollabDeps(ask.face),
    });

    const cause = await tool.execute(
      { slug: "probe", to: "awaiting_approval" },
      {} as SpecToolExecFace,
    ).catch((e: unknown) => e);

    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toContain("ERR_SPEC_SESSION_ABSENT");
    expect(ask.asked.length).toBe(0);
    expect(specs.calls).toEqual([]); // 拒绝前置——零流转副作用
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 阶段问题的发起条件（roadmap-prompt-and-review-hint §二）：先流转确认、后阶段问题，
// 两次先后独立；声明 user_granted 只跳过第一次。断言提问调用次数与内容——由题干常量
// （stage-questions 单点导出）区分是哪一次提问。
// ─────────────────────────────────────────────────────────────────────────────

import {
  DESIGN_PROCEED_QUESTION_ID,
  REVIEW_DISPATCH_QUESTION_ID,
  REVIEW_DIMENSIONS_QUESTION_ID,
  DESIGN_AUTO_LABEL_WITHOUT_TIER,
  DESIGN_PROCEED_OPTIONS,
  REVIEW_DISPATCH_OPTIONS,
  fillSpecTitle,
  DESIGN_PROCEED_QUESTION_TEMPLATE,
  REVIEW_DISPATCH_QUESTION_TEMPLATE,
} from "../../host/collab/stage-questions.js";
import type { TransitionSpecCollabDeps } from "../../host/tools/transition-spec.js";

/** 批准阶段问题自动应答（范围 auto——确认同意后第二次提问的回放项） */
const DESIGN_AUTO_ANSWER = {
  answers: [{ id: "forge-spec-design-proceed", selected: ["做设计，范围按 tier 自动确定（推荐）"] }],
};

describe("transition_spec 阶段问题的发起条件", () => {
  it("送审流转：流转确认同意后发起阶段问题（是否派专家评审），next 携带 review 裁决", async () => {
    const f = makeTransitionSpecFixture({
      from: "draft",
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }, REVIEW_AUTO_ANSWER],
    });
    const result = (await f.run({ slug: "probe", to: "awaiting_approval" })) as { next: unknown };

    expect(f.askCalls).toHaveLength(2); // 第一次流转确认 + 第二次阶段问题
    // 题干常量区分：第二次提问 = 送审阶段问题（是否派专家评审）
    expect(f.askCalls[1]?.questions[0]?.id).toBe(REVIEW_DISPATCH_QUESTION_ID);
    expect(f.askCalls[1]?.questions[0]?.question).toBe(fillSpecTitle(REVIEW_DISPATCH_QUESTION_TEMPLATE, "probe"));
    expect(result.next).toEqual({ review: { dispatch: true, dimensions: "auto" } });
    expect(f.specs.calls).toHaveLength(1);
  });

  it("批准流转：流转确认同意后发起阶段问题（是否做设计），next 携带 design 裁决", async () => {
    const f = makeTransitionSpecFixture({
      from: "awaiting_approval",
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }, DESIGN_AUTO_ANSWER],
    });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

    expect(f.askCalls).toHaveLength(2);
    // 题干常量区分：第二次提问 = 批准阶段问题（是否做设计）
    expect(f.askCalls[1]?.questions[0]?.id).toBe(DESIGN_PROCEED_QUESTION_ID);
    expect(f.askCalls[1]?.questions[0]?.question).toBe(fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, "probe"));
    expect(result.next).toEqual({ design: { proceed: true, scope: "auto" } });
    expect(f.specs.calls).toEqual([{ slug: "probe", to: "approved" }]);
  });

  it("声明 user_granted：跳过流转确认（零确认弹框），但目标状态带阶段问题时仍发起阶段问题", async () => {
    const f = makeTransitionSpecFixture({ from: "awaiting_approval", answers: [DESIGN_AUTO_ANSWER] });
    const result = (await f.run({ slug: "probe", to: "approved", user_granted: true })) as { next: unknown };

    expect(f.askCalls).toHaveLength(1); // 仅阶段问题，无流转确认
    expect(f.askCalls[0]?.questions[0]?.id).toBe(DESIGN_PROCEED_QUESTION_ID);
    expect(f.askCalls[0]?.questions[0]?.question).toBe(fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, "probe"));
    expect(result.next).toEqual({ design: { proceed: true, scope: "auto" } });
    expect(f.specs.calls).toEqual([{ slug: "probe", to: "approved" }]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 流转确认分支（roadmap-prompt-and-review-hint §二——并入 exit-spec.test.ts 的表驱动
// 确认夹具）：协作态且未声明 user_granted 时发起流转确认（文案写明起点→目标，断言落在
// ask 调用入参上）；拒绝 = ERR_SPEC_TRANSITION_DECLINED；取消 = concludeTurn 结束回合
// 交还用户、不流转（concludeTurn 缺席时经诊断缝 warn 留痕）。
// ─────────────────────────────────────────────────────────────────────────────

/** 确认分支表驱动行 */
interface ConfirmRow {
  name: string;
  args: Record<string, unknown>;
  /** ask 预置应答队列（缺省 = 确认同意 + 送审 auto） */
  answers?: readonly unknown[];
  askRejects?: unknown;
  withConcludeTurn?: boolean;
  expectAsk: number;
  /** 期望拒绝的错误码（设置 = 该行断言 rejects.toThrow） */
  error?: string;
  /** true = 期望 concludeTurn 收束回合（取消分支） */
  expectConclude?: boolean;
  /** true = 期望流转落库（transitionSpec 被调用） */
  expectTransition?: boolean;
  /** true = 期望诊断缝 warn 留痕（取消命中但 concludeTurn 缺席） */
  expectDiagWarn?: boolean;
}

const CONFIRM_CASES: ConfirmRow[] = [
  {
    name: "AC1 协作态 + 未声明 user_granted: 先流转确认再阶段问题，同意后流转且 next 携带裁决",
    args: { slug: "probe", to: "awaiting_approval" },
    answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }, REVIEW_AUTO_ANSWER],
    expectAsk: 2,
    expectTransition: true,
  },
  {
    name: "AC1 声明 user_granted: true 跳过流转确认（零确认弹框），阶段问题照常发起",
    args: { slug: "probe", to: "awaiting_approval", user_granted: true },
    answers: [REVIEW_AUTO_ANSWER],
    expectAsk: 1,
    expectTransition: true,
  },
  {
    name: "AC2 确认被拒绝（留在当前状态）: 拒绝且码为 ERR_SPEC_TRANSITION_DECLINED，零流转",
    args: { slug: "probe", to: "awaiting_approval" },
    answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: ["留在当前状态"] }] }],
    expectAsk: 1,
    error: "ERR_SPEC_TRANSITION_DECLINED",
    expectTransition: false,
  },
  {
    name: "AC3 确认被取消: concludeTurn() 结束回合交还用户，不流转",
    args: { slug: "probe", to: "awaiting_approval" },
    askRejects: new AskCancelledStub(),
    expectAsk: 1,
    expectConclude: true,
    expectTransition: false,
  },
  {
    name: "AC3 取消 + exec.concludeTurn 缺席: 判别仍命中、零流转，经诊断缝 warn 留痕",
    args: { slug: "probe", to: "awaiting_approval" },
    askRejects: new AskCancelledStub(),
    withConcludeTurn: false,
    expectAsk: 1,
    expectTransition: false,
    expectDiagWarn: true,
  },
];

describe("transition_spec 流转确认（表驱动）", () => {
  for (const row of CONFIRM_CASES) {
    it(row.name, async () => {
      const f = makeTransitionSpecFixture({ answers: row.answers, askRejects: row.askRejects, withConcludeTurn: row.withConcludeTurn });
      if (row.error !== undefined) {
        await expect(f.run(row.args)).rejects.toThrow(row.error);
      } else {
        await expect(f.run(row.args)).resolves.toBeDefined();
      }
      expect(f.askCalls).toHaveLength(row.expectAsk);
      expect(f.specs.calls).toHaveLength(row.expectTransition === true ? 1 : 0);
      expect(f.concludeTurnCalls).toHaveLength(row.expectConclude === true ? 1 : 0);
      expect(f.diagCalls).toHaveLength(row.expectDiagWarn === true ? 1 : 0);
      if (row.expectDiagWarn === true) expect(f.diagCalls[0]?.level).toBe("warn");
    });
  }

  it("AC1 确认问询载荷：文案写明起点状态与目标状态（断言落在 ask 调用入参上）", async () => {
    const f = makeTransitionSpecFixture({
      from: "draft",
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }, REVIEW_AUTO_ANSWER],
    });
    await f.run({ slug: "probe", to: "awaiting_approval" });
    expect(f.askCalls).toHaveLength(2);
    const confirm = f.askCalls[0];
    // 断言落在 ask 调用入参上：问询正文写明「从 <起点> 流转到 <目标>」
    expect(confirm.questions[0]?.question).toContain("从 draft 流转到 awaiting_approval");
    expect(confirm.questions[0]?.options.map((o) => o.label)).toContain(TRANSITION_AGREE_LABEL);
    // 提问通道经 exec.agent 携带（活根定向——官方 ask 契约）
    expect(confirm.agent).toBeDefined();
  });

  it("AC3 取消路径回读不变行：输出为流转前快照（next: null）且零流转副作用", async () => {
    const f = makeTransitionSpecFixture({ askRejects: new AskCancelledStub() });
    const result = (await f.run({ slug: "probe", to: "awaiting_approval" })) as { spec: SpecRow; next: unknown };
    expect(result.next).toBeNull();
    expect(result.spec.specStatus).toBe("draft"); // 流转前快照，未落目标状态
    expect(f.specs.calls).toEqual([]);
    expect(f.concludeTurnCalls).toHaveLength(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 阶段问题作答 → next 的映射（roadmap-prompt-and-review-hint §二 题表——3.2）：
// 经 2.5 常量模块取值（stage-questions 单点映射），在 transition_spec 工具面上表驱动钉住
// 送审四行 → next.review 与批准四行 → next.design；另钉 tier 文案变体——spec 的 tier
// 既不含 ui 也不含 api 时，批准推荐项文案为「做设计，只出设计正文」。
// ─────────────────────────────────────────────────────────────────────────────

/** 送审表驱动行：第一问 selected（+ 可选的维度第二问回放 / 自由输入 custom）→ 期望 next.review */
const REVIEW_MAPPING_ROWS: readonly {
  name: string;
  selected: readonly string[];
  followUp?: { selected: readonly string[] };
  custom?: string;
  expected: { review: { dispatch: boolean; dimensions: "auto" | readonly string[]; note?: string } };
}[] = [
  {
    name: "推荐：dispatch=true 且 dimensions=auto",
    selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
    expected: { review: { dispatch: true, dimensions: "auto" } },
  },
  {
    name: "指定维度：追问多选，dimensions 落所勾选项的取值数组",
    selected: [REVIEW_DISPATCH_OPTIONS.SPECIFY],
    followUp: { selected: ["架构与设计", "可测试性"] },
    expected: { review: { dispatch: true, dimensions: ["architecture-and-design", "testability"] } },
  },
  {
    name: "不派：dispatch=false",
    selected: [REVIEW_DISPATCH_OPTIONS.DECLINE],
    expected: { review: { dispatch: false, dimensions: "auto" } },
  },
  {
    name: "自由输入（官方单选 custom 覆盖选项）进 note",
    selected: [],
    custom: "先自查一轮再说",
    expected: { review: { dispatch: false, dimensions: "auto", note: "先自查一轮再说" } },
  },
];

describe("transition_spec 阶段问询未作答（bug 14031719）", () => {
  const UNANSWERED = { answers: [{ id: REVIEW_DISPATCH_QUESTION_ID, selected: [] }] }; // 官方「跳过」应答形状

  it("draft→awaiting_approval（user_granted）阶段问询被跳过：不报「应答非单选」，不流转，next=null，收束回合，notice 指明去弹框单选", async () => {
    const f = makeTransitionSpecFixture({ from: "draft", answers: [UNANSWERED] });
    const result = (await f.run({ slug: "probe", to: "awaiting_approval", user_granted: true })) as {
      spec: SpecRow;
      next: unknown;
      notice?: string;
    };
    expect(result.next).toBeNull();
    expect(result.spec.specStatus).toBe("draft");
    expect(result.notice).toContain("单选");
    expect(f.specs.calls).toEqual([]);
    expect(f.concludeTurnCalls).toHaveLength(1);
    const [block] = f.tool.output.render({}, result);
    expect(block?.text).toContain("未流转");
    expect(block?.text).not.toContain("spec transitioned");
  });

  it("awaiting_approval→approved 阶段问询被跳过：同样不流转不报错", async () => {
    const f = makeTransitionSpecFixture({
      from: "awaiting_approval",
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }, { answers: [{ id: DESIGN_PROCEED_QUESTION_ID, selected: [] }] }],
    });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };
    expect(result.next).toBeNull();
    expect(f.specs.calls).toEqual([]);
    expect(f.concludeTurnCalls).toHaveLength(1);
  });
});

describe("transition_spec 送审作答 → next.review 映射（表驱动，四行）", () => {
  for (const row of REVIEW_MAPPING_ROWS) {
    it(row.name, async () => {
      const answers: unknown[] = [
        { answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] },
        { answers: [{ id: REVIEW_DISPATCH_QUESTION_ID, selected: row.selected, ...(row.custom !== undefined ? { custom: row.custom } : {}) }] },
      ];
      if (row.followUp !== undefined) {
        answers.push({ answers: [{ id: REVIEW_DIMENSIONS_QUESTION_ID, selected: row.followUp.selected }] });
      }
      const f = makeTransitionSpecFixture({ from: "draft", answers });
      const result = (await f.run({ slug: "probe", to: "awaiting_approval" })) as { next: unknown };

      expect(result.next).toEqual(row.expected);
      expect(f.specs.calls).toEqual([{ slug: "probe", to: "awaiting_approval" }]); // 映射不阻流转
    });
  }
});

/** 批准表驱动行：问 selected（+ 可选自由输入 custom）→ 期望 next.design */
const DESIGN_MAPPING_ROWS: readonly {
  name: string;
  selected: readonly string[];
  custom?: string;
  expected: { design: { proceed: boolean; scope: "auto" | "doc-only"; note?: string } };
}[] = [
  {
    name: "推荐：proceed=true 且 scope=auto",
    selected: [DESIGN_PROCEED_OPTIONS.AUTO],
    expected: { design: { proceed: true, scope: "auto" } },
  },
  {
    name: "只做部分：scope=doc-only",
    selected: [DESIGN_PROCEED_OPTIONS.DOC_ONLY],
    expected: { design: { proceed: true, scope: "doc-only" } },
  },
  {
    name: "不做设计：proceed=false",
    selected: [DESIGN_PROCEED_OPTIONS.DECLINE],
    expected: { design: { proceed: false, scope: "auto" } },
  },
  {
    name: "自由输入（官方单选 custom 覆盖选项）进 note",
    selected: [],
    custom: "先拆解，设计缓一缓",
    expected: { design: { proceed: false, scope: "auto", note: "先拆解，设计缓一缓" } },
  },
];

describe("transition_spec 批准作答 → next.design 映射（表驱动，四行）", () => {
  for (const row of DESIGN_MAPPING_ROWS) {
    it(row.name, async () => {
      const f = makeTransitionSpecFixture({
        from: "awaiting_approval",
        answers: [
          { answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] },
          { answers: [{ id: DESIGN_PROCEED_QUESTION_ID, selected: row.selected, ...(row.custom !== undefined ? { custom: row.custom } : {}) }] },
        ],
      });
      const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

      expect(result.next).toEqual(row.expected);
      expect(f.specs.calls).toEqual([{ slug: "probe", to: "approved" }]); // 映射不阻流转
    });
  }
});

// ── tier 文案变体（3.2）：推荐项文案由 specInfoOf 的 tierHasUiOrApi 决定，取值映射不变 ──

/**
 * tier 变体局部夹具：与共享夹具 makeTransitionSpecFixture 同构，但支持注入 specInfoOf
 * （共享夹具不含该缝，且不在本任务改动范围内——替身仅在测试侧组合根装配）。
 */
function makeTierStageFixture(opts: {
  specInfo?: { title: string; tierHasUiOrApi: boolean };
  answers?: readonly unknown[];
} = {}) {
  const askCalls: { questions: readonly SpecAskQuestion[] }[] = [];
  const answerQueue = [...(opts.answers ?? [])];
  const calls: { slug: string; to: SpecStatus }[] = [];
  const collab: TransitionSpecCollabDeps = {
    pending: { get: () => undefined } as unknown as PendingSpecIntents,
    loggedOf: () => ({ active: true, slug: "probe" }),
    askOf: () =>
      ({
        ask: async (request: { questions: readonly SpecAskQuestion[] }) => {
          askCalls.push({ questions: request.questions });
          const answer = answerQueue.shift();
          if (answer === undefined) throw new Error(`ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`);
          return answer;
        },
      }) satisfies SpecAskFace,
    ...(opts.specInfo !== undefined ? { specInfoOf: () => opts.specInfo } : {}),
  };
  const specs = {
    calls,
    getSpec() {
      return { spec: rowOf("awaiting_approval") };
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to });
      return rowOf(i.to);
    },
  };
  const tool = createTransitionSpecTool({ specs: specs as never, collab });
  const exec = { agent: { session: { header: { cwd: CWD } } } } as unknown as SpecToolExecFace;
  return { tool, askCalls, run: (args: unknown) => tool.execute(args, exec) as Promise<unknown> };
}

function designStageAnswers(firstSelected: readonly string[], custom?: string): readonly unknown[] {
  return [
    { answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] },
    { answers: [{ id: DESIGN_PROCEED_QUESTION_ID, selected: firstSelected, ...(custom !== undefined ? { custom } : {}) }] },
  ];
}

describe("transition_spec 批准推荐项文案的 tier 变体", () => {
  it("tier 含 ui 或 api：推荐项文案为「做设计，范围按 tier 自动确定（推荐）」，取值 proceed=true scope=auto", async () => {
    const f = makeTierStageFixture({
      specInfo: { title: "探针", tierHasUiOrApi: true },
      answers: designStageAnswers([DESIGN_PROCEED_OPTIONS.AUTO]),
    });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

    expect(f.askCalls[1]?.questions[0]?.options[0]?.label).toBe(DESIGN_PROCEED_OPTIONS.AUTO);
    expect(result.next).toEqual({ design: { proceed: true, scope: "auto" } });
  });

  it("tier 既不含 ui 也不含 api：推荐项文案为「做设计，只出设计正文」，取值映射不变", async () => {
    const f = makeTierStageFixture({
      specInfo: { title: "探针", tierHasUiOrApi: false },
      answers: designStageAnswers([DESIGN_AUTO_LABEL_WITHOUT_TIER]),
    });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

    expect(f.askCalls[1]?.questions[0]?.options[0]?.label).toBe(DESIGN_AUTO_LABEL_WITHOUT_TIER);
    expect(result.next).toEqual({ design: { proceed: true, scope: "auto" } });
  });

  it("specInfoOf 缺席：回退为无 tier 形态（推荐项文案同「做设计，只出设计正文」）", async () => {
    const f = makeTierStageFixture({ answers: designStageAnswers([DESIGN_AUTO_LABEL_WITHOUT_TIER]) });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

    expect(f.askCalls[1]?.questions[0]?.options[0]?.label).toBe(DESIGN_AUTO_LABEL_WITHOUT_TIER);
    expect(result.next).toEqual({ design: { proceed: true, scope: "auto" } });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 收口（3.3）：驳回（awaiting_approval → draft）与退回（awaiting_acceptance → in_progress）
// 不带阶段问题——流转确认照常发起，阶段问题零发起，输出 next 为 null；阶段问题（第二次
// 提问）被取消时与第一次取消同处理——concludeTurn 结束回合交还用户，不流转；输出 schema
// 成功支显式声明可为 null 的 next 字段（nullable 写法照 enter_spec 的 slug 先例）。
// ─────────────────────────────────────────────────────────────────────────────

/** 无阶段问题边表驱动行：流转确认应答 + 期望目标状态 */
const NON_STAGE_EDGES: readonly { name: string; from: SpecStatus; to: SpecStatus }[] = [
  { name: "驳回（awaiting_approval → draft）", from: "awaiting_approval", to: "draft" },
  { name: "退回（awaiting_acceptance → in_progress）", from: "awaiting_acceptance", to: "in_progress" },
];

describe("transition_spec 驳回与退回流转不发起阶段问题", () => {
  for (const row of NON_STAGE_EDGES) {
    it(`${row.name}：仅流转确认一次提问，流转成功且 next 为 null`, async () => {
      const f = makeTransitionSpecFixture({
        from: row.from,
        answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }],
      });
      const result = (await f.run({ slug: "probe", to: row.to })) as { spec: SpecRow; next: unknown };

      expect(f.askCalls).toHaveLength(1); // 仅流转确认，零阶段问题
      expect(f.specs.calls).toEqual([{ slug: "probe", to: row.to }]);
      expect(result.next).toBeNull();
      expect(result.spec.specStatus).toBe(row.to);
    });

    it(`${row.name}：声明 user_granted 零提问，next 仍为 null`, async () => {
      const f = makeTransitionSpecFixture({ from: row.from });
      const result = (await f.run({ slug: "probe", to: row.to, user_granted: true })) as { next: unknown };

      expect(f.askCalls).toHaveLength(0);
      expect(f.specs.calls).toEqual([{ slug: "probe", to: row.to }]);
      expect(result.next).toBeNull();
    });
  }
});

/**
 * 第二次提问取消的局部夹具：与共享夹具同构，但取消按提问序号命中（第 rejectAt 次 ask
 * 抛 AskCancelledStub，之前的次序按 answers 队列回放）——共享夹具的 askRejects 是全量
 * 拒绝，命中不了「第二次才取消」的时序；替身仅在测试侧组合根装配。
 */
function makeStageCancelFixture(opts: { from: SpecStatus; rejectAt: number; answers?: readonly unknown[] }) {
  const askCalls: { questions: readonly SpecAskQuestion[] }[] = [];
  const concludeTurnCalls: number[] = [];
  const answerQueue = [...(opts.answers ?? [])];
  const collab: TransitionSpecCollabDeps = {
    pending: { get: () => undefined } as unknown as PendingSpecIntents,
    loggedOf: () => ({ active: true, slug: "probe" }),
    askOf: () =>
      ({
        ask: async (request: { questions: readonly SpecAskQuestion[] }) => {
          askCalls.push({ questions: request.questions });
          if (askCalls.length === opts.rejectAt) throw new AskCancelledStub();
          const answer = answerQueue.shift();
          if (answer === undefined) throw new Error(`ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`);
          return answer;
        },
      }) satisfies SpecAskFace,
  };
  const specs = {
    calls: [] as { slug: string; to: SpecStatus }[],
    getSpec() {
      return { spec: rowOf(opts.from) };
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      specs.calls.push({ slug: i.slug, to: i.to });
      return rowOf(i.to);
    },
  };
  const tool = createTransitionSpecTool({ specs: specs as never, collab });
  const exec = {
    agent: { session: { header: { cwd: CWD } } },
    concludeTurn: () => concludeTurnCalls.push(1),
  } as unknown as SpecToolExecFace;
  return { tool, specs, askCalls, concludeTurnCalls, run: (args: unknown) => tool.execute(args, exec) as Promise<unknown> };
}

describe("transition_spec 阶段问题被取消：结束回合并交还用户，不流转", () => {
  it("第二次提问（送审阶段问题）取消：与第一次取消同处理——concludeTurn 收束、零流转、next 为 null", async () => {
    const f = makeStageCancelFixture({
      from: "draft",
      rejectAt: 2,
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }],
    });
    const result = (await f.run({ slug: "probe", to: "awaiting_approval" })) as { spec: SpecRow; next: unknown };

    expect(f.askCalls).toHaveLength(2); // 确认成功 + 阶段问题取消
    expect(f.concludeTurnCalls).toHaveLength(1);
    expect(f.specs.calls).toEqual([]); // 零流转副作用
    expect(result.next).toBeNull();
    expect(result.spec.specStatus).toBe("draft"); // 回读流转前快照
  });

  it("第二次提问（批准阶段问题）取消：concludeTurn 收束、零流转", async () => {
    const f = makeStageCancelFixture({
      from: "awaiting_approval",
      rejectAt: 2,
      answers: [{ answers: [{ id: "forge-transition-spec-confirm", selected: [TRANSITION_AGREE_LABEL] }] }],
    });
    const result = (await f.run({ slug: "probe", to: "approved" })) as { next: unknown };

    expect(f.concludeTurnCalls).toHaveLength(1);
    expect(f.specs.calls).toEqual([]);
    expect(result.next).toBeNull();
  });
});

describe("transition_spec 输出 schema：成功支显式声明可为 null 的 next 字段", () => {
  it("next 走 enter_spec slug 先例的 oneOf 双支——object 支 + null 支，properties 显式声明", async () => {
    const tool = createTransitionSpecTool({ specs: makeSpecsService("draft") as never });
    // withFailureVariant 老式写法：output.schema = { oneOf: [成功支, 失败支] }，取成功支
    const schema = tool.output.schema as {
      oneOf: readonly [{ properties: { next?: { oneOf?: readonly { type?: string }[] } } }, unknown];
    };
    const success = schema.oneOf[0];

    const next = success.properties.next;
    expect(next).toBeDefined(); // additionalProperties: false 下必须显式声明
    const branches = next?.oneOf?.map((b) => b.type);
    expect(branches).toContain("object");
    expect(branches).toContain("null");
  });
});
