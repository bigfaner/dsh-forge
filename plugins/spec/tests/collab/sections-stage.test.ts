// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec-state 段的阶段规则渲染，spec-review-and-design 3.3）。
// 断言一律落在渲染函数返回值上；起步规则前两条（档位判定、增量拆批）从常驻段与 grilling 迁入。
import { describe, expect, it } from "vitest";
import {
  SPEC_STATE_SECTION_NAME,
  makeSpecStageSection,
  renderSpecStageSection,
  renderSpecCollabSection,
} from "../../host/collab/sections.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecStatus } from "../../host/domain/status-machines.js";

const INACTIVE: ForgeSpecState = { active: false, slug: null };
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null };
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: "spec-review" };

describe("renderSpecStageSection（纯渲染：生效状态 + spec 查询结果 → 段文本）", () => {
  it("非协作态 → 空串（锚有无均空）", () => {
    expect(renderSpecStageSection(INACTIVE, "draft")).toBe("");
    expect(renderSpecStageSection(INACTIVE, undefined)).toBe("");
  });

  it("无锚（起步）→ 段含档位判定规则：单次成文能否承载全部验收，不能则走大需求档（3.3 AC2）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).not.toBe("");
    expect(text).toContain("档位判定");
    expect(text).toContain("单次成文");
    expect(text).toContain("承载全部验收");
    expect(text).toContain("大需求档");
  });

  it("无锚（起步）→ 段含「按可持续交付的增量拆批」规则（3.3 AC3）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("按可持续交付的增量拆批");
    expect(text).toContain("Milestone");
    expect(text).toContain("挂 Spec");
  });

  it("无锚（起步）→ 段含 Roadmap → Milestone → Spec 挂链与工具用法（3.4 AC1）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("挂链");
    for (const tool of ["create_roadmap", "create_milestone", "move_milestone", "query_roadmap"]) {
      expect(text).toContain(tool);
    }
  });

  it("无锚（起步）→ 段含「不按技术主题归类」规则（disc-4 GAP-1）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("不按技术主题归类");
    expect(text).toContain("可持续交付的增量");
  });

  it("无锚（起步）→ 段含批间修订用 update_roadmap 与 update_milestone（disc-4 GAP-2）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("批间修订");
    expect(text).toContain("update_roadmap");
    expect(text).toContain("update_milestone");
  });

  it("无锚（起步）→ 段含 move_milestone 的 before/after 锚点互斥二选一（disc-4 GAP-3）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("move_milestone");
    expect(text).toContain("before");
    expect(text).toContain("after");
    expect(text).toContain("互斥二选一");
  });

  it("无锚（起步）→ 段含 query_roadmap 带 achievement 查看达成派生（disc-4 GAP-4）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("query_roadmap");
    expect(text).toContain("achievement");
    expect(text).toContain("达成");
  });

  it("无锚（起步）→ 段含 Milestone 达成判定（挂链 specs 全 completed）与验收动作（3.4 AC2）", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).toContain("达成判定");
    expect(text).toContain("completed");
    expect(text).toContain("transition_milestone");
    expect(text).toContain("transition_roadmap");
    expect(text).toContain("human-only");
  });

  it("有锚 → 起步规则不注入；awaiting_approval 注入送审评审规则（3.4 AC3）", () => {
    const approval = renderSpecStageSection(ACTIVE_ANCHOR, "awaiting_approval");
    expect(approval).not.toBe("");
    expect(approval).not.toContain("ask_user_question");
    expect(approval).not.toContain("征询用户是否派专家评审");
    for (const status of ["draft", "in_progress", "awaiting_acceptance", "completed"] as SpecStatus[]) {
      expect(renderSpecStageSection(ACTIVE_ANCHOR, status)).toBe("");
    }
    expect(renderSpecStageSection(ACTIVE_ANCHOR, undefined)).toBe("");
  });

  it("awaiting_approval → 首条为按 transition_spec 返回的 next.review 执行（roadmap-prompt-and-review-hint 4.1）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "awaiting_approval");
    expect(text).toContain("按 transition_spec 返回的 next.review 执行");
    expect(text).toContain("dispatch");
    expect(text).toContain("auto");
  });

  it("awaiting_approval → 评审维度按 spec 内容确定，不套固定清单（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "awaiting_approval");
    expect(text).toContain("评审维度按 spec 内容确定");
    expect(text).toContain("验收条件与改动范围");
    expect(text).toContain("不套固定清单");
  });

  it("awaiting_approval → 评审结论在对话中汇总，不落盘；用户点名才留档（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "awaiting_approval");
    expect(text).toContain("评审结论在对话中汇总，不落盘");
    expect(text).toContain("用户点名留档才留档");
  });

  it("approved → 注入设计规则第一条：按 transition_spec 返回的 next.design 执行（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "approved");
    expect(text).not.toBe("");
    expect(text).toContain("按 transition_spec 返回的 next.design 执行");
    expect(text).not.toContain("ask_user_question");
    expect(text).not.toContain("征询用户是否做设计");
    expect(text).toContain("不自行决定");
  });

  it("approved → 设计规则含「用户拒绝则不做设计」（回归守卫，roadmap-prompt-and-review-hint 4.3）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "approved");
    expect(text).toContain("用户拒绝则不做设计");
  });

  it("approved → 设计规则含产物路径四件（3.6）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, "approved");
    for (const path of [
      "design.md",
      "design/wireframe.md",
      "design/prototype/index.html",
      "design/api-handbook.md",
    ]) {
      expect(text).toContain(path);
    }
    // 设计规则指向 to-design 技能（roadmap-prompt-and-review-hint 5.3）。
    expect(text).toContain("to-design");
    expect(text).not.toContain("to_design");
  });

  it("锚的 spec 状态非 approved/awaiting_approval → 段为空串（3.6 表驱动六情形）", () => {
    const table: Array<[SpecStatus | undefined, string]> = [
      ["draft", "draft"],
      ["in_progress", "in_progress"],
      ["awaiting_acceptance", "awaiting_acceptance"],
      ["completed", "completed"],
      [undefined, "查不到"],
      ["retired" as SpecStatus, "映射表外状态"],
    ];
    for (const [status, label] of table) {
      expect(renderSpecStageSection(ACTIVE_ANCHOR, status), label).toBe("");
    }
  });
});

describe("makeSpecStageSection（text(context) 求值体——经 effectiveState 叠加读）", () => {
  const fakeSpecTable = (slug: string): SpecStatus | undefined =>
    slug === "spec-review" ? "draft" : undefined;

  function buildSection(overrides?: {
    logged?: ForgeSpecState;
    pending?: ForgeSpecState;
  }) {
    const pending = new PendingSpecIntents();
    const session = { header: {} };
    if (overrides?.pending !== undefined) pending.set(session, overrides.pending);
    const section = makeSpecStageSection({
      pending,
      stateOf: () => overrides?.logged ?? INACTIVE,
      querySpec: fakeSpecTable,
    });
    const text = section.text({ agent: { id: "s1", session } });
    return { text, section };
  }

  it("段名 = forge:spec-state（旧名 forge:spec-stage 不再注册），text 为函数形态", () => {
    const { section } = buildSection();
    expect(section.name).toBe("forge:spec-state");
    expect(section.name).toBe(SPEC_STATE_SECTION_NAME);
    expect(typeof section.text).toBe("function");
  });

  it("非协作态 → 空串", () => {
    expect(buildSection({ logged: INACTIVE }).text).toBe("");
  });

  it("无锚协作态 → 注入起步规则前两条", () => {
    const text = buildSection({ logged: ACTIVE_NO_ANCHOR }).text;
    expect(text).toContain("档位判定");
    expect(text).toContain("按可持续交付的增量拆批");
  });

  it("挂起中的退出使段即刻为空（日志仍无锚协作也空）", () => {
    expect(buildSection({ logged: ACTIVE_NO_ANCHOR, pending: INACTIVE }).text).toBe("");
  });

  it("挂起中的无锚进入使段即刻非空（日志仍非协作）", () => {
    expect(buildSection({ logged: INACTIVE, pending: ACTIVE_NO_ANCHOR }).text).toContain("档位判定");
  });
});

describe("forge:spec 段含「事实自己查，决策才问人」规则（3.3 AC1）", () => {
  it("协作规则条目在场", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).toContain("事实自己查，决策才问人");
    expect(text).toContain("代码、文档、目录这些事实自己去查");
    expect(text).toContain("需要用户取舍的才问");
  });
});
