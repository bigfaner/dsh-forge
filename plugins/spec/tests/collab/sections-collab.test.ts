// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec 协作总纲段渲染，prompt-sections 第六节）。
// 断言一律落在渲染函数返回值上；空串判据（非协作态为空串）天然可红。
import { describe, expect, it } from "vitest";
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
  makeSpecCollabSection,
  renderSpecCollabSection,
} from "../../host/collab/sections.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecStatus } from "../../host/domain/status-machines.js";

const INACTIVE: ForgeSpecState = { active: false, slug: null };
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null };
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: "spec-review" };

/** 六阶段：无锚 + 五个 spec 状态。 */
const SIX_STAGES: ReadonlyArray<readonly [ForgeSpecState, SpecStatus | undefined, string]> = [
  [ACTIVE_NO_ANCHOR, undefined, "无锚"],
  [ACTIVE_ANCHOR, "draft", "draft"],
  [ACTIVE_ANCHOR, "awaiting_approval", "awaiting_approval"],
  [ACTIVE_ANCHOR, "approved", "approved"],
  [ACTIVE_ANCHOR, "in_progress", "in_progress"],
  [ACTIVE_ANCHOR, "completed", "completed"],
];

/** 去掉段首行后的正文。 */
const bodyOf = (text: string): string => text.slice(text.indexOf("\n") + 1);

describe("renderSpecCollabSection（纯渲染：生效状态 → 协作总纲段文本）", () => {
  it("非协作态 → 空串（锚有无均空）", () => {
    expect(renderSpecCollabSection(INACTIVE)).toBe("");
  });

  it("段首行：无锚为「【Spec 协作】当前无锚」", () => {
    const [head] = renderSpecCollabSection(ACTIVE_NO_ANCHOR).split("\n");
    expect(head).toBe("【Spec 协作】当前无锚");
  });

  it("段首行：有锚为「【Spec 协作】当前锚 <slug>」，不随 spec 状态变化", () => {
    for (const [state, , label] of SIX_STAGES.slice(1)) {
      const [head] = renderSpecCollabSection(state).split("\n");
      expect(head, label).toBe("【Spec 协作】当前锚 spec-review");
    }
  });

  it("六阶段渲染除段首行外逐字相等（总纲是不含阶段参数的常量文本）", () => {
    const bodies = SIX_STAGES.map(([state, , label]) => [bodyOf(renderSpecCollabSection(state)), label] as const);
    const [first, ...rest] = bodies;
    expect(first[0]).not.toBe("");
    for (const [body, label] of rest) {
      expect(body, label).toBe(first[0]);
    }
  });

  it("段首行不含 spec 状态（状态信息不进总纲段）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).not.toContain("awaiting_approval");
    expect(text).not.toContain("已失效");
  });

  it("含 user_granted 声明纪律——用户未在消息中明确要求时不得声明（3.2 AC2）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).toContain("用户未在消息中明确要求");
    expect(text).toContain("不得声明 user_granted");
  });

  it("含需求粒度与 AC 原子性规则——只承诺一件事、可独立判定、能指认证据、不用连接词合并承诺（3.2 AC3）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).toContain("需求粒度");
    expect(text).toContain("AC 原子性");
    expect(text).toContain("只承诺一件事");
    expect(text).toContain("可独立判定");
    expect(text).toContain("能指认证据");
    expect(text).toContain("不用连接词合并承诺");
  });

  it("协作规则关键纪律在场；评审/设计征询条目已退役（roadmap-prompt-and-review-hint 4.1）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).toContain("AC");
    expect(text).toContain("user_granted");
    expect(text).not.toContain("ask_user_question");
    expect(text).not.toContain("是否派专家评审与是否做设计");
    expect(text).toContain("事实自己查");
  });
});

describe("段名（prompt-sections 第一节：forge:spec 与 forge:spec-state）", () => {
  it("协作总纲段名 = forge:spec；旧段名不再使用", () => {
    expect(SPEC_SECTION_NAME).toBe("forge:spec");
    expect(SPEC_STATE_SECTION_NAME).toBe("forge:spec-state");
    expect([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME]).not.toContain("forge:spec-collab");
    expect([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME]).not.toContain("forge:spec-stage");
  });
});

describe("makeSpecCollabSection（text(context) 求值体——经 effectiveState 叠加读）", () => {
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
      querySpec: () => "draft",
    });
    const text = section.text({ agent: { id: "s1", session } });
    return { text, section };
  }

  it("段名 = forge:spec，text 为函数形态", () => {
    const { section } = buildSection();
    expect(section.name).toBe("forge:spec");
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

  it("求值体：有锚时段首行带锚 slug", () => {
    const [head] = buildSection({ logged: ACTIVE_ANCHOR }).text.split("\n");
    expect(head).toBe("【Spec 协作】当前锚 spec-review");
  });
});
