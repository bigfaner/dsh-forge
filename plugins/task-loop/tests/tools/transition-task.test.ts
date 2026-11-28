// transition_task tool 用例（task-tools-transition Goal #1）——schema 面（四键恰形 + enum）
// + 合法转移（状态真化 + 时间线 reason/actor）+ 非法拒绝（合法目标清单）+ completed/in_progress
// 占位守卫 + to_status 词表拒。
import { beforeEach, describe, expect, it } from "vitest";
import { createTransitionTaskTool } from "../../host/tools/transition-task.js";
import { TASK_TRANSITION_TARGET_ENUM, type TaskToolExecFace } from "../../host/tools/faces.js";
import { createTasksHarness, seedTask, type TasksHarness } from "../domain-tasks/harness.js";

let h: TasksHarness;

beforeEach(() => {
  h = createTasksHarness();
});

function makeTool() {
  return createTransitionTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
  });
}

const exec = {} as TaskToolExecFace;

describe("transition_task schema 面", () => {
  it("顶层属性恰为 slug/local_id/to_status/reason，均必填，顶层严格", () => {
    const t = makeTool();
    expect(Object.keys(t.parameters.properties).sort()).toEqual(["local_id", "reason", "slug", "to_status"]);
    expect(t.parameters.required).toEqual(["slug", "local_id", "to_status", "reason"]);
    expect(t.parameters.additionalProperties).toBe(false);
  });

  it("to_status enum = pending/suspended/blocked/skipped/rejected（completed 与 in_progress 不在词表）", () => {
    const t = makeTool();
    expect(t.parameters.properties.to_status.enum).toEqual([...TASK_TRANSITION_TARGET_ENUM]);
    expect(t.parameters.properties.to_status.enum).not.toContain("completed");
    expect(t.parameters.properties.to_status.enum).not.toContain("in_progress");
  });
});

describe("transition_task 合法转移", () => {
  it("pending → blocked：状态真化，时间线新增带 reason 的 transition 记录（actor=plugin-tool）", async () => {
    seedTask(h, "alpha", "1", { status: "pending" });
    const snap = await makeTool().execute({ slug: "alpha", local_id: "1", to_status: "blocked", reason: "上游阻塞" }, exec);
    expect(snap).toMatchObject({ slug: "alpha", localId: "1", taskStatus: "blocked" });
    const rows = h.db.prepare(`SELECT verb, from_status, to_status, note, actor FROM task_records WHERE task_id = ?`).all(`t-alpha-1`) as {
      verb: string;
      from_status: string;
      to_status: string;
      note: string;
      actor: string;
    }[];
    const last = rows[rows.length - 1];
    expect(last).toMatchObject({ verb: "transition", from_status: "pending", to_status: "blocked", note: "上游阻塞", actor: "plugin-tool" });
  });

  it("suspended → pending：重新入队", async () => {
    seedTask(h, "alpha", "2", { status: "suspended" });
    const snap = await makeTool().execute({ slug: "alpha", local_id: "2", to_status: "pending", reason: "resume" }, exec);
    expect(snap.taskStatus).toBe("pending");
  });

  it("skipped → rejected / rejected → pending：终态间人工纠偏边", async () => {
    seedTask(h, "alpha", "3", { status: "skipped" });
    expect((await makeTool().execute({ slug: "alpha", local_id: "3", to_status: "rejected", reason: "r" }, exec)).taskStatus).toBe("rejected");
    seedTask(h, "alpha", "4", { status: "rejected" });
    expect((await makeTool().execute({ slug: "alpha", local_id: "4", to_status: "pending", reason: "r" }, exec)).taskStatus).toBe("pending");
  });
});

describe("transition_task 非法转移拒绝", () => {
  it("无边的转移被拒且状态不变，错误信息列出当前态全部合法目标", async () => {
    seedTask(h, "alpha", "5", { status: "blocked" });
    await expect(
      makeTool().execute({ slug: "alpha", local_id: "5", to_status: "suspended", reason: "x" }, exec),
    ).rejects.toThrow(/合法目标 \[pending, skipped, rejected\]/);
    const row = h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(`t-alpha-5`) as { task_status: string };
    expect(row.task_status).toBe("blocked");
  });

  it("completed 任务一律被拒", async () => {
    seedTask(h, "alpha", "6", { status: "completed" });
    for (const to of ["pending", "suspended", "blocked", "skipped", "rejected"]) {
      await expect(makeTool().execute({ slug: "alpha", local_id: "6", to_status: to, reason: "x" }, exec)).rejects.toThrow();
    }
  });

  it("to_status = completed / in_progress 被词表拒", async () => {
    seedTask(h, "alpha", "7", { status: "pending" });
    await expect(makeTool().execute({ slug: "alpha", local_id: "7", to_status: "completed", reason: "x" }, exec)).rejects.toThrow(/to_status/);
    await expect(makeTool().execute({ slug: "alpha", local_id: "7", to_status: "in_progress", reason: "x" }, exec)).rejects.toThrow(/to_status/);
  });

  it("in_progress 任务占位守卫：拒且不写状态（在飞转移须经循环面——Goal #2）", async () => {
    seedTask(h, "alpha", "8", { status: "in_progress" });
    await expect(
      makeTool().execute({ slug: "alpha", local_id: "8", to_status: "suspended", reason: "pause it" }, exec),
    ).rejects.toThrow(/loop face/);
    const row = h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(`t-alpha-8`) as { task_status: string };
    expect(row.task_status).toBe("in_progress");
  });
});
