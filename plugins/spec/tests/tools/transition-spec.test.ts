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
import type { SpecAskFace } from "../../host/faces.js";
import type { SpecToolExecFace } from "../../host/tools/faces.js";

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
