// effective-state 测试（spec-review-and-design 2.3）——单元：叠加读纯函数
//（挂起意图优先 / 否则投影）+ 段求值适配器（挂起进入两段按已进入求值 /
// 挂起退出两段空串）+ 挂起意图不写入会话日志（纯度：零副作用、零入参突变）。
import { describe, expect, it, vi } from "vitest";
import { effectiveState, evaluateSections, type CollabState } from "../../host/collab/effective-state.js";

const ACTIVE: CollabState = { active: true, slug: "demo-spec" };
const IDLE: CollabState = { active: false, slug: null };

describe("effectiveState（叠加读）", () => {
  it("无挂起时返回投影折叠态", () => {
    expect(effectiveState(null, ACTIVE)).toEqual(ACTIVE);
    expect(effectiveState(null, IDLE)).toEqual(IDLE);
  });

  it("挂起意图优先于投影", () => {
    expect(effectiveState(IDLE, ACTIVE)).toEqual(IDLE);
    expect(effectiveState(ACTIVE, IDLE)).toEqual(ACTIVE);
    expect(effectiveState({ active: true, slug: "other" }, ACTIVE)).toEqual({
      active: true,
      slug: "other",
    });
  });

  it("纯函数：不修改入参（挂起意图不写入会话日志的结构面）", () => {
    const logged: CollabState = { ...IDLE };
    effectiveState(ACTIVE, logged);
    expect(logged).toEqual(IDLE);
  });
});

describe("evaluateSections（段求值适配器）", () => {
  const sections = {
    collab: vi.fn(() => "collab-body"),
    stage: vi.fn(() => "stage-body"),
  };

  it("无挂起且投影协作态：两段求值", () => {
    const result = evaluateSections(null, ACTIVE, sections);
    expect(result).toEqual({ collab: "collab-body", stage: "stage-body" });
  });

  it("挂起中的进入：两段按已进入求值（投影仍为退出态）", () => {
    const result = evaluateSections(ACTIVE, IDLE, sections);
    expect(result).toEqual({ collab: "collab-body", stage: "stage-body" });
    expect(sections.collab).toHaveBeenCalled();
    expect(sections.stage).toHaveBeenCalled();
  });

  it("挂起中的退出：两段均为空串（投影仍为协作态）", () => {
    const result = evaluateSections(IDLE, ACTIVE, sections);
    expect(result).toEqual({ collab: "", stage: "" });
  });

  it("非协作态（无挂起）：两段均为空串", () => {
    expect(evaluateSections(null, IDLE, sections)).toEqual({ collab: "", stage: "" });
  });
});
