// dispatch 编排两道门单测（forge-schedule-command 架构设计 §4 / 测试策略第 4、10 类）：
// 门判定纯函数矩阵（链头放行 / 非链头拒并指明链头 / 下一节点在上一节点无 retro-done
// 时拒 / 无编排恒过 / 全部收口恒过）；门工厂经真实检查点域库（:memory: task_checkpoints，
// 不桩查询）+ 投影读缝桩；拒绝路径诊断（event 'forge-schedule'，warn，带 chainId/容器）；
// 读缝缺席 = 门关闭。替身只落测试目录。
import { beforeEach, describe, expect, it } from "vitest";
import {
  chainGateVerdictOf,
  chainNotHeadGuidance,
  chainPrevNotRetroDoneGuidance,
  createChainGate,
  type ChainGateCheckpointsFace,
} from "../../host/schedule/chain.js";
import { initForgeScheduleState, applyForgeScheduleEvent } from "../../host/schedule/projection.js";
import type { ForgeScheduleState } from "../../host/schedule/projection.js";
import { createCheckpointsService } from "../../host/domain/checkpoints/service.js";
import { createTasksHarness, type TasksHarness } from "../domain-tasks/harness.js";
import type { ForgeDiagBase, ForgeDiagPayload } from "../../host/faces.js";

// ─────────────────────────── 纯函数矩阵 ───────────────────────────

const chainState = (slugs: readonly string[], chainId = "chain-1"): ForgeScheduleState => ({
  chainId,
  slugs,
  open: true,
});

const NO_MARKS = new Set<string>();

describe("chainGateVerdictOf · 门判定纯函数矩阵", () => {
  it("链头放行（门① 只放行当前链头——无 retro-done 的第一个 slug）", () => {
    const verdict = chainGateVerdictOf({ state: chainState(["a", "b", "c"]), slug: "a", completionMarks: NO_MARKS });
    expect(verdict).toEqual({ ok: true });
  });

  it("链头前节点已收口时新链头放行（retro-done 推进链头——门② 免检）", () => {
    const verdict = chainGateVerdictOf({
      state: chainState(["a", "b", "c"]),
      slug: "b",
      completionMarks: new Set(["a"]),
    });
    expect(verdict).toEqual({ ok: true });
  });

  it("门②：下一节点在上一节点（当前链头）无 retro-done 时拒，回执说明上一节点尚未收口", () => {
    const verdict = chainGateVerdictOf({ state: chainState(["a", "b", "c"]), slug: "b", completionMarks: NO_MARKS });
    expect(verdict.ok).toBe(false);
    if (verdict.ok) return;
    expect(verdict.code).toBe("prev-not-retro-done");
    expect(verdict.message).toContain("a");
    expect(verdict.message).toContain("b");
    expect(verdict.guidance).toEqual([chainPrevNotRetroDoneGuidance("a")]);
  });

  it("门①：非链头且非直接后继拒，回执指明当前链头", () => {
    const verdict = chainGateVerdictOf({ state: chainState(["a", "b", "c"]), slug: "c", completionMarks: NO_MARKS });
    expect(verdict.ok).toBe(false);
    if (verdict.ok) return;
    expect(verdict.code).toBe("not-head");
    expect(verdict.message).toContain("c");
    expect(verdict.message).toContain("a");
    expect(verdict.guidance).toEqual([chainNotHeadGuidance("a")]);
  });

  it("链 open 为假（已停/无编排）恒过", () => {
    const closed: ForgeScheduleState = { ...chainState(["a", "b"]), open: false };
    expect(chainGateVerdictOf({ state: closed, slug: "b", completionMarks: NO_MARKS })).toEqual({ ok: true });
    expect(chainGateVerdictOf({ state: initForgeScheduleState(), slug: "x", completionMarks: NO_MARKS })).toEqual({ ok: true });
  });

  it("全部节点已带 retro-done（编排结束推导，head = null）恒过", () => {
    const verdict = chainGateVerdictOf({
      state: chainState(["a", "b"]),
      slug: "b",
      completionMarks: new Set(["a", "b"]),
    });
    expect(verdict).toEqual({ ok: true });
  });

  it("拒判定携带 chainId（诊断与回执溯源）", () => {
    const verdict = chainGateVerdictOf({ state: chainState(["a", "b"]), slug: "b", completionMarks: NO_MARKS });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.chainId).toBe("chain-1");
  });
});

// ─────────────────────────── 门工厂（真实检查点域库 + 读缝桩） ───────────────────────────

let h: TasksHarness;
beforeEach(() => {
  h = createTasksHarness();
});

const appendRetroDone = async (slug: string): Promise<void> => {
  const svc = createCheckpointsService({ db: h.db, events: h.events });
  await svc.appendCheckpoint({
    projectKey: h.projectKey,
    containerSlug: slug,
    mark: "retro-done",
    baseCommitHash: "base-1",
    snapshots: { tasksTotal: 0, commitsTotal: 0, fixesTotal: 0, evidenceDebtsTotal: 0 },
  });
};

/** created 事件折叠出的链状态（投影纯折叠——事件侧真实语义） */
function stateOf(slugs: readonly string[]): ForgeScheduleState {
  let state = initForgeScheduleState();
  state = applyForgeScheduleEvent(state, { type: "forge/schedule", data: { action: "created", chainId: "chain-9", slugs } });
  return state;
}

function harnessDeps(opts: { handle?: { stateOf(session: unknown): ForgeScheduleState } | undefined; diag?: ForgeDiagPayload[] } = {}) {
  const checkpoints = createCheckpointsService({ db: h.db, events: h.events }) as unknown as ChainGateCheckpointsFace;
  const handle = "handle" in opts ? opts.handle : { stateOf: () => stateOf(["a", "b", "c"]) };
  return {
    chainOf: () => handle,
    checkpointsOf: () => checkpoints,
    ...(opts.diag !== undefined ? { diag: (p: ForgeDiagBase) => opts.diag!.push(p as ForgeDiagPayload) } : {}),
  };
}

const INPUT = (slug: string) => ({ session: {}, sessionId: "s-1", projectKey: h.projectKey, slug });

describe("createChainGate · 真实检查点域库判定", () => {
  it("上一节点 retro-done 在场 → 下一节点过门（放行径——真实 :memory: 查询）", async () => {
    await appendRetroDone("a");
    const gate = createChainGate(harnessDeps());
    expect(await gate(INPUT("b"))).toEqual({ ok: true });
  });

  it("上一节点无 retro-done → 下一节点拒（门② 真实查询在场）", async () => {
    const gate = createChainGate(harnessDeps());
    const verdict = await gate(INPUT("b"));
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe("prev-not-retro-done");
  });

  it("非链头拒（门①）：跨过后继的容器与链外容器均指明当前链头", async () => {
    await appendRetroDone("a");
    const gate = createChainGate(harnessDeps());
    // a 已收口 → head=b；c = head 直接后继 → 门②（prev-not-retro-done b）
    const v2 = await gate(INPUT("c"));
    expect(v2.ok).toBe(false);
    if (!v2.ok) expect(v2.code).toBe("prev-not-retro-done");
    // 跳过未收口的 b 直取 d → 门① 拒并指明链头 b
    const gate4 = createChainGate(harnessDeps({ handle: { stateOf: () => stateOf(["a", "b", "c", "d"]) } }));
    const v4 = await gate4(INPUT("d"));
    expect(v4.ok).toBe(false);
    if (!v4.ok) {
      expect(v4.code).toBe("not-head");
      expect(v4.message).toContain("b");
    }
    // 链外容器（不在编排清单）→ 门① 拒
    const vOut = await gate(INPUT("outside"));
    expect(vOut.ok).toBe(false);
    if (!vOut.ok) {
      expect(vOut.code).toBe("not-head");
      expect(vOut.message).toContain("outside");
      expect(vOut.message).toContain("b");
    }
  });

  it("投影读缝缺席（句柄未就绪）= 门关闭恒过（行为零变化）", async () => {
    const gate = createChainGate({ chainOf: () => undefined, checkpointsOf: () => createCheckpointsService({ db: h.db, events: h.events }) as unknown as ChainGateCheckpointsFace });
    expect(await gate(INPUT("c"))).toEqual({ ok: true });
  });

  it("检查点读面缺席 = 门关闭恒过", async () => {
    const gate = createChainGate({ chainOf: () => ({ stateOf: () => stateOf(["a", "b", "c"]) }), checkpointsOf: () => undefined });
    expect(await gate(INPUT("b"))).toEqual({ ok: true });
  });

  it("检查点查询异常 fail-soft：该 slug 视同无标记，不外抛", async () => {
    const gate = createChainGate({
      chainOf: () => ({ stateOf: () => stateOf(["a", "b", "c"]) }),
      checkpointsOf: () => ({
        listCheckpoints: async () => {
          throw new Error("db gone");
        },
      }),
    });
    const verdict = await gate(INPUT("b"));
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe("prev-not-retro-done");
  });
});

describe("createChainGate · 拒绝路径诊断（测试策略第 10 类）", () => {
  it("门拒绝发诊断：event 'forge-schedule'、warn、载荷带 chainId/容器/原因/会话", async () => {
    const diag: ForgeDiagPayload[] = [];
    const gate = createChainGate(harnessDeps({ diag }));
    await gate(INPUT("b"));
    expect(diag).toHaveLength(1);
    const payload = diag[0]!;
    expect(payload.level).toBe("warn");
    expect(payload.event).toBe("forge-schedule");
    expect(payload.slug).toBe("b");
    expect(payload.chainId).toBe("chain-9");
    expect(payload.sessionId).toBe("s-1");
    expect(payload.projectId).toBe(h.projectKey);
    expect(payload.message).toContain("prev-not-retro-done");
  });

  it("放行不发诊断（零噪声）", async () => {
    const diag: ForgeDiagPayload[] = [];
    await appendRetroDone("a");
    const gate = createChainGate(harnessDeps({ diag }));
    await gate(INPUT("b"));
    expect(diag).toEqual([]);
  });
});
