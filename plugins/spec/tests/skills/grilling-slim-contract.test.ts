// grilling SKILL.md 瘦身契约测试：grilling 只负责采访与成文单 Spec——
// 直接读技能文本断言（复刻 investigate-bug 落卷契约读法）：锁三处移除零残留
// （档位分叉判据 / 大需求档共识流 / 工具面消费要点）+ 管理面动词 token 零残留
// （create_roadmap / create_milestone——大需求档操作与动词快照已迁 prompt 起步规则与 host/tools/index.ts）。
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const doc = readFileSync(join(ROOT, "plugins", "spec", "skills", "grilling", "SKILL.md"), "utf8");

describe("grilling SKILL.md 瘦身契约（单 Spec 采访与成文）", () => {
  it("不含「大需求档共识流」节", () => {
    expect(doc).not.toContain("大需求档共识流");
    expect(doc).not.toContain("拆 Milestone 逐批挂 Spec");
    expect(doc).not.toContain("create_roadmap` 注册 Roadmap");
  });

  it("不含「工具面消费要点」节", () => {
    expect(doc).not.toContain("工具面消费要点");
    expect(doc).not.toContain("复核 agent 专用");
    expect(doc).not.toContain("human-only 边仅用户明示");
  });

  it("不含档位分叉判据", () => {
    expect(doc).not.toContain("档位分叉判据");
    expect(doc).not.toContain("大需求档");
    expect(doc).not.toContain("≥2 批注册物");
  });

  it("不含管理面动词 token（create_roadmap / create_milestone 零残留——快照段已迁 host/tools/index.ts 注释）", () => {
    expect(doc).not.toContain("create_roadmap");
    expect(doc).not.toContain("create_milestone");
  });
});
