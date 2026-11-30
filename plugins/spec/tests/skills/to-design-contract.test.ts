// to-design SKILL.md 文本契约测试（roadmap-prompt-and-review-hint 5.1）——
// 直接读该单一技能文件断言：frontmatter name 为 to-design；
// 专家按 spec 内容与 tier 动态挑选（不固定）；设计正文落 .forge/specs/{slug}/design.md。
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

  it("写明设计正文落 .forge/specs/{slug}/design.md", () => {
    expect(doc).toContain(".forge/specs/{slug}/design.md");
  });

  it("写明产物均落 .forge/specs/{slug}/ 下且默认不入 git", () => {
    expect(doc).toContain(".forge/specs/{slug}/");
    expect(doc).toContain("agent 默认不 add");
  });

  it("写明 ui 档位产出 design/wireframe.md 与 design/prototype/index.html", () => {
    expect(doc).toContain(".forge/specs/{slug}/design/wireframe.md");
    expect(doc).toContain(".forge/specs/{slug}/design/prototype/index.html");
  });

  it("写明 api 档位产出 design/api-handbook.md", () => {
    expect(doc).toContain(".forge/specs/{slug}/design/api-handbook.md");
  });
});
