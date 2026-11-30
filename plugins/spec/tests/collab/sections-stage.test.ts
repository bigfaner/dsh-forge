// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec-stage 段渲染，spec-review-and-design 3.3）。
// 断言一律落在渲染函数返回值上；起步规则前两条（档位判定、增量拆批）从常驻段与 grilling 迁入。
import { describe, expect, it } from "vitest";
import {
  SPEC_STAGE_SECTION_NAME,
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

  it("有锚 → 起步规则不注入（阶段专属规则归后续任务，骨架返回空串）", () => {
    for (const status of ["draft", "awaiting_approval", "approved", "in_progress", "awaiting_acceptance", "completed"] as SpecStatus[]) {
      expect(renderSpecStageSection(ACTIVE_ANCHOR, status)).toBe("");
    }
    expect(renderSpecStageSection(ACTIVE_ANCHOR, undefined)).toBe("");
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

  it("段名 = forge:spec-stage，text 为函数形态", () => {
    const { section } = buildSection();
    expect(section.name).toBe(SPEC_STAGE_SECTION_NAME);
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

describe("forge:spec-collab 段含「事实自己查，决策才问人」规则（3.3 AC1）", () => {
  it("协作规则条目在场", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "draft");
    expect(text).toContain("事实自己查，决策才问人");
    expect(text).toContain("事实用工具现查");
    expect(text).toContain("取舍与裁决才经提问问用户");
  });
});
