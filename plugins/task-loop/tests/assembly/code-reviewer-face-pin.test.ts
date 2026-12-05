// code-reviewer 档案职责明文 pin：超范围检测覆盖动态追加任务（声明范围 = 任务说明）、
// 形制标记不作职责判读、既有职责锚仍在（零回归守卫）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const md = readFileSync(fileURLToPath(new URL("../../experts/code-reviewer.md", import.meta.url)), "utf8");

describe("code-reviewer 档案明文 pin", () => {
  it("超范围检测明文覆盖动态追加任务：声明范围以任务说明为准", () => {
    expect(md).toContain("动态追加任务");
    expect(md).toContain("声明范围就是任务说明");
  });

  it("形制标记只作标记，不作职责判读", () => {
    expect(md).toContain("形制标记只作标记");
    expect(md).toContain("不作职责判读");
  });

  it("既有职责锚仍在：超范围检测 / 替身位置声明 / 测试边界检查清单", () => {
    for (const token of ["超范围检测", "替身位置声明", "测试边界检查清单"]) {
      expect(md).toContain(token);
    }
  });

  it("夹具生产可达性是测试-实现匹配的判据（职责与清单第 10 项双处明文）", () => {
    expect(md).toContain("夹具生产可达性");
    expect(md).toContain("手工种入生产从不写入的行即假绿");
    expect(md).toContain("夹具种入生产写不出来的状态同样不算");
  });
});
