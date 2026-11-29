// spec-reviewer 档案工具面与判定/输出格式契约 pin：
// 只读查询面（query_task / forge_resolve_path 在场、query_spec 不在场）、零写面工具、
// 自行核验与结论清单格式明文。锚定 ac-projection-alignment-and-review 增强点。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const md = readFileSync(fileURLToPath(new URL("../../experts/spec-reviewer.md", import.meta.url)), "utf8");
const toolsLine = md.split("\n").find((l) => l.startsWith("tools:")) ?? "";

describe("spec-reviewer 档案工具面 pin", () => {
  it("tools 含只读查询 query_task 与目录解析 forge_resolve_path", () => {
    expect(toolsLine).toContain("query_task");
    expect(toolsLine).toContain("forge_resolve_path");
  });

  it("tools 不含 query_spec（spec AC 清单由主会话写进委派简报，专家不自行取）", () => {
    expect(toolsLine).not.toContain("query_spec");
  });

  it("tools 保持无写面工具", () => {
    const names = toolsLine.replace(/^tools:\s*\[?|\]?$/g, "").split(",").map((s) => s.trim()).filter(Boolean);
    const writeFace = new Set([
      "write",
      "edit",
      "todo_write",
      "submit_task",
      "update_task",
      "transition_task",
      "add_tasks",
      "dispatch_task",
      "record_bug",
      "resolve_bug",
    ]);
    const hits = names.filter((n) => writeFace.has(n));
    expect(hits, `写面工具混入：${hits.join(", ")}`).toEqual([]);
  });
});

describe("spec-reviewer 档案判定与输出格式明文 pin", () => {
  it("明文：逐条按原始证据与代码自行核验，不以 worker 结算自述为据", () => {
    expect(md).toContain("不以 worker 结算自述为据");
  });

  it("明文：判未达成必给复现或指认方式", () => {
    expect(md).toContain("判未达成必给复现或指认方式");
  });

  it("含结论清单输出格式：任务号、判据、met、证据锚点、吸收的结算项原文", () => {
    for (const token of ["任务号", "判据", "met", "证据锚点", "吸收的结算项原文"]) {
      expect(md).toContain(token);
    }
  });

  it("明文：spec AC 清单由主会话写进委派简报，专家不自行取", () => {
    expect(md).toContain("主会话写进委派简报");
    expect(md).toContain("不自行取");
  });
});
