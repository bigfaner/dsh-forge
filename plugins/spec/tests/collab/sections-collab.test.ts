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

  it("锚查不到时段首另标注锚已失效", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, undefined);
    expect(text).toContain("已失效");
    expect(text).toContain("spec-review");
  });

  it("协作规则关键纪律在场", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR, "draft");
    expect(text).toContain("AC");
    expect(text).toContain("user_granted");
    expect(text).toContain("ask_user_question");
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
