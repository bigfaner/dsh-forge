// test-master 专家档案档位↔测试层对应 pin（delivery-tiers-unification 2.3）：
// 档案写明测试层与档位的对应关系（ui/public-api→e2e，internal-api→集成，
// function→单元，chore/docs→质量门与逐条判据）；frontmatter + 正文形态可解析。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const docPath = join(import.meta.dirname, "..", "..", "experts", "test-master.md");
const src = readFileSync(docPath, "utf8");

describe("test-master 档案：测试层与交付档位对应（六值词表）", () => {
  it("frontmatter 形态可解析（--- 围栏 + name 字段在位）", () => {
    expect(src).toMatch(/^---\nname: test-master\n[\s\S]*\n---\n/);
  });

  it("写明四组档位→测试层对应关系", () => {
    expect(src).toContain("测试层与交付档位对应");
    expect(src).toContain("`ui` 与 `public-api` 归 e2e");
    expect(src).toContain("`internal-api` 归集成");
    expect(src).toContain("`function` 归单元");
    expect(src).toContain("`chore` 与 `docs` 不设测试层");
    expect(src).toContain("质量门与逐条判据");
  });

  it("档位语义单源指向 lib/api 词表正本，旧四值表述零残留", () => {
    expect(src).toContain("DELIVERY_TIER_MEANINGS");
    expect(src).not.toContain("ui | api | pure-logic | docs");
    expect(src).not.toContain("tiers 四值");
  });
});
