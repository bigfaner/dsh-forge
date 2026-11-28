// 任务 type / facets 词表 schema 封闭 pin（pitfall type-fail-loud-unknown-task-type +
// task-tools-card-query——校验优先落注册面 schema 层）：add_tasks 任务项的 type 参数携
// TASK_TYPES 全集 enum、facets 携强制域封闭词表 enum；update_task 的 type 参数同源同词表。
import { describe, expect, it } from "vitest";
import { TASK_TYPES } from "@dsh-forge/lib-api/labels";
import { createAddTasksTool } from "../../host/tools/add-tasks.js";
import { createUpdateTaskTool } from "../../host/tools/update-task.js";
import { TASK_TYPE_ENUM } from "../../host/tools/faces.js";
import { TASK_FACET_ENUM } from "../../shared/contract-constants.js";

const tool = createAddTasksTool({ tasks: {} as never, resolveProjectKey: () => "p" });
const itemSchema = tool.parameters.properties["tasks"].items as {
  type: string;
  properties: Record<string, { enum?: readonly string[]; items?: { enum?: readonly string[] } }>;
  required?: readonly string[];
};

describe("任务 type 词表 schema 封闭（schema 层校验优先——写入代码不加硬检查）", () => {
  it("TASK_TYPE_ENUM 单源 = contracts TASK_TYPES 全集（add_tasks 与 pin 同消费一常量，禁复制）", () => {
    expect(TASK_TYPE_ENUM).toEqual([...TASK_TYPES]);
    expect(itemSchema.properties["type"]!.enum).toBe(TASK_TYPE_ENUM);
    expect(createUpdateTaskTool({ verbDeps: {} as never }).parameters.properties["type"].enum).toBe(TASK_TYPE_ENUM);
  });

  it("add_tasks 任务项 facets 词表封闭 = TASK_FACET_ENUM 单源（豁免域 + 非豁免域全集）", () => {
    expect(itemSchema.properties["facets"]!.items!.enum).toBe(TASK_FACET_ENUM);
  });

  it("add_tasks schema 顶层恰 slug + tasks 两键且均必填；tasks 至少一项", () => {
    expect(Object.keys(tool.parameters.properties)).toEqual(["slug", "tasks"]);
    expect(tool.parameters.required).toEqual(["slug", "tasks"]);
    expect(tool.parameters.properties["tasks"].minItems).toBe(1);
    expect(itemSchema.type).toBe("object");
  });

  it("add_tasks 任务项恰 12 键（task-tools-card-query 终态清单）；必填 = local_id/title/type/facets", () => {
    expect(Object.keys(itemSchema.properties)).toEqual([
      "local_id",
      "title",
      "type",
      "facets",
      "brief",
      "acceptance_criteria",
      "priority",
      "complexity",
      "scope",
      "context",
      "depends_on",
      "fix_of",
    ]);
    expect(itemSchema.required).toEqual(["local_id", "title", "type", "facets"]);
  });

  it("退役键零残留：before / estimated_time / breaking / coverage_threshold / source_task_* 不在任务项；block_source 不在顶层（仅 fix_of 内合法）", () => {
    for (const retired of ["before", "estimated_time", "breaking", "coverage_threshold", "source_task_slug", "source_task_local_id"]) {
      expect(Object.keys(itemSchema.properties)).not.toContain(retired);
    }
    expect(Object.keys(tool.parameters.properties)).not.toContain("block_source");
  });

  it("嵌套对象节点不设 additionalProperties:false（AGENTS 1.10——scope / fix_of / tasks.items 开放）", () => {
    const raw = JSON.stringify(tool.parameters);
    expect(raw.includes('"additionalProperties":false')).toBe(false);
  });

  it("词表无裸族名 'coding'（诱发因子回归锚——裸族名不是合法精确值；'doc' 恰为合法值不可误伤）", () => {
    expect(TASK_TYPES).not.toContain("coding");
    expect(TASK_TYPES).toContain("doc");
  });
});
