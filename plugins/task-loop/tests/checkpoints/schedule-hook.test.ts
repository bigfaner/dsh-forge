// checkpoints 钩子编排判定测试（forge-schedule-command 架构设计 §5 / 测试策略第 5 类，
// 承重用例 5、6）：
// - service 通报一行：retro-done 落行后 onCheckpointAppended 携行通报（其它标记零通报；
//   ensureCheckpoint 新落行通报、幂等 no-op 零通报；钩子抛错不外溢——检查点写入语义不变）。
// - 判定本体（createRetroDoneJudge）矩阵：只对「记录 retro-done ∧ 容器为当前链头」生效；
//   链 open 为假不动；非链头不动；链头是最后节点 = 编排结束（不写事件，info 留痕）；
//   链头是中间节点 = info「待下一派发」后不动；投影与检查点读缝每次现查不缓存（迟到
//   旧链头判定不误触发）；读缝缺席 warn 一次后静默。
// 替身只落测试目录：投影句柄/会话锚/诊断面为桩，检查点一律真实 :memory: 域库。
import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCheckpointsService, type CheckpointRow } from "../../host/domain/checkpoints/service.js";
import { createRetroDoneJudge, type RetroDoneJudgeDeps } from "../../host/schedule/chain.js";
import type { ChainGateCheckpointsFace } from "../../host/schedule/chain.js";
import { applyForgeScheduleEvent, initForgeScheduleState } from "../../host/schedule/projection.js";
import type { ForgeScheduleState } from "../../host/schedule/projection.js";
import { assembleTaskLoopServices } from "../../host/assembly/default-assembly.js";
import { createTasksHarness, type TasksHarness } from "../domain-tasks/harness.js";
import type { ForgeDiagBase } from "../../host/faces.js";

let h: TasksHarness;
beforeEach(() => {
  h = createTasksHarness();
});

const SNAP = { tasksTotal: 0, commitsTotal: 0, fixesTotal: 0, evidenceDebtsTotal: 0 };

function makeService(opts: { onCheckpointAppended?: (row: CheckpointRow) => void } = {}) {
  return createCheckpointsService({
    db: h.db,
    events: h.events,
    ...(opts.onCheckpointAppended !== undefined ? { onCheckpointAppended: opts.onCheckpointAppended } : {}),
  });
}

const append = (svc: ReturnType<typeof makeService>, slug: string, mark: string) =>
  svc.appendCheckpoint({
    projectKey: h.projectKey,
    containerSlug: slug,
    mark: mark as never,
    baseCommitHash: "base-1",
    snapshots: SNAP,
  });

// ─────────────────────────── service 通报一行 ───────────────────────────

describe("appendCheckpoint · retro-done 写点通报", () => {
  it("retro-done 落行后通报携行（row 完整）；其它标记零通报", async () => {
    const seen: CheckpointRow[] = [];
    const svc = makeService({ onCheckpointAppended: (row) => seen.push(row) });
    await append(svc, "alpha", "stabilized");
    expect(seen).toEqual([]);
    await append(svc, "alpha", "retro-done");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.slug).toBe("alpha");
    expect(seen[0]!.mark).toBe("retro-done");
    expect(seen[0]!.projectKey).toBe(h.projectKey);
  });

  it("钩子抛错不外溢：判定钩子全包——检查点写入正常落行返回（检查点写入语义不受影响）", async () => {
    // 判定钩子内部读缝抛错也不外溢（createRetroDoneJudge fail-soft 全包）
    const judge = createRetroDoneJudge({
      chainOf: () => {
        throw new Error("seam boom");
      },
      sessionAnchorOf: () => ({}),
      checkpointsOf: () => undefined,
    });
    const svc = makeService({ onCheckpointAppended: (row) => judge({ slug: row.slug, projectKey: row.projectKey }) });
    const row = await append(svc, "alpha", "retro-done");
    expect(row.mark).toBe("retro-done");
  });

  it("ensureCheckpoint：新落行通报、幂等 no-op 零通报", async () => {
    const seen: CheckpointRow[] = [];
    const svc = makeService({ onCheckpointAppended: (row) => seen.push(row) });
    const first = await svc.ensureCheckpoint({
      projectKey: h.projectKey,
      containerSlug: "alpha",
      mark: "retro-done",
      baseCommitHash: "base-1",
      snapshots: SNAP,
    });
    expect(first.appended).toBe(true);
    expect(seen).toHaveLength(1);
    const second = await svc.ensureCheckpoint({
      projectKey: h.projectKey,
      containerSlug: "alpha",
      mark: "retro-done",
      baseCommitHash: "base-2",
      snapshots: SNAP,
    });
    expect(second.appended).toBe(false);
    expect(seen).toHaveLength(1);
  });
});

// ─────────────────────────── 判定本体（createRetroDoneJudge） ───────────────────────────

/** created 事件折叠出的链状态（投影纯折叠——事件侧真实语义） */
function stateOf(slugs: readonly string[], chainId = "chain-9"): ForgeScheduleState {
  return applyForgeScheduleEvent(initForgeScheduleState(), {
    type: "forge/schedule",
    data: { action: "created", chainId, slugs },
  });
}

interface JudgeHarness {
  judge: (row: { slug: string; projectKey: string }) => void;
  diag: ForgeDiagBase[];
  setHandle: (state: ForgeScheduleState | undefined) => void;
}

function makeJudge(opts: { slugs?: readonly string[]; checkpoints?: ChainGateCheckpointsFace | undefined } = {}): JudgeHarness {
  const diag: ForgeDiagBase[] = [];
  let state: ForgeScheduleState | undefined = opts.slugs !== undefined ? stateOf(opts.slugs) : stateOf(["a", "b", "c"]);
  const checkpoints: ChainGateCheckpointsFace | undefined =
    "checkpoints" in opts ? opts.checkpoints : (makeService() as unknown as ChainGateCheckpointsFace);
  const deps: RetroDoneJudgeDeps = {
    chainOf: () => (state === undefined ? undefined : { stateOf: () => state as ForgeScheduleState }),
    sessionAnchorOf: () => ({ session: "owner" }),
    checkpointsOf: () => checkpoints,
    diag: (p) => diag.push(p),
  };
  return { judge: createRetroDoneJudge(deps), diag, setHandle: (s) => void (state = s) };
}

const drain = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** 钩子径时序：先真实落行（钩子由写点触发——落行后判定的生产时序），再判并等异步收口 */
async function judgeAwait(hh: JudgeHarness, slug: string): Promise<void> {
  await append(makeService(), slug, "retro-done");
  hh.judge({ slug, projectKey: h.projectKey });
  await drain();
}

describe("createRetroDoneJudge · 编排判定矩阵（只对 retro-done ∧ 当前链头生效）", () => {
  it("中间链头 retro-done：info「待下一派发」留痕后不动（零写入——推进交给下一次派发）", async () => {
    const hh = makeJudge();
    await judgeAwait(hh, "a");
    expect(hh.diag).toHaveLength(1);
    const p = hh.diag[0]!;
    expect(p.level).toBe("info");
    expect(p.event).toBe("forge-schedule");
    expect(p.message).toContain("待下一派发");
    expect((p as { chainId?: string }).chainId).toBe("chain-9");
    expect((p as { slug?: string }).slug).toBe("a");
    expect(p.projectId).toBe(h.projectKey);
  });

  it("最后节点 retro-done 在场：编排结束，不写事件，info 留痕（承重用例 5）", async () => {
    const hh = makeJudge();
    await judgeAwait(hh, "a");
    await judgeAwait(hh, "b");
    hh.diag.length = 0;
    await judgeAwait(hh, "c");
    expect(hh.diag).toHaveLength(1);
    const p = hh.diag[0]!;
    expect(p.level).toBe("info");
    expect(p.message).toContain("编排结束");
    expect(p.message).toContain("c");
  });

  it("非链头容器的 retro-done：零动作零诊断", async () => {
    const hh = makeJudge();
    await judgeAwait(hh, "b");
    expect(hh.diag).toEqual([]);
    await judgeAwait(hh, "c");
    expect(hh.diag).toEqual([]);
  });

  it("链 open 为假（无编排/已停止）：零动作零诊断", async () => {
    const hh = makeJudge();
    hh.setHandle(
      applyForgeScheduleEvent(stateOf(["a", "b", "c"]), {
        type: "forge/schedule",
        data: { action: "stopped", chainId: "chain-9", slugs: ["a", "b", "c"], reason: "timeout" },
      }),
    );
    await judgeAwait(hh, "a");
    expect(hh.diag).toEqual([]);
  });

  it("链外容器的 retro-done：零动作零诊断", async () => {
    const hh = makeJudge();
    await judgeAwait(hh, "outside");
    expect(hh.diag).toEqual([]);
  });

  it("读缝现查不缓存（承重用例 6）：链推进后迟到的旧链头判定不误触发", async () => {
    const hh = makeJudge();
    // 链头 a 收口（info 待下一派发）
    await judgeAwait(hh, "a");
    expect(hh.diag).toHaveLength(1);
    // 链推进：链头 b 收口（head 现查 = c）
    hh.diag.length = 0;
    await judgeAwait(hh, "b");
    expect(hh.diag).toHaveLength(1);
    // 迟到的旧链头判定（无新写点，直接判 a）：head=c ≠ a 的直接后继 b → 零动作零诊断
    hh.diag.length = 0;
    hh.judge({ slug: "a", projectKey: h.projectKey });
    await drain();
    expect(hh.diag).toEqual([]);
  });

  it("读缝缺席（句柄未就绪）：warn 一次后静默（不刷屏）", async () => {
    const hh = makeJudge();
    hh.setHandle(undefined);
    await judgeAwait(hh, "a");
    hh.judge({ slug: "a", projectKey: h.projectKey });
    await drain();
    expect(hh.diag).toHaveLength(1);
    expect(hh.diag[0]!.level).toBe("warn");
  });

  it("检查点查询异常 fail-soft：warn 留痕不外抛", async () => {
    const hh = makeJudge({
      checkpoints: {
        listCheckpoints: async () => {
          throw new Error("db gone");
        },
      },
    });
    await judgeAwait(hh, "a");
    expect(hh.diag.length).toBeGreaterThanOrEqual(1);
    expect(hh.diag.every((p) => p.level !== "error")).toBe(true);
  });
});

// ─────────────────────────── 装配注穿（default-assembly onRetroDone） ───────────────────────────

describe("assembleTaskLoopServices · onRetroDone 注穿", () => {
  it("config.onRetroDone 传入后 retro-done 落行触发钩子", async () => {
    const seen: CheckpointRow[] = [];
    const services = assembleTaskLoopServices({
      home: mkdtempSync(join(tmpdir(), "task-loop-hook-home-")),
      dbFile: ":memory:",
      onRetroDone: (row) => seen.push(row),
    });
    expect(services).toBeDefined();
    await append(services!.checkpoints, "alpha", "retro-done");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.slug).toBe("alpha");
    services!.dispose();
  });
});
