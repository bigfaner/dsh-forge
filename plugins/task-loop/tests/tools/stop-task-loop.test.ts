// stop_task_loop · 等待处理登记的确认清除（task-loop-end-of-loop-instruction 1.3——
// 发起会话或接管集会话指向等待处理的容器 = 清除登记，结果以工具响应反馈、不发消息；
// 其它会话越权拒绝。driver/registry 用 fake）。
import { describe, expect, it } from "vitest";
import { createStopTaskLoopTool } from "../../host/tools/stop-task-loop.js";
import type { LoopDriver } from "../../host/loop/driver-face.js";
import { createLoopRegistry, type LoopAwaitingRegistry, type LoopRecord } from "../../host/loop/registry.js";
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

function fakeDriver(overrides: Partial<Pick<LoopDriver, "stopLoop">> = {}): LoopDriver {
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

const execOf = (sessionId: string): TaskToolExecFace => ({ sessionId });
const SLUG = "alpha";

describe("stop_task_loop · 等待处理登记确认清除", () => {
  it("发起会话指向等待处理的容器 = 清除登记：登记移除、不走驱动器（零消息）、结果 cleared", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "me" });
    const registry = registryAwaiting(record);
    const stopLoopCalls: unknown[] = [];
    const driver = fakeDriver({ stopLoop: async (input) => { stopLoopCalls.push(input); return { ok: true as const, stopped: true as const, hadInFlight: false }; } });
    const tool = createStopTaskLoopTool({ loop: { driver, registry } });
    const result = (await tool.execute({ slug: SLUG }, execOf("me"))) as { kind: string; slug: string };
    expect(result).toEqual({ kind: "cleared", slug: SLUG });
    expect(registry.awaitingBySlug(SLUG)).toBeUndefined(); // 登记表不再有该容器的登记
    expect(registry.awaitingAll()).toEqual([]);
    expect(stopLoopCalls).toEqual([]); // 确认清除不走驱动器——结果以工具响应反馈、不发消息
  });

  it("接管集成员指向等待处理的容器 = 清除登记", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner", takeover: ["claimer"] });
    const registry = registryAwaiting(record);
    const tool = createStopTaskLoopTool({ loop: { driver: fakeDriver(), registry } });
    const result = (await tool.execute({ slug: SLUG }, execOf("claimer"))) as { kind: string };
    expect(result.kind).toBe("cleared");
    expect(registry.awaitingAll()).toEqual([]);
  });

  it("其它会话 = 越权拒绝（点名归属会话），登记保留", async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: "owner" });
    const registry = registryAwaiting(record);
    const tool = createStopTaskLoopTool({ loop: { driver: fakeDriver(), registry } });
    await expect(tool.execute({ slug: SLUG }, execOf("me"))).rejects.toThrow(/awaiting handling \(owner session owner\)/);
    expect(registry.awaitingBySlug(SLUG)?.id).toBe("loop-awaiting"); // 登记保留
  });

  it("活循环与等待处理登记皆无 = 无活循环自解释拒绝（既有行为不回归）", async () => {
    const tool = createStopTaskLoopTool({ loop: { driver: fakeDriver(), registry: createLoopRegistry() } });
    await expect(tool.execute({ slug: SLUG }, execOf("me"))).rejects.toThrow(/no active dispatch loop/);
    await expect(tool.execute({}, execOf("me"))).rejects.toThrow(/no active dispatch loop owned by this session/);
  });
});
