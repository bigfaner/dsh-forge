// query_task / list_tasks / task_stats / update_task / unblock_task / pause_task 工具层
// 契约测试（plugin-task-loop 1.11——slug 化工具面）：slug 必填、pause reason 必带、
// unblock 结算负载黑名单、happy path 走域动词。
import { beforeEach, describe, expect, it } from "vitest";
import { TASK_STATUSES } from "@dsh-forge/lib-api/labels";
import { createListTasksTool } from "../../host/tools/list-tasks.js";
import { createPauseTaskTool } from "../../host/tools/pause-task.js";
import { createQueryTaskTool } from "../../host/tools/query-task.js";
import { createSubmitTaskTool } from "../../host/tools/submit-task.js";
import { createTaskStatsTool } from "../../host/tools/task-stats.js";
import { createUnblockTaskTool, SETTLEMENT_LOAD_KEYS } from "../../host/tools/unblock-task.js";
import { createUpdateTaskTool } from "../../host/tools/update-task.js";
import { createTasksHarness, seedEdge, seedRecord, seedTask, type TasksHarness } from "../domain-tasks/harness.js";

let h: TasksHarness;

beforeEach(() => {
  h = createTasksHarness();
});

function toolOf(name: string) {
  const deps = { verbDeps: h.verbDeps, resolveProjectKey: () => h.projectKey };
  switch (name) {
    case "query":
      return createQueryTaskTool(deps);
    case "list":
      return createListTasksTool(deps);
    case "stats":
      return createTaskStatsTool(deps);
    case "update":
      return createUpdateTaskTool(deps);
    case "unblock":
      return createUnblockTaskTool(deps);
    case "pause":
      return createPauseTaskTool(deps);
    default:
      return createSubmitTaskTool(deps);
  }
}

describe("query_task slug 必填 + 读面走通", () => {
  it("slug / local_id 缺席即拒", async () => {
    const tool = toolOf("query");
    await expect(tool.execute({ local_id: "1" }, {})).rejects.toThrow(/slug/);
    await expect(tool.execute({ slug: "alpha" }, {})).rejects.toThrow(/local_id/);
    await expect(tool.execute("nope", {})).rejects.toThrow(/arguments must be an object/);
  });

  it("恒返回前置、后继、时间线、会话四节（include 布尔退役）", async () => {
    const pre = seedTask(h, "alpha", "0", { status: "completed" });
    const self = seedTask(h, "alpha", "1");
    seedEdge(h, self, pre);
    seedRecord(h, self, { verb: "claim" });
    const r = (await toolOf("query").execute({ slug: "alpha", local_id: "1" }, {})) as {
      prerequisites: { slug: string; localId: string; origin?: string }[];
      records: unknown[];
      waitingOnMe: unknown[];
      sessions: unknown[];
    };
    expect(r.prerequisites).toEqual([{ slug: "alpha", localId: "0", taskStatus: "completed", origin: "manual" }]);
    expect(r.records.length).toBeGreaterThan(0);
    expect(r.waitingOnMe).toEqual([]); // 恒在场——空节为空数组而非键缺席
    expect(Array.isArray(r.sessions)).toBe(true);
  });

  it("schema 顶层属性恰为 slug、local_id", () => {
    const tool = toolOf("query");
    expect(Object.keys(tool.parameters.properties)).toEqual(["slug", "local_id"]);
  });

  it("时间线超 50 行：域动词仍返回完整时间线，渲染只出最近 50 行并附总行数提示", async () => {
    const self = seedTask(h, "alpha", "1");
    for (let i = 0; i < 55; i++) {
      seedRecord(h, self, { verb: `v${i}`, createdAt: `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z` });
    }
    const tool = toolOf("query");
    const r = (await tool.execute({ slug: "alpha", local_id: "1" }, {})) as { records: unknown[] };
    expect(r.records).toHaveLength(55); // 截断只在渲染层
    const rendered = tool.output.render({}, r);
    const text = rendered[0]!.text;
    expect(text).toContain("(last 50 of 55 total)");
    expect(text).toContain("  - v5 "); // 最早保留行 = 第 51 条（0 基索引 5 起）
    expect(text).toContain("  - v54");
    expect(text).not.toContain("  - v4 "); // 第 50 条之前的不渲染
    expect((text.match(/^  - v\d+/gm) ?? []).length).toBe(50);
  });
});

describe("list_tasks slug 可选过滤 + statusFilter 词表收窄", () => {
  it("slug 缺省全库 / 指定 slug 单容器过滤（返回 {cards} 匹配 output schema——bug: 裸数组被 host 校验拒）", async () => {
    seedTask(h, "alpha", "1");
    seedTask(h, "beta", "2");
    const all = (await toolOf("list").execute({}, {})) as { cards: { slug: string }[] };
    expect(Array.isArray(all)).toBe(false); // 必须是对象而非裸数组（output schema type: "object"）
    expect(all.cards).toHaveLength(2);
    const scoped = (await toolOf("list").execute({ slug: "alpha" }, {})) as { cards: { slug: string }[] };
    expect(scoped.cards).toHaveLength(1);
    expect(scoped.cards[0].slug).toBe("alpha");
  });

  it("返回值零显式 undefined 键（dsh harness 输出边界：显式 undefined 属性值 → 整结果 not lossless JSON 拒绝）", async () => {
    // 三卡各触一条可选键分支：缺省（全 NULL） / 在场（priority + completed 耗时 + fix 源）
    const src = seedTask(h, "alpha", "1");
    seedTask(h, "alpha", "fix-1", { status: "completed", fixOfTaskId: src, priority: "P0" });
    seedRecord(h, `t-alpha-fix-1`, { verb: "claim", createdAt: "2026-01-01T00:00:00.000Z" });
    seedRecord(h, `t-alpha-fix-1`, { verb: "submit", createdAt: "2026-01-01T00:00:05.000Z" });
    const value = (await toolOf("list").execute({}, {})) as Record<string, unknown>;
    expect(value.cards).toHaveLength(2);
    expect(value.cards[1]).toMatchObject({ priority: "P0", actualDurationMs: 5000, sourceTask: { slug: "alpha", localId: "1" } });
    const undefKeys: string[] = [];
    const walk = (x: unknown, path: string): void => {
      if (x === null || typeof x !== "object") return;
      for (const [k, v] of Object.entries(x)) {
        if (v === undefined) undefKeys.push(path + k);
        else walk(v, `${path}${k}.`);
      }
    };
    walk(value, "");
    expect(undefKeys).toEqual([]);
    // 缺省卡：可选键缺席（非键在场值 undefined）
    expect(Object.keys(value.cards[0]).sort()).toEqual(
      ["containerSlug", "localId", "prerequisites", "sessionCount", "slug", "taskStatus", "taskId", "taskType", "title"].sort(),
    );
    expect(JSON.parse(JSON.stringify(value))).toStrictEqual(value); // 无损往返
  });

  it("status 词表外元素拒（schema enum 八态 + 执行点兜底同词表）", async () => {
    await expect(toolOf("list").execute({ status: ["doing"] }, {})).rejects.toThrow(/must only contain/);
  });

  it("schema 顶层属性恰为 slug、search、status；status enum 恰为八态词表", () => {
    const tool = toolOf("list");
    expect(Object.keys(tool.parameters.properties)).toEqual(["slug", "search", "status"]);
    expect((tool.parameters.properties as Record<string, { items?: { enum?: string[] } }>).status?.items?.enum).toEqual([
      ...TASK_STATUSES,
    ]);
  });
});

describe("task_stats slug 可选读数", () => {
  it("byStatus/unmetPending/gatedPending 读数透传", async () => {
    const pre = seedTask(h, "alpha", "0", { status: "pending" });
    const waiterId = seedTask(h, "alpha", "1") as string;
    seedEdge(h, waiterId, pre);
    const r = (await toolOf("stats").execute({ slug: "alpha" }, {})) as {
      total: number;
      byStatus: Record<string, number>;
      unmetPending: number;
      gatedPending: number;
    };
    expect(r.total).toBe(2);
    expect(r.byStatus.pending).toBe(2);
    expect(r.unmetPending).toBe(1);
    expect(r.gatedPending).toBe(0);
  });
});

describe("update_task slug 必填 + 宽字段 partial", () => {
  it("slug / local_id 缺席即拒", async () => {
    const tool = toolOf("update");
    await expect(tool.execute({ local_id: "1", title: "X" }, {})).rejects.toThrow(/slug/);
    await expect(tool.execute({ slug: "alpha", title: "X" }, {})).rejects.toThrow(/local_id/);
  });

  it("给定字段改写、未给不动（brief/priority；context KEY=VALUE 解析）", async () => {
    seedTask(h, "alpha", "1", { brief: "旧" });
    const r = (await toolOf("update").execute(
      { slug: "alpha", local_id: "1", brief: "新", priority: "P1", context: ["A=1"] },
      {},
    )) as { brief?: string; priority?: string; context?: Record<string, string>; title: string };
    expect(r.brief).toBe("新");
    expect(r.priority).toBe("P1");
    expect(r.context).toEqual({ A: "1" });
    expect(r.title).toBe("任务 1"); // 未给不动
  });
});

describe("unblock_task reason 必带 + 结算负载黑名单", () => {
  it("reason 缺席/空白即拒（工具层先证）", async () => {
    const tool = toolOf("unblock");
    await expect(tool.execute({ slug: "alpha", local_id: "1" }, {})).rejects.toThrow(/reason/);
    await expect(tool.execute({ slug: "alpha", local_id: "1", reason: "  " }, {})).rejects.toThrow(/reason must be a non-empty string/);
  });

  it("结算面负载键命中即拒（ac_results / gate 指认 submit_task）", async () => {
    const tool = toolOf("unblock");
    await expect(tool.execute({ slug: "alpha", local_id: "1", reason: "x", ac_results: [] }, {})).rejects.toThrow(/submit_task/);
    await expect(
      tool.execute({ slug: "alpha", local_id: "1", reason: "x", gate: { compile: true, fmt: true, lint: true, test: true } }, {}),
    ).rejects.toThrow(/settlement\/gate\/AC loads/);
  });

  it("结算负载键名单恰为 11 个现役键（facets 已退役不在名单，reason 不在名单内），逐键命中即拒", async () => {
    expect([...SETTLEMENT_LOAD_KEYS]).toEqual([
      "result",
      "summary",
      "files",
      "ac_results",
      "key_decisions",
      "commit_hash",
      "notes",
      "gate",
      "evidence",
      "evidence_debt",
      "blocked",
    ]);
    const tool = toolOf("unblock");
    for (const key of SETTLEMENT_LOAD_KEYS) {
      const value = key === "ac_results" ? [] : key === "gate" ? { compile: true } : "x";
      await expect(tool.execute({ slug: "alpha", local_id: "1", reason: "x", [key]: value }, {})).rejects.toThrow(
        /settlement\/gate\/AC loads are not accepted/,
      );
    }
  });

  it("blocked → pending 走通（域唯一入口格）", async () => {
    seedTask(h, "alpha", "1", { status: "blocked" });
    const r = (await toolOf("unblock").execute({ slug: "alpha", local_id: "1", reason: "阻塞解除" }, {})) as { status: string };
    expect(r.status).toBe("pending");
  });

  it("非 blocked 卡即拒（agent 矩阵先验透传）", async () => {
    seedTask(h, "alpha", "1", { status: "pending" });
    await expect(toolOf("unblock").execute({ slug: "alpha", local_id: "1", reason: "x" }, {})).rejects.toThrow();
  });
});

describe("pause_task reason 必带 + in_progress → suspended", () => {
  it("reason 缺席/空白即拒（工具层先证）", async () => {
    const tool = toolOf("pause");
    await expect(tool.execute({ slug: "alpha", local_id: "1" }, {})).rejects.toThrow(/reason/);
    await expect(tool.execute({ slug: "alpha", local_id: "1", reason: "" }, {})).rejects.toThrow();
  });

  it("slug + local_id 两显式参解析走域 pauseTask → suspended", async () => {
    seedTask(h, "alpha", "1", { status: "in_progress" });
    const r = (await toolOf("pause").execute({ slug: "alpha", local_id: "1", reason: "改写简报" }, {})) as {
      taskStatus: string;
      slug: string;
      localId: string;
    };
    expect(r.taskStatus).toBe("suspended");
    expect(r.slug).toBe("alpha");
    expect(r.localId).toBe("1");
    const row = h.db.prepare(`SELECT task_status FROM task_tasks WHERE slug='alpha' AND local_id='1'`).get() as { task_status: string };
    expect(row.task_status).toBe("suspended");
    // 审计行：transition（actor='core'，reason 落 note 列）
    const rec = h.db.prepare(`SELECT verb, actor, note FROM task_records WHERE verb='transition'`).get() as { verb: string; actor: string; note: string };
    expect(rec).toMatchObject({ verb: "transition", actor: "core", note: "改写简报" });
  });
});
