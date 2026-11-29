// dispatch_task · 等待处理登记的认领与重开（task-loop-end-of-loop-instruction 1.3——
// 登记分两册：非发起会话首触只认领；发起会话/接管集成员再调重开。driver/registry 用 fake）。
import { describe, expect, it } from "vitest";
import { createDispatchTaskTool } from "../../host/tools/dispatch-task.js";
import type { LoopDriver } from "../../host/loop/driver-face.js";
import { createLoopRegistry, type LoopAwaitingRegistry, type LoopRecord } from "../../host/loop/registry.js";
import { FORGE_PROGRESS_SCENARIO } from "../../host/progress/index.js";
import type { ForgePluginEvent } from "@dsh-forge/lib-api/dto/forge";
import type { TaskToolExecFace } from "../../host/tools/faces.js";

// ─────────────────────────── fake 面 ───────────────────────────

function awaitingRecordOf(o: { slug: string; ownerSessionId: string; takeover?: readonly string[] }): LoopRecord {
  return {
    id: "loop-awaiting",
    source: { slug: o.slug },
    ownerSessionId: o.ownerSessionId,
    projectId: "pk",
    takeoverSessions: new Set<string>(o.takeover ?? []),
  };
}

/** 双册 fake 登记表（真实 createLoopRegistry——分两册语义与工具读面同源） */
function registryAwaiting(record: LoopRecord): LoopAwaitingRegistry {
  const registry = createLoopRegistry();
  registry.awaitHandling(record);
  return registry;
}

function fakeDriver(overrides: Partial<Pick<LoopDriver, "start">> = {}): LoopDriver {
  return {
    start: async () => ({ ok: true, loopId: "loop-new" }),
    stop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    stopLoop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    pause: async () => ({ ok: true, paused: true, taskKey: "t" }),
    activeOf: () => undefined,
    activeAll: () => [],
    resume: () => ({ ok: true, loopId: "loop-1" }),
    dispose: () => {},
    ...overrides,
  } as unknown as LoopDriver;
}

function toolDeps(
  registry: LoopAwaitingRegistry,
  driver: LoopDriver,
  events?: { readonly emit: (e: ForgePluginEvent) => void; readonly remember?: (sessionId: string, dir: string) => void },
  containerDirOf?: (projectId: string) => string,
) {
  return {
    verbDeps: {} as never,
    resolveProjectKey: () => "pk",
    loop: {
      driver,
      registry,
      ...(events !== undefined ? { events } : {}),
      ...(containerDirOf !== undefined ? { containerDirOf } : {}),
    },
  };
}

const execOf = (sessionId: string): TaskToolExecFace => ({ sessionId });
const SLUG = "alpha";

describe("dispatch_task · 等待处理登记（认领与重开）", () => {
  it("非发起会话首触 = 只认领：登记保留、循环不启动、入接管集、响应含状态段全文", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const starts: unknown[] = [];
    const driver = fakeDriver({ start: async (input) => { starts.push(input); return { ok: true as const, loopId: "loop-new" }; } });
    const tool = createDispatchTaskTool(toolDeps(registry, driver));
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string; section: string; slug: string };
    // 只认领：循环不启动
    expect(starts).toEqual([]);
    // 登记保留
    expect(registry.awaitingBySlug(SLUG)?.id).toBe("loop-awaiting");
    expect(registry.all()).toEqual([]);
    // 进入接管集
    expect(record.takeoverSessions.has("me")).toBe(true);
    // 响应含该场景注入的状态段全文
    expect(result.kind).toBe("claimed");
    expect(result.slug).toBe(SLUG);
    expect(result.section).toContain(`【任务循环·等待处理】${SLUG}`);
    expect(result.section).toContain("循环级");
    expect(result.section).toContain("确认清除");
  });

  it("已认领的会话再次调用 = 重开循环：等待处理登记清除，登记表只有新循环的登记", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const driver = fakeDriver({
      start: async (input) => {
        registry.removeAwaitingHandling((input as { source: { slug: string } }).source.slug); // driver.start 语义：先清册再注册
        registry.register({ ...record, id: "loop-new", ownerSessionId: "me" });
        return { ok: true as const, loopId: "loop-new" };
      },
    });
    const tool = createDispatchTaskTool(toolDeps(registry, driver));
    await tool.execute({ slug: SLUG }, execOf("me")); // 首触 = 认领
    expect(record.takeoverSessions.has("me")).toBe(true);
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string; loopId: string };
    expect(result.kind).toBe("started");
    expect(result.loopId).toBe("loop-new");
    expect(registry.awaitingAll()).toEqual([]); // 旧登记已清除
    expect(registry.awaitingBySlug(SLUG)).toBeUndefined();
    expect(registry.all().map((r) => r.id)).toEqual(["loop-new"]); // 登记表只有新循环的登记
  });

  it("发起会话调用 = 重开（等待处理态不带 resume 也重开）", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "me" });
    const registry = registryAwaiting(record);
    const starts: unknown[] = [];
    const driver = fakeDriver({ start: async (input) => { starts.push(input); return { ok: true as const, loopId: "loop-new" }; } });
    const tool = createDispatchTaskTool(toolDeps(registry, driver));
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string };
    expect(result.kind).toBe("started");
    expect(starts).toHaveLength(1);
  });

  it("接管集成员调用 = 重开", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner", takeover: ["claimer"] });
    const registry = registryAwaiting(record);
    const driver = fakeDriver();
    const tool = createDispatchTaskTool(toolDeps(registry, driver));
    const result = (await tool.execute({ slug: SLUG }, execOf("claimer"))) as { kind: string };
    expect(result.kind).toBe("started");
  });

  it("认领时点追加 loop-state 事件（状态沿用上一条、接管会话入载荷、contextSlug = 容器）", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const emitted: ForgePluginEvent[] = [];
    const driver = fakeDriver();
    const tool = createDispatchTaskTool(toolDeps(registry, driver, { emit: (e) => emitted.push(e) }));
    // driver 记忆注入「上一条」——非 driver 产登记 = 记忆缺席，回落确认清除词
    await tool.execute({ slug: SLUG }, execOf("me"));
    expect(emitted).toHaveLength(1);
    const envelope = emitted[0]!;
    expect(envelope.type).toBe("loop-state");
    expect(envelope.slug).toBe(SLUG);
    expect(envelope.sessionId).toBe("me");
    const payload = envelope.payload as { verb: string; scenario: string; status: string; ownerSessionId: string; takeoverSessions: readonly string[]; contextSlug: string };
    // 记忆缺席回落：stop/loop/stopped/completed
    expect(payload).toEqual({
      verb: "stop",
      scenario: FORGE_PROGRESS_SCENARIO.loopStopped,
      status: "completed",
      ownerSessionId: "owner",
      takeoverSessions: ["me"],
      contextSlug: SLUG,
    });
    // driver 记的「上一条」被沿用（记忆在场径）：driver.test.ts loop-state 用例覆盖
    // lastLoopStateOf → loopStateForClaim 消费链——本处只锚工具发射面的取数入口在位
    const { loopStateForClaim } = await import("../../host/loop/driver.js");
    expect(loopStateForClaim(record)).toMatchObject({ verb: "stop", scenario: FORGE_PROGRESS_SCENARIO.loopStopped, status: "completed" });
  });

  it("事件缝缺席 = 零发射 fail-soft（认领行为不回归）", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const driver = fakeDriver();
    const tool = createDispatchTaskTool(toolDeps(registry, driver)); // loop.events 缺席
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string };
    expect(result.kind).toBe("claimed");
    expect(record.takeoverSessions.has("me")).toBe(true);
  });

  it("认领时点补记容器目录（events.remember(sessionId, containerDirOf(projectId))——loop-state 落盘归属前提）", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const driver = fakeDriver();
    const remembered: string[] = [];
    const tool = createDispatchTaskTool(
      toolDeps(registry, driver, { emit: () => {}, remember: (id, dir) => remembered.push(`${id}|${dir}`) }, (projectId) => `T:/containers/${projectId}`),
    );
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string };
    expect(result.kind).toBe("claimed");
    // 补记 = 认领会话 id × 登记绑定容器的目录（record.projectId = "pk"）
    expect(remembered).toEqual(["me|T:/containers/pk"]);
  });

  it("目录缝缺席（remember/containerDirOf 缺一）= 零直记零行为变化", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const driver = fakeDriver();
    // 只有 emit 无 remember：缺 remember
    const tool1 = createDispatchTaskTool(toolDeps(registry, driver, { emit: () => {} }));
    expect(((await tool1.execute({ slug: SLUG }, execOf("me"))) as { kind: string }).kind).toBe("claimed");
    // 只有 remember 无 containerDirOf：缺目录来源（用新登记表避免 entitled 短路）
    const registry2 = registryAwaiting(awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" }));
    const remembered: string[] = [];
    const tool2 = createDispatchTaskTool(
      toolDeps(registry2, driver, { emit: () => {}, remember: (id, dir) => remembered.push(`${id}|${dir}`) }),
    );
    expect(((await tool2.execute({ slug: SLUG }, execOf("me"))) as { kind: string }).kind).toBe("claimed");
    expect(remembered).toEqual([]);
  });
});
