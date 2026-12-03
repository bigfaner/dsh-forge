// /forge-schedule 指令测试（forge-schedule-command/3 建链主径 + /4 stop 分支）：
// 指令定义文本 pin（描述 + input.hint 含建链与 stop 示例）、建链径（created 事件 +
// 回执顺序 + agent.steer 排消息）、stop 分支（读缝读编排态 → 未结束写 stopped 事件
// reason=schedule-stopped-by-command；已写过不重复写；无活跃编排回执说明；投影缝
// 缺席 error；零循环停止面触达）、空输入占位回执。
// 替身只落测试目录：session append spy + steer spy + 投影句柄桩。
import { describe, expect, it } from "vitest";
import {
  FORGE_SCHEDULE_COMMAND_NAME,
  FORGE_SCHEDULE_DESCRIPTION,
  FORGE_SCHEDULE_INPUT_HINT,
  FORGE_SCHEDULE_STOP_REASON_BY_COMMAND,
  EMPTY_INPUT_PLACEHOLDER_TEXT,
  EMPTY_SLUGS_REJECTION_TEXT,
  CHAIN_CREATION_SEAM_MISSING_TEXT,
  ASK_CHANNEL_MISSING_TEXT,
  chainOpenRejectionText,
  loopRunningRejectionText,
  createForgeScheduleDefinition,
  createForgeScheduleHandler,
  type ForgeScheduleDeps,
} from "../../host/commands/forge-schedule.js";
import { initForgeScheduleState, type ForgeScheduleProjectionHandle, type ForgeScheduleState } from "../../host/schedule/projection.js";

// ─────────────────────────── fake 面 ───────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 会话鸭子面（HandoffSessionFace + id/origin）：append 记录调用 */
function sessionFace(appends: { type: string; data: unknown }[]): {
  id: string;
  header: { origin?: string };
  append: (type: string, data: unknown) => unknown;
} {
  return {
    id: "sess-1",
    header: {},
    append: (type, data) => {
      appends.push({ type, data });
      return undefined;
    },
  };
}

/** agent 鸭子面：session + steer spy */
function agentFace(session: unknown, steered: unknown[]): unknown {
  return { session, steer: (message: unknown) => void steered.push(message) };
}

/**
 * 类方法形态的 agent：steer 内部经 this 取收件箱——与官方 Agent 同形态。方法一旦被摘下接收者
 * 裸调，this 为 undefined 即抛（真机判例 bug 2584ba1d：undefined.send）。
 */
class ClassAgent {
  readonly session: unknown;
  readonly inbox: { send(message: unknown): void };
  constructor(session: unknown, steered: unknown[]) {
    this.session = session;
    this.inbox = { send: (message: unknown) => void steered.push(message) };
  }
  steer(message: unknown): void {
    this.inbox.send(message);
  }
}

function depsOf(diagWarns: unknown[] = []): ForgeScheduleDeps {
  return {
    diag: (payload: unknown) => void diagWarns.push(payload),
  } as ForgeScheduleDeps;
}

/** 投影句柄桩：stateOf 返回受控编排状态 */
function handleOf(state: ForgeScheduleState): ForgeScheduleProjectionHandle {
  return { stateOf: () => state };
}

/** 带投影读缝的 deps（建链径在拒绝门后放行所需——编排状态受控） */
function chainDepsOf(
  state: ForgeScheduleState = initForgeScheduleState(),
  diagWarns: unknown[] = [],
  extra: Partial<ForgeScheduleDeps> = {},
): ForgeScheduleDeps {
  return {
    diag: (payload: unknown) => void diagWarns.push(payload),
    chainOf: () => handleOf(state),
    ...extra,
  } as ForgeScheduleDeps;
}

const invocationOf = (agent: unknown, rawInput = "") => ({ agent, rawInput }) as import("../../host/faces.js").ForgeCommandInvocation;

describe("/forge-schedule 指令定义文本", () => {
  it("定义 pin：名称/描述/输入提示含建链与 stop 示例", () => {
    const definition = createForgeScheduleDefinition(depsOf());
    expect(definition.name).toBe(FORGE_SCHEDULE_COMMAND_NAME);
    expect(FORGE_SCHEDULE_COMMAND_NAME).toBe("forge-schedule");
    expect(FORGE_SCHEDULE_DESCRIPTION.length).toBeGreaterThan(0);
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain("/forge-schedule");
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain("stop");
    expect(definition.description).toBe(FORGE_SCHEDULE_DESCRIPTION);
    expect(definition.input?.hint).toBe(FORGE_SCHEDULE_INPUT_HINT);
    expect(typeof definition.handler).toBe("function");
  });
});

describe("/forge-schedule 建链主径", () => {
  it("给定 spec 顺序：写 created 事件（chainId UUID + slugs 存储序）、回执列出顺序、steer 排一条消息", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha beta gamma"));
    expect(result.kind).toBe("success");
    // created 事件恰好一条
    expect(appends).toHaveLength(1);
    const event = appends[0]!;
    expect(event.type).toBe("forge/schedule");
    const payload = event.data as { action: string; chainId: string; slugs: readonly string[] };
    expect(payload.action).toBe("created");
    expect(payload.chainId).toMatch(UUID_RE);
    expect(payload.slugs).toEqual(["alpha", "beta", "gamma"]);
    // 回执列出编排顺序
    const text = result.text ?? "";
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
    expect(text).toContain("gamma");
    expect(text.indexOf("alpha")).toBeLessThan(text.indexOf("beta"));
    expect(text.indexOf("beta")).toBeLessThan(text.indexOf("gamma"));
    // steer 排一条会话消息，携带链 id 与顺序
    expect(steered).toHaveLength(1);
    const message = steered[0] as { role?: string; content?: { type?: string; text?: string }[] };
    expect(message.role).toBe("user");
    const textBlocks = (message.content ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("\n");
    expect(textBlocks).toContain(payload.chainId);
    expect(textBlocks).toContain("alpha");
    expect(typeof payload.chainId).toBe("string");
  });

  it("bug 2584ba1d：steer 为类方法（内部经 this 取收件箱）时建链仍成功——方法不得脱离接收者裸调", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const agent = new ClassAgent(sessionFace(appends), steered);
    const result = await handler(invocationOf(agent, "alpha"));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(1);
    expect(steered).toHaveLength(1);
  });

  it("逗号分隔输入同样按序建链", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha，beta"));
    const payload = appends[0]?.data as { slugs: readonly string[] };
    expect(payload.slugs).toEqual(["alpha", "beta"]);
  });

  it("显式输入 split 后为空（`，`）：error 回执、零事件零 steer（B2——不建空链）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "，"));
    expect(result.kind).toBe("error");
    expect(result.text).toBe(EMPTY_SLUGS_REJECTION_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("纯分隔符输入（空格+逗号混合）：error 回执、零事件零 steer（B2）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), " , ， "));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("会话缺席 = error 回执、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf(agentFace(undefined, steered), "alpha"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("steer 面缺席 = error 回执、事件不写（handler 不半途建链）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf({ session: sessionFace(appends) }, "alpha"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
  });
});

describe("/forge-schedule 建链拒绝门（forge-schedule-command/7——零副作用）", () => {
  it("投影注册缝缺席：error 回执 + warn 诊断、零事件零 steer（承重用例 8）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const diagWarns: unknown[] = [];
    const handler = createForgeScheduleHandler(depsOf(diagWarns));
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha"));
    expect(result.kind).toBe("error");
    expect(result.text).toBe(CHAIN_CREATION_SEAM_MISSING_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
    // 诊断随用例附带断言（AC——投影缝缺席的诊断）
    const warn = diagWarns.find((p) => (p as { event?: string }).event === "forge-schedule") as
      | { level?: string; message?: string }
      | undefined;
    expect(warn).toBeDefined();
    expect(warn?.level).toBe("warn");
    expect(warn?.message ?? "").toContain("投影注册缝缺席");
  });

  it("本会话有任务循环在跑：建链被拒、回执说明等循环结束、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(
      chainDepsOf(initForgeScheduleState(), [], {
        activeLoopOf: (ownerSessionId: string) =>
          ownerSessionId === "sess-1" ? { slug: "looping-slug" } : undefined,
      }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha beta"));
    expect(result.kind).toBe("error");
    expect(result.text).toBe(loopRunningRejectionText("looping-slug"));
    expect(result.text).toContain("循环在跑");
    expect(result.text).toContain("等待");
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("循环在跑（问询径同样被拒——空输入不发起问询）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const asks: unknown[] = [];
    const handler = createForgeScheduleHandler(
      chainDepsOf(initForgeScheduleState(), [], {
        ask: { ask: async (request: unknown) => void asks.push(request) },
        activeLoopOf: () => ({ slug: "busy" }),
      }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), []), ""));
    expect(result.kind).toBe("error");
    expect(result.text).toContain("循环在跑");
    expect(asks).toHaveLength(0);
    expect(appends).toHaveLength(0);
  });

  it("已有未结束编排：建链被拒、回执说明先停止当前编排、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(
      chainDepsOf({ chainId: "chain-9", slugs: ["alpha", "beta"], open: true }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha beta"));
    expect(result.kind).toBe("error");
    expect(result.text).toBe(chainOpenRejectionText("chain-9"));
    expect(result.text).toContain("停止当前编排");
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("编排已停止（open=false）：拒绝门放行、建链照常", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(
      chainDepsOf({ chainId: "chain-9", slugs: ["alpha"], open: false }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha"));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(1);
    expect(steered).toHaveLength(1);
  });
});

describe("/forge-schedule stop 分支（forge-schedule-command/4）", () => {
  /** 投影句柄桩：stateOf 返回受控编排状态 */
  function handleOf(state: ForgeScheduleState): { stateOf(session: unknown): ForgeScheduleState } {
    return { stateOf: () => state };
  }
  /** 带投影读缝的 deps（编排状态受控；withAnchor = 注入链 owner 会话锚读缝） */
  function stopDepsOf(state: ForgeScheduleState, diagWarns: unknown[] = [], opts: { readonly withAnchor?: boolean } = {}): ForgeScheduleDeps {
    return {
      diag: (payload: unknown) => void diagWarns.push(payload),
      chainOf: () => handleOf(state),
      ...(opts.withAnchor === true
        ? { sessionAnchorOf: () => ({ id: "owner-sess" }) }
        : {}),
    } as ForgeScheduleDeps;
  }

  it("链未结束：写 action=stopped 事件（reason=schedule-stopped-by-command）、回执确认、零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(
      stopDepsOf({ chainId: "chain-1", slugs: ["alpha", "beta"], open: true }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "stop"));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(1);
    const event = appends[0]!;
    expect(event.type).toBe("forge/schedule");
    const payload = event.data as { action: string; chainId: string; slugs: readonly string[]; reason: string };
    expect(payload.action).toBe("stopped");
    expect(payload.chainId).toBe("chain-1");
    expect(payload.slugs).toEqual(["alpha", "beta"]);
    expect(payload.reason).toBe(FORGE_SCHEDULE_STOP_REASON_BY_COMMAND);
    expect(payload.reason).toBe("schedule-stopped-by-command");
    // 只写事件与回执——不排任何会话消息
    expect(steered).toHaveLength(0);
    expect(result.text).toContain("chain-1");
    expect(result.text).toContain("已停止");
  });

  it("已写过 stopped（open=false）：不重复写入、回执说明没有可停止的编排", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(
      stopDepsOf({ chainId: "chain-1", slugs: ["alpha"], open: false }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "  STOP  "));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(0);
    expect(result.text).toContain("没有可停止的编排");
    expect(steered).toHaveLength(0);
  });

  it("投影状态无活跃编排（open=false）：回执说明没有可停止的编排、零事件", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const handler = createForgeScheduleHandler(
      stopDepsOf({ chainId: null, slugs: [], open: false }),
    );
    const result = await handler(invocationOf(agentFace(sessionFace(appends), []), "stop"));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(0);
    expect(result.text).toContain("没有可停止的编排");
  });

  it("投影缝缺席（chainOf 未注入/句柄未就绪）：error 回执、零事件写入", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), []), "stop"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
  });

  it("会话锚与调用会话双缺席：回执说明没有可停止的编排、零事件", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const deps = stopDepsOf({ chainId: "chain-1", slugs: ["alpha"], open: true });
    const handler = createForgeScheduleHandler(deps);
    const result = await handler(invocationOf(agentFace(undefined, []), "stop"));
    expect(result.kind).toBe("success");
    expect(appends).toHaveLength(0);
    expect(result.text).toContain("没有可停止的编排");
  });

  it("投影读取抛错：error 回执 + warn 诊断、零事件（fail-soft 不外溢）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const diagWarns: unknown[] = [];
    const handler = createForgeScheduleHandler({
      diag: (payload: unknown) => void diagWarns.push(payload),
      chainOf: () => ({ stateOf: () => { throw new Error("boom"); } }),
    } as ForgeScheduleDeps);
    const result = await handler(invocationOf(agentFace(sessionFace(appends), []), "stop"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
    expect(diagWarns.some((p) => (p as { event?: string }).event === "forge-schedule")).toBe(true);
  });

  it("stop 不触达任务循环停止面：deps 未给任何 driver/stop 面，写入路径只经 session.append（承重用例 11）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const handler = createForgeScheduleHandler(
      stopDepsOf({ chainId: "chain-1", slugs: ["alpha"], open: true }),
    );
    // ForgeScheduleDeps 不含任何循环停止依赖——类型面即边界；此处只断言写入行为
    await handler(invocationOf(agentFace(sessionFace(appends), []), "stop"));
    expect(appends).toHaveLength(1);
    expect((appends[0]!.data as { action: string }).action).toBe("stopped");
  });

  it("调用会话缺席、兜底锚读出 open 链：经兜底锚写入 action=stopped 事件、回执与投影状态一致（承重——bug 2c86f531 兜底锚径）", async () => {
    const anchorAppends: { type: string; data: unknown }[] = [];
    const anchor = {
      id: "owner-sess",
      header: {},
      append: (type: string, data: unknown) => {
        anchorAppends.push({ type, data });
        return undefined;
      },
    };
    const handler = createForgeScheduleHandler({
      diag: () => {},
      chainOf: () => handleOf({ chainId: "chain-9", slugs: ["alpha", "beta"], open: true }),
      sessionAnchorOf: () => anchor,
    } as ForgeScheduleDeps);
    const result = await handler(invocationOf(agentFace(undefined, []), "stop"));
    expect(result.kind).toBe("success");
    // 事件写入断言（非仅回执文本）：兜底锚的 append 恰命中一条 stopped
    expect(anchorAppends).toHaveLength(1);
    const event = anchorAppends[0]!;
    expect(event.type).toBe("forge/schedule");
    const payload = event.data as { action: string; chainId: string; slugs: readonly string[]; reason: string };
    expect(payload.action).toBe("stopped");
    expect(payload.chainId).toBe("chain-9");
    expect(payload.slugs).toEqual(["alpha", "beta"]);
    expect(payload.reason).toBe(FORGE_SCHEDULE_STOP_REASON_BY_COMMAND);
    expect(result.text).toContain("chain-9");
    expect(result.text).toContain("已停止");
  });
});

describe("/forge-schedule 占位分支", () => {
  it("提问通道缺席 = error 回执、零事件零 steer（AC——报错不静默）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(chainDepsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "  "));
    expect(result.kind).toBe("error");
    expect(result.text).toBe(ASK_CHANNEL_MISSING_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("提问通道在场、取数缝缺席 = 占位回执（行为零变化降级）、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler({
      diag: () => {},
      ask: { ask: async () => undefined },
      chainOf: () => ({ stateOf: () => ({ chainId: null, slugs: [], open: false }) }),
    } as ForgeScheduleDeps);
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "  "));
    expect(result.kind).toBe("success");
    expect(result.text).toContain(EMPTY_INPUT_PLACEHOLDER_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });
});
