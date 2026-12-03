// forge-schedule-command §6 · 异常停链统一出口 stopChain 单测：
// 幂等（已写 stopped 不重复写 / 非编排容器零触碰）、最后节点 retro-done 在场按编排
// 结束处理不写 stopped（承重用例 4）、实写 stopped 载荷与链停下 info 诊断、写失败
// warn 诊断（承重用例 9 写入路径的失败面）、检查点查询故障 fail-soft 视同无标记照写
// （宁可停链不可静默锁链）。投影/检查点/会话全替身（纯逻辑档——替身只落测试目录）。
import { describe, expect, it } from "vitest";
import { createStopChain, type LoopAbnormalEndInfo, type StopChainDeps } from "../../host/schedule/chain.js";
import type { ForgeScheduleState } from "../../host/schedule/projection.js";
import type { ForgeDiagPayload } from "../../host/faces.js";

function stateOf(partial: Partial<ForgeScheduleState>): ForgeScheduleState {
  return { chainId: "chain-1", slugs: ["feat-a", "feat-b"], open: true, ...partial };
}

interface Harness {
  events: Array<{ type: string; data: unknown }>;
  diag: ForgeDiagPayload[];
  setHandle: (handle: { stateOf(session: unknown): ForgeScheduleState } | undefined) => void;
  failAppend: (times: number) => void;
  checkpointRows: (slugs: string[]) => void;
  failCheckpoints: (times: number) => void;
}

function harness(state: ForgeScheduleState | undefined = stateOf({})): { deps: StopChainDeps; h: Harness } {
  const events: Array<{ type: string; data: unknown }> = [];
  const diag: ForgeDiagPayload[] = [];
  let appendFails = 0;
  let cpFails = 0;
  let doneSlugs: string[] = [];
  let handle: { stateOf(session: unknown): ForgeScheduleState } | undefined =
    state === undefined ? undefined : { stateOf: () => state };
  const checkpoints = {
    listCheckpoints: async (q: { slug: string; marks?: readonly string[] }) => {
      if (cpFails > 0) {
        cpFails -= 1;
        throw new Error("checkpoint query failed");
      }
      return q.marks?.includes("retro-done") && doneSlugs.includes(q.slug) ? [{ mark: "retro-done" }] : [];
    },
  };
  const session = {
    id: "owner-s-1",
    header: {},
    append: (type: string, data: unknown) => {
      if (appendFails > 0) {
        appendFails -= 1;
        throw new Error("session append failed");
      }
      events.push({ type, data });
    },
  };
  const deps: StopChainDeps = {
    chainOf: () => handle,
    sessionAnchorOf: () => session,
    checkpointsOf: () => checkpoints,
    diag: (payload) => diag.push(payload),
  };
  return {
    deps,
    h: {
      events,
      diag,
      setHandle: (next) => {
        handle = next;
      },
      failAppend: (times) => {
        appendFails = times;
      },
      checkpointRows: (slugs) => {
        doneSlugs = slugs;
      },
      failCheckpoints: (times) => {
        cpFails = times;
      },
    },
  };
}

function info(partial: Partial<LoopAbnormalEndInfo> = {}): LoopAbnormalEndInfo {
  return { slug: "feat-a", reason: "timeout", ownerSessionId: "owner-s-1", projectKey: "p-1", ...partial };
}

describe("createStopChain · 统一出口（§6 幂等停链）", () => {
  it("链 open ∧ 最后节点无 retro-done：实写 stopped（载荷 action/chainId/slugs/reason）+ 链停下 info 诊断", async () => {
    const { deps, h } = harness();
    await createStopChain(deps)(info({ reason: "halted" }));
    expect(h.events).toEqual([
      { type: "forge/schedule", data: { action: "stopped", chainId: "chain-1", slugs: ["feat-a", "feat-b"], reason: "halted" } },
    ]);
    expect(h.diag).toEqual([
      expect.objectContaining({ level: "info", event: "forge-schedule", sessionId: "owner-s-1", chainId: "chain-1", slug: "feat-a", projectId: "p-1" }),
    ]);
    expect(h.diag[0]?.message).toContain("编排链停下");
    expect(h.diag[0]?.message).toContain("halted");
  });

  it("最后节点 retro-done 在场：按编排结束处理——不写 stopped（承重用例 4）", async () => {
    const { deps, h } = harness();
    h.checkpointRows(["feat-b"]);
    await createStopChain(deps)(info());
    expect(h.events).toEqual([]);
  });

  it("链已停止（open=false）：不重复写——幂等由投影状态承载（承重用例 9）", async () => {
    const { deps, h } = harness(stateOf({ open: false }));
    await createStopChain(deps)(info());
    expect(h.events).toEqual([]);
    expect(h.diag).toEqual([]);
  });

  it("异常结束容器不在编排 slugs 内：零触碰（非编排循环不接线）", async () => {
    const { deps, h } = harness();
    await createStopChain(deps)(info({ slug: "feat-x" }));
    expect(h.events).toEqual([]);
  });

  it("读缝缺席（句柄/会话锚/检查点面）：warn 一次后零停链——行为零变化", async () => {
    const noHandle = harness();
    noHandle.h.setHandle(undefined);
    await createStopChain(noHandle.deps)(info());
    expect(noHandle.h.events).toEqual([]);
    const noAnchor = harness();
    await createStopChain({ ...noAnchor.deps, sessionAnchorOf: () => undefined })(info());
    expect(noAnchor.h.events).toEqual([]);
    const noCp = harness();
    const stopNoCp = createStopChain({ ...noCp.deps, checkpointsOf: () => undefined });
    await stopNoCp(info());
    expect(noCp.h.events).toEqual([]);
    // warn 一次：同因二次调用不刷屏
    await stopNoCp(info({ reason: "halted" }));
    expect(noCp.h.diag.filter((d) => d.level === "warn" && d.message.includes("检查点读面缺席"))).toHaveLength(1);
  });

  it("append 抛错：warn 留痕（编排事件写入失败诊断）不外抛——写入失败面", async () => {
    const { deps, h } = harness();
    h.failAppend(1);
    await expect(createStopChain(deps)(info())).resolves.toBeUndefined();
    expect(h.events).toEqual([]);
    expect(h.diag.some((d) => d.level === "warn" && d.message.includes("编排事件写入失败"))).toBe(true);
  });

  it("检查点查询故障：warn 视同无标记照写 stopped（宁可停链不可静默锁链）", async () => {
    const { deps, h } = harness();
    h.failCheckpoints(1);
    await createStopChain(deps)(info());
    expect(h.events).toHaveLength(1);
    expect(h.diag.some((d) => d.level === "warn" && d.message.includes("检查点查询异常"))).toBe(true);
  });

  it("读缝自身抛错 fail-soft 全包：不外溢（fire-and-forget 消费面零循环正确性依赖）", async () => {
    const { deps } = harness();
    const stop = createStopChain({
      ...deps,
      chainOf: () => {
        throw new Error("boom");
      },
    });
    await expect(stop(info())).resolves.toBeUndefined();
  });
});

describe("createStopChain · headOnly 链头门（§6 接线点③ 重建径 restart-unresumable）", () => {
  it("容器是当前链头 ∧ 链 open ∧ 最后节点无 retro-done：实写 stopped（reason=restart-unresumable）+ info 诊断", async () => {
    const { deps, h } = harness();
    await createStopChain({ ...deps, headOnly: true })(info({ reason: "restart-unresumable" }));
    expect(h.events).toEqual([
      { type: "forge/schedule", data: { action: "stopped", chainId: "chain-1", slugs: ["feat-a", "feat-b"], reason: "restart-unresumable" } },
    ]);
    expect(h.diag[0]?.level).toBe("info");
    expect(h.diag[0]?.message).toContain("restart-unresumable");
  });

  it("容器不是当前链头（尚无 retro-done 的第一个是另一节点）：零停链不写事件", async () => {
    const { deps, h } = harness();
    await createStopChain({ ...deps, headOnly: true })(info({ slug: "feat-b" }));
    expect(h.events).toEqual([]);
  });

  it("全部节点已带 retro-done（head=null 编排结束推导）：不写 stopped", async () => {
    const { deps, h } = harness();
    h.checkpointRows(["feat-a", "feat-b"]);
    await createStopChain({ ...deps, headOnly: true })(info());
    expect(h.events).toEqual([]);
  });

  it("headOnly 时后继节点已收口、链头未收口（head=链头）：链头命中照写 stopped", async () => {
    const { deps, h } = harness();
    h.checkpointRows(["feat-b"]);
    await createStopChain({ ...deps, headOnly: true })(info());
    expect(h.events).toHaveLength(1);
    expect((h.events[0]!.data as { reason: string }).reason).toBe("timeout");
  });

  it("headOnly 缺省（driver 三触发点径）：非链头容器的异常结束照写 stopped——行为零变化", async () => {
    const { deps, h } = harness();
    await createStopChain(deps)(info({ slug: "feat-b" }));
    expect(h.events).toHaveLength(1);
  });
});
