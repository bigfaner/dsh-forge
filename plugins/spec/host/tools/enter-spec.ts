// enter_spec tool（spec-collab-and-design 工具表）——进入/切换协作状态锚的唯一入口：
// 只有可选入参 slug；不带 slug = 零校验直接进入无锚协作态（spec 成文前没有 slug 是
// 正常路径，不是错误）；带 slug = 调用时点做存在性校验（查不到拒绝 ERR_SPEC_NOT_FOUND），
// 校验只在调用时点做、写入路径不复检（写入前 spec 失效由映射表「查不到」行兜底）。
// 「是否重复」判定经 effectiveState 叠加读（与装配提示词段同一读法，不得自造第二份）；
// 目标状态与当前生效状态相同 = 不写事件（changed:false、applies:"now"）。写入一律经
// 2.x 的 recordSpecIntent（挂起/立即写入时点单源——回合进行中挂起，无回合立即落日志）。
import {
  callToolFace,
  formatFailure,
  formatOk,
  isForgeToolFailure,
  withFailureVariant,
} from "@dsh-forge/lib-api/tools/format";
import { optionalString, requireArgsObject } from "@dsh-forge/lib-api/tools/args";
import { SpecError } from "../domain/specs/errors.js";
import { effectiveState } from "../collab/effective-state.js";
import { recordSpecIntent, type SpecIntentDeps, type SpecApplies } from "../collab/pending.js";
import type { ForgeSpecState } from "../collab/projection.js";
import {
  SPEC_COLLAB_SECTION_NAME,
  SPEC_STAGE_SECTION_NAME,
  renderSpecCollabSection,
  renderSpecStageSection,
  type SpecStatusQuery,
} from "../collab/sections.js";
import type { SpecToolDefinition, SpecToolExecFace } from "./faces.js";

const TOOL = "enter_spec";

/** 失败码字面量（工具表：仅带 slug 且查不到时；typed 注册面接线由装配任务收口） */
const ERR_SPEC_STATE_UNAVAILABLE = "ERR_SPEC_STATE_UNAVAILABLE";

const ENTER_SPEC_PARAMETERS = {
  type: "object",
  properties: {
    slug: {
      type: "string",
      description:
        "Spec slug to anchor the collaboration state on. Omit to enter the collaboration state without an anchor (the normal path before a spec exists).",
    },
  },
} as const;

/** enter_spec 依赖切片（装配方注入——投影读缝 + 写入时点单源 + spec 现查缝） */
export interface EnterSpecDeps {
  /** 会话日志折叠态读缝（投影句柄 stateOf——与装配同一读法） */
  readonly loggedOf: (session: object) => ForgeSpecState;
  /** 挂起/立即写入时点单源（sink + agents 回合边界 + 单槽 pending） */
  readonly intent: SpecIntentDeps;
  /** spec 表现查缝（调用时点存在性校验 + sections 求值；查不到返回 undefined） */
  readonly querySpec: SpecStatusQuery;
}

/** tool 定义工厂（enter_spec——进入/切换协作状态锚） */
export function createEnterSpecTool(deps: EnterSpecDeps): SpecToolDefinition {
  return {
    name: TOOL,
    description:
      "Enter (or re-anchor) the forge spec collaboration state. Omit slug to enter without an anchor — the normal path before a spec exists; pass slug to anchor on an existing spec (unknown slug is rejected). Switching anchors = call again with the other slug.",
    parameters: ENTER_SPEC_PARAMETERS,
    output: {
      schema: withFailureVariant({
        type: "object",
        additionalProperties: false,
        properties: {
          ok: { type: "boolean", description: "Always true on the success branch." },
          active: { type: "boolean", description: "Collab state after the call: always true on the success branch." },
          slug: {
            oneOf: [
              { type: "string", description: "Anchor slug after the call." },
              { type: "null", description: "null = entered without an anchor (pre-spec path)." },
            ],
          },
          changed: { type: "boolean", description: "false when the effective state already equals the target — no event is written." },
          applies: { type: "string", description: '"now" = state written immediately; "next-step" = intent pending until the next accepted pre-step.' },
          sections: { type: "array", items: { type: "string" }, description: "Prompt section names currently non-empty under the target state." },
        },
        required: ["ok", "active", "slug", "changed", "applies", "sections"],
      }),
      render(_args, value) {
        if (isForgeToolFailure(value)) return formatFailure(value);
        const v = value as { ok: boolean; active: boolean; slug: string | null; changed: boolean; applies: SpecApplies; sections: readonly string[] };
        const anchor = v.slug === null ? "no anchor (pre-spec path)" : `anchor: ${v.slug}`;
        return formatOk(`entered the forge spec collaboration state (${anchor})`, [
          `active: true`,
          `slug: ${v.slug === null ? "null" : v.slug}`,
          `changed: ${v.changed}`,
          `applies: ${v.applies}`,
          `sections: ${v.sections.join(", ") || "(none)"}`,
        ]);
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace): Promise<unknown> {
      return callToolFace(async () => {
        const a = requireArgsObject(args, TOOL);
        const slug = optionalString(a, "slug", TOOL);
        const session = exec.agent?.session;
        if (session === undefined) {
          throw new Error(`${TOOL} is only available inside a session`);
        }
        // 叠加读单源：挂起意图优先，否则投影折叠态（与装配提示词段同一读法）；
        // 投影服务未就绪 = ERR_SPEC_STATE_UNAVAILABLE fail-loud 拒绝。
        let logged: ForgeSpecState;
        try {
          logged = deps.loggedOf(session);
        } catch (cause) {
          throw new Error(`${ERR_SPEC_STATE_UNAVAILABLE}: 投影服务未就绪——${cause instanceof Error ? cause.message : String(cause)}`);
        }
        const current = effectiveState(deps.intent.pending.get(session) ?? null, logged);
        const target: ForgeSpecState = { active: true, ...(slug === undefined ? { slug: null } : { slug }) };
        if (target.slug !== null) {
          // 存在性校验只在调用时点做；写入路径不复检（spec 表「查不到」行兜底失效锚）
          if (deps.querySpec(target.slug) === undefined) {
            throw new SpecError("ERR_SPEC_NOT_FOUND", `spec 不存在：${target.slug}`, { slug: target.slug });
          }
        }
        const changed = !(current.active === target.active && current.slug === target.slug);
        let applies: SpecApplies = "now";
        if (changed) {
          applies = recordSpecIntent(deps.intent, session, target).applies;
        }
        // sections 求值同样不复检失效：查不到 → 阶段段为空串，只列非空段名
        const specStatus = target.slug !== null ? deps.querySpec(target.slug) : undefined;
        const sections = [
          renderSpecCollabSection(target, specStatus) === "" ? undefined : SPEC_COLLAB_SECTION_NAME,
          renderSpecStageSection(target, specStatus) === "" ? undefined : SPEC_STAGE_SECTION_NAME,
        ].filter((s): s is string => s !== undefined);
        return { ok: true, active: true, slug: target.slug, changed, applies, sections };
      });
    },
  };
}
