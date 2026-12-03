// /forge-schedule 指令测试（forge-schedule-command/3——建链主径）：
// 指令定义文本 pin（描述 + input.hint 含建链与 stop 示例）、建链径（created 事件 +
// 回执顺序 + agent.steer 排消息）、stop 与空输入最小占位回执（零副作用）。
// 替身只落测试目录：session append spy + steer spy。
import { describe, expect, it } from "vitest";
import {
  FORGE_SCHEDULE_COMMAND_NAME,
  FORGE_SCHEDULE_DESCRIPTION,
  FORGE_SCHEDULE_INPUT_HINT,
  STOP_PLACEHOLDER_TEXT,
  EMPTY_INPUT_PLACEHOLDER_TEXT,
  createForgeScheduleDefinition,
  createForgeScheduleHandler,
  type ForgeScheduleDeps,
} from "../../host/commands/forge-schedule.js";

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

function depsOf(diagWarns: unknown[] = []): ForgeScheduleDeps {
  return {
    diag: (payload: unknown) => void diagWarns.push(payload),
  } as ForgeScheduleDeps;
}

const invocationOf = (agent: unknown, rawInput = "") => ({ agent, rawInput });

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
    const handler = createForgeScheduleHandler(depsOf());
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

  it("逗号分隔输入同样按序建链", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    await handler(invocationOf(agentFace(sessionFace(appends), steered), "alpha，beta"));
    const payload = appends[0]?.data as { slugs: readonly string[] };
    expect(payload.slugs).toEqual(["alpha", "beta"]);
  });

  it("会话缺席 = error 回执、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    const result = await handler(invocationOf(agentFace(undefined, steered), "alpha"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("steer 面缺席 = error 回执、事件不写（handler 不半途建链）", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    const result = await handler(invocationOf({ session: sessionFace(appends) }, "alpha"));
    expect(result.kind).toBe("error");
    expect(appends).toHaveLength(0);
  });
});

describe("/forge-schedule 占位分支", () => {
  it("输入 stop = 最小占位回执、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "stop"));
    expect(result.kind).toBe("success");
    expect(result.text).toContain(STOP_PLACEHOLDER_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });

  it("空输入 = 最小占位回执、零事件零 steer", async () => {
    const appends: { type: string; data: unknown }[] = [];
    const steered: unknown[] = [];
    const handler = createForgeScheduleHandler(depsOf());
    const result = await handler(invocationOf(agentFace(sessionFace(appends), steered), "  "));
    expect(result.kind).toBe("success");
    expect(result.text).toContain(EMPTY_INPUT_PLACEHOLDER_TEXT);
    expect(appends).toHaveLength(0);
    expect(steered).toHaveLength(0);
  });
});
