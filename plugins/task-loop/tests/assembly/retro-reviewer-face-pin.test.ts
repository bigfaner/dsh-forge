// retro-reviewer 档案归因词表 pin：
// 四类上游成因词表（拆解缺口 / 方案缺陷 / 环境问题 / 评审新发现）在场、
// 五个退役措辞按子串断言不存在、词表统一落到信条段、
// 「信息不足」语义的替代表达（上下文缺失或拆解缺口）在场。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const md = readFileSync(fileURLToPath(new URL("../../experts/retro-reviewer.md", import.meta.url)), "utf8");
const creed = md.split(/^## 信条$/m)[1] ?? "";
const retired = ["信息不足", "三归因", "三类归因", "方案/信息/环境", "信息或环境"];

describe("retro-reviewer 档案归因词表 pin", () => {
  it("四类上游成因词表逐词在场：拆解缺口 / 方案缺陷 / 环境问题 / 评审新发现", () => {
    for (const token of ["拆解缺口", "方案缺陷", "环境问题", "评审新发现"]) {
      expect(md).toContain(token);
    }
  });

  it("五个退役措辞按子串断言不存在（含「信息不足」的其它表述一并拦截）", () => {
    for (const token of retired) {
      expect(md.includes(token), `退役措辞仍在场：${token}`).toBe(false);
    }
    expect(md.includes("上下文信息不足"), "退役措辞变体仍在场：上下文信息不足").toBe(false);
  });

  it("「信息不足」语义的替代表达在场（上下文缺失或拆解缺口）", () => {
    expect(md.includes("上下文缺失") || md.includes("拆解缺口")).toBe(true);
  });

  it("信条段切片含「评审新发现」且不含退役措辞——词表统一落到信条段", () => {
    expect(creed).toContain("评审新发现");
    for (const token of retired) {
      expect(creed.includes(token), `信条段退役措辞仍在场：${token}`).toBe(false);
    }
    expect(creed.includes("上下文信息不足")).toBe(false);
  });
});
