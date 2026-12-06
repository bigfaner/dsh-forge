// 重启重建等待处理的登记（end-of-loop-instruction 1.8——装配 reconcile 重建步集成灰盒）：
// 真实域服务进程内组装（':memory:' db + 临时 tasksHome），dispatch.jsonl 直写 loop-state 行，
// 断言三条 AC——finish-all/timeout/halt 重建、suspend 按 S3 渲染 + scenario 沿用、
// 循环来源已挂起任务入循环级「遗留」投影；另锚 不重建 / 会话补记 / 时序排序三边界。
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { deriveDirName } from "@dsh-forge/lib-path";
import taskLoopPlugin from "../../host/index.js";
import { FORGE_CHECKPOINTS_SERVICE_KEY, FORGE_TASKS_SERVICE_KEY } from "../../shared/contract-constants.js";
import { assembleTaskLoopServices, type TaskLoopAssembly } from "../../host/assembly/default-assembly.js";
import { forgeLogFileOf } from "../../host/events/log-listener.js";
import { renderInjection } from "../../host/loop/injection.js";
import { FORGE_PROGRESS_SCENARIO } from "../../host/progress/index.js";
import { createLoopRegistry, type LoopAwaitingRegistry } from "../../host/loop/registry.js";

/** createLoopDriver 生产 deps 捕获（装配注入断言面——漏接即 undefined；直通原实现） */
const driverDepsCapture = vi.hoisted(() => ({ deps: undefined as { settings?: { get(): Promise<unknown> } } | undefined }));
vi.mock("../../host/loop/driver.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../host/loop/driver.js")>();
  return {
    ...mod,
    createLoopDriver: (deps: Parameters<typeof mod.createLoopDriver>[0]) => {
      driverDepsCapture.deps = deps as never;
      return mod.createLoopDriver(deps);
    },
  };
});

const WS = "Z:\\project\\rebuild-demo";
const PROJECT_KEY = deriveDirName(WS);
const OWNER = "sess-owner";
const TAKER = "sess-taker";

function tempRoot(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** 事件日志文件落点（父目录先建后取——slug 子目录缺席 ENOENT） */
function mkdirAndLogFile(containerDir: string, slug: string): string {
  const file = forgeLogFileOf(containerDir, slug);
  mkdirSync(dirname(file), { recursive: true });
  return file;
}

interface Harness {
  readonly services: TaskLoopAssembly;
  readonly registry: LoopAwaitingRegistry;
  readonly containerDir: string;
  readonly tasks: TaskLoopAssembly["tasks"];
}

/** 装配组合根（真实域服务 + 注入 registry 缝——测试侧组合根唯一替身装配点） */
function build(settings?: { flywheel?: { reviewWaveThreshold?: number } } | { fail: true }): Harness {
  const tasksHome = tempRoot("task-loop-rebuild-");
  const registry = createLoopRegistry();
  const settingsGet =
    settings !== undefined && "fail" in settings
      ? (): Promise<never> => Promise.reject(new Error("settings read boom"))
      : settings !== undefined
        ? (): Promise<{ flywheel?: { reviewWaveThreshold?: number } }> => Promise.resolve(settings)
        : undefined;
  const services = assembleTaskLoopServices({
    home: tempRoot("task-loop-rebuild-home-"),
    dbFile: ":memory:",
    tasksHome,
    registry,
    resolveWsPath: () => WS,
    ...(settingsGet !== undefined ? { settings: { get: settingsGet } } : {}),
  })!;
  return { services, registry, containerDir: join(tasksHome, PROJECT_KEY), tasks: services.tasks };
}

function writeLoopState(harness: Harness, slug: string, ts: number, payload: Record<string, unknown>): void {
  const event = {
    ts,
    sessionId: typeof payload.ownerSessionId === "string" ? payload.ownerSessionId : OWNER,
    slug,
    type: "loop-state",
    payload: { contextSlug: slug, ...payload },
  };
  appendFileSync(forgeLogFileOf(harness.containerDir, slug), `${JSON.stringify(event)}\n`, "utf8");
}

/** 种容器：三任务——1.1 blocked（带 blocked 结算）、1.2 已完成、1.3 循环来源已挂起 */
async function seedContainer(harness: Harness, slug: string): Promise<void> {
  await harness.tasks.addTask({ acceptanceCriteria: ["验收判据"], projectKey: PROJECT_KEY, slug, title: "阻塞任务", brief: "b" });
  await harness.tasks.addTask({ acceptanceCriteria: ["验收判据"], projectKey: PROJECT_KEY, slug, title: "完成任务" });
  const t3 = await harness.tasks.addTask({ acceptanceCriteria: ["验收判据"], projectKey: PROJECT_KEY, slug, title: "遗留挂起" });
  await harness.tasks.claimTask({ projectKey: PROJECT_KEY, sessionId: "w-1", taskRef: { slug, localId: "1.1" }, loopSourced: true }); // 1.1
  await harness.tasks.submitTask({ projectKey: PROJECT_KEY, taskRef: { slug, localId: "1.1" }, result: "blocked", reason: "lint gate red", blockClassification: { kind: "new-problem" }, commitHash: "abc1234" });
  await harness.tasks.claimTask({ projectKey: PROJECT_KEY, sessionId: "w-2", taskRef: { slug, localId: "1.2" }, loopSourced: true }); // 1.2
  await harness.tasks.submitTask({ gate: { test: true }, projectKey: PROJECT_KEY, taskRef: { slug, localId: "1.2" }, result: "success", summary: "done" });
  await harness.tasks.claimTask({ projectKey: PROJECT_KEY, sessionId: "w-3", taskRef: { slug, localId: "1.3" }, loopSourced: true }); // 1.3 → suspended（最新 claim 仍 loop_sourced=1）
  await harness.tasks.transitionTask({ projectKey: PROJECT_KEY, taskId: t3.taskId, toStatus: "suspended", reason: "等待基线刷新", face: "tool" });
}

describe("重启重建等待处理的登记（装配 reconcile 重建步）", () => {
  it("AC1 · finish-all 最后一条 → 重建为等待处理：发起/接管取自事件，计数与飞轮现算入登记", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-finish");
    writeLoopState(harness, "rebuild-finish", 1000, {
      verb: "finish-all",
      scenario: "loop/finish-all",
      status: "completed",
      ownerSessionId: OWNER,
      takeoverSessions: [TAKER],
    });
    await harness.services.reconcile();
    const record = harness.registry.awaitingBySlug("rebuild-finish");
    expect(record).not.toBeUndefined();
    expect(record!.ownerSessionId).toBe(OWNER);
    expect([...record!.takeoverSessions]).toEqual([TAKER]);
    expect((record as unknown as { loopEnd: string }).loopEnd).toBe("finished-all");
    expect(record!.progress).toEqual({ completed: 1, pending: 0, blocked: 1 });
    // 阻塞信息现算：reason 取最新 blocked 结算、续跑说明取任务目录派生路径
    expect(record!.blockedInfo).toHaveLength(1);
    expect(record!.blockedInfo![0]).toMatchObject({ taskKey: "rebuild-finish/1.1", title: "阻塞任务", reason: "lint gate red", commitHash: "abc1234" });
    expect(record!.blockedInfo![0]!.resumeDoc).toMatch(/resume\.md$/);
    // 飞轮指标现算写入（无 first-pass 帧 → waveCount 0，缺席默认阈值 6）
    expect(record!.flywheel).toMatchObject({ waveCount: 0, threshold: 6, overThreshold: false, usedRounds: 0 });
    // 等待处理登记不占活循环门控（两册分离）
    expect(harness.registry.bySlug("rebuild-finish")).toBeUndefined();
    harness.services.dispose();
  });

  it("AC2 · suspend 最后一条 → 重建为挂起投影按 S3 渲染，scenario 沿用原值", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-suspend");
    writeLoopState(harness, "rebuild-suspend", 2000, {
      verb: "suspend",
      scenario: "loop/blocked-pool",
      status: "blocked",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    await harness.services.reconcile();
    const record = harness.registry.awaitingBySlug("rebuild-suspend")!;
    // scenario 沿用原值（重建投影——渲染与消费面的场景词单源）
    expect(record.rebuild?.lastLoopState).toEqual({ verb: "suspend", scenario: "loop/blocked-pool", status: "blocked" });
    // 挂起投影（deadlock 升级载荷——S3 渲染通道）
    expect(record.suspended?.escalation.kind).toBe("deadlock");
    expect(record.suspended?.escalation.source).toEqual({ slug: "rebuild-suspend" });
    // 注入断言走全链（与 injection.test.ts 同径——经 awaitHandling 入等待处理册 +
    // renderInjection awaiting 相位，不手传相位旁路自证）
    harness.registry.awaitHandling(record);
    const text = renderInjection(OWNER, harness.registry);
    expect(text).toContain("【任务循环·挂起】rebuild-suspend");
    // 重建径（verb=suspend）状态行换写「进程重启后循环无法续跑」（prompt-consolidation——S3_REBUILT_SUSPEND_STATUS_LINE）
    expect(text).toContain("循环受阻——进程重启后循环无法续跑");
    expect(text).toContain("任务级：rebuild-suspend/1.1");
    harness.services.dispose();
  });

  it("AC3 · 循环来源的已挂起任务入「遗留」投影（不论 verb）；手工挂起不在列", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-leftover");
    // 手工挂起（claim 径 loopSourced 缺省 false → 最新 claim 无循环来源）
    const manual = await harness.tasks.addTask({ acceptanceCriteria: ["验收判据"], projectKey: PROJECT_KEY, slug: "rebuild-leftover", title: "手工挂起" });
    await harness.tasks.claimTask({ projectKey: PROJECT_KEY, sessionId: "w-9", taskRef: { slug: "rebuild-leftover", localId: "1.4" } });
    await harness.tasks.transitionTask({ projectKey: PROJECT_KEY, taskId: manual.taskId, toStatus: "suspended", reason: "人工暂停", face: "tool" });
    writeLoopState(harness, "rebuild-leftover", 3000, {
      verb: "finish-all",
      scenario: "loop/finish-all",
      status: "completed",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    await harness.services.reconcile();
    const record = harness.registry.awaitingBySlug("rebuild-leftover")!;
    expect(record.rebuild?.leftoverSuspended).toEqual(["rebuild-leftover/1.3"]);
    harness.services.dispose();
  });

  it("startup/stop 最后一条或无 loop-state → 不重建", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-skip");
    writeLoopState(harness, "rebuild-skip", 4000, {
      verb: "startup",
      scenario: "startup/from-scratch",
      status: "running",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    writeLoopState(harness, "rebuild-skip", 5000, {
      verb: "stop",
      scenario: "loop/stopped",
      status: "completed",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    await harness.services.reconcile();
    expect(harness.registry.awaitingAll()).toEqual([]);
    harness.services.dispose();
  });

  it("末条 startup/stop 遮蔽更早的可重建 verb → 不重建（取最后一条 loop-state，不回捞）", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-shadowed");
    writeLoopState(harness, "rebuild-shadowed", 9000, {
      verb: "suspend",
      scenario: "loop/blocked-pool",
      status: "blocked",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    writeLoopState(harness, "rebuild-shadowed", 9100, {
      verb: "startup",
      scenario: "startup/from-scratch",
      status: "running",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    writeLoopState(harness, "rebuild-shadowed", 9200, {
      verb: "stop",
      scenario: "loop/stopped",
      status: "completed",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    await harness.services.reconcile();
    // 最后一条 loop-state 为 stop → 不重建（不跳过它去捞更早的 suspend）
    expect(harness.registry.awaitingAll()).toEqual([]);
    harness.services.dispose();
  });

  it("重建时为发起与接管会话补记容器目录（sink.remember）", async () => {
    const harness = build();
    await seedContainer(harness, "rebuild-remember");
    writeLoopState(harness, "rebuild-remember", 6000, {
      verb: "timeout",
      scenario: "loop/timeout",
      status: "blocked",
      ownerSessionId: OWNER,
      takeoverSessions: [TAKER],
    });
    await harness.services.reconcile();
    expect(harness.services.forgeEvents?.dirOf(OWNER)).toBe(harness.containerDir);
    expect(harness.services.forgeEvents?.dirOf(TAKER)).toBe(harness.containerDir);
    harness.services.dispose();
  });

  it("重建径飞轮阈值读 settings flywheel.reviewWaveThreshold 当前值（2 个等待处置挂起事件即越阈——新口径 waveCount = dispatch.jsonl suspend 计数）", async () => {
    const harness = build({ flywheel: { reviewWaveThreshold: 2 } });
    const slug = "rebuild-threshold";
    await seedContainer(harness, slug);
    const cp = { projectKey: PROJECT_KEY, containerSlug: slug, baseCommitHash: "base-c1", snapshots: { tasksTotal: 3, commitsTotal: 5, fixesTotal: 1, evidenceDebtsTotal: 0 } };
    await harness.services.checkpoints.appendCheckpoint({ ...cp, mark: "review-wave-N" } as never);
    await harness.services.checkpoints.appendCheckpoint({ ...cp, mark: "review-wave-N" } as never);
    // 等待处置挂起事件两道（非用户主动暂停场景——修正波次新口径取数源）
    for (const ts of [10100, 10200]) {
      writeLoopState(harness, slug, ts, {
        verb: "suspend",
        scenario: FORGE_PROGRESS_SCENARIO.suspendRecurrenceEscalation,
        status: "blocked",
        ownerSessionId: OWNER,
        takeoverSessions: [],
      });
    }
    writeLoopState(harness, slug, 11000, {
      verb: "finish-all",
      scenario: "loop/finish-all",
      status: "completed",
      ownerSessionId: OWNER,
      takeoverSessions: [],
    });
    await harness.services.reconcile();
    // 越阈判定与 threshold 落值读 settings 当前值（2）——非默认 6
    expect(harness.registry.awaitingBySlug(slug)!.flywheel).toMatchObject({ waveCount: 2, threshold: 2, overThreshold: true });
    harness.services.dispose();
  });

  it("settings 读面缺席/读故障 → 阈值回落默认 6", async () => {
    for (const settings of [undefined, { fail: true } as const]) {
      const harness = build(settings);
      const slug = settings === undefined ? "rebuild-default" : "rebuild-fallback";
      await seedContainer(harness, slug);
      writeLoopState(harness, slug, 12000, {
        verb: "finish-all",
        scenario: "loop/finish-all",
        status: "completed",
        ownerSessionId: OWNER,
        takeoverSessions: [],
      });
      await harness.services.reconcile();
      expect(harness.registry.awaitingBySlug(slug)!.flywheel).toMatchObject({ waveCount: 0, threshold: 6, overThreshold: false });
      harness.services.dispose();
    }
  });

  it("多条登记按事件时间先后排序入册", async () => {
    const harness = build();
    const slugLate = "rebuild-order";
    const slugEarly = "rebuild-order-early";
    await seedContainer(harness, slugLate);
    await seedContainer(harness, slugEarly);
    writeLoopState(harness, slugLate, 8000, { verb: "halt", scenario: "loop/halt", status: "blocked", ownerSessionId: OWNER, takeoverSessions: [] });
    writeLoopState(harness, slugEarly, 7000, { verb: "timeout", scenario: "loop/timeout", status: "blocked", ownerSessionId: OWNER, takeoverSessions: [] });
    await harness.services.reconcile();
    expect(harness.registry.awaitingAll().map((r) => r.source.slug)).toEqual([slugEarly, slugLate]);
    const early = harness.registry.awaitingBySlug(slugEarly)!;
    const late = harness.registry.awaitingBySlug(slugLate)!;
    expect((early as unknown as { loopEnd: string }).loopEnd).toBe("timeout");
    expect((late as unknown as { loopEnd: string }).loopEnd).toBe("halted");
    harness.services.dispose();
  });
});

describe("生产装配 settings 读缝接线（重建径飞轮阈值随 forgeSettings 当前值变化）", () => {
  const SLUG = "rebuild-live-settings";
  const PROJECT_KEY = "p-settings";
  const DB_FILE = "tl.db";

  /** 最小结构化 ctx（reflect.provide/get 同 Map——forgeSettings 服务替身挂 services 袋） */
  function stubCtx(services: Record<string, unknown>): unknown {
    return {
      reflect: {
        provide(name: string, value?: unknown) {
          services[name] = value;
        },
        get(name: string) {
          return services[name];
        },
        get props() {
          return services;
        },
      },
      plugin(_options: { name: string }) {},
      inject(deps: readonly string[], cb: (scope: Record<string, unknown>) => void) {
        const key = deps[0] as string;
        if (services[key] !== undefined) cb({ [key]: services[key] });
      },
    };
  }

  /** 种容器：文件 db（跨「重启」持久）+ 两道 review-wave 检查点 + 两道等待处置挂起事件 + finish-all 末条 loop-state */
  async function seed(home: string, tasksHome: string): Promise<void> {
    const services = assembleTaskLoopServices({
      home,
      dbFile: join(home, DB_FILE),
      tasksHome,
      resolveWsPath: () => WS,
    })!;
    try {
      await services.tasks.addTask({ acceptanceCriteria: ["验收判据"], projectKey: PROJECT_KEY, slug: SLUG, title: "T" });
      const cp = {
        projectKey: PROJECT_KEY,
        containerSlug: SLUG,
        baseCommitHash: "base-c1",
        snapshots: { tasksTotal: 1, commitsTotal: 1, fixesTotal: 0, evidenceDebtsTotal: 0 },
      };
      await services.checkpoints.appendCheckpoint({ ...cp, mark: "review-wave-N" } as never);
      await services.checkpoints.appendCheckpoint({ ...cp, mark: "review-wave-N" } as never);
    } finally {
      services.dispose();
    }
    const logFile = mkdirAndLogFile(join(tasksHome, PROJECT_KEY), SLUG);
    // 等待处置挂起事件两道（修正波次新口径取数源——waveCount 2 供越阈判定断言）
    const suspendLines = [800, 900]
      .map((ts) =>
        JSON.stringify({
          ts,
          sessionId: OWNER,
          slug: SLUG,
          type: "loop-state",
          payload: { contextSlug: SLUG, verb: "suspend", scenario: FORGE_PROGRESS_SCENARIO.suspendRecurrenceEscalation, status: "blocked", ownerSessionId: OWNER, takeoverSessions: [] },
        }),
      )
      .join("\n");
    appendFileSync(logFile, `${suspendLines}\n`);
    appendFileSync(
      logFile,
      `${JSON.stringify({
        ts: 1000,
        sessionId: OWNER,
        slug: SLUG,
        type: "loop-state",
        payload: { contextSlug: SLUG, verb: "finish-all", scenario: "loop/finish-all", status: "completed", ownerSessionId: OWNER, takeoverSessions: [] },
      })}\n`,
      "utf8",
    );
  }

  /** 经 taskLoopPlugin 正式入口装配（生产 wiring 唯一被测物——settingsReadFaceOf 注入行） */
  function apply(ctxServices: Record<string, unknown>, home: string, tasksHome: string): { dispose: () => void; registry: LoopAwaitingRegistry } {
    const registry = createLoopRegistry();
    const dispose = taskLoopPlugin(stubCtx(ctxServices), {
      home,
      dbFile: join(home, DB_FILE),
      tasksHome,
      registry,
      diag: () => {},
    });
    return { dispose, registry };
  }

  it("AC · 装配后改设置：重启重建读到的阈值 = flywheel.reviewWaveThreshold 当前值（非默认 6）", async () => {
    const home = tempRoot("task-loop-live-home-");
    const tasksHome = tempRoot("task-loop-live-");
    await seed(home, tasksHome);
    const ctxServices: Record<string, unknown> = {};
    let threshold = 2;
    ctxServices["forgeSettings"] = { get: async () => ({ flywheel: { reviewWaveThreshold: threshold } }) };
    // 第一次装配：重建阈值取设置当前值（2 波即越阈——非默认 6）
    const first = apply(ctxServices, home, tasksHome);
    await vi.waitFor(() => expect(first.registry.awaitingBySlug(SLUG)).toBeDefined());
    expect(first.registry.awaitingBySlug(SLUG)!.flywheel).toMatchObject({ waveCount: 2, threshold: 2, overThreshold: true });
    first.dispose();
    // 改设置（core 单门改完即生效语义——重建读面每消费点现查不缓存）后重启重建 → 阈值随之变化
    threshold = 5;
    const second = apply(ctxServices, home, tasksHome);
    await vi.waitFor(() => expect(second.registry.awaitingBySlug(SLUG)).toBeDefined());
    expect(second.registry.awaitingBySlug(SLUG)!.flywheel).toMatchObject({ waveCount: 2, threshold: 5, overThreshold: false });
    second.dispose();
  });

  it("forgeSettings 服务缺席 → 读缝 fail-soft，阈值回落默认 6（降级不阻载）", async () => {
    const home = tempRoot("task-loop-live-home-");
    const tasksHome = tempRoot("task-loop-live-");
    await seed(home, tasksHome);
    const only = apply({}, home, tasksHome);
    await vi.waitFor(() => expect(only.registry.awaitingBySlug(SLUG)).toBeDefined());
    expect(only.registry.awaitingBySlug(SLUG)!.flywheel).toMatchObject({ threshold: 6, overThreshold: false });
    only.dispose();
  });

  it("种子任务经生产入口可达（FORGE_TASKS_SERVICE_KEY 具名面在场——防假绿的装配前置自证）", async () => {
    const home = tempRoot("task-loop-live-home-");
    const tasksHome = tempRoot("task-loop-live-");
    await seed(home, tasksHome);
    const ctxServices: Record<string, unknown> = {};
    const { dispose } = apply(ctxServices, home, tasksHome);
    const tasks = ctxServices[FORGE_TASKS_SERVICE_KEY] as { taskStats(q: { projectKey: string; slug: string }): Promise<{ byStatus: Record<string, number> }> };
    const stats = await tasks.taskStats({ projectKey: PROJECT_KEY, slug: SLUG });
    expect(stats.byStatus.pending).toBe(1);
    const checkpoints = ctxServices[FORGE_CHECKPOINTS_SERVICE_KEY] as { listCheckpoints(q: { projectKey: string; slug: string }): Promise<unknown[]> };
    expect(await checkpoints.listCheckpoints({ projectKey: PROJECT_KEY, slug: SLUG })).toHaveLength(2);
    dispose();
  });

  describe("驱动器径 settings 读缝生产接线（N1″——飞轮阈值两径同口径）", () => {
    it("生产装配入口：createLoopDriver 注入的读面读 forgeSettings 当前值——改设置后驱动器写回阈值随之变化", async () => {
      const home = tempRoot("task-loop-driver-home-");
      const tasksHome = tempRoot("task-loop-driver-");
      const ctxServices: Record<string, unknown> = {};
      let threshold = 2;
      ctxServices["forgeSettings"] = { get: async () => ({ flywheel: { reviewWaveThreshold: threshold } }) };
      const { dispose } = apply(ctxServices, home, tasksHome);
      try {
        // 装配锚：注入行被删 → deps.settings 缺席 → 本断言红
        expect(driverDepsCapture.deps?.settings).not.toBeUndefined();
        // 读面现查语义：每调现读（AGENTS 1.6）——驱动器收口写回时阈值 = 设置当前值
        expect(await driverDepsCapture.deps!.settings!.get()).toMatchObject({ flywheel: { reviewWaveThreshold: 2 } });
        threshold = 5;
        expect(await driverDepsCapture.deps!.settings!.get()).toMatchObject({ flywheel: { reviewWaveThreshold: 5 } });
      } finally {
        dispose();
      }
    });

    it("forgeSettings 缺席 → 驱动器读面 get() = undefined（消费侧回落默认 6 语义）", async () => {
      const home = tempRoot("task-loop-driver-home-");
      const tasksHome = tempRoot("task-loop-driver-");
      const { dispose } = apply({}, home, tasksHome);
      try {
        expect(driverDepsCapture.deps?.settings).not.toBeUndefined();
        expect(await driverDepsCapture.deps!.settings!.get()).toBeUndefined();
      } finally {
        dispose();
      }
    });
  });
});
