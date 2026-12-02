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
import { specTiersDescription } from "../../host/domain/specs/service.js";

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

  it("段首行：无锚为「【Spec 状态】当前无锚」", () => {
    const [head] = renderSpecCollabSection(ACTIVE_NO_ANCHOR).split("\n");
    expect(head).toBe("【Spec 状态】当前无锚");
  });

  it("段首行：有锚为「【Spec 状态】当前锚 <slug>」，不随 spec 状态变化", () => {
    for (const [state, , label] of SIX_STAGES.slice(1)) {
      const [head] = renderSpecCollabSection(state).split("\n");
      expect(head, label).toBe("【Spec 状态】当前锚 spec-review");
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

  /** 协作总纲五条（交付档位一条的四值与含义由 domain 单源派生）。 */
  const FIVE_RULES = [
    "- 需求探索与成文按 grilling 技能进行：广泛探索，深度追问，直至能用一句话说清真实需求和怎样算做完。",
    "- 事实自己查，决策才问人：代码、文档、目录这些事实自己去查，不拿去问用户；需要用户取舍的才问。",
    "- 需求粒度与 AC 原子性：需求按单一可交付的 Spec 成文；AC 判据只承诺一件事、可独立判定、能指认证据，不用连接词合并承诺。",
    `- 交付档位贯穿探索：tiers 四值 ${specTiersDescription()}——探索中逐个需求点对照定档，档位是决策、由用户裁决，成文时落「tiers 交付档位」章。`,
    "- 用户未在消息中明确要求流转或退出时，不得声明 user_granted——退出 Spec 状态一律由工具弹框征得用户同意。",
  ] as const;

  it("协作总纲恰为五条，逐字如上", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    const [head, ...items] = text.split("\n");
    expect(head).toBe("【Spec 状态】当前锚 spec-review");
    expect(items).toEqual([...FIVE_RULES]);
  });

  it("交付档位条目的四值与含义来自 domain 单源（增删档位即随动，不手抄）", () => {
    const line = renderSpecCollabSection(ACTIVE_ANCHOR).split("\n").find((l) => l.includes("交付档位贯穿探索"));
    expect(line).toContain("ui（原型走查 + E2E）");
    expect(line).toContain("api（契约文档 + 集成测试）");
    expect(line).toContain("pure-logic（单测基座）");
    expect(line).toContain("docs（零测试）");
  });

  /** grilling 技能内部步骤词汇——总纲只留一句原则指向技能，不复述步骤。 */
  const FORBIDDEN_TOKENS = ["建设计树", "分轮访谈", "终局确认", "一致性检查"] as const;

  it("总纲不含 grilling 步骤词汇（方法归技能，避免两份漂移）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    for (const token of FORBIDDEN_TOKENS) {
      expect(text, `总纲命中禁词「${token}」`).not.toContain(token);
    }
  });

  it("评审/设计征询条目已退役（roadmap-prompt-and-review-hint 4.1）", () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR);
    expect(text).not.toContain("ask_user_question");
    expect(text).not.toContain("是否派专家评审与是否做设计");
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
      queryAnchor: () => undefined,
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
    expect(head).toBe("【Spec 状态】当前锚 spec-review");
  });
});
