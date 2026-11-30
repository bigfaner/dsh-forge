// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec-collab 段渲染，spec-review-and-design 3.1）。
// 断言一律落在渲染函数返回值上；空串判据（非协作态为空串）天然可红。
import { describe, expect, it } from "vitest";
import {
  SPEC_COLLAB_SECTION_NAME,
  makeSpecCollabSection,
  renderSpecCollabSection,
} from "../../host/collab/sections.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecStatus } from "../../host/domain/status-machines.js";

const INACTIVE: ForgeSpecState = { active: false, slug: null };
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null };
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: "spec-review" };

describe("renderSpecCollabSection（纯渲染：生效状态 + spec 查询结果 → 段文本）", () => {
  it("非协作态 → 空串（锚有无均空）", () => {
    expect(renderSpecCollabSection(INACTIVE, "draft")).toBe("");
    expect(renderSpecCollabSection(INACTIVE, undefined)).toBe("");
  });

  it("协作态恒非空——无锚（起步）", () => {
    const text = renderSpecCollabSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text).not.toBe("");
    expect(text.length).toBeGreaterThan(0);
  });

  it("段首写明当前锚与该 spec 的状态", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "awaiting_approval");
    expect(text.startsWith("【Spec 协作】")).toBe(true);
    expect(text).toContain("spec-review");
    expect(text).toContain("awaiting_approval");
  });

  it("无锚时段首写明无锚（起步）", () => {
    const text = renderSpecCollabSection(ACTIVE_NO_ANCHOR, undefined);
    expect(text.startsWith("【Spec 协作】")).toBe(true);
    expect(text).toContain("无锚");
  });

  it("锚查不到时段首另标注锚已失效（3.2 AC1：段首标注）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, undefined);
    expect(text.indexOf("已失效")).toBeLessThan(text.indexOf("协作规则"));
    expect(text).toContain("spec-review");
    expect(text).toContain("查不到");
  });

  it("含 user_granted 声明纪律——用户未在消息中明确要求时不得声明（3.2 AC2）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "draft");
    expect(text).toContain("用户未在消息中明确要求");
    expect(text).toContain("不得声明 user_granted");
  });

  it("含需求粒度与 AC 原子性规则——只承诺一件事、可独立判定、能指认证据、不用连接词合并承诺（3.2 AC3）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "draft");
    expect(text).toContain("需求粒度");
    expect(text).toContain("AC 原子性");
    expect(text).toContain("只承诺一件事");
    expect(text).toContain("可独立判定");
    expect(text).toContain("能指认证据");
    expect(text).toContain("不用连接词合并承诺");
  });

  it("协作规则关键纪律在场；评审/设计征询条目已退役（roadmap-prompt-and-review-hint 4.1）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "draft");
    expect(text).toContain("AC");
    expect(text).toContain("user_granted");
    expect(text).not.toContain("ask_user_question");
    expect(text).not.toContain("是否派专家评审与是否做设计");
    expect(text).toContain("事实自己查");
  });
});

describe("makeSpecCollabSection（text(context) 求值体——经 effectiveState 叠加读）", () => {
  const fakeSpecTable = (slug: string): SpecStatus | undefined =>
    slug === "spec-review" ? "draft" : undefined;

  function buildSection(overrides?: {
    logged?: ForgeSpecState;
    pending?: ForgeSpecState;
  }) {
    const pending = new PendingSpecIntents();
    const session = { header: {} };
    if (overrides?.pending !== undefined) pending.set(session, overrides.pending);
    const section = makeSpecCollabSection({
      pending,
      stateOf: () => overrides?.logged ?? INACTIVE,
      querySpec: fakeSpecTable,
    });
    const text = section.text({ agent: { id: "s1", session } });
    return { text, section };
  }

  it("段名 = forge:spec-collab，text 为函数形态", () => {
    const { section } = buildSection();
    expect(section.name).toBe(SPEC_COLLAB_SECTION_NAME);
    expect(typeof section.text).toBe("function");
  });

  it("日志折叠态非协作 → 空串", () => {
    expect(buildSection({ logged: INACTIVE }).text).toBe("");
  });

  it("挂起中的进入使段即刻非空（挂起意图优先于日志折叠态）", () => {
    expect(buildSection({ logged: INACTIVE, pending: ACTIVE_ANCHOR }).text).not.toBe("");
  });

  it("挂起中的退出使段即刻为空（日志仍协作也空）", () => {
    expect(buildSection({ logged: ACTIVE_ANCHOR, pending: INACTIVE }).text).toBe("");
  });

  it("求值体按锚现查 spec 表状态写入段首", () => {
    expect(buildSection({ logged: ACTIVE_ANCHOR }).text).toContain("draft");
  });
});
