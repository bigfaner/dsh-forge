// spec → 任务循环交接事件（spec-stage-handoff §四）：拆解任务使 spec 由已批准转入实现中时，
// add_tasks 向当前会话写入 'forge/spec-handoff' { slug }。写入判据 = forgeSpecs.startSpec
// 的返回值（{ from, to } | null）；null = 已开工，抛错 = 非 spec 容器或开工失败。
import { beforeEach, describe, expect, it } from "vitest";
import { SPEC_HANDOFF_EVENT_TYPE } from "@dsh-forge/lib-api/dto/forge";
import { createAddTasksTool, type SpecStartFace } from "../../host/tools/add-tasks.js";
import { createTasksService } from "../../host/domain/tasks/service.js";
import type { ForgeDiagBase, ToolExecFace } from "../../host/faces.js";
import { createTasksHarness, type TasksHarness } from "../domain-tasks/harness.js";

type StartSpec = SpecStartFace["startSpec"];
type Diag = (payload: ForgeDiagBase) => void;

const STARTED = { from: "approved", to: "in_progress" } as const;
const ONE_TASK = { slug: "spec-demo", tasks: [{ local_id: "1", title: "A", expert: "feature-builder", facets: ["pure-logic"], acceptance_criteria: ["验收判据"] }] };

let h: TasksHarness;

/** 会话替身：append 记录写入的事件；origin 给值即子会话 */
function sessionWithAppend(origin?: string): { appended: { type: string; data: unknown }[]; exec: ToolExecFace } {
  const appended: { type: string; data: unknown }[] = [];
  const session = {
    id: "s-1",
    header: { cwd: "Z:\\project\\handoff", ...(origin !== undefined ? { origin } : {}) },
    append: (type: string, data: unknown) => {
      appended.push({ type, data });
    },
  };
  return { appended, exec: { agent: { session } } as unknown as ToolExecFace };
}

function toolWith(startSpec: StartSpec, diag?: Diag): ReturnType<typeof createAddTasksTool> {
  const service = createTasksService({ db: h.db, events: { emitTasksChanged: () => {} }, resolveWsPath: () => "" });
  return createAddTasksTool({ tasks: service, resolveProjectKey: () => h.projectKey, specStartOf: () => ({ startSpec }), ...(diag !== undefined ? { diag } : {}) });
}

function run(tool: ReturnType<typeof createAddTasksTool>, exec: ToolExecFace): Promise<{ ok: boolean; summary?: { added: number } }> {
  return tool.execute(structuredClone(ONE_TASK), exec) as Promise<{ ok: boolean; summary?: { added: number } }>;
}

beforeEach(() => {
  h = createTasksHarness();
});

describe("add_tasks 成功回执", () => {
  const HINT = "是否执行任务由用户明确指示";

  it("拆解成功回执含「是否执行任务由用户明确指示」", () => {
    const tool = toolWith(() => null);
    const text = tool.output.render({}, { ok: true, slug: "spec-demo", summary: { added: 1, reused: 0 }, results: [] } as never).map((p) => ("text" in p ? p.text : "")).join("\n");
    expect(text).toContain(HINT);
  });

  it("拒绝回执不含该句", () => {
    const tool = toolWith(() => null);
    const text = tool.output.render({}, { ok: false, slug: "spec-demo", errors: [] } as never).map((p) => ("text" in p ? p.text : "")).join("\n");
    expect(text).not.toContain(HINT);
  });
});

describe("add_tasks 写 spec 交接事件", () => {
  it("spec 由已批准转入实现中：向当前会话写入交接事件，载荷含 spec 的 slug", async () => {
    const session = sessionWithAppend();
    // 方法体读 this：窄面调用必须带接收者（拆下方法再调即 this 为 undefined）
    const startSpec = function (this: unknown): ReturnType<StartSpec> {
      if (this === undefined) throw new TypeError("startSpec called without receiver");
      return STARTED;
    };
    expect((await run(toolWith(startSpec), session.exec)).ok).toBe(true);
    expect(SPEC_HANDOFF_EVENT_TYPE).toBe("forge/spec-handoff");
    expect(session.appended).toEqual([{ type: SPEC_HANDOFF_EVENT_TYPE, data: { slug: "spec-demo" } }]);
  });

  it("spec 已处于实现中（startSpec 返回 null）：不写交接事件，零诊断", async () => {
    const session = sessionWithAppend();
    const diags: ForgeDiagBase[] = [];
    expect((await run(toolWith(() => null, (p) => diags.push(p)), session.exec)).ok).toBe(true);
    expect(session.appended).toEqual([]);
    expect(diags).toEqual([]);
  });

  it("取不到会话对象：不写交接事件，拆解任务照常成功", async () => {
    expect(await run(toolWith(() => STARTED), {} as ToolExecFace)).toMatchObject({ ok: true, summary: { added: 1 } });
  });

  it("子会话（header.origin = subagent）：不写交接事件", async () => {
    const session = sessionWithAppend("subagent");
    expect((await run(toolWith(() => STARTED), session.exec)).ok).toBe(true);
    expect(session.appended).toEqual([]);
  });

  it("不在协作状态的会话（日志无 forge/spec 事件）：同样写交接事件", async () => {
    const session = sessionWithAppend();
    expect((await run(toolWith(() => STARTED), session.exec)).ok).toBe(true);
    expect(session.appended).toEqual([{ type: SPEC_HANDOFF_EVENT_TYPE, data: { slug: "spec-demo" } }]);
  });

  it("开工服务调用抛错：拆解任务照常成功 + warn 诊断 + 不写交接事件", async () => {
    const session = sessionWithAppend();
    const diags: ForgeDiagBase[] = [];
    const out = await run(
      toolWith(() => {
        throw new Error("spec boom");
      }, (p) => diags.push(p)),
      session.exec,
    );
    expect(out.ok).toBe(true);
    expect(session.appended).toEqual([]);
    expect(diags).toEqual([expect.objectContaining({ level: "warn", event: "task-spec-start" })]);
  });

  it("交接事件写入抛错：拆解任务照常成功 + warn 诊断，不重试", async () => {
    let attempts = 0;
    const exec = {
      agent: {
        session: {
          id: "s-1",
          header: { cwd: "Z:\\project\\handoff" },
          append: () => {
            attempts += 1;
            throw new Error("append boom");
          },
        },
      },
    } as unknown as ToolExecFace;
    const diags: ForgeDiagBase[] = [];
    expect(await run(toolWith(() => STARTED, (p) => diags.push(p)), exec)).toMatchObject({ ok: true, summary: { added: 1 } });
    expect(attempts).toBe(1);
    expect(diags).toEqual([expect.objectContaining({ level: "warn", event: "task-spec-handoff", sessionId: "s-1" })]);
  });

  it("旧版 spec 插件（startSpec 无返回值）：不写交接事件", async () => {
    const session = sessionWithAppend();
    expect((await run(toolWith(() => undefined as never), session.exec)).ok).toBe(true);
    expect(session.appended).toEqual([]);
  });
});
