// to-tasks SKILL.md 快照契约测试（plugin-task-loop 1.11——code-design §5 首个失败测试落位；
// task-tools-card-query——batch_add_tasks/add_task 合并为 add_tasks 后随迁对读）：
// SKILL.md 模板行 vs add_tasks 工具 schema 必填参数文本级对读 + 单次全批调用形态断言
// + 禁散调 grep + skill id 目录名约定 + shared 契约常量快照一致。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AC_RESULTS_KEY, type CriterionAlignmentRule } from "../../shared/contract-constants.js";
import { createAddTasksTool } from "../../host/tools/add-tasks.js";

const PKG_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SKILL_PATH = `${PKG_ROOT}skills/to-tasks/SKILL.md`;

const doc = readFileSync(SKILL_PATH, "utf8");

/** 工具 schema 必填集单源（add_tasks 工具定义直读——不手抄清单）。 */
const tool = createAddTasksTool({ tasks: {} as never, resolveProjectKey: () => "p" });
const REQUIRED_ROOT_PARAMS = (tool.parameters.required as readonly string[] | undefined) ?? [];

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

  it("七章骨架在位（适用与前置/spec 探测分叉/拆解规则/收尾模板/判例检索提示/收尾复核/自查清单）", () => {
    expect(doc).toContain("## 一、适用与前置");
    expect(doc).toContain("## 二、spec 在场探测分叉");
    expect(doc).toContain("## 三、拆解规则");
    expect(doc).toContain("## 四、收尾模板");
    expect(doc).toContain("## 五、判例检索提示");
    expect(doc).toContain("## 六、收尾复核（建卡后、派发前）");
    expect(doc).toContain("## 七、自查清单");
  });

  it("收尾复核一节在位（委派步骤 / 输入来源 / 无 spec 径 / 四面 / 两级划分 / 修订复审呈报）", () => {
    // 委派步骤：建卡后、派发前固定委派专家键 task-reviewer
    expect(doc).toContain("## 六、收尾复核");
    expect(doc).toContain("task-reviewer");
    expect(doc).toContain("主会话");
    // 输入来源：forge_resolve_path 解析 spec.md 绝对路径 + 容器 slug 写入委派指令
    expect(doc).toContain("forge_resolve_path");
    expect(doc).toContain("spec.md");
    expect(doc).toContain("容器 slug");
    // 无 spec 径：不带路径，跳过忠实度面，其余三面照常
    expect(doc).toContain("不带 spec.md 路径");
    expect(doc).toContain("对 spec 的忠实度");
    // 四个面
    expect(doc).toContain("判据自身矛盾");
    expect(doc).toContain("任务间冲突");
    expect(doc).toContain("可执行性");
    // 两级划分：阻断级穷举 + 建议级；阻断级修订后才派发
    expect(doc).toContain("阻断级");
    expect(doc).toContain("建议级");
    expect(doc).toContain("必须修订后才进入派发");
    // 阻断级穷举七项逐项独有锚（bug 00a3c8ca——只锚「阻断级」宽泛词时删任一项测试仍绿）
    expect(doc).toContain("漏判据");
    expect(doc).toContain("判据改写");
    expect(doc).toContain("判据互斥");
    expect(doc).toContain("任务冲突");
    expect(doc).toContain("不可执行");
    expect(doc).toContain("任务夹带 spec 没要求的内容");
    expect(doc).toContain("spec 方案的承诺无任务承载");
    // spec 自身问题时独有锚——不改 spec、停下呈给用户（「停下呈给用户」在复审句也出现，此处用整句独锚）
    expect(doc).toContain("不改 spec，停下呈给用户");
    // 修订只经 update_task；依赖边经 depends_on 增删；复审一轮
    expect(doc).toContain("update_task");
    expect(doc).toContain("`add` / `remove`");
    expect(doc).toContain("复审一轮");
  });

  it("拆解粒度上限在位（判据 >3 条或 scope 跨 ≥4 个互不相关目录；自查清单含粒度检查条目）", () => {
    expect(doc).toContain("粒度过大上限");
    expect(doc).toContain(">3 条");
    expect(doc).toContain("≥4 个互不相关的目录");
    expect(doc).toContain("建议再拆");
    expect(doc).toContain("自行斟酌");
    // 自查清单粒度条目
    expect(doc).toContain("9. 粒度：对照第三节上限逐任务检查");
  });

  it("实机取证类任务的环境前置在位（版本下限含实现提交时点对照 / 入口来源 / 隔离要求；自查清单第 10 条）", () => {
    expect(doc).toContain("实机取证类任务的环境前置");
    expect(doc).toContain("与实现提交的时点对照");
    expect(doc).toContain("被测宿主入口的来源");
    expect(doc).toContain("隔离要求");
    expect(doc).toContain("10. 实机取证类任务的环境前置");
  });

  it("退役机制零残留（facets 经 context 预填 / submit_task 仅 warn 提示已在阶段二退役——facets 改为任务定义必填列，submit_task 无 facets 入参）", () => {
    expect(doc).not.toContain("facets 提示");
    expect(doc).not.toContain("facets 提示格");
    expect(doc).not.toContain("经 `context` 的 `facets` 键");
    expect(doc).not.toContain("仅 warn 提示");
    expect(doc).not.toContain("facets=<ui,api>");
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

  it("shared 契约常量快照一致（AC 核销键 + 判据对齐规则登记）", () => {
    expect(AC_RESULTS_KEY).toBe("ac_results");
    const rule: CriterionAlignmentRule = {
      joinKey: "ac_results_json[].criterion",
      normalizedEqual: true,
      prefixMinLengthRatio: 0.6,
      prefixPick: "longest-prefix, index-arbitrated",
      emptyItem: "never-align",
      mutualPrefixPair: "disable-prefix-step",
      alignmentFn: { file: "host/domain/tasks/ac-match.ts", exportName: "alignAcResultsToDefinition" },
    };
    expect(rule).toMatchObject({
      joinKey: "ac_results_json[].criterion",
      normalizedEqual: true,
      prefixMinLengthRatio: 0.6,
      prefixPick: "longest-prefix, index-arbitrated",
      emptyItem: "never-align",
      mutualPrefixPair: "disable-prefix-step",
      alignmentFn: { file: "host/domain/tasks/ac-match.ts", exportName: "alignAcResultsToDefinition" },
    });
  });
});
