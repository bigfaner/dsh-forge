// assembly · prompt-cache-stability/4：无循环登记会话的空串承诺 + disposer 段注销回收。
// ① 无循环登记的会话中，经 taskLoopPlugin 本体装配取得的 forge:dispatch-loop 段文本为空串
//   （agentId 在场、登记册为空——renderInjection 空投影语义）；
// ② 调用插件 disposer 后，forge:dispatch-loop 与 forge:commander 两段的注销器均被调用
//   （替身记录 section 注册与注销调用逐段核对，不靠单一布尔标量）。
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import taskLoopPlugin from "../../host/index.js";
import type { ForgeAssembleContext, ForgePromptSection } from "../../host/faces.js";
import { FORGE_DISPATCH_LOOP_SECTION_NAME } from "../../host/loop/injection.js";
import { FORGE_COMMANDER_SECTION_NAME } from "../../host/prompt/commander.js";

interface Harness {
  readonly dispose: () => void;
  readonly sections: readonly ForgePromptSection[];
  /** 注册 → 注销调用流水（段名 → 该段注销器调用次数） */
  readonly unregisterCalls: ReadonlyMap<string, number>;
}

/** 经 taskLoopPlugin 本体装配（systemPrompt 缝替身记录注册与注销调用） */
function apply(ctxServices: Record<string, unknown> = {}): Harness {
  const sections: ForgePromptSection[] = [];
  const unregisterCounts = new Map<string, number>();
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
        return () => {
          unregisterCounts.set(s.name, (unregisterCounts.get(s.name) ?? 0) + 1);
        };
      },
    },
  };
  const dispose = taskLoopPlugin(ctx, {
    home: mkdtempSync(join(tmpdir(), "tl-secd-home-")),
    dbFile: ":memory:",
    tasksHome: mkdtempSync(join(tmpdir(), "tl-secd-")),
    diag: () => {},
  });
  return { dispose, sections, unregisterCalls: unregisterCounts };
}

describe("forge 两段空串承诺与 disposer 注销（prompt-cache-stability/4）", () => {
  it("无循环登记的会话：forge:dispatch-loop 段文本为空串", () => {
    const h = apply();
    try {
      const section = h.sections.find((s) => s.name === FORGE_DISPATCH_LOOP_SECTION_NAME)!;
      expect(section).toBeDefined();
      const text = (section.text as (context: ForgeAssembleContext) => string)({ agent: { id: "sess-1" } });
      expect(text).toBe("");
    } finally {
      h.dispose();
    }
  });

  it("disposer 调用后：forge:dispatch-loop 与 forge:commander 两段均已注销（各恰好一次）", () => {
    const h = apply();
    expect(h.sections.some((s) => s.name === FORGE_DISPATCH_LOOP_SECTION_NAME)).toBe(true);
    expect(h.sections.some((s) => s.name === FORGE_COMMANDER_SECTION_NAME)).toBe(true);
    expect(h.unregisterCalls.size).toBe(0); // 装配期零注销
    h.dispose();
    expect(h.unregisterCalls.get(FORGE_DISPATCH_LOOP_SECTION_NAME)).toBe(1);
    expect(h.unregisterCalls.get(FORGE_COMMANDER_SECTION_NAME)).toBe(1);
  });
});
