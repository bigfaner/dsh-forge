// 全量对账（prompt-consolidation f4）：md 正本清单 / 内联常量逐字 / 渲染函数边界三合一结构 pin。
// 对账1 = prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）；
// 对账2 = 每个内联常量与对应 md 文件逐字相同（LF 归一，经 vitest 挂载的 md-inline 同构读取器）；
// 对账3 = 渲染函数只含条件句与拼接——源码字符串字面量不含段正文（字面量扫描结构 pin）。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as promptsModule from "../../../host/prompt/prompts.js";

const PKG_ROOT = join(import.meta.dirname, "..", "..", "..");
/** LF 归一读文件（md-inline 构建期内联同构口径；去 BOM） */
const readLf = (rel: string): string =>
  readFileSync(join(PKG_ROOT, rel), "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

// design.md 第二节 task-loop 清单（task-loop-status-off-system-prompt 1.3 后 9 个：
// loop-running.md 退役——协作规则迁入主会话静态段 loop-static.md；新增 loop-static.md 与
// loop-static-subagent.md 两份静态段）
const EXPECTED_MD = [
  "loop-blocked-single.md",
  "loop-deadlock.md",
  "loop-finished-all.md",
  "loop-halt.md",
  "loop-paused-task.md",
  "loop-static-subagent.md",
  "loop-static.md",
  "loop-timeout.md",
  "test-discipline.md",
];

// 对账3 扫描面：渲染纯函数所在源文件 → 允许的字面量前缀（均设计明载——design.md 第二节/第六节：
// 场景头行与状态词、S2/S3/S5/S6 动态读数行（缺席整行省略）、S4 整行占位符替换行（<评审组>/<复盘行>/
// <编排行> 等）、专家三值单选、占位符完整性闸门诊断、interpolate 占位符词表键、fail-soft 兜底日志）。
const RENDER_SOURCES: Record<string, string[]> = {
  "host/prompt/test-discipline.ts": ["[task-loop] "],
  "host/loop/injection.ts": [
    "【任务循环·",
    "[forge:task-loop] ",
    "残留占位符 ",
    "reason 全文", // interpolate 占位符词表键（loop-blocked-single.md「- 原因：<reason 全文>」）
    "- 评审：",
    "- 编排结束",
    "- 复盘",
    "- 状态：",
    "- 状态: ",
    "- 超出阈值",
    "- 1. spec-reviewer",
    "- 2. architecture-reviewer",
    "- 3. code-reviewer",
    "- 1. 子代理",
    "- 2. 子代理",
    "- 3. 子代理",
  ],
};

/** 字面量扫描（结构 pin 核心）：提取源码字符串字面量，段正文残留即红 */
function scanLiterals(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const literals: string[] = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const content = m[2];
    if (content === undefined) continue;
    if (content.length < 8) continue;
    literals.push(content.replace(/\\n/g, "\n").replace(/\\(['"`\\])/g, "$1"));
  }
  return literals;
}

describe("全量对账（prompt-consolidation f4）：md 正本 / 内联常量 / 渲染函数边界", () => {
  it("对账1：prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）", () => {
    const actual = readdirSync(join(PKG_ROOT, "prompts")).filter((f) => f.endsWith(".md")).sort();
    expect(actual).toEqual([...EXPECTED_MD].sort());
  });

  it("对账2：每个 md 常量与文件逐字相同（LF 归一，经 md-inline 同构读取器取常量）；常量集与 md 清单一一对应", () => {
    const constants = promptsModule as unknown as Record<string, unknown>;
    const covered = new Set<string>();
    for (const file of EXPECTED_MD) {
      const name = file.replace(/\.md$/, "").replace(/-/g, "_").toUpperCase() + "_MD";
      const value = constants[name];
      expect(value, `${name} 常量缺失`).toBeTypeOf("string");
      expect(value, `${name} !== prompts/${file}`).toBe(readLf(join("prompts", file)));
      covered.add(name);
    }
    const exported = Object.keys(promptsModule).filter((k) => k.endsWith("_MD"));
    expect(exported.sort()).toEqual([...covered].sort());
  });

  it("对账3：渲染函数只含条件句与拼接——渲染源文件字符串字面量不含段正文（结构 pin）", () => {
    const mdText = EXPECTED_MD.map((f) => readLf(join("prompts", f))).join("\n");
    const offenders: string[] = [];
    for (const [file, allow] of Object.entries(RENDER_SOURCES)) {
      for (const lit of scanLiterals(readLf(file))) {
        const ok =
          mdText.includes(lit) || // 正文只出自 md 正本
          !/[^\x20-\x7e]/.test(lit) || // ASCII 技术字面量（import/事件名/标识符）
          lit.includes("${") || // 条件句拼接（插值行）
          allow.some((p) => lit.startsWith(p)); // 设计明载的条件行前缀
        if (!ok) offenders.push(`${file}: ${JSON.stringify(lit.slice(0, 80))}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
