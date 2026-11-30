// exit_spec tool 单测（spec-review-and-design 5.1）——确认分支表驱动夹具（5.1–5.4 共用）：
// 入参面（只有可选 user_granted）、协作态 + 声明 user_granted = 零弹框直接退出、
// 协作态 + 未声明 = 经提问通道发起确认。替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from "vitest";
import { createExitSpecTool, type ExitSpecDeps } from "../../host/tools/exit-spec.js";
import type { SpecToolExecFace } from "../../host/tools/faces.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecAskFace, SpecAskQuestion } from "../../host/faces.js";

const ACTIVE: ForgeSpecState = { active: true, slug: "demo-spec" };
const IDLE: ForgeSpecState = { active: false, slug: null };
const AGREE_LABEL = "退出协作状态";

/** 表驱动夹具（5.1–5.4 共用单源）：替身 sink/agents/pending/ask 全在测试进程内组装 */
export function makeExitSpecFixture(opts: {
  logged?: ForgeSpecState;
  openTurn?: boolean;
  /** ask 替身应答（selected 数组）；缺省 = 同意退出 */
  askSelected?: readonly string[];
  askRejects?: unknown;
} = {}) {
  const session: object = {};
  const appended: { type: string; data: ForgeSpecState }[] = [];
  const askCalls: { questions: readonly SpecAskQuestion[]; agent?: unknown }[] = [];
  const pending = new PendingSpecIntents();
  const deps: ExitSpecDeps = {
    loggedOf: () => opts.logged ?? IDLE,
    intent: {
      sink: { append: (type, data) => appended.push({ type, data }) },
      agents: { turnBoundaryOf: () => ({ openTurnStartSeq: opts.openTurn === true ? 1 : null }) },
      pending,
    },
    ...(opts.askRejects === undefined
      ? {
          ask: {
            ask: (request) => {
              askCalls.push({ questions: request.questions, agent: request.agent });
              return Promise.resolve({ answers: [{ id: request.questions[0]?.id, selected: opts.askSelected ?? [AGREE_LABEL] }] });
            },
          } satisfies SpecAskFace,
        }
      : {
          ask: {
            ask: () => Promise.reject(opts.askRejects),
          } satisfies SpecAskFace,
        }),
  };
  const tool = createExitSpecTool(deps);
  const exec: SpecToolExecFace = { agent: { session: session as never } };
  return {
    session,
    tool,
    exec,
    pending,
    appended,
    askCalls,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  };
}

/** 确认分支表驱动（5.1 本批行；5.2–5.4 后续分支行追加进同表） */
const CONFIRM_CASES = [
  {
    name: "AC2 协作态 + 声明 user_granted: 不弹确认、立即写退出事件，输出 active:false/exited:true",
    args: { user_granted: true },
    logged: ACTIVE,
    expectAsk: 0,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: "AC2 协作态 + 声明 user_granted + 回合开启: 零弹框、挂起意图入槽（不落事件）",
    args: { user_granted: true },
    logged: ACTIVE,
    openTurn: true,
    expectAsk: 0,
    expectEvent: false,
    expectPending: true,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: "AC3 协作态 + 未声明: 经提问通道发起确认（退出语义写明），同意后写入",
    args: {},
    logged: ACTIVE,
    expectAsk: 1,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: "AC3 user_granted: false 视同未声明——仍走提问通道",
    args: { user_granted: false },
    logged: ACTIVE,
    expectAsk: 1,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
];

describe("exit_spec（5.1 确认分支——表驱动）", () => {
  it("入参面：只有可选 user_granted 一个参数（无 required）", () => {
    const f = makeExitSpecFixture();
    expect(Object.keys(f.tool.parameters.properties)).toEqual(["user_granted"]);
    expect(f.tool.parameters.required).toBeUndefined();
    expect(f.tool.name).toBe("exit_spec");
  });

  it("输出 schema：成功支顶层 additionalProperties:false，required = [ok, active, exited]", () => {
    const f = makeExitSpecFixture();
    const success = (f.tool.output.schema as { oneOf: [Record<string, unknown>] }).oneOf[0];
    expect(success.additionalProperties).toBe(false);
    expect(success.required).toEqual(["ok", "active", "exited"]);
    expect(Object.keys(success.properties as object)).toEqual(["ok", "active", "exited"]);
  });

  for (const row of CONFIRM_CASES) {
    it(row.name, async () => {
      const f = makeExitSpecFixture({ logged: row.logged, openTurn: row.openTurn });
      const result = (await f.run(row.args)) as Record<string, unknown>;
      expect(result).toEqual(row.result);
      expect(f.askCalls).toHaveLength(row.expectAsk);
      expect(f.appended).toHaveLength(row.expectEvent ? 1 : 0);
      if (row.expectEvent) {
        expect(f.appended[0]).toEqual({ type: "forge/spec", data: { active: false, slug: null } });
      }
      expect(f.pending.get(f.session)?.active).toBe(row.expectPending ? false : undefined);
    });
  }

  it("AC3 确认问询载荷：单问询、写明退出协作状态、双选项含同意退出", async () => {
    const f = makeExitSpecFixture({ logged: ACTIVE });
    await f.run({});
    expect(f.askCalls).toHaveLength(1);
    const qs = f.askCalls[0].questions;
    expect(qs).toHaveLength(1);
    expect(qs[0].question).toContain("退出");
    expect(qs[0].options.map((o) => o.label)).toContain(AGREE_LABEL);
    // 提问通道经 exec.agent 携带（活根定向——官方 ask 契约）
    expect(f.askCalls[0].agent).toBeDefined();
  });
});
