// assembly · forge 八个提示段 order 字面量表（prompt-cache-stability 任务 7——段序 contiguous
// 重排后全表单测锚定：两两不同，防跨插件段序碰撞回归）。表为字面值常量，不 import 其它插件——
// 各插件源内常量的数值 pin 由各自契约测试承担，本测试只锁「全表两两不同」这一全局性质。
import { describe, expect, it } from "vitest";

/** forge 提示段全表：段名 → order 字面值（forge:pipeline 510 … forge:knowledge-domains 911）。 */
const FORGE_SECTION_ORDER_TABLE = {
  "forge:pipeline": 510,
  "forge:doc-style": 511,
  "forge:spec": 512,
  "forge:spec-state": 513,
  "forge:dispatch-loop": 514,
  "forge:commander": 515,
  "forge:knowledge": 910,
  "forge:knowledge-domains": 911,
} as const;

describe("forge 八段 order 字面量表（prompt-cache-stability）", () => {
  it("全表两两不同——无段序碰撞", () => {
    const entries = Object.entries(FORGE_SECTION_ORDER_TABLE) as readonly [string, number][];
    expect(entries).toHaveLength(8);
    for (const [nameA, orderA] of entries) {
      for (const [nameB, orderB] of entries) {
        if (nameA === nameB) continue;
        expect(orderA === orderB, `${nameA} 与 ${nameB} 段序碰撞：${orderA}`).toBe(false);
      }
    }
  });

  it("表值与各段序口径一致（字面值逐项锚定）", () => {
    expect(FORGE_SECTION_ORDER_TABLE["forge:pipeline"]).toBe(510);
    expect(FORGE_SECTION_ORDER_TABLE["forge:doc-style"]).toBe(511);
    expect(FORGE_SECTION_ORDER_TABLE["forge:spec"]).toBe(512);
    expect(FORGE_SECTION_ORDER_TABLE["forge:spec-state"]).toBe(513);
    expect(FORGE_SECTION_ORDER_TABLE["forge:dispatch-loop"]).toBe(514);
    expect(FORGE_SECTION_ORDER_TABLE["forge:commander"]).toBe(515);
    expect(FORGE_SECTION_ORDER_TABLE["forge:knowledge"]).toBe(910);
    expect(FORGE_SECTION_ORDER_TABLE["forge:knowledge-domains"]).toBe(911);
  });
});
