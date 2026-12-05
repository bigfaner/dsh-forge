// ui-craftsman 档案职责明文 pin：走查归因先验触发链路（目标界面未出现时不得直接归因环境）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const md = readFileSync(fileURLToPath(new URL("../../experts/ui-craftsman.md", import.meta.url)), "utf8");

describe("ui-craftsman 档案明文 pin", () => {
  it("归因先验触发链路：先验证指令是否被发送与事件是否落日志，再归因环境", () => {
    expect(md).toContain("归因先验触发链路");
    expect(md).toContain("先验证触发链路");
    expect(md).toContain("这类归因必须有证据");
  });
});
