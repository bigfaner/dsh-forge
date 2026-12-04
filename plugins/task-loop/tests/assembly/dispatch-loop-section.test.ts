// assembly · forge:task-loop 段装配注册（prompt-cache-stability 装配缺口补回；prompt-consolidation
// 段名由 forge:dispatch-loop 改名）：装配期经
// taskLoopPlugin 本体注册到官方 systemPrompt.section 通道，通道不引入 context/variable）：
// 断言 inject 名单、段注册（name/order）、renderInjection 以 services.registry/diag/
// statusLog/settings 调用、agentId 每次求值现取（不在注册时捕获；无 agent.id 时空串）。
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import taskLoopPlugin from "../../host/index.js";
import type { ForgeAssembleContext, ForgePromptSection } from "../../host/faces.js";
import { createLoopRegistry, type LoopAwaitingRegistry } from "../../host/loop/registry.js";
import {
  FORGE_TASK_LOOP_SECTION_NAME,
  FORGE_TASK_LOOP_SECTION_ORDER,
  renderInjection,
} from "../../host/loop/injection.js";

// renderInjection 间谍（透传原实现——调用形态断言 + 输出仍走真渲染）
vi.mock("../../host/loop/injection.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../host/loop/injection.js")>();
  return { ...mod, renderInjection: vi.fn(mod.renderInjection) };
});
const renderSpy = vi.mocked(renderInjection);

interface Harness {
  readonly dispose: () => void;
  readonly registry: LoopAwaitingRegistry;
  readonly sections: readonly ForgePromptSection[];
}

/** 经 taskLoopPlugin 本体装配（生产 wiring 唯一被测物——systemPrompt 缝桩捕获注册面） */
function apply(ctxServices: Record<string, unknown> = {}): Harness {
  const registry = createLoopRegistry();
  const sections: ForgePromptSection[] = [];
  const ctx = {
    reflect: {
      provide() {},
      get(name: string) {
        return ctxServices[name];
      },
    },
    plugin() {},
    emit() {},
    inject(deps: readonly string[], cb: (scope: Record<string, unknown>) => void) {
      const key = deps[0] as string;
      if (ctxServices[key] !== undefined) cb({ [key]: ctxServices[key] });
    },
    systemPrompt: {
      section: (s: ForgePromptSection) => {
        sections.push(s);
        return () => {};
      },
    },
  };
  const dispose = taskLoopPlugin(ctx, {
    home: mkdtempSync(join(tmpdir(), "tl-section-home-")),
    dbFile: ":memory:",
    tasksHome: mkdtempSync(join(tmpdir(), "tl-section-")),
    registry,
    diag: () => {},
  });
  return { dispose, registry, sections };
}

/** task-loop 段选取（按名选取不靠序——装面段集随迁移批变化，按名只认本段） */
function dispatchSectionOf(h: Harness): ForgePromptSection {
  return h.sections.find((s) => s.name === FORGE_TASK_LOOP_SECTION_NAME)!;
}

describe("forge:task-loop 段装配注册（prompt-cache-stability）", () => {
  beforeEach(() => {
    renderSpy.mockClear();
  });

  it("task-loop 插件的 inject 名单含 systemPrompt", () => {
    expect(taskLoopPlugin.inject).toContain("systemPrompt");
  });

  it("经本体装配：forge:task-loop 段注册到 systemPrompt.section，order = FORGE_TASK_LOOP_SECTION_ORDER（650）", () => {
    const h = apply();
    try {
      // 同装面段集随迁移批变化——本测试只认 task-loop 段
      const section = h.sections.find((s) => s.name === FORGE_TASK_LOOP_SECTION_NAME)!;
      expect(section).toBeDefined();
      expect(section.name).toBe(FORGE_TASK_LOOP_SECTION_NAME);
      expect(section.order).toBe(FORGE_TASK_LOOP_SECTION_ORDER);
      expect(section.order).toBe(650);
      expect(section.name).toBe("forge:task-loop");
    } finally {
      h.dispose();
    }
  });

  it("text 回调以 services.registry、diag、statusLog、settings 调用 renderInjection；agentId 现取（两次求值随 context.agent.id 变）", () => {
    const h = apply({ forgeSettings: { get: async () => ({}) } });
    try {
      const section = dispatchSectionOf(h)!;
      expect(typeof section.text).toBe("function");
      const out1 = (section.text as (context: ForgeAssembleContext) => string)({ agent: { id: "sess-a1" } });
      expect(renderSpy).toHaveBeenCalledTimes(1);
      const call1 = renderSpy.mock.calls[0]!;
      expect(call1[0]).toBe("sess-a1");
      expect(call1[1]).toBe(h.registry);
      expect(typeof call1[2]).toBe("function"); // diag 发射面
      expect(typeof (call1[3] as { emit?: unknown } | undefined)?.emit).toBe("function"); // statusLog
      expect(typeof (call1[4] as { get?: unknown } | undefined)?.get).toBe("function"); // settings 读面
      expect(out1).toBe(renderSpy.mock.results[0]!.value);
      // 不在注册时捕获：第二次求值换 agentId，第一实参随之变
      (section.text as (context: ForgeAssembleContext) => string)({ agent: { id: "sess-b2" } });
      expect(renderSpy.mock.calls[1]![0]).toBe("sess-b2");
    } finally {
      h.dispose();
    }
  });

  it("无 agent.id → agentId 空串；空登记输出空串", () => {
    const h = apply();
    try {
      const section = dispatchSectionOf(h)!;
      expect((section.text as (context: ForgeAssembleContext) => string)({})).toBe("");
      expect(renderSpy.mock.calls[0]![0]).toBe("");
    } finally {
      h.dispose();
    }
  });
});
