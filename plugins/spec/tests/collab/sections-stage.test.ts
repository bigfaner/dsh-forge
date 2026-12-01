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
import { SPEC_STATES, type SpecStatus } from "../../host/domain/status-machines.js";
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

  it("有锚 → 起步规则不注入", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(text).not.toBe("");
    expect(text).not.toContain("当前未关联 spec");
    expect(text.split("【Spec 阶段】")).toHaveLength(1);
  });

  it("锚在 spec 表查不到 → 段只有「当前锚 <slug> 已失效」一行，不接规则与「接下来可做」", () => {
    expect(renderSpecStageSection(ACTIVE_ANCHOR, undefined, SPECS_DIR)).toBe(
      "【Spec 状态】当前锚 spec-review 已失效（spec 表中查不到）。",
    );
  });

  it("锚的 spec 状态为边表外值 → 仍出段头，阶段行原样呈现库内状态值，不接规则与「接下来可做」", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("retired" as SpecStatus), SPECS_DIR);
    expect(text).toContain("当前阶段：retired，自 2026-11-20 17:30 起；");
    expect(text.split("\n")).toHaveLength(3);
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
      "接下来可做：继续完善文档；用户要求送审后流转到待评审。等用户下令。",
    ]);
    expect(text).not.toContain("<slug>");
    expect(text).not.toContain("{{");
  });

  it("draft（草稿）→ 基目录缺席时不出成文位置行，其余照出", () => {
    const lines = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("draft")).split("\n");
    expect(lines[3]).toBe("【成文规则】");
    expect(lines.some((l) => l.includes("成文位置"))).toBe(false);
    expect(lines).toHaveLength(7);
  });

  it("awaiting_approval → 段头后接评审规则，仅用户要求派评审时生效（prompt-sections 6.3）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    const lines = text.split("\n");
    expect(lines.slice(0, 3)).toEqual([
      "【Spec 状态】当前锚 spec-review；",
      "属于 roadmap「账号体系」的 milestone「登录改造」（序号 2）；",
      "当前阶段：待评审（awaiting_approval），自 2026-11-20 17:30 起；",
    ]);
    expect(lines.slice(3)).toEqual([
      "【评审规则】用户要求派专家评审时：",
      "- 重点评审方面取用户勾选与提议，结合 spec 内容综合确定。",
      "- 每个方面挑一位对口的专家，不按人头凑数。",
      "- 评审结论在对话中汇总，不落盘；用户点名留档才留档。",
      "接下来可做：用户审阅后批准或驳回（驳回须附理由）；需要时派专家评审。等用户下令。",
    ]);
  });

  it("approved → 设计与拆解规则：执行任务由用户明确指示；设计产物路径为 design 子目录绝对路径（prompt-sections 6.4）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"), SPECS_DIR);
    const lines = text.split("\n");
    expect(lines.slice(3)).toEqual([
      "【设计与拆解规则】",
      "- 做设计走 to-design 技能，范围按 spec 内容与 tier 决定，细节向用户追问。",
      `- 设计产物落 ${SPECS_DIR}\\spec-review\\design\\（design.md、wireframe.md、prototype\\、api-handbook.md）。`,
      "- 拆解任务用 to-tasks 技能。",
      "- 是否执行任务由用户明确指示，未得到指示不启动任务循环。",
      "接下来可做：做设计；拆解任务；拆解后由用户指示是否执行任务。等用户下令。",
    ]);
  });

  it("approved → 基目录缺席时不出设计产物路径行，不退回相对路径", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"));
    expect(text).not.toContain("设计产物落");
    expect(text).not.toContain("design/");
    expect(text).toContain("- 拆解任务用 to-tasks 技能。");
  });

  it("in_progress → 规则只指向任务循环，不含任务循环规则（prompt-sections 6.5）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("in_progress"));
    expect(text.split("\n").slice(3)).toEqual([
      "本阶段由任务循环推进，其规则见任务循环的提示段，此处不重述。",
      "接下来可做：继续、暂停或停止任务循环；全部 Goal 完成后进入待验收。等用户下令。",
    ]);
  });

  it("awaiting_acceptance → 验收规则（prompt-sections 6.6）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_acceptance"));
    expect(text.split("\n").slice(3)).toEqual([
      "【验收规则】呈交 AC 投影与提交清单，不做新改动。",
      "接下来可做：用户验收通过或退回（退回须附理由）。等用户下令。",
    ]);
  });

  it("completed → 冻结规则，无出边即无后续动作（prompt-sections 6.7）", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("completed"));
    expect(text.split("\n").slice(3)).toEqual([
      "本 spec 已冻结，不改、不再拆解；后续需求另起 Spec。",
      "接下来可做：无后续动作。等用户下令。",
    ]);
  });
});

describe("「接下来可做」由状态机边表推出（spec-stage-handoff 13）", () => {
  /** 无锚 + 五个 spec 状态。 */
  const stages: ReadonlyArray<readonly [ForgeSpecState, SpecAnchorSnapshot | undefined, string]> = [
    [ACTIVE_NO_ANCHOR, undefined, "无锚"],
    [ACTIVE_ANCHOR, anchorOf("draft"), "draft"],
    [ACTIVE_ANCHOR, anchorOf("awaiting_approval"), "awaiting_approval"],
    [ACTIVE_ANCHOR, anchorOf("approved"), "approved"],
    [ACTIVE_ANCHOR, anchorOf("in_progress"), "in_progress"],
    [ACTIVE_ANCHOR, anchorOf("completed"), "completed"],
  ];
  const lastLineOf = (state: ForgeSpecState, anchor: SpecAnchorSnapshot | undefined): string => {
    const lines = renderSpecStageSection(state, anchor, SPECS_DIR).split("\n");
    return lines[lines.length - 1]!;
  };

  it("六阶段均以「接下来可做：…。等用户下令。」收尾，且全段恰有一处", () => {
    for (const [state, anchor, label] of stages) {
      const text = renderSpecStageSection(state, anchor, SPECS_DIR);
      expect(text.split("接下来可做："), label).toHaveLength(2);
      expect(lastLineOf(state, anchor), label).toMatch(/^接下来可做：.+。等用户下令。$/);
    }
  });

  it("每条出边在「接下来可做」中都有对应事项（边表 = 唯一真源）", () => {
    /** 出边 → 该边事项中的标志性短语（同一用户决定覆盖的两条边共用短语）。 */
    const markerOfEdge: Record<string, string> = {
      "draft>awaiting_approval": "送审后流转到待评审",
      "awaiting_approval>approved": "用户审阅后批准或驳回",
      "awaiting_approval>draft": "驳回须附理由",
      "approved>in_progress": "拆解任务",
      "in_progress>awaiting_acceptance": "进入待验收",
      "awaiting_acceptance>completed": "用户验收通过",
      "awaiting_acceptance>in_progress": "退回须附理由",
    };
    const edges = Object.keys(SPEC_STATES.states).flatMap((from) =>
      SPEC_STATES.states[from as SpecStatus].targets.map((to) => `${from}>${to}` as const));
    expect(Object.keys(markerOfEdge).sort()).toEqual([...edges].sort());
    for (const edge of edges) {
      const [from, to] = edge.split(">");
      const line = lastLineOf(ACTIVE_ANCHOR, anchorOf(from as SpecStatus));
      expect(line, `${edge} 的事项`).toContain(markerOfEdge[`${from}>${to}`]!);
    }
  });

  it("无出边的 completed：无后续动作", () => {
    expect(lastLineOf(ACTIVE_ANCHOR, anchorOf("completed"))).toBe("接下来可做：无后续动作。等用户下令。");
  });
});

describe("状态段不描述程序自动行为（spec-stage-handoff 13）", () => {
  const banned = ["自动开工", "自动复核", "自动转入", "自动派发"] as const;

  it("六阶段状态段均不含「自动开工/复核/转入/派发」", () => {
    const anchored: readonly SpecStatus[] = ["draft", "awaiting_approval", "approved", "in_progress", "awaiting_acceptance", "completed"];
    const texts = [
      renderSpecStageSection(ACTIVE_NO_ANCHOR, undefined, SPECS_DIR),
      ...anchored.map((status) => renderSpecStageSection(ACTIVE_ANCHOR, anchorOf(status), SPECS_DIR)),
    ];
    for (const text of texts) {
      for (const token of banned) {
        expect(text, `状态段命中「${token}」`).not.toContain(token);
      }
    }
  });

  it("in_progress 段含「见任务循环」指向，不含 run_dag_tasks / review_goal", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("in_progress"));
    expect(text).toContain("见任务循环");
    expect(text).not.toContain("run_dag_tasks");
    expect(text).not.toContain("review_goal");
  });

  it("approved 段写明是否执行任务由用户明确指示", () => {
    expect(renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("approved"))).toContain("是否执行任务由用户明确指示");
  });

  it("awaiting_approval 段：评审规则只在用户要求派评审时生效；不按 next.review 指令执行", () => {
    const text = renderSpecStageSection(ACTIVE_ANCHOR, anchorOf("awaiting_approval"));
    expect(text).toContain("用户要求派专家评审时");
    for (const token of ["next.review", "next.design", "transition_spec", "dispatch", "【Spec 阶段】"]) {
      expect(text, `待评审段命中「${token}」`).not.toContain(token);
    }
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
