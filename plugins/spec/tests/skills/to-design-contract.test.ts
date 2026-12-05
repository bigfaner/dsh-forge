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
    expect(doc).toContain("`.forge/specs/{slug}/design/` 下的具体路径与形态");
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

  it("写明 public-api 档位产出 design/api-handbook.md", () => {
    expect(doc).toContain("design/api-handbook.md");
  });

  it("产物分必出与候选：ui-usage.md / api-usage.md 按档位必出、其余档位无附加产物；线框稿、原型、API 手册为候选", () => {
    expect(doc).toContain("design/ui-usage.md");
    expect(doc).toContain("design/api-usage.md");
    expect(doc).toContain("**候选**（经用户确认才出）");
    expect(doc).toContain("其余档位无附加产物");
    expect(doc).not.toContain("design/usage.md");
  });

  it("专家面按档位：含 ui 选 ui-designer，含 public-api 或 internal-api 选 architect，含 function 时 test-master 默认在场出单元层测试策略", () => {
    expect(doc).toContain("含 ui：ui-designer");
    expect(doc).toContain("含 public-api 或 internal-api：architect");
    expect(doc).toContain("含 function：test-master 默认在场，出单元层测试策略");
  });

  it("测试策略由 test-master 承担并遵循金字塔", () => {
    expect(doc).toContain("测试策略由 test-master 承担并遵循测试金字塔");
    expect(doc).toContain("能单元覆盖的不写集成");
    expect(doc).toContain("能集成覆盖的不写 e2e");
  });

  it("不再以 ui、api 两档旧表述描述设计产物", () => {
    expect(doc).not.toContain("，api 档位出");
    expect(doc).not.toContain("含 api：");
    expect(doc).not.toContain("，api →");
  });

  it("做什么设计经用户确认：清单与名单先问用户，用户确认的产物必须交付；复核对照确认清单", () => {
    expect(doc).toContain("经 ask_user_question 请用户确认清单与名单；用户确认的产物必须交付，用户增删即照改");
    expect(doc).toContain("对照用户确认的产物清单逐项核对已生成，缺项不成文、不自行补写");
  });

  it("产物归谁写不写死：任务简报写明三项，档案不预设产物", () => {
    expect(doc).toContain("每项产物由哪位专家写，在任务简报里写明，不在本技能固定");
    expect(doc).toContain("任务简报写明三项");
    expect(doc).not.toContain("ui-designer 产出");
    expect(doc).not.toContain("architect 产出");
  });

  it("SOP 不越界：不含设计方法，也不复述阶段规则（正本在 Spec 状态段与专家档案）", () => {
    expect(doc).not.toContain("每个典型场景配一个完整示例");
    expect(doc).not.toContain("## 设计原则");
    expect(doc).not.toContain("Spec 状态段「设计与拆解规则」");
    expect(doc).toContain("设计原则不写进简报");
  });

  it("只出设计文档时使用方式文档照出", () => {
    expect(doc).toContain("只落 design/design.md 与档位对应的使用方式文档，不出候选产物");
  });
});
