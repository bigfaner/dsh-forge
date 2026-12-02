// expert-squad 跨插件契约常量（定义真源——plugins/expert-squad 经 shared/constants.ts
// re-export 转发位消费；task-loop 对检 import 锚随 task-loop 子提案落位）。
import type { ReasoningEffortLevel } from "./dto/forge.js";

/** experts 具名服务键（cordis ctx.experts 正门——消费点现查永不缓存，AGENTS 1.6）。 */
export const EXPERTS_SERVICE_KEY = "experts" as const;

/**
 * 候选/白名单排除集（bug c19eb719 最终口径）：expert-squad 管理/取数 7 枚工具不进 Dialog
 * 候选面与专家白名单（管理面归属 HR 主会话；候选面已对齐 list_tools/list_skills 应答，
 * 专家再挂取数工具属自指冗余）。**list_experts 与 delegate_expert 保留**——专家互查/
 * 互派是合法用法。单点定义：candidates 读口（index.ts）与 compose 白名单
 * （resolveToolAllow）两消费面共用。
 */
export const EXCLUDED_EXPERT_TOOL_NAMES = [
  "list_tools",
  "list_skills",
  "recruit_expert",
  "update_expert",
  "rename_expert",
  "enable_expert",
  "disable_expert",
] as const;

export type ExcludedExpertToolName = (typeof EXCLUDED_EXPERT_TOOL_NAMES)[number];

/**
 * 专家档案记录契约（spec expert-profile-contract-to-lib——档案形状单源，提供方与消费方
 * 同源取型，漂移在编译期红）：字段 = expert-squad 档案解析产物的全量读取面。
 * reasoning 取 dto/forge 的 ReasoningEffortLevel 同源演进（上游收窄即编译红；扩档派生面
 * 静默变宽属期望行为，运行期档位兼容由 reconcileWorkerReasoning 兜底）。
 */
export interface ExpertProfile {
  /** 英文键正本 */
  readonly name: string;
  /** 岗位/简介头 */
  readonly title: string;
  /** 选人依据简介 */
  readonly description: string;
  /** 人设 Markdown 原文 */
  readonly personaMd: string;
  /** 工具清单（必填非空） */
  readonly tools: readonly string[];
  /** 技能清单（可缺省为空） */
  readonly skills: readonly string[];
  /** 路由模型（可选——与 provider 成对语义，见 subagent-assemble WorkerRouteLevel） */
  readonly model?: string;
  /** 路由 provider（可选——与 model 成对语义） */
  readonly provider?: string;
  /** 推理档位出厂值（可选——frontmatter 出厂值，不下发即落默认档） */
  readonly reasoning?: ReasoningEffortLevel;
}
