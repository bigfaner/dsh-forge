// defineTool 契约钉子（spec-review-and-design 6.1；AGENTS §1.10）——
// enter_spec / exit_spec 两工具的机械面契约：
//   ① 经官方 @deepseek-ai/dsh-tools 的 defineTool 定义（编译产物证据：execute 前置
//      参数校验——违规入参经 ToolArgsError 先拒，不经执行体防御收窄）；
//   ② 成功支输出 schema 顶层 additionalProperties: false（官方方言显式布尔——严格顶层）；
//   ③ 嵌套 object 节点一律开放（lints/lint-tool-schema.mjs 同判据——行对象不剥键）；
//   ④ 编译产物过官方方言校验器（assertSupportedJsonSchema / assertObjectJsonSchema）；
//   ⑤ faces 作者方言失败 spec 与 lib-api FORGE_TOOL_FAILURE_SCHEMA 单源不漂移。
// 替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from "vitest";
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  valueSchemaSpecToJsonSchema,
  type JsonSchemaNode,
} from "@deepseek-ai/dsh-tools";
import { FORGE_TOOL_FAILURE_SCHEMA } from "@dsh-forge/lib-api/tools/format";
import { createEnterSpecTool, type EnterSpecDeps } from "../../host/tools/enter-spec.js";
import { createExitSpecTool, type ExitSpecDeps } from "../../host/tools/exit-spec.js";
import { FORGE_TOOL_FAILURE_SPEC, type SpecToolDefinition } from "../../host/tools/faces.js";
import { PendingSpecIntents } from "../../host/collab/pending.js";
import type { SpecToolExecFace } from "../../host/tools/faces.js";
import type { ForgeSpecState } from "../../host/collab/projection.js";

const IDLE: ForgeSpecState = { active: false, slug: null };

/** 最小依赖夹具（schema 契约测试不触达行为——依赖仅须形状在场，执行体不被走到） */
function makeEnterTool(): SpecToolDefinition {
  const deps: EnterSpecDeps = {
    loggedOf: () => IDLE,
    intent: {
      sink: { append: () => {} },
      agentsOf: () => ({ turnBoundaryOf: () => ({ openTurnStartSeq: null }) }),
      pending: new PendingSpecIntents(),
    },
    querySpec: () => undefined,
    queryAnchor: () => undefined,
  };
  return createEnterSpecTool(deps);
}

function makeExitTool(): SpecToolDefinition {
  const deps: ExitSpecDeps = {
    loggedOf: () => IDLE,
    intent: {
      sink: { append: () => {} },
      agentsOf: () => ({ turnBoundaryOf: () => ({ openTurnStartSeq: null }) }),
      pending: new PendingSpecIntents(),
    },
    // ask 缺席（通道分支不经——入参校验先拒）
  };
  return createExitSpecTool(deps);
}

const EXEC = { agent: { session: {} } } as unknown as SpecToolExecFace;

/** 收集 schema 树内的全部 object 节点（含根） */
function objectNodesOf(node: JsonSchemaNode): JsonSchemaNode[] {
  const found: JsonSchemaNode[] = [];
  const walk = (n: unknown): void => {
    if (typeof n !== "object" || n === null) return;
    const rec = n as Record<string, unknown>;
    if (rec.type === "object") found.push(n as JsonSchemaNode);
    if (Array.isArray(rec.oneOf)) for (const b of rec.oneOf) walk(b);
    if (Array.isArray(rec.oneOf)) return;
    if (typeof rec.properties === "object" && rec.properties !== null) {
      for (const p of Object.values(rec.properties)) walk(p);
    }
    if (typeof rec.items === "object") walk(rec.items);
  };
  walk(node);
  return found;
}

describe("enter_spec / exit_spec 经 defineTool 定义（6.1 AC1）", () => {
  it.each([
    ["enter_spec", makeEnterTool()],
    ["exit_spec", makeExitTool()],
  ])("%s：编译产物为 object 根 parameters + 官方可校验 schema", (_name, tool) => {
    // defineTool 编译产物证据 1：parameters 根为官方编译形态（type object + properties，
    // 无 additionalProperties——隐式开放对象根，作者方言无此键）
    expect(tool.parameters.type).toBe("object");
    expect("additionalProperties" in tool.parameters).toBe(false);
    // 编译产物过官方方言校验器（registry 同一道门）
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow();
    expect(() => assertSupportedJsonSchema(tool.output.schema as JsonSchemaNode)).not.toThrow();
  });

  it.each([
    ["enter_spec", makeEnterTool(), { slug: 123 }],
    ["exit_spec", makeExitTool(), { user_granted: "yes" }],
  ])("%s：违规入参经 defineTool 前置校验 ToolArgsError 先拒（不经执行体）", async (_name, tool, badArgs) => {
    let cause: unknown;
    try {
      await tool.execute(badArgs, EXEC);
    } catch (e) {
      cause = e;
    }
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).name).toBe("ToolArgsError");
  });
});

describe("enter_spec / exit_spec 输出 schema 严格顶层 + 开放嵌套（6.1 AC2）", () => {
  it.each([
    ["enter_spec", makeEnterTool()],
    ["exit_spec", makeExitTool()],
  ])("%s：oneOf 双支顶层 additionalProperties:false；嵌套 object 节点开放", (_name, tool) => {
    const schema = tool.output.schema as { oneOf: JsonSchemaNode[] };
    expect(Array.isArray(schema.oneOf)).toBe(true);
    expect(schema.oneOf).toHaveLength(2);
    for (const branch of schema.oneOf) {
      // 顶层严格：显式布尔 false（宿主拒多顶层键）
      expect(branch.additionalProperties).toBe(false);
    }
    // 嵌套行对象开放：根（两支顶层）之外的 object 节点必须 additionalProperties: true
    const nested = objectNodesOf(tool.output.schema as JsonSchemaNode).filter(
      (n) => schema.oneOf.includes(n) === false,
    );
    for (const n of nested) expect(n.additionalProperties).toBe(true);
  });
});

describe("失败 spec 作者方言与 lib-api 单源不漂移", () => {
  it("FORGE_TOOL_FAILURE_SPEC 编译产物与 FORGE_TOOL_FAILURE_SCHEMA 键集/类型/顶层同构", () => {
    const compiled = valueSchemaSpecToJsonSchema(FORGE_TOOL_FAILURE_SPEC);
    const raw = FORGE_TOOL_FAILURE_SCHEMA as unknown as Record<string, unknown>;
    const rawProps = raw.properties as Record<string, { type: string }>;
    const compiledProps = compiled.properties as Record<string, JsonSchemaNode>;
    expect(Object.keys(compiledProps).sort()).toEqual(Object.keys(rawProps).sort());
    for (const key of Object.keys(rawProps)) {
      expect(compiledProps[key]?.type).toBe(rawProps[key]?.type);
    }
    expect((compiled as unknown as Record<string, unknown>).additionalProperties).toBe(
      raw.additionalProperties,
    );
  });
});
