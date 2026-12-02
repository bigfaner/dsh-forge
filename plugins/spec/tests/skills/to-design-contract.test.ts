// to-design SKILL.md 文本契约测试——直接读该单一技能文件断言：
// frontmatter name 为 to-design；技能是流程不是设计者（专家产出、主会话指定落点并汇总成文）；
// architect 任意档位必选；产物均落 .forge/specs/{slug}/design/ 下；
// 用户选「只出设计文档」时只产出 design/design.md，不影响专家挑选与委派。
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const doc = readFileSync(join(ROOT, "plugins", "spec", "skills", "to-design", "SKILL.md"), "utf8");

describe("to-design SKILL.md 文本契约", () => {
  it("frontmatter name 为 to-design", () => {
    expect(doc).toMatch(/^---\nname: to-design\n/);
  });

  it("HARD-GATE：技能是流程不是设计者，design.md 由主会话汇总且不含自己的设计", () => {
    expect(doc).toContain("本技能是流程，不是设计者");
    expect(doc).toContain("design.md 由主会话汇总各专家产出成文，不含主会话自己的设计");
    expect(doc).toContain("禁止写代码");
  });

  it("委派步骤：主会话指定产物存储位置，专家直接写到该路径", () => {
    expect(doc).toContain("delegate_expert");
    expect(doc).toContain("产物的存储位置（`.forge/specs/{slug}/design/` 下的具体路径）");
    expect(doc).toContain("专家把产出直接写到该路径");
  });

  it("成文步骤：只引用专家产出，不补写自己的设计", () => {
    expect(doc).toContain("按各专家产出汇总成文 design/design.md");
    expect(doc).toContain("不补写自己的设计");
  });

  it("架构与设计专家任意档位必选，不出现「不强配专家」「不挑专家」", () => {
    expect(doc).toContain("任意档位：架构与设计（architect）");
    expect(doc).not.toContain("不强配专家");
    expect(doc).not.toContain("不挑专家");
  });

  it("「只出设计文档」只限定交付物，不影响专家挑选与委派", () => {
    expect(doc).toContain("只落 design/design.md");
    expect(doc).toContain("不影响专家挑选与委派");
  });

  it("写明设计正文落 .forge/specs/{slug}/design/design.md", () => {
    expect(doc).toContain("`.forge/specs/{slug}/design/`");
    expect(doc).toContain("design/design.md");
  });

  it("设计正文不再落 spec 目录根（旧路径 .forge/specs/{slug}/design.md 已废止）", () => {
    expect(doc).not.toContain(".forge/specs/{slug}/design.md");
  });

  it("写明产物均落 .forge/specs/{slug}/design/ 下且默认不入 git", () => {
    expect(doc).toContain("产物均落 `.forge/specs/{slug}/design/`");
    expect(doc).toContain("不自行 add");
  });

  it("不含裸 {{（破坏归档）", () => {
    expect(doc).not.toContain("{{");
  });

  it("写明 ui 档位产出 design/wireframe.md 与 design/prototype/index.html", () => {
    expect(doc).toContain("design/wireframe.md");
    expect(doc).toContain("design/prototype/index.html");
  });

  it("写明 api 档位产出 design/api-handbook.md", () => {
    expect(doc).toContain("design/api-handbook.md");
  });

  it("产物表：ui 档位出 design/ui-usage.md（ui-designer），api 档位出 design/api-usage.md（architect）", () => {
    expect(doc).toContain("design/ui-usage.md");
    expect(doc).toContain("design/api-usage.md");
    expect(doc).toContain("ui-designer 产出");
    expect(doc).toContain("architect 产出");
    expect(doc).not.toContain("design/usage.md");
  });

  it("SOP 不越界：不含设计方法，只传递阶段规则；汇总前复核产物已生成", () => {
    expect(doc).not.toContain("每个典型场景配一个完整示例");
    expect(doc).not.toContain("## 设计原则");
    expect(doc).toContain("指令须带上 Spec 状态段「设计与拆解规则」全文（核心原则：最小必要）");
    expect(doc).toContain("汇总前按档位逐项核对下表产物已生成，缺项不成文");
  });

  it("只出设计文档时使用方式文档照出", () => {
    expect(doc).toContain("只落 design/design.md 与档位对应的使用方式文档（ui-usage.md / api-usage.md）");
  });
});
