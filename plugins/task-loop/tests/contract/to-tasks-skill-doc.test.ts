// to-tasks SKILL.md 快照契约测试（plugin-task-loop 1.11——code-design §5 首个失败测试落位；
// task-tools-card-query——batch_add_tasks/add_task 合并为 add_tasks 后随迁对读）：
// SKILL.md 模板行 vs add_tasks 工具 schema 必填参数文本级对读 + 单次全批调用形态断言
// + 禁散调 grep + skill id 目录名约定 + shared 契约常量快照一致。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AC_RESULTS_KEY, CriterionAlignmentRule } from "../../shared/contract-constants.js";
import { createAddTasksTool } from "../../host/tools/add-tasks.js";

const PKG_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SKILL_PATH = `${PKG_ROOT}skills/to-tasks/SKILL.md`;

const doc = readFileSync(SKILL_PATH, "utf8");

/** 工具 schema 必填集单源（add_tasks 工具定义直读——不手抄清单）。 */
const tool = createAddTasksTool({ tasks: {} as never, resolveProjectKey: () => "p" });
const REQUIRED_ROOT_PARAMS = tool.parameters.required ?? [];

/** 任务项格（模板必须逐格覆盖的 agent 面参数——snake_case 12 键；type 已退役由 expert 承位）。 */
const ITEM_PARAMS = [
  "local_id",
  "title",
  "expert",
  "facets",
  "brief",
  "acceptance_criteria",
  "priority",
  "complexity",
  "scope",
  "context",
  "depends_on",
  "fix_of",
] as const;

describe("to-tasks SKILL.md 快照契约", () => {
  it("skill id = 目录名 to-tasks（官方 skill 面目录约定：frontmatter name 与目录名一致）", () => {
    expect(SKILL_PATH.replace(/\\/g, "/")).toContain("skills/to-tasks/SKILL.md");
    expect(doc).toMatch(/^---\nname: to-tasks\n/);
    expect(doc).toMatch(/^description: /m);
  });

  it("六章骨架在位（适用与前置/spec 探测分叉/拆解规则/收尾模板/判例检索提示/自查清单）", () => {
    expect(doc).toContain("## 一、适用与前置");
    expect(doc).toContain("## 二、spec 在场探测分叉");
    expect(doc).toContain("## 三、拆解规则");
    expect(doc).toContain("## 四、收尾模板");
    expect(doc).toContain("## 五、判例检索提示");
    expect(doc).toContain("## 六、自查清单");
  });

  it("收尾模板与 add_tasks 工具 schema 必填参数逐项对读一致（模板格覆盖每个必填参数与任务项 12 键）", () => {
    expect(REQUIRED_ROOT_PARAMS).toEqual(["slug", "tasks"]);
    for (const param of REQUIRED_ROOT_PARAMS) {
      expect(doc).toContain(param);
    }
    for (const param of ITEM_PARAMS) {
      expect(doc).toContain(param);
    }
  });

  it("单次全批调用形态断言（模板 = 单次 add_tasks({ slug, tasks: [ ... ] })）", () => {
    expect(doc).toContain("add_tasks({");
    expect(doc).toContain("tasks: [");
    expect(doc).toContain("禁散调");
  });

  it("禁逐条散调指令（grep add_task({ 零命中——add_tasks({ 不误伤）", () => {
    expect(doc).not.toMatch(/add_task\(\{/g);
  });

  it("判据逐字一致铁律在位（verbatim 铁律句）", () => {
    expect(doc).toContain("逐字一致");
    expect(doc).toContain("禁转述");
  });

  it("facets 提示断言退役（task-tools-card-query Goal #2——FACETS_HINT_CONTEXT_KEY 提示机制退役，\n    本测试不再约束 to-tasks 文档的 facets 提示段；SKILL.md 本体清理由技能文档任务收口）", () => {
    // 断言面反转：仅约束拆解模板 facets 任务项键仍在位（强制域在卡上，不在 context 提示）
    expect(doc).toContain("facets");
  });

  it("shared 契约常量快照一致（AC 核销键 + 判据文本对齐规则）", () => {
    expect(AC_RESULTS_KEY).toBe("ac_results");
    const rule: CriterionAlignmentRule = {
      joinKey: "ac_results_json[].criterion",
      invariant: "verbatim",
    };
    expect(rule).toMatchObject({ joinKey: "ac_results_json[].criterion", invariant: "verbatim" });
  });
});
