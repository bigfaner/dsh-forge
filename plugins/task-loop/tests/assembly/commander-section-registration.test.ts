// assembly · forge:commander 段装配注册（prompt-cache-stability 任务 3——bug b41a866d
// 装配缺口补回）：经 taskLoopPlugin 本体装配期注册到官方 systemPrompt.section；
// experts 在场性每次 text 求值现查（惰性 reflect.get + try/catch，永不 memoize）——
// 同一会话 experts 先在场后缺席：第一次求值全文、第二次求值空串。
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import taskLoopPlugin from "../../host/index.js";
import type { ForgeAssembleContext, ForgePromptSection } from "../../host/faces.js";
import {
  FORGE_COMMANDER_SECTION_NAME,
  renderCommanderSection,
} from "../../host/prompt/commander.js";

interface Harness {
  readonly dispose: () => void;
  readonly sections: readonly ForgePromptSection[];
}

/** 经 taskLoopPlugin 本体装配（systemPrompt 缝桩捕获注册面；ctxServices.experts = experts 替身） */
function apply(ctxServices: Record<string, unknown> = {}): Harness {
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
    home: mkdtempSync(join(tmpdir(), "tl-cmdr-home-")),
    dbFile: ":memory:",
    tasksHome: mkdtempSync(join(tmpdir(), "tl-cmdr-")),
    diag: () => {},
  });
  return { dispose, sections };
}

function commanderSectionOf(h: Harness): ForgePromptSection {
  const section = h.sections.find((s) => s.name === FORGE_COMMANDER_SECTION_NAME);
  expect(section).toBeDefined();
  return section!;
}

describe("forge:commander 段装配注册（prompt-cache-stability/3）", () => {
  it("经本体装配：forge:commander 段注册到 systemPrompt.section（name/order = 既有常量）", () => {
    const h = apply();
    try {
      const section = commanderSectionOf(h);
      expect(section.order).toBe(515);
      expect(typeof section.text).toBe("function");
    } finally {
      h.dispose();
    }
  });

  it("experts 服务缺席：段 text 求值 = 空串", () => {
    const h = apply();
    try {
      const section = commanderSectionOf(h);
      const text = (section.text as (context: ForgeAssembleContext) => string)({ agent: { id: "s1" } });
      expect(text).toBe("");
    } finally {
      h.dispose();
    }
  });

  it("experts 替身先在场后缺席：第一次求值全文、第二次求值空串（检测结果不缓存）", () => {
    let present = true;
    const expertsStub = { get: (_key: string) => ({ title: "t", description: "d" }) };
    const h = apply({
      get experts() {
        return present ? expertsStub : undefined;
      },
    });
    try {
      const section = commanderSectionOf(h);
      const evaluate = (context: ForgeAssembleContext) =>
        (section.text as (c: ForgeAssembleContext) => string)(context);
      expect(evaluate({ agent: { id: "s1" } })).toBe(renderCommanderSection());
      present = false;
      expect(evaluate({ agent: { id: "s1" } })).toBe("");
    } finally {
      h.dispose();
    }
  });

  it("注销器撤回注册（disposer 调用后段桩收到 dispose）", () => {
    let disposed = false;
    const sections: ForgePromptSection[] = [];
    const ctx = {
      reflect: { provide() {}, get: () => undefined },
      plugin() {},
      emit() {},
      inject() {},
      systemPrompt: {
        section: (s: ForgePromptSection) => {
          sections.push(s);
          return () => {
            disposed = true;
          };
        },
      },
    };
    const dispose = taskLoopPlugin(ctx, {
      home: mkdtempSync(join(tmpdir(), "tl-cmdr-home-")),
      dbFile: ":memory:",
      tasksHome: mkdtempSync(join(tmpdir(), "tl-cmdr-")),
      diag: () => {},
    });
    expect(sections.some((s) => s.name === FORGE_COMMANDER_SECTION_NAME)).toBe(true);
    dispose();
    expect(disposed).toBe(true);
  });
});
