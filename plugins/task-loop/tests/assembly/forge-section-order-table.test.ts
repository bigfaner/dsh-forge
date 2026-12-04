// assembly · forge 十个提示段段序表对账（prompt-consolidation——入库正本
// fixtures/prompts/registry/section-orders.json，官方已知值正本 official-orders.json）。
// 本测试对账入库表：表十行且逐项等于 spec 段序表字面值、forge 段 order 两两不同、
// 不与官方 order 已知值重合。各插件源内常量的数值 pin 由各自契约测试承担。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface SectionOrderRow {
  readonly order: number;
  readonly name: string;
  readonly plugin: string;
}

const REGISTRY_DIR = fileURLToPath(new URL("../fixtures/prompts/registry/", import.meta.url));

const TABLE: readonly SectionOrderRow[] = JSON.parse(
  readFileSync(`${REGISTRY_DIR}section-orders.json`, "utf8"),
) as readonly SectionOrderRow[];

const OFFICIAL_ORDERS = JSON.parse(
  readFileSync(`${REGISTRY_DIR}official-orders.json`, "utf8"),
) as Readonly<Record<string, number>>;

/** spec.md 段序表逐行字面值（入库表的对账锚）。 */
const SPEC_TABLE: readonly SectionOrderRow[] = [
  { order: 510, name: "forge:tenets", plugin: "project" },
  { order: 520, name: "forge:doc-style", plugin: "project" },
  { order: 530, name: "forge:pipeline", plugin: "spec" },
  { order: 540, name: "forge:commander", plugin: "expert-squad" },
  { order: 550, name: "forge:test-discipline", plugin: "task-loop" },
  { order: 560, name: "forge:knowledge", plugin: "knowledge" },
  { order: 570, name: "forge:knowledge-domains", plugin: "knowledge" },
  { order: 580, name: "forge:spec", plugin: "spec" },
  { order: 590, name: "forge:spec-state", plugin: "spec" },
  { order: 650, name: "forge:task-loop", plugin: "task-loop" },
];

describe("forge 十段段序表（入库表对账，prompt-consolidation）", () => {
  it("入库表十行且逐行等于 spec 段序表字面值", () => {
    expect(TABLE).toHaveLength(10);
    expect(TABLE).toEqual(SPEC_TABLE);
  });

  it("任意两个 forge 段的 order 互不相同——无段序碰撞", () => {
    for (const a of TABLE) {
      for (const b of TABLE) {
        if (a.name === b.name) continue;
        expect(a.order === b.order, `${a.name} 与 ${b.name} 段序碰撞：${a.order}`).toBe(false);
      }
    }
  });

  it("forge 段 order 不与官方 order 已知值清单重合", () => {
    const officialValues = new Set(Object.values(OFFICIAL_ORDERS));
    expect(officialValues.size).toBeGreaterThan(0);
    for (const row of TABLE) {
      expect(officialValues.has(row.order), `${row.name} order ${row.order} 与官方已知值重合`).toBe(
        false,
      );
    }
  });
});
