// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec-state 段渲染，spec-stage-handoff prompt-sections 6.1、6.2）。
// 断言一律落在渲染函数返回值上；成文位置的基目录由注入的目录查询缝供给（undefined = 不出成文位置行）。
import { describe, expect, it } from "vitest";
import {
  SPEC_STATE_SECTION_NAME,
  makeSpecStageSection,
  renderSpecStageSection,
  renderStageSectionInto,
  renderSpecCollabSection,
} from "../../host/collab/sections.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecStatus } from "../../host/domain/status-machines.js";
import type { SpecAnchorSnapshot } from "../../host/domain/specs/service.js";

const INACTIVE: ForgeSpecState = { active: false, slug: null };
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null };
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: "spec-review" };

/** 注入的 Spec 文档基目录（目录查询缝同源的绝对路径）。 */
const SPECS_DIR = "Z:\\project\\demo\\.forge\\specs";

/** 状态段头原料夹具（挂链 Spec；独立 Spec = milestone:null）。 */
const anchorOf = (specStatus: SpecStatus, milestone: SpecAnchorSnapshot["milestone"] = { title: "登录改造", seq: 2, roadmapTitle: "账号体系" }): SpecAnchorSnapshot =>
  ({ specStatus, milestone, enteredAt: "2026-11-20T09:30:00.000Z" });

describe("renderSpecStageSection（纯渲染：生效状态 + 状态头原料 + 基目录 → 段文本）", () => {
  it("非协作态 → 空串（锚有无均空）", () => {
    expect(renderSpecStageSection(INACTIVE, anchorOf("draft"))).toBe("");
    expect(renderSpecStageSection(INACTIVE, undefined, SPECS_DIR)).toBe("");
  });

  it("无锚（起步）→ 逐字取 prompt-sections 6.1：未关联 spec、首要任务、成文位置、slug 取值、可用工具", () => {
    expect(renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR)).toBe([
      "【Spec 状态】当前未关联 spec。首要任务是搞清楚用户的真实需求。",
      `- 成文位置：${SPECS_DIR}\\<slug>\\spec.md`,
      "- slug 取值：小写英文，连字符分词，概括需求主题，项目内唯一；成文前用 list_specs 查重。",
      "- 可用工具：create_roadmap、create_milestone、create_spec、list_specs，在共识之后按需要使用。",
      "接下来可做：就用户想法探索与追问，直至达成共识；用户点名已有 spec 时锚定它。等用户下令。",
    ].join("\n"));
  });

  it("无锚（起步）→ 旧起步规则词汇零残留", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR);
    for (const token of ["档位判定", "拆批", "挂链", "{{", "【Spec 阶段】"]) {
      expect(text, `起步段命中「${token}」`).not.toContain(token);
    }
  });

  it("无锚（起步）→ 基目录缺席时不出成文位置行，其余四行照出", () => {
    const lines = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines.some((l) => l.startsWith("- 成文位置"))).toBe(false);
    expect(lines[0]).toBe("【Spec 状态】当前未关联 spec。首要任务是搞清楚用户的真实需求。");
  });

  it("无锚（起步）→ 基目录为 posix 拼写时分隔符随之为 /", () => {
    expect(renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, "/repo/.forge/specs"))
      .toContain("- 成文位置：/repo/.forge/specs/<slug>/spec.md");
  });

  it("有锚 → 起步规则不注入；awaiting_approval 段头后接送审评审规则，approved 接设计规则（3.4 AC3）", () => {
    const approval = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(approval).not.toBe("");
    expect(approval).not.toContain("ask_user_question");
    expect(approval).not.toContain("征询用户是否派专家评审");
    expect(approval).not.toContain("当前未关联 spec");
    expect(renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"))).toContain("设计规则");
    for (const status of ["in_progress", "awaiting_acceptance", "completed"] as SpecStatus[]) {
      expect(renderSpecStageSection(ACTIVE_ANCHOR, anchorOf(status)), status).not.toContain("【Spec 阶段】");
    }
  });

  it("draft（草稿）→ 段头后接成文规则，成文位置整条路径为真实值（prompt-sections 6.2）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("draft"), SPECS_DIR);
    const lines = text.split("\n");
    expect(lines.slice(0, 3)).toEqual([
      "【Spec 状态】当前锚 spec-review；",
      "属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；",
      "当前阶段：草稿（draft），自 2026-11-20 17:30 起；",
    ]);
    expect(lines.slice(3)).toEqual([
      "【成文规则】",
      `- 成文位置：${SPECS_DIR}\\spec-review\\spec.md，AC 判据逐条原子化。`,
      "- 共识达成后按需要使用工具成文：单 Spec 档用 create_spec；验收需分批承载的大需求，用 create_roadmap 与 create_milestone。",
      "- 被驳回回到本阶段时，按驳回理由修订。",
    ]);
    expect(text).not.toContain("<slug>");
    expect(text).not.toContain("{{");
  });

  it("draft（草稿）→ 基目录缺席时不出成文位置行，其余成文规则照出", () => {
    const lines = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("draft")).split("\n");
    expect(lines[3]).toBe("【成文规则】");
    expect(lines.some((l) => l.includes("成文位置"))).toBe(false);
    expect(lines).toHaveLength(6);
  });

  it("有锚 → 段头恒出且在规则之前：首行为「当前锚 <slug>」，规则标题紧随其后（spec-stage-handoff 12）", () => {
    const lines = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval")).split("\n");
    expect(lines[0]).toBe("【Spec 状态】当前锚 spec-review；");
    expect(lines[1]).toBe("属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；");
    expect(lines[2]).toBe("当前阶段：待评审（awaiting_approval），自 2026-11-20 17:30 起；");
    expect(lines[3]).toBe("【Spec 阶段】送审评审规则：");
  });

  it("锚在 spec 表查不到 → 段只有「当前锚 <slug> 已失效」一行，不接规则（spec-stage-handoff 12）", () => {
    expect(renderSpecStageSection(ACTIVE_ANCHOR, undefined, SPECS_DIR)).toBe(
      "【Spec 状态】当前锚 spec-review 已失效（spec 表中查不到）。",
    );
  });

  it("锚的 spec 状态为映射表外值 → 仍出段头，阶段行原样呈现库内状态值，不接规则", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("retired" as SpecStatus));
    expect(text).toContain("当前阶段：retired，自 2026-11-20 17:30 起；");
    expect(text).not.toContain("【Spec 阶段】");
  });

  it("awaiting_approval → 规则首条为按 transition_spec 返回的 next.review 执行（roadmap-prompt-and-review-hint 4.1）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(text).toContain("按 transition_spec 返回的 next.review 执行");
    expect(text).toContain("dispatch");
    expect(text).toContain("auto");
  });

  it("awaiting_approval → 评审维度按 spec 内容确定，不套固定清单（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(text).toContain("评审维度按 spec 内容确定");
    expect(text).toContain("验收条件与改动范围");
    expect(text).toContain("不套固定清单");
  });

  it("awaiting_approval → 评审结论在对话中汇总，不落盘；用户点名才留档（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(text).toContain("评审结论在对话中汇总，不落盘");
    expect(text).toContain("用户点名留档才留档");
  });

  it("approved → 注入设计规则第一条：按 transition_spec 返回的 next.design 执行（3.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"));
    expect(text).not.toBe("");
    expect(text).toContain("按 transition_spec 返回的 next.design 执行");
    expect(text).not.toContain("ask_user_question");
    expect(text).not.toContain("征询用户是否做设计");
    expect(text).toContain("不自行决定");
  });

  it("approved → 设计规则含「用户拒绝则不做设计」（回归守卫，roadmap-prompt-and-review-hint 4.3）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"));
    expect(text).toContain("用户拒绝则不做设计");
  });

  it("approved → 设计规则含产物路径四件（3.6）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"));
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

  it("approved → 基目录可查时产物路径为 design 子目录的绝对路径；缺席时只写产物文件名", () => {
    expect(renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"), SPECS_DIR))
      .toContain(`- 产物路径：${SPECS_DIR}\\spec-review\\design\\design.md、design/wireframe.md`);
    expect(renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved")))
      .toContain("- 产物路径：design.md、design/wireframe.md");
  });
});

describe("forge:spec-state 段的绝对路径与占位纪律（spec-stage-handoff 15）", () => {
  it("有锚 draft：成文位置为绝对路径，输出不含「<」「{{」与相对根记法「.forge/」", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("draft"), SPECS_DIR);
    expect(text).toContain(`- 成文位置：${SPECS_DIR}\\spec-review\\spec.md`);
    expect(text).not.toContain("<");
    expect(text).not.toContain("{{");
    expect(text).not.toContain(".forge/");
  });

  it("无锚起步：唯一占位为成文位置的 <slug>，其余输出不含「<」", () => {
    const text = renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR);
    expect(text.split("<slug>")).toHaveLength(2);
    expect(text.replace("<slug>", "")).not.toContain("<");
    expect(text).not.toContain("{{");
  });

  it("标题、序号、时间取状态头原料（spec 库与台账）的真实值", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, {
      specStatus: "draft",
      milestone: { title: "导出改造", seq: 7, roadmapTitle: "运营后台" },
      enteredAt: "2026-12-01T02:20:00.000Z",
    }, SPECS_DIR);
    expect(text).toContain("属于 roadmap「运营后台」的 milestone「导出改造」（序号 7）；");
    expect(text).toContain("自 2026-12-01 10:20 起");
  });
});

describe("renderStageSectionInto（waterfall 重渲染——按已 await 的目录事实改写已组装段）", () => {
  const depsOf = (logged: ForgeSpecState): Parameters<typeof makeSpecStageSection>[0] => ({
    pending: new PendingSpecIntents(),
    stateOf: () => logged,
    querySpec: () => undefined,
    queryAnchor: () => anchorOf("draft"),
  });
  const context = { agent: { id: "s1", session: { header: { cwd: "Z:\\project\\demo" } } } };

  it("目录查询两次返回不同基目录：两次渲染各含对应值（现查不缓存）", () => {
    const deps = depsOf(ACTIVE_NO_ANCHOR);
    for (const specsDir of ["Z:\\a\\.forge\\specs", "Z:\\b\\.forge\\specs"]) {
      const assembly = { sections: [{ name: SPEC_STATE_SECTION_NAME, text: makeSpecStageSection(deps).text(context) }] };
      renderStageSectionInto(assembly, deps, context, specsDir);
      expect(assembly.sections[0]!.text).toContain(`- 成文位置：${specsDir}\\<slug>\\spec.md`);
      expect(assembly.sections[0]!.text).not.toContain("{{");
    }
  });

  it("段缺席或为空串（子会话装配过滤）→ 原样不改写", () => {
    const deps = depsOf(ACTIVE_ANCHOR);
    const missing = { sections: [{ name: "other", text: "keep" }] };
    renderStageSectionInto(missing, deps, context, SPECS_DIR);
    expect(missing.sections[0]!.text).toBe("keep");
    const empty = { sections: [{ name: SPEC_STATE_SECTION_NAME, text: "" }] };
    renderStageSectionInto(empty, deps, context, SPECS_DIR);
    expect(empty.sections[0]!.text).toBe("");
  });
});

describe("makeSpecStageSection（text(context) 求值体——经 effectiveState 叠加读）", () => {
  const fakeSpecTable = (slug: string): SpecStatus | undefined =>
    slug === "spec-review" ? "draft" : undefined;
  /** 状态段头替身：spec-review 可查到（draft）；其余查不到（锚失效）。 */
  const fakeAnchorTable = (slug: string): SpecAnchorSnapshot | undefined =>
    slug === "spec-review" ? anchorOf("draft") : undefined;

  function buildSection(overrides?: {
    logged?: ForgeSpecState;
    pending?: ForgeSpecState;
    /** 目录查询缝替身；缺省 = 不注入（成文位置行缺席）。 */
    specsDirOf?: (cwd: string | undefined) => string | undefined;
  }) {
    const pending = new PendingSpecIntents();
    const session = { header: { cwd: "Z:\\project\\demo" } };
    if (overrides?.pending !== undefined) pending.set(session, overrides.pending);
    const queried: Array<[string, string | undefined]> = [];
    const section = makeSpecStageSection({
      pending,
      stateOf: () => overrides?.logged ?? INACTIVE,
      querySpec: fakeSpecTable,
      queryAnchor: (slug, cwd) => {
        queried.push([slug, cwd]);
        return fakeAnchorTable(slug);
      },
      specsDirOf: overrides?.specsDirOf,
    });
    const text = section.text({ agent: { id: "s1", session } });
    return { text, section, queried };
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

  it("无锚协作态 → 注入起步状态段且不查 spec 表；基目录缺席则无成文位置行", () => {
    const { text, queried } = buildSection({ logged: ACTIVE_NO_ANCHOR });
    expect(text).toContain("当前未关联 spec");
    expect(text).toContain("首要任务是搞清楚用户的真实需求");
    expect(text).not.toContain("成文位置");
    expect(queried).toEqual([]);
  });

  it("无锚协作态 → 基目录经目录查询缝按会话 cwd 现查，成文位置写 <slug> 字面", () => {
    const seen: Array<string | undefined> = [];
    const { text } = buildSection({
      logged: ACTIVE_NO_ANCHOR,
      specsDirOf: (cwd) => {
        seen.push(cwd);
        return SPECS_DIR;
      },
    });
    expect(seen).toEqual(["Z:\\project\\demo"]);
    expect(text).toContain(`- 成文位置：${SPECS_DIR}\\<slug>\\spec.md`);
  });

  it("有锚协作态 → 段头先出（首行为当前锚 slug），每步经 queryAnchor 现查并透传会话 cwd", () => {
    const queried: Array<[string, string | undefined]> = [];
    const section = makeSpecStageSection({
      pending: new PendingSpecIntents(),
      stateOf: () => ACTIVE_ANCHOR,
      querySpec: fakeSpecTable,
      queryAnchor: (slug, cwd) => {
        queried.push([slug, cwd]);
        return fakeAnchorTable(slug);
      },
    });
    const session = { header: { cwd: "Z:\\project\\demo" } };
    const [head] = section.text({ agent: { id: "s1", session } }).split("\n");
    expect(head).toBe("【Spec 状态】当前锚 spec-review；");
    expect(queried).toEqual([["spec-review", "Z:\\project\\demo"]]);
  });

  it("有锚草稿协作态 → 成文位置整条路径为真实值", () => {
    const { text } = buildSection({ logged: ACTIVE_ANCHOR, specsDirOf: () => SPECS_DIR });
    expect(text).toContain(`- 成文位置：${SPECS_DIR}\\spec-review\\spec.md`);
    expect(text).not.toContain("<slug>");
  });

  it("有锚但查不到 → 求值体只出「已失效」一行", () => {
    const { text, queried } = buildSection({ logged: { active: true, slug: "gone" } });
    expect(text).toBe("【Spec 状态】当前锚 gone 已失效（spec 表中查不到）。");
    expect(queried).toEqual([["gone", "Z:\\project\\demo"]]);
  });

  it("挂起中的退出使段即刻为空（日志仍无锚协作也空）", () => {
    expect(buildSection({ logged: ACTIVE_NO_ANCHOR, pending: INACTIVE }).text).toBe("");
  });

  it("挂起中的无锚进入使段即刻为起步状态段（日志仍非协作）", () => {
    expect(buildSection({ logged: INACTIVE, pending: ACTIVE_NO_ANCHOR }).text).toContain("当前未关联 spec");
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
