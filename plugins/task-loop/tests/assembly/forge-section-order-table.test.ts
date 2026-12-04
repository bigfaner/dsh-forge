// assembly · forge 十个提示段 order 字面量表（prompt-consolidation 段序表——order 从 510 起、
// 间隔 10，forge:task-loop 取 650 避开官方 TEAM_POLICY 600；全表单测锚定：两两不同，防跨插件
// 段序碰撞回归）。表为字面值常量，不 import 其它插件——各插件源内常量的数值 pin 由各自契约
// 测试承担，本测试只锁「全表两两不同」这一全局性质。
import { describe, expect, it } from "vitest";

/** forge 提示段全表：段名 → order 字面值（prompt-consolidation 段序表逐行）。 */
const FORGE_SECTION_ORDER_TABLE = {
  "forge:tenets": 510,
  "forge:doc-style": 520,
  "forge:pipeline": 530,
  "forge:commander": 540,
  "forge:test-discipline": 550,
  "forge:knowledge": 560,
  "forge:knowledge-domains": 570,
  "forge:spec": 580,
  "forge:spec-state": 590,
  "forge:task-loop": 650,
} as const;

describe("forge 十段 order 字面量表（prompt-consolidation 段序表）", () => {
  it("全表两两不同——无段序碰撞", () => {
    const entries = Object.entries(FORGE_SECTION_ORDER_TABLE) as readonly [string, number][];
    expect(entries).toHaveLength(10);
    for (const [nameA, orderA] of entries) {
      for (const [nameB, orderB] of entries) {
        if (nameA === nameB) continue;
        expect(orderA === orderB, `${nameA} 与 ${nameB} 段序碰撞：${orderA}`).toBe(false);
      }
    }
  });

  it("表值与段序表口径一致（字面值逐项锚定）", () => {
    expect(FORGE_SECTION_ORDER_TABLE["forge:tenets"]).toBe(510);
    expect(FORGE_SECTION_ORDER_TABLE["forge:doc-style"]).toBe(520);
    expect(FORGE_SECTION_ORDER_TABLE["forge:pipeline"]).toBe(530);
    expect(FORGE_SECTION_ORDER_TABLE["forge:commander"]).toBe(540);
    expect(FORGE_SECTION_ORDER_TABLE["forge:test-discipline"]).toBe(550);
    expect(FORGE_SECTION_ORDER_TABLE["forge:knowledge"]).toBe(560);
    expect(FORGE_SECTION_ORDER_TABLE["forge:knowledge-domains"]).toBe(570);
    expect(FORGE_SECTION_ORDER_TABLE["forge:spec"]).toBe(580);
    expect(FORGE_SECTION_ORDER_TABLE["forge:spec-state"]).toBe(590);
    expect(FORGE_SECTION_ORDER_TABLE["forge:task-loop"]).toBe(650);
  });
});
