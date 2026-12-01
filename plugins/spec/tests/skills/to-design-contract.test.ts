// to-design SKILL.md 文本契约测试（roadmap-prompt-and-review-hint 5.1）——
// 直接读该单一技能文件断言：frontmatter name 为 to-design；
// 专家按 spec 内容与 tier 动态挑选（不固定）；四种产物均落 .forge/specs/{slug}/design/ 下；
// 用户选「只出设计文档」时只产出 design/design.md。
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const doc = readFileSync(join(ROOT, "plugins", "spec", "skills", "to-design", "SKILL.md"), "utf8");

describe("to-design SKILL.md 文本契约", () => {
  it("frontmatter name 为 to-design", () => {
    expect(doc).toMatch(/^---\nname: to-design\n/);
  });

  it("写明专家按 spec 内容与 tier 动态挑选（不固定名单）", () => {
    expect(doc).toContain("动态");
    expect(doc).toContain("不固定");
    expect(doc).toContain("tier");
    expect(doc).toContain("Spec 正文内容");
  });

  it("写明设计正文落 .forge/specs/{slug}/design/design.md", () => {
    expect(doc).toContain(".forge/specs/{slug}/design/design.md");
  });

  it("设计正文不再落 spec 目录根（旧路径 .forge/specs/{slug}/design.md 已废止）", () => {
    expect(doc).not.toContain(".forge/specs/{slug}/design.md");
  });

  it("写明四种产物均落 .forge/specs/{slug}/design/ 下且默认不入 git", () => {
    expect(doc).toContain("四种产物均落 `.forge/specs/{slug}/design/`");
    expect(doc).toContain("agent 默认不 add");
  });

  it("写明用户选「只出设计文档」时只产出 design/design.md", () => {
    expect(doc).toContain("只出设计文档");
    expect(doc).toContain("design-doc-only");
    expect(doc).toContain("只产出 `design/design.md`");
  });

  it("写明 ui 档位产出 design/wireframe.md 与 design/prototype/index.html", () => {
    expect(doc).toContain(".forge/specs/{slug}/design/wireframe.md");
    expect(doc).toContain(".forge/specs/{slug}/design/prototype/index.html");
  });

  it("写明 api 档位产出 design/api-handbook.md", () => {
    expect(doc).toContain(".forge/specs/{slug}/design/api-handbook.md");
  });
});
