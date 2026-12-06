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
 * 专家内置查询类工具（用户裁决 2026-12-06）：只读查询面所有专家一律自带，不分档案层——
 * 专家登记时并入其工具清单（档案 tools ∪ 本集），展示面与派发面读同一份并集（所见即所得），
 * 档案不再逐份手写这些名。新增查询工具只改本集一处。宿主未注册的名在求交层 fail-soft
 * 剔除（无 spec/knowledge 插件的宿主零影响）。无退出开关：档案无法排除其中任一员。
 * 不含 forge_dirs / forge_resolve_path（目录查询另有 worker 面放行径）与写面动词。
 */
export const EXPERT_BUILTIN_QUERY_TOOLS = [
  // spec 与路线图查询
  "query_spec",
  "list_specs",
  "query_roadmap",
  "list_roadmaps",
  "query_milestone",
  "list_milestones",
  // 任务查询
  "query_task",
  "list_tasks",
  "task_stats",
  "query_impl_checkpoints",
  // bug 台账查询
  "get_bug",
  "list_bugs",
  // 知识检索
  "knowledge_search",
  "knowledge_browse",
  "knowledge_read",
] as const;

export type ExpertBuiltinQueryTool = (typeof EXPERT_BUILTIN_QUERY_TOOLS)[number];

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
