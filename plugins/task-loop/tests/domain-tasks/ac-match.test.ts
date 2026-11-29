// matchAcSettlements 聚合动词测试（plugin-spec/1.6 契约变更）：匹配纯函数四分支
// （归一化命中 / 不命中 / 空集 / 多 AC 混合）+ OR 聚合（fix 补结算不覆写已达成 met）
// + 服务方法接线（每任务最新结算行单源）。
import { beforeEach, describe, expect, it } from "vitest";
import { aggregateAcSettlements, normalizeCriterion, type AcSettledTask } from "../../host/domain/tasks/ac-match.js";
import { createTasksService } from "../../host/domain/tasks/service.js";
import { createTasksHarness, seedTask, type TasksHarness } from "./harness.js";

const ref = (slug: string, localId: string) => ({ slug, localId });

const settled = (...items: AcSettledTask[]): AcSettledTask[] => items;

describe("normalizeCriterion（trim + 全半角折叠两步归一化）", () => {
  it("全角 ASCII / 表意空格折叠为半角 + 去首尾空白；确定性无子串模糊", () => {
    expect(normalizeCriterion("  ａｐｉ　接口  ")).toBe("api 接口");
    expect(normalizeCriterion("ＡＣ－１：ＵＩ")).toBe("AC-1:UI");
    expect(normalizeCriterion("判据")).toBe(normalizeCriterion(" 判据 "));
    // 折叠只做宽度归一，不删除/合并内部空白——精确相等语义
    expect(normalizeCriterion("a  b")).not.toBe(normalizeCriterion("ab"));
  });
});

describe("aggregateAcSettlements（匹配纯函数四分支 + OR 聚合）", () => {
  it("分支一：归一化命中——全角判据命中半角结算行，met/evidence 回带", () => {
    const r = aggregateAcSettlements(
      ["ａｐｉ 接口"],
      settled({ taskRef: ref("alpha", "1"), acResults: [{ criterion: "api 接口", met: true, evidence: "tests/api.test.ts" }] }),
    );
    expect(r.matches).toEqual([
      { criterion: "ａｐｉ 接口", met: true, evidence: "tests/api.test.ts", taskRefs: [ref("alpha", "1")] },
    ]);
    expect(r.unmatched).toEqual([]);
  });

  it("分支二：不命中——转述漂移（非逐字）判 unmet 并入 unmatched；子串不算命中", () => {
    const r = aggregateAcSettlements(
      ["判据 A"],
      settled({ taskRef: ref("alpha", "1"), acResults: [{ criterion: "判据 A（改写）", met: true }] }),
    );
    expect(r.matches[0]).toMatchObject({ criterion: "判据 A", met: false, taskRefs: [] });
    expect(r.unmatched).toEqual(["判据 A"]);
    // 无子串模糊：结算行文本是查询判据的超集，仍不命中
    const r2 = aggregateAcSettlements(
      ["api"],
      settled({ taskRef: ref("alpha", "1"), acResults: [{ criterion: "api 接口", met: true }] }),
    );
    expect(r2.matches[0]).toMatchObject({ met: false });
    expect(r2.unmatched).toEqual(["api"]);
  });

  it("分支三：空集——零结算数据全判 unmet，unmatched = 全部判据", () => {
    const r = aggregateAcSettlements(["判据一", "判据二"], settled());
    expect(r.matches).toEqual([
      { criterion: "判据一", met: false, taskRefs: [] },
      { criterion: "判据二", met: false, taskRefs: [] },
    ]);
    expect(r.unmatched).toEqual(["判据一", "判据二"]);
  });

  it("分支四：多 AC 混合——命中 met / 命中 unmet / 漂移三态并存，matches 与 criteria 等长同序", () => {
    const r = aggregateAcSettlements(
      ["判据一", "判据二", "判据三"],
      settled({
        taskRef: ref("alpha", "1"),
        acResults: [
          { criterion: "判据一", met: true, evidence: "a.test.ts" },
          { criterion: "判据二", met: false },
        ],
      }),
    );
    expect(r.matches.map((m) => m.criterion)).toEqual(["判据一", "判据二", "判据三"]);
    expect(r.matches[0]).toMatchObject({ met: true, evidence: "a.test.ts", taskRefs: [ref("alpha", "1")] });
    expect(r.matches[1]).toMatchObject({ met: false, taskRefs: [ref("alpha", "1")] });
    expect(r.matches[2]).toMatchObject({ met: false, taskRefs: [] });
    expect(r.unmatched).toEqual(["判据二", "判据三"]);
  });

  it("OR 聚合：多 task 同判据任一 met 即 met——fix 补结算 met=false 不覆写其它 task 已达成 met", () => {
    const r = aggregateAcSettlements(
      ["判据一"],
      settled(
        { taskRef: ref("alpha", "1"), acResults: [{ criterion: "判据一", met: true, evidence: "fix 前已达" }] },
        { taskRef: ref("fix-1", "1"), acResults: [{ criterion: "判据一", met: false }] },
      ),
    );
    expect(r.matches[0]).toMatchObject({
      criterion: "判据一",
      met: true,
      evidence: "fix 前已达",
    });
    expect(r.matches[0]!.taskRefs).toEqual([ref("alpha", "1"), ref("fix-1", "1")]);
    expect(r.unmatched).toEqual([]);
  });

  it("criteria 空集 = 空 DTO（零查询语义）", () => {
    expect(aggregateAcSettlements([], settled({ taskRef: ref("a", "1"), acResults: [{ criterion: "x", met: true }] }))).toEqual({
      matches: [],
      unmatched: [],
    });
  });
});

/**
 * §2.1 对齐矩阵（t1）：相等优先；前缀 ≥60%（归一化后长度）；最长前缀；
 * 并列取与结算项同下标的判据；空项不可对齐。
 */
describe("对齐规则 §2.1（相等优先 / 前缀 ≥60% / 最长前缀 / 位置仲裁 / 空项）", () => {
  it("相等优先于前缀：结算项归一化后与判据甲相等，即使也是判据乙（更长）的合法前缀，也对齐判据甲", () => {
    const criteria = ["保存配置", "保存配置并重启服务"];
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref("alpha", "1"),
        definitionCriteria: criteria,
        // 结算项在第 1 位（下标仲裁会偏向判据乙）——相等优先必须压过位置仲裁
        acResults: [{ criterion: "无关项", met: true }, { criterion: "保存配置", met: true, evidence: "eq" }],
      }),
    );
    expect(r.matches[0]).toMatchObject({ criterion: "保存配置", met: true, taskRefs: [ref("alpha", "1")] });
    expect(r.matches[1]).toMatchObject({ criterion: "保存配置并重启服务", met: false, taskRefs: [] });
    expect(r.unmatched).toEqual(["保存配置并重启服务"]);
  });

  it("句末「。」丢失：结算项是判据去掉句号的真前缀且 ≥60%，可对齐（met）", () => {
    const criteria = ["导出报表为 PDF。"];
    const r = aggregateAcSettlements(
      criteria,
      settled({ taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: "导出报表为 PDF", met: true, evidence: "doc" }] }),
    );
    expect(r.matches[0]).toMatchObject({ met: true, evidence: "doc", taskRefs: [ref("alpha", "1")] });
    expect(r.unmatched).toEqual([]);
  });

  it("前缀恰为 60% 对齐、略低于 60% 不对齐（长度按归一化后计算）", () => {
    const criteria = ["ABCDEFGHIJ", "KLMNOPQRST"];
    const r = aggregateAcSettlements(
      criteria,
      settled(
        { taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: "ABCDEF", met: true }] }, // 6/10 = 60% 含等于
        { taskRef: ref("beta", "1"), definitionCriteria: criteria, acResults: [{ criterion: "KLMNO", met: true }] }, // 5/10 < 60%
      ),
    );
    expect(r.matches[0]).toMatchObject({ met: true, taskRefs: [ref("alpha", "1")] });
    expect(r.matches[1]).toMatchObject({ met: false, taskRefs: [] });
    expect(r.unmatched).toEqual(["KLMNOPQRST"]);
  });

  it("全角判据折叠后的长度口径：半角结算项折叠后才成前缀，长度按折叠后计算", () => {
    const criteria = ["ＡＢＣＤＥＦＧＨＩＪ"]; // 折叠后 "ABCDEFGHIJ"，长 10
    const r = aggregateAcSettlements(
      criteria,
      settled({ taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: "ABCDEF", met: true }] }),
    );
    expect(r.matches[0]).toMatchObject({ met: true });
    const r2 = aggregateAcSettlements(
      criteria,
      settled({ taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: "ABCDE", met: true }] }),
    );
    expect(r2.matches[0]).toMatchObject({ met: false });
    expect(r2.unmatched).toEqual(["ＡＢＣＤＥＦＧＨＩＪ"]);
  });

  it("多判据同时可对齐取前缀最长者：结算项对判据乙的前缀（16 字）长于对判据甲的前缀（13 字）→ 对齐判据乙", () => {
    const criteria = ["保存用户设置并重新加载页面", "保存用户设置并重新加载页面时提示成功"];
    const item = "保存用户设置并重新加载页面时提示"; // 对甲：甲是其前缀（13≥9.6）；对乙：其是乙的前缀（16≥10.8）
    const r = aggregateAcSettlements(
      criteria,
      settled({ taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: item, met: true }] }),
    );
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] });
    expect(r.matches[1]).toMatchObject({ met: true, taskRefs: [ref("alpha", "1")] });
    expect(r.unmatched).toEqual(["保存用户设置并重新加载页面"]);
  });

  it("前缀并列取下标与结算项下标相同的判据：等长前缀双候选，结算项在下标 1 → 对齐判据乙", () => {
    const criteria = ["确认测试通过并生成报告", "确认测试通过并修复缺陷"];
    const r = aggregateAcSettlements(
      criteria,
      settled({
        taskRef: ref("alpha", "1"),
        definitionCriteria: criteria,
        acResults: [{ criterion: "其他事项", met: true }, { criterion: "确认测试通过并", met: true }], // 结算项下标 1
      }),
    );
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] });
    expect(r.matches[1]).toMatchObject({ met: true, taskRefs: [ref("alpha", "1")] });
    expect(r.unmatched).toEqual(["确认测试通过并生成报告"]);
  });

  it("归一化后为空的结算项不可对齐（全角空格 / 纯空白）", () => {
    const criteria = ["判据甲"];
    const r = aggregateAcSettlements(
      criteria,
      settled({ taskRef: ref("alpha", "1"), definitionCriteria: criteria, acResults: [{ criterion: "　", met: true }] }),
    );
    expect(r.matches[0]).toMatchObject({ met: false, taskRefs: [] });
    expect(r.unmatched).toEqual(["判据甲"]);
  });
});

describe("service.matchAcSettlements（服务接线——每任务最新结算行单源）", () => {
  let h: TasksHarness;
  beforeEach(() => {
    h = createTasksHarness();
  });

  it("按 projectKey 聚合：每 task 取最新一行判 met；跨 project 隔离", async () => {
    const t1 = seedTask(h, "alpha", "1", { status: "completed" });
    seedTask(h, "beta", "1", { status: "completed" });
    const svc = createTasksService({ db: h.db, events: h.events, resolveWsPath: () => "." });
    // 造结算：直接写 task_settlements（harness 无结算种子助手——repo append 最短径）
    const { createSettlementRepo } = await import("../../host/db/repositories/settlement-repo.js");
    const repo = createSettlementRepo(h.db);
    repo.appendSettlement({
      taskId: t1,
      result: "success",
      acResults: [{ criterion: "判据一", met: true }],
      evidence: { summary: "s" },
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const r = await svc.matchAcSettlements(h.projectKey, ["判据一", "漂移判据"]);
    expect(r.matches[0]).toMatchObject({ criterion: "判据一", met: true, taskRefs: [ref("alpha", "1")] });
    expect(r.unmatched).toEqual(["漂移判据"]);
    // 跨 project 零数据
    const other = await svc.matchAcSettlements("other-project", ["判据一"]);
    expect(other.matches[0]).toMatchObject({ met: false, taskRefs: [] });
  });
});
