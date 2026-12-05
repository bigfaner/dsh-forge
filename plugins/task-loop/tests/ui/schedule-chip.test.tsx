// ScheduleChip 组件单测（forge-schedule-chain-edit-and-chip——conversation.input.left
// 列表槽状态钮）。替身全在测试侧注入：投影读面（useProjection stub）。插槽注册
// （conversation.input.left + id @dsh-forge/task-loop + order 1）归装配卡，本卡只落
// 渲染四态 + 分组/提示纯函数 + 无点击绑定（design/ui.md §二、§三、§四）。
// 渲染基座平移 plugins/spec/tests/ui/spec-chip.test.tsx 写法（happy-dom、createRoot +
// act 夹具、renderToStaticMarkup 静态断言）。
// @vitest-environment happy-dom
// act 环境旗标（react act 警告消音——渲染基座同径声明）。
(globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = true;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ScheduleChip,
  groupScheduleChain,
  scheduleChipVisible,
  scheduleTooltipText,
  type ForgeScheduleView,
} from "../../ui/schedule-chip.js";

// ---------------------------------------------------------------------------
// 替身装配面：投影读面 stub
// ---------------------------------------------------------------------------

const viewOf = (overrides: Partial<ForgeScheduleView> = {}): ForgeScheduleView => ({
  chainId: "chain-1",
  slugs: ["a", "b", "c"],
  done: [],
  open: true,
  ...overrides,
});

function renderToStatic(node: ReactNode): string {
  return renderToStaticMarkup(node);
}

async function renderChip(view: ForgeScheduleView | undefined = viewOf()): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<ScheduleChip useProjection={() => view} />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return host;
}

// ---------------------------------------------------------------------------
// 渲染四态（AC 四.1–4）
// ---------------------------------------------------------------------------

describe("ScheduleChip 渲染四态", () => {
  it("有未结束编排、节点尚未全部收口 → 渲染标签 Schedule 钮（AC 四.1）", async () => {
    const host = await renderChip(viewOf({ slugs: ["a", "b"], done: ["a"] }));
    const pill = host.querySelector(".dswf-schip");
    expect(pill).not.toBeNull();
    expect(pill!.getAttribute("data-dswf-schip")).not.toBeNull();
    const label = host.querySelector(".dswf-schip-label");
    expect(label?.textContent).toBe("Schedule");
    // 数据锚（DOM 属性锚逐位对照）以静态标记断言（React DOM 渲染的布尔 data 属性
    // 在 happy-dom 树上不落 attribute，静态序列化逐位保真）。
    const staticHtml = renderToStatic(<ScheduleChip useProjection={() => viewOf({ slugs: ["a", "b"], done: ["a"] })} />);
    expect(staticHtml).toContain('data-dswf-schip');
    expect(staticHtml).toContain('data-dswf-schip-label');
    expect(pill!.contains(label!)).toBe(true);
    expect(pill!.firstElementChild).toBe(label);
  });

  it("没有未结束编排（open=false，含 stop/异常停链/chain-completed 后）→ 不渲染（AC 四.2）", () => {
    expect(renderToStatic(<ScheduleChip useProjection={() => viewOf({ open: false })} />)).toBe("");
  });

  it("编排链为空（slugs = []）→ 不渲染（AC 四.3）", () => {
    expect(renderToStatic(<ScheduleChip useProjection={() => viewOf({ slugs: [] })} />)).toBe("");
  });

  it("节点已全部收口（done 覆盖 slugs，含 stopped 写失败残态口径）→ 不渲染（AC 四.4）", () => {
    expect(renderToStatic(<ScheduleChip useProjection={() => viewOf({ done: ["a", "b", "c"] })} />)).toBe("");
  });

  it("视图缺席（undefined / 未传 useProjection）→ 不渲染（诚实降级先例）", () => {
    expect(renderToStatic(<ScheduleChip useProjection={() => undefined} />)).toBe("");
    expect(renderToStatic(<ScheduleChip />)).toBe("");
  });
});

// ---------------------------------------------------------------------------
// 无点击绑定（AC 四.13）
// ---------------------------------------------------------------------------

describe("ScheduleChip 零点击绑定", () => {
  it("钮上无 button 元素、无 onClick/onPointerDown 处理（源码结构断言）", async () => {
    const host = await renderChip();
    expect(host.querySelector("button")).toBeNull();
    const src = readFileSync(join(import.meta.dirname, "../../ui/schedule-chip.tsx"), "utf8");
    expect(src).not.toMatch(/onClick|onPointerDown|onPointerUp|onKeyDown/);
    expect(src).not.toMatch(/<svg/);
  });

  it("点击胶囊不触发任何回调（纯展示）", async () => {
    const onAny = vi.fn();
    const host = await renderChip();
    host.querySelector(".dswf-schip")!.addEventListener("click", onAny);
    await act(async () => {
      (host.querySelector(".dswf-schip-label") as HTMLElement).click();
    });
    expect(onAny).toHaveBeenCalledTimes(1); // 原生冒泡到测试监听，组件侧零处理零副作用
    expect(host.querySelector(".dswf-schip")).not.toBeNull(); // 状态零变化
  });
});

// ---------------------------------------------------------------------------
// 悬浮提示（官方 Tooltip label——纯函数，design/ui.md §三、§四）
// ---------------------------------------------------------------------------

describe("ScheduleChip 悬停提示纯函数", () => {
  it("scheduleChipVisible：open ∧ slugs 非空 ∧ 有未收口节点为 true，其余 false", () => {
    expect(scheduleChipVisible(viewOf())).toBe(true);
    expect(scheduleChipVisible(viewOf({ open: false }))).toBe(false);
    expect(scheduleChipVisible(viewOf({ slugs: [] }))).toBe(false);
    expect(scheduleChipVisible(viewOf({ done: ["a", "b", "c"] }))).toBe(false);
    expect(scheduleChipVisible(viewOf({ slugs: [], done: [] }))).toBe(false);
  });

  it("groupScheduleChain：链头/待执行/已完成三组，组内按编排顺序；全部收口 active=null", () => {
    expect(groupScheduleChain(["a", "b", "c", "d"], ["a"])).toEqual({
      active: "b",
      pending: ["c", "d"],
      completed: ["a"],
    });
    // done 无序：已完成输出顺序以 slugs 为准。
    expect(groupScheduleChain(["a", "b", "c"], ["c", "a"])).toEqual({
      active: "b",
      pending: [],
      completed: ["a", "c"],
    });
    // 全部收口：active = null、pending 空。
    expect(groupScheduleChain(["a", "b"], ["a", "b"])).toEqual({
      active: null,
      pending: [],
      completed: ["a", "b"],
    });
    // 空链。
    expect(groupScheduleChain([], [])).toEqual({ active: null, pending: [], completed: [] });
    // 节点先于链头收口（移除链头后继后合法）：后收口节点不落待执行。
    expect(groupScheduleChain(["a", "b", "c"], ["c"])).toEqual({
      active: "a",
      pending: ["b"],
      completed: ["c"],
    });
  });

  it("scheduleTooltipText：首行 Schedule + 三组排列，空组整段不出现", () => {
    // design/ui.md §三 4 节点样例逐字。
    expect(scheduleTooltipText({ slugs: ["a", "b", "c", "d"], done: ["a"] })).toBe(
      ["Schedule", "进行中", "b", "待执行", "c", "d", "已完成", "a"].join("\n"),
    );
    // 全链只余进行中：仅剩两段。
    expect(scheduleTooltipText({ slugs: ["x"], done: [] })).toBe(["Schedule", "进行中", "x"].join("\n"));
    // 全部收口口径下组件不渲染，提示不落进行中段。
    expect(scheduleTooltipText({ slugs: ["a", "b"], done: ["a", "b"] })).toBe(
      ["Schedule", "已完成", "a", "b"].join("\n"),
    );
  });

  it("悬停提示 = 官方 Tooltip 包裹整钮（label 走纯函数，零原生 title）", async () => {
    const src = readFileSync(join(import.meta.dirname, "../../ui/schedule-chip.tsx"), "utf8");
    expect(src).toContain("<Tooltip");
    expect(src).toContain("scheduleTooltipText(view)");
    expect(src).toContain('side="top"');
    expect(src).toContain("portal");
    const host = await renderChip();
    expect(host.textContent).not.toContain("进行中"); // label 悬停携带，不作为正文渲染
    expect(host.querySelector("title")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 显示条件与组件渲染一致（判定放纯函数、组件只消费布尔结果）
// ---------------------------------------------------------------------------

describe("ScheduleChip 谓词与渲染一致", () => {
  it("谓词 true ⟺ 渲染出钮；谓词 false ⟺ 空渲染", () => {
    const views: ForgeScheduleView[] = [
      viewOf(),
      viewOf({ open: false }),
      viewOf({ slugs: [] }),
      viewOf({ done: ["a", "b", "c"] }),
      viewOf({ slugs: ["a"], done: [] }),
    ];
    for (const view of views) {
      const rendered = renderToStatic(<ScheduleChip useProjection={() => view} />);
      expect(rendered.length > 0).toBe(scheduleChipVisible(view));
    }
  });
});
