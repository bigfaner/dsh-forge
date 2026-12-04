// loop · 动态注入（模板正本 + systemPrompt section 纯投影渲染）。注入为 registry 纯投影、
// 零影子状态（用户裁决 2026-10-17）：section 回调每回合遍历活登记现算文本——登记状态变即
// 输出变、登记删除即零注入（官方 dsh-system-prompt 对空串 section 整体过滤，与「从未注册」
// 逐字节一致——injection-spec 前置核销清单①）。写动作仅挂 record（suspendForVerdict 写
// record.suspended、处置回流清除；接管集由工具侧唯一写点）——本面零写。正文：协作规则与
// 运行中场景正文驻 prompts/loop-running.md（构建期内联，prompt-consolidation）+ 按场景的状态段
// （S1 运行中 / S2 单任务阻塞升级 / S2b 暂停在飞任务 /
// S3 死锁疑似 / S4 全部完成 / S5 等待超时 / S6 连续派发失败；S7 用户停止零注入），
// P3 挂起模板仅存工具响应径（dispatch-task 消费）。占位符沿用「模板 + 类型化载荷」渲染机制
// （renderNarrative 先例，不新造语法），注入前完整性校验：实际值先做尖括号净化（ASCII 尖括号
// → 全角——实际值自身不再产生 `<...>` 形态）；残留 <...> 只净化输出 + 落盘告警，不跳过该段
// （唤醒时注入必须在场——end-of-loop-instruction 2.12：段永不整段丢弃）。
// 渲染骨架（end-of-loop-instruction 2.2）：状态段两级分组——循环级组在前、任务级组在后，
// 组首行标明层级、组内一行一条「- 键: 值」；标题行 `【任务循环·<循环状态词>】<容器>`。
// 状态词只用标准词：任务状态取 lib/api 任务状态标签；循环状态取 forge/progress 场景码
// 界面标签（loopStateTitleWord 单源；挂起用徽记「挂起」）。同一会话多条登记各渲染一段
// ——运行中在前，挂起与等待处理按进入该状态的先后在后；协作规则只在运行中场景出现。
// 渲染出口挂 loop-injection 状态日志发射缝（1.11——注入全文变化才记、未变不重复记，
// 全文不截断；loop-state/loop-injection/loop-rebuild 三类状态日志事件不产生诊断日志；
// loop-injection-fallback 与 loop-injection-sanitize 两类兜底事件同时发 warn 诊断告警——
// 经宿主统一诊断发射面 emitForgeDiag，不直落控制台）。
import {
  FLYWHEEL_REVIEW_AUTO_FIX_ROUNDS_DEFAULT,
  type ForgeSettingsService,
} from "@dsh-forge/lib-api/dto/forge";
import { TASK_STATUS_LABELS, type TaskStatus } from "@dsh-forge/lib-api/labels";
import type { ForgePluginEvent, LoopInjectionFallbackPayload, LoopInjectionSanitizePayload } from "@dsh-forge/lib-api/dto/forge";
import { emitForgeDiag, type ForgeDiagEmitFace } from "../faces.js";
import { join } from "node:path";
import { LOOP_BLOCKED_SINGLE_MD, LOOP_DEADLOCK_MD, LOOP_HALT_MD, LOOP_PAUSED_TASK_MD, LOOP_RUNNING_MD, LOOP_TIMEOUT_MD } from "../prompt/prompts.js";
import { FORGE_PROGRESS_SCENARIO, type ForgeProgressScenario } from "../progress/index.js";
import type { LoopEscalation } from "./driver-face.js";
import type { LoopAwaitingRegistry, LoopRecord } from "./registry.js";

/** systemPrompt section 段名（prompt-consolidation：forge:dispatch-loop 改名 forge:task-loop；index.ts 注册面同源单点） */
export const FORGE_TASK_LOOP_SECTION_NAME = "forge:task-loop";

/** systemPrompt section 段序（prompt-consolidation 段序表：650——避开官方 TEAM_POLICY 600） */
export const FORGE_TASK_LOOP_SECTION_ORDER = 650;

/** 类型化载荷（渲染插值面——数值与键名取自登记与结算读数，机制侧补齐） */
export interface InjectionPayload {
  readonly slug: string;
  readonly ownerSessionId: string;
  /** 呈现键 'slug/localId'（叙述口径短形——P3 用） */
  readonly taskKey: string;
  readonly reason: string;
  /** 处置历史（逐次记录——'；' 连接单行化） */
  readonly history: string;
}

/** 三路交叉评审专家键集（装配面专家在场检测集同源单点——tool-family 检测消费，barrel 转出口）。 */
export const LOOP_REVIEW_EXPERT_KEYS = ["spec-reviewer", "code-reviewer", "architecture-reviewer"] as const;

/** 从升级事件派生叙述三元组（reason/history/taskKey——联合类型逐分支收窄） */
function escalationNarrative(escalation: LoopEscalation): {
  readonly reason: string;
  readonly history: readonly string[];
  readonly taskKey: string;
} {
  if ("task" in escalation) {
    return {
      reason: escalation.reason,
      history: "history" in escalation ? escalation.history : [],
      taskKey: `${escalation.task.slug}/${escalation.task.localId}`,
    };
  }
  if ("taskKey" in escalation) {
    return { reason: "reason" in escalation ? escalation.reason : "", history: [], taskKey: escalation.taskKey };
  }
  if ("blockedItems" in escalation) {
    return { reason: "", history: [], taskKey: escalation.blockedItems[0]?.taskKey ?? "" };
  }
  return { reason: escalation.reason, history: [], taskKey: "" };
}

/** 登记行 → 类型化载荷（纯投影读数——slug/ownerSessionId/taskKey/reason/history 取自 record） */
export function payloadOf(record: LoopRecord): InjectionPayload {
  const suspension = record.suspended;
  const narrative = suspension !== undefined ? escalationNarrative(suspension.escalation) : undefined;
  return {
    slug: record.source.slug,
    ownerSessionId: record.ownerSessionId,
    taskKey: narrative?.taskKey ?? record.inFlight?.taskKey ?? "",
    reason: narrative?.reason ?? "",
    history: (narrative?.history ?? []).join("；"),
  };
}

/** 占位符插值（模板 + 键值表——`<key>` 逐个替换为目标实际值；实际值尖括号净化——实际值不产生占位符形态） */
function interpolate(template: string, values: Record<string, string>): string {
  let text = template;
  for (const [key, value] of Object.entries(values)) {
    text = text.replaceAll(`<${key}>`, sanitizeAngleBrackets(value));
  }
  return text;
}

/**
 * 尖括号净化（ASCII `<`/`>` → 全角 `〈`/`〉`——净化后文本不再含 `<...>` 占位符形态）。
 * 两消费点：① interpolate 对实际值逐值净化（拦截源头）；② checkPlaceholders 对残留
 * 占位符整段净化（兜底——模板缺键等渲染缺陷不再丢弃整段，段保留可读 + 告警留痕）。
 */
export function sanitizeAngleBrackets(text: string): string {
  return text.replaceAll("<", "〈").replaceAll(">", "〉");
}

/** 残留占位符检测（`<...>` = 渲染缺陷——返回告警行；干净 = undefined。导出供模板编写期断言复用） */
export function detectResidualPlaceholder(text: string): string | undefined {
  const residual = /<[^<>\n]+>/.exec(text);
  return residual !== null ? `残留占位符 ${residual[0]}` : undefined;
}

/**
 * 占位符完整性闸门（renderInjection 段级——残留 <...> 时整段尖括号净化 + 落盘告警，
 * 段保留在场（唤醒时注入必须在场：注入段永不整段丢弃——end-of-loop-instruction 2.12）。
 */
function checkPlaceholders(section: string, contextSlug: string, text: string, warn: (message: string, contextSlug: string) => void): string {
  const problem = detectResidualPlaceholder(text);
  if (problem === undefined) return text;
  warn(`[forge:task-loop] 注入段占位符完整性闸门（${section}）：${problem}——尖括号已净化，段保留`, contextSlug);
  return sanitizeAngleBrackets(text);
}

// ── 模板正本（injection-templates.md 逐字——一条指令一行、句内不折行；协作规则段为
//    行为约束措辞、不点名工具；处置/续跑行用现行 snake_case 工具名。协作规则 P1 已随
//    forge:task-loop 运行中场景 md 化（prompt-consolidation）并入 prompts/loop-running.md
//    ——指向工作区约定文档的「测试」分组随之退役）────────────────────

const P3_TEMPLATE = `【任务循环挂起】
**挂起信息**
- 任务 <taskKey> 以 blocked 结束，循环已暂停，等待处理。
- 原因：<reason 全文>
- 已尝试：<history>
**复核要求**
- 以上是 worker 的原始汇报，可能不完整或有误——先分析验证（读相关代码、任务简报、query_task 记录），形成你自己的判断。
- 处理产物（任务描述、验收标准）应包含你补充的必要信息；不要把原始问题原文直接转为任务。
**处理方式（三选一）**
- 派修复任务：修复任务挂接到问题任务，修复完成前问题任务保持阻塞，完成后自动恢复；任务描述写明复核结论、复现路径与验收标准。
- 修改任务：调整范围或验收标准（适用范围同协作规则）。
- 转交用户决定，得到结论后执行上述任一步。
**续跑**
- 处理完成后重新调用 dispatch_task(slug="<slug>", resume=true)：从暂停处继续，已完成任务不会重跑（未携 resume 的触碰不会续接挂起循环）。
- 处理完成前循环不会推进。
- 处置入口：任意会话凭容器 <slug> dispatch_task 认领挂起循环继续处置。`;

/** 占位符键值表（插值单源——各模板共用同一载荷视图；slug 单键，source_kind 键退役） */
function placeholderValues(payload: InjectionPayload): Record<string, string> {
  return {
    slug: payload.slug,
    taskKey: payload.taskKey,
    "reason 全文": payload.reason,
    history: payload.history,
  };
}

// ── renderP3（模板正本渲染——纯函数，零状态）────────────────────────────

/** P3 · 挂起（升级点挂起时；工具响应或 user message，双径同文）
 *  （P2 守卫模板已删——生产拒绝径在 dispatch-task.ts 自建单分支文案：点名 owner、
 *  非 owner 专属措辞，运行态/挂起态分流；模板孤儿且 owner 分支在被拒场景恒假。） */
export function renderP3(payload: InjectionPayload): string {
  return interpolate(P3_TEMPLATE, placeholderValues(payload));
}

/**
 * 循环相位（渲染骨架的状态分册视图——running = 活循环册未挂起；suspended = 活循环册挂起；
 * awaiting = 等待处理册。词表按相位映射到标准循环状态词，不自造）。
 */
export type LoopPhase = "running" | "suspended" | "awaiting";

/**
 * 相位 → 循环状态词（标准词单源——词 = forge/progress 场景码的界面标签；场景码未随登记
 * 携带的骨架期按相位取默认词。挂起相位标题词恒为「挂起」（界面徽记写法）；等待处理
 * 骨架期默认「待你裁决」（blocked/ask-user 界面标签——场景码接线后在
 * loopStateTitleWord 单源内细分 全部完成/超时/连续失败）。
 */
const PHASE_STATE_WORD: Readonly<Record<LoopPhase, string>> = {
  running: "进行中",
  suspended: "挂起",
  awaiting: "待你裁决",
};

/**
 * forge/progress 场景码 → 循环状态词（标准词单源——写入时点表的场景码全集覆盖；
 * 未知场景码回落「进行中」。挂起族含 blocked/ask-user 与 gate-held（界面徽记「挂起」）。
 */
export function loopStateTitleWord(scenario: ForgeProgressScenario): string {
  if (scenario === FORGE_PROGRESS_SCENARIO.loopBlockedPool) return "循环受阻";
  if (scenario === FORGE_PROGRESS_SCENARIO.loopTimeout) return "超时";
  if (scenario === FORGE_PROGRESS_SCENARIO.loopHalt) return "连续失败";
  if (scenario === FORGE_PROGRESS_SCENARIO.loopFinishAll) return "全部完成";
  if (scenario === FORGE_PROGRESS_SCENARIO.loopStopped) return "循环已停止";
  if (scenario.startsWith("suspend/") || scenario === FORGE_PROGRESS_SCENARIO.blockedAskUser || scenario === FORGE_PROGRESS_SCENARIO.loopGateHeld) return "挂起";
  return "进行中";
}

/** 任务状态词（lib/api 任务状态标签 zh——计数与任务级行同源，不自造） */
function taskStateWord(status: TaskStatus): string {
  return TASK_STATUS_LABELS[status].zh;
}

/**
 * 进度计数投影（循环级「进度」行——结算后写回登记的池快照读数；机制侧未写回时
 * 由渲染面按零值投影，纯投影零影子状态）。
 */
export interface LoopProgressCounts {
  readonly completed: number;
  readonly pending: number;
  readonly blocked: number;
}

/**
 * S2 任务级六项信息的机制侧补齐面（driver 阻塞结算写回登记——本面纯消费；
 * 缺席项整行省略，不输出空值行）：commitHash → 已做、resumeDoc → 续跑说明（绝对路径）、
 * fixRound → 修复轮次、recurrenceCount → 复发、classification → 归类、
 * similarCandidates → 疑似同族候选、incidentDir → 材料（绝对路径）。
 */
export interface BlockedTaskExtras {
  /** 原因（S3 任务级「原因」行来源——阻塞结算 reason；S2 走升级事件原文不经此键） */
  readonly reason?: string;
  readonly commitHash?: string;
  readonly resumeDoc?: string;
  readonly fixRound?: number;
  readonly recurrenceCount?: number;
  readonly classification?: string;
  readonly similarCandidates?: number;
  readonly incidentDir?: string;
}

/**
 * S4 编排链提示（forge-schedule-command §8——读数由注入组装方现查投影传入，渲染径
 * 零数据库调用；缺席 = 无未结束编排，S4 体逐字节等于现状）。position = 本容器在
 * 编排清单中的序位（1 起）；nextSlug = 编排清单中本容器的直接后继；finished = 本容器
 * 已是末节点（编排结束推导）。
 */
export type ChainHint =
  | { readonly chainId: string; readonly position: number; readonly nextSlug: string; readonly finished?: undefined }
  | { readonly chainId: string; readonly position: number; readonly finished: true; readonly nextSlug?: undefined };

/** renderStateSection 的机制侧补齐视图（缺席 = 零值进度 + 六项全缺省——骨架行为） */
export interface StateSectionExtras {
  readonly progress?: LoopProgressCounts;
  /** S2 单任务阻塞升级的六项信息（blocked-ask-user 专属） */
  readonly blocked?: BlockedTaskExtras;
  /** S3 死锁疑似的逐任务六项信息（键 = blockedItems 的 taskKey；缺席任务组整组省略缺省行） */
  readonly blockedByTask?: Readonly<Record<string, BlockedTaskExtras>>;
  /** S4 修复轮次上限（settings flywheel.reviewAutoFixRounds 当前值语义——登记不存上限） */
  readonly roundLimit?: number;
  /** S4 评审组专家团在场性（收尾编排「评审」行单选——true/缺席 = 三评审实名措辞；false = 改派子代理） */
  readonly expertsAvailable?: boolean;
  /** S4 编排链提示（forge-schedule-command §8——组装方现查投影传入；缺席 = 无未结束编排，零追加） */
  readonly chainHint?: ChainHint;
}

/** 原因摘要（S2「原因」行——阻塞结算 reason 的首行，最多 80 字） */
export function reasonSummary(reason: string, max = 80): string {
  const firstLine = (reason.split("\n")[0] ?? "").trim();
  return firstLine.length > max ? firstLine.slice(0, max) : firstLine;
}

// S2 循环级固定行已随 forge:task-loop 单任务阻塞场景 md 化（prompt-consolidation）并入
// prompts/loop-blocked-single.md；S2b 循环级固定行并入 prompts/loop-paused-task.md。

// S3 循环级固定行已随 forge:task-loop 循环受阻场景 md 化（prompt-consolidation）并入
// prompts/loop-deadlock.md（处置/取证/续跑固定行正本在 md；「状态」行为整行占位符）。

// S5 循环级固定行已随 forge:task-loop 超时场景 md 化（prompt-consolidation）并入
// prompts/loop-timeout.md（处置/取证固定行正本在 md；「遗留」行与任务级组为整行占位符）。
// S6 连续派发失败固定行并入 prompts/loop-halt.md（事件/阶段/处置固定行正本在 md；
// 「错误」行读数缺席时整行省略、「遗留」行为整行占位符）。S5 超时不触发复盘（复盘指引只在 S4）。

/**
 * S4 收尾编排八行（场景总表 S4 逐字正本——三段式：① 评审 → 决断 → 非阻塞项 → 阻塞项
 * （回路，有阻塞项重开循环、本轮不到复盘）；② 复盘 → 沉淀 → 收口（无阻塞项即做）；
 * ③ 呈报（依次执行，不涉及用户是否验收）。用户裁决 2026-12-01：复盘与沉淀先于呈报；三段依次执行；一位 spec-reviewer 核查全部 Goal 并经 review_goal 对接 spec 状态机；
 * agent 只裁决阻塞/非阻塞，指示不涉及用户是否验收；同时派发不超过 3 位。
 * 只写谁做什么与先后顺序，不含做法、不指向工作区专有文档——做法在各专家档案）。
 * 「评审」行按专家团在场性单选：缺席时改派子代理，承担的职责不变（spec S4）。
 */
const S4_REVIEW_LINE =
  "- 评审: 派评审组（同时不超过 3 位）：一位 spec-reviewer 核查全部 Goal 并逐个调 review_goal 提交结论（passed → Goal 进 awaiting_confirmation；failed 须带 gap_note，Goal 回 in_progress）；一位 architecture-reviewer、一位 code-reviewer，各自出书面评审结论。spec-reviewer 另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离规格正本与 AC。";
const S4_REVIEW_FALLBACK_LINE = "- 评审: 派多个子代理组成评审组（同时不超过 3 位），承担的职责不变：一位核查全部 Goal 并逐个调 review_goal 提交，其余两位做架构与代码评审；核查 Goal 的一位另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离规格正本与 AC。";
/** S4 段导语与三段标题（段标题不带「- 键:」形——不进标签序，只分段） */
// Root cause: 导语只说「依次三段」，评审行写「派评审组」而不写派发通道——主会话据字面用
// 通用 subagent 手写职责派发，专家档案的职责面与工具白名单未生效（bug 9be398ff）。
const S4_LEAD_LINE = "收口依次三段，前段完成才进下段。点名专家一律经 delegate_expert 派发；只有明写「子代理」的才用 subagent。";
const S4_SEGMENT_1 = "① 评审与决断（回路，可重开循环）";
const S4_SEGMENT_2 = "② 复盘与沉淀（无阻塞项即做）";
const S4_SEGMENT_3 = "③ 呈报";
/** 段① 评审行之后：决断 → 非阻塞项 → 阻塞项 */
const S4_CLOSING_LINES_HEAD = [
  "- 决断: 你只裁决阻塞/非阻塞。阻塞项 = review_goal 判 failed，或评审指出验收判据未满足、规格目标未达成、破坏架构分层、动态追加任务的改动超出规格正本或 AC。其余为非阻塞项。",
  "- 非阻塞项: 用 record_bug 逐条登记。不建修复任务。",
  "- 阻塞项: add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），dispatch_task 重开循环（是否继续对照修复轮次）。本轮到此为止，不复盘。",
];
/** 段② 复盘行之后：沉淀 → 收口 */
const S4_CLOSING_LINES_TAIL = [
  "- 沉淀: 委派 knowledge-curator，以复盘结论为输入；本批 bug 台账回填终态。",
  "- 收口: 落 retro-done——复盘、沉淀、台账回填齐备才算收口完成。",
];
/** 段③ 唯一行 */
const S4_REPORT_LINE =
  "- 呈报: 呈交验收材料——AC 投影、提交清单、评审结论、复盘要点。";

/**
 * S4 编排接力句（forge-schedule-command §8 逐字锚——chainHint 在场才追加，恒两行：
 * 编排链说明行 + 推进/结束行；追加位置 = 收口行之后、③ 呈报之前。缺席 = 零行，
 * S4 体逐字节等于现状。模板值（chainId/slug）经插值进入，占位符完整性闸门同径生效）。
 */
const S4_CHAIN_FINISHED_LINE = "- 编排结束: 所有节点已完成，向用户发编排总结";

function s4ChainLinesOf(chainHint: ChainHint): string[] {
  const chainLine = `- 编排: 本容器属于自动编排链 ${chainHint.chainId} · 序位 ${chainHint.position}`;
  if (chainHint.finished === true) return [chainLine, S4_CHAIN_FINISHED_LINE];
  return [
    chainLine,
    `- 编排推进: 本容器收口三段做完后，直接派发下一节点 ${chainHint.nextSlug}（未拆解先拆解再派发，已拆解直接 dispatch_task）`,
  ];
}

/**
 * S4 动态复盘行（end-of-loop-instruction 7.1——用户裁决 2026-11-30：注入尽量用
 * 真实值）：runtimeDir 在场（LoopRecord.runtimeDir——driver 启动与 default-assembly 重启
 * 重建两写点写入的登记单源）时把 dispatch.jsonl 与运行时目录渲染为绝对路径（join 按宿主
 * 平台分隔符，不出现 task_loop.task_dir 等键名或占位符）；缺席 = 旧登记兼容，回落到不带
 * 路径的措辞。复盘先于呈报（用户裁决 2026-12-01）；三段依次执行。
 */
function s4RetroInputLineOf(runtimeDir: string | undefined): string {
  if (runtimeDir === undefined) {
    return "- 复盘: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、运行时目录的 dispatch.jsonl、各任务目录的执行日志、list_tasks 查到的带源任务的任务及其处置记录，逐任务归因。";
  }
  return `- 复盘: 委派 retro-reviewer 一位复盘。输入为三份评审结论、本段各行、消息中的复盘材料、${join(runtimeDir, "dispatch.jsonl")}、${runtimeDir} 下各任务目录的执行日志、list_tasks 查到的带源任务的任务及其处置记录，逐任务归因。`;
}

/** S3 任务级组上限（超过只列前 3 个，循环级「状态」行写总数） */
const S3_TASK_GROUP_LIMIT = 3;

/** S3 重建分支「状态」行（prompt-consolidation spec——重建登记逐字正本） */
const S3_REBUILT_SUSPEND_STATUS_LINE = "- 状态：循环受阻——进程重启后循环无法续跑";

/**
 * 重建登记「遗留」行（end-of-loop-instruction 1.8——rebuild.leftoverSuspended 非空即循环级组
 * 追加一行列出容器内循环来源的已挂起任务键，不论最后一条 verb 为哪个；空集/缺席整行省略。
 * 运行径登记无 rebuild 投影 = 零行，既有行为零回归。
 */
function appendLeftoverLine(lines: string[], record: LoopRecord): void {
  const leftover = record.rebuild?.leftoverSuspended;
  if (leftover !== undefined && leftover.length > 0) lines.push(`- 遗留: ${leftover.join("、")}`);
}

/**
 * 重建 suspend 登记的兜底升级载荷（重建写点 default-assembly.buildRebuiltRecord 恒带
 * deadlock 投影；残缺登记兜底空清单——S3 骨架与重启状态行仍照常输出，渲染不因载荷缺席抛错）。
 */
function rebuiltSuspendEscalationOf(record: LoopRecord): Extract<LoopEscalation, { kind: "deadlock" }> {
  return { kind: "deadlock", ownerSessionId: record.ownerSessionId, source: record.source, blockedItems: [] };
}

/** 任务级六项信息行集（S2/S3/S5 行同 S2 格式单源——已做/续跑说明/修复轮次/复发/归类/疑似同族候选/材料；缺席整行省略） */
function blockedExtrasLines(extras: BlockedTaskExtras | undefined, classificationFallback?: string): readonly string[] {
  if (extras === undefined) return [];
  const lines: string[] = [];
  if (extras.commitHash !== undefined) lines.push(`- 已做：提交 ${extras.commitHash}`);
  if (extras.resumeDoc !== undefined) lines.push(`- 续跑说明：${extras.resumeDoc}`);
  if (extras.fixRound !== undefined) lines.push(`- 修复轮次：第 ${extras.fixRound} 次修复后仍阻塞`);
  if (extras.recurrenceCount !== undefined) lines.push(`- 复发：同一处阻塞已复发 ${extras.recurrenceCount} 次`);
  const classification = extras.classification ?? classificationFallback;
  if (classification !== undefined) lines.push(`- 归类：${classification}`);
  if (extras.similarCandidates !== undefined) lines.push(`- 疑似同族候选：${extras.similarCandidates} 条`);
  if (extras.incidentDir !== undefined) lines.push(`- 材料：${extras.incidentDir}`);
  return lines;
}

/**
 * 登记侧逐任务阻塞信息视图（6.3——renderInjection 不传 extras 时六项信息全读登记：
 * record.blockedInfo 按 taskKey 派生为 map；机制侧 extras.blockedByTask 同键覆写。
 * 缺席 = 空 map = 各挂起体任务级组零六项行）。
 */
function blockedInfoByTaskOf(record: LoopRecord, extras: StateSectionExtras | undefined): Readonly<Record<string, BlockedTaskExtras>> {
  const registered: Record<string, BlockedTaskExtras> = {};
  for (const info of record.blockedInfo ?? []) registered[info.taskKey] = info;
  return { ...registered, ...extras?.blockedByTask };
}

/**
 * S2/S2b 任务级组（渲染函数填充的动态块——组头「任务级：<taskKey>（专家 <title>）」+
 * 空行 + 原因行；随后按登记读数出现「已做」到「材料」各行，读数缺席整行省略）。
 * expertSuffix 在场才追加「（专家 <title>）」；原因行缺席（空串）也省略。
 */
function taskGroupOf(taskKey: string, reason: string, expertSuffix: string, extrasLines: readonly string[]): string {
  const lines = [`任务级：${taskKey}${expertSuffix}`, ""];
  if (reason !== "") lines.push(`- 原因：${reason}`);
  lines.push(...extrasLines);
  return lines.join("\n");
}

/** S2 挂起体（单任务阻塞升级——blocked-ask-user 专属：循环级固定行来自 prompts/loop-blocked-single.md
 *  构建期内联常量（prompt-consolidation），任务级组由渲染函数填充——taskKey 缺席整组省略） */
function renderS2Body(record: LoopRecord, extras: StateSectionExtras | undefined, escalation: Extract<LoopEscalation, { kind: "blocked-ask-user" }>): string {
  const counts = extras?.progress ?? record.progress ?? { completed: 0, pending: 0, blocked: 0 };
  const narrative = escalationNarrative(escalation);
  let text = interpolate(LOOP_BLOCKED_SINGLE_MD, {
    slug: record.source.slug,
    completed: String(counts.completed),
    pending: String(counts.pending),
    blocked: String(counts.blocked),
  }).trimEnd();
  if (narrative.taskKey !== "") {
    const registeredBlocked = (record.blockedInfo ?? []).find((info) => info.taskKey === narrative.taskKey);
    const headerExpert = escalation.task.expert !== undefined && escalation.task.expert !== "" ? escalation.task.expert : registeredBlocked?.expert;
    const expertSuffix = headerExpert !== undefined && headerExpert !== "" ? `（专家 ${headerExpert}）` : "";
    text += `\n\n${taskGroupOf(narrative.taskKey, reasonSummary(escalation.reason), expertSuffix, blockedExtrasLines(extras?.blocked ?? registeredBlocked, escalation.advice?.classification))}`;
  }
  return text;
}

/**
 * S2b 挂起体（暂停在飞任务——kind=task-paused 专属：循环级固定行来自 prompts/loop-paused-task.md
 * 构建期内联常量；任务级组只含原因——非阻塞结算，不走 S2 的处置与取证面。taskKey 缺席整组省略）。
 */
function renderS2bBody(record: LoopRecord, extras: StateSectionExtras | undefined, escalation: Extract<LoopEscalation, { kind: "task-paused" }>): string {
  const counts = extras?.progress ?? record.progress ?? { completed: 0, pending: 0, blocked: 0 };
  let text = interpolate(LOOP_PAUSED_TASK_MD, {
    slug: record.source.slug,
    completed: String(counts.completed),
    pending: String(counts.pending),
    blocked: String(counts.blocked),
  }).trimEnd();
  const narrative = escalationNarrative(escalation);
  if (narrative.taskKey !== "") {
    text += `\n\n${taskGroupOf(narrative.taskKey, reasonSummary(escalation.reason), "", [])}`;
  }
  return text;
}

/**
 * S3 挂起体（死锁疑似与重启重建 suspend 径共用：循环级固定行来自 prompts/loop-deadlock.md
 * 构建期内联常量（prompt-consolidation）——进度/处置/取证/续跑；「状态」行为整行占位符，
 * 渲染函数按分支单选：重建分支换写「循环受阻——进程重启后循环无法续跑」，运行径超限分支
 * 追加「列出前 3 个」。「遗留」行按 rebuild.leftoverSuspended 读数出现、缺席整行删除
 * ——不留空行残骸。任务级组每个已阻塞任务一组、行同 S2（taskGroupOf 单源，原因取逐任务
 * extras.reason），超过 3 个只列前 3 个；无任务级组时整行占位符删除。
 */
function renderS3Body(record: LoopRecord, extras: StateSectionExtras | undefined, escalation: Extract<LoopEscalation, { kind: "deadlock" }>): string {
  const counts = extras?.progress ?? record.progress ?? { completed: 0, pending: 0, blocked: 0 };
  const byTask = blockedInfoByTaskOf(record, extras);
  const items = escalation.blockedItems;
  const rebuiltSuspend = record.rebuild?.lastLoopState.verb === "suspend";
  const statusLine = rebuiltSuspend
    ? S3_REBUILT_SUSPEND_STATUS_LINE
    : items.length > S3_TASK_GROUP_LIMIT
      ? `- 状态：循环受阻——没有可执行的任务，已阻塞 ${items.length} 个，列出前 ${S3_TASK_GROUP_LIMIT} 个`
      : `- 状态：循环受阻——没有可执行的任务，已阻塞 ${items.length} 个`;
  const taskGroups = items
    .slice(0, S3_TASK_GROUP_LIMIT)
    .map((item) => {
      const taskExtras = byTask[item.taskKey];
      return taskGroupOf(item.taskKey, taskExtras?.reason !== undefined ? reasonSummary(taskExtras.reason) : "", "", blockedExtrasLines(taskExtras));
    })
    .join("\n\n");
  let text = interpolate(LOOP_DEADLOCK_MD, {
    slug: record.source.slug,
    completed: String(counts.completed),
    pending: String(counts.pending),
    blocked: String(counts.blocked),
    状态行: statusLine,
  });
  text = replaceWholeLinePlaceholders(text, [["遗留行", leftoverLineOf(record)], ["任务级组", taskGroups]]);
  return text.trimEnd();
}

/** 整行占位符替换（S3/S5/S6 共用格式单源——值缺席连前置换行整段删除，不留空行残骸；值在场整行替换） */
function replaceWholeLinePlaceholders(text: string, pairs: readonly (readonly [string, string])[]): string {
  let result = text;
  for (const [name, value] of pairs) {
    result = value === "" ? result.replace(`\n<${name}>`, "").replace(`<${name}>\n`, "").replace(`<${name}>`, "") : result.replace(`<${name}>`, value);
  }
  return result;
}

/** 「遗留」行（rebuild.leftoverSuspended 非空即整行、空集/缺席 = 空串整行省略——S3/S5/S6 同文单源） */
function leftoverLineOf(record: LoopRecord): string {
  const leftover = record.rebuild?.leftoverSuspended;
  return leftover !== undefined && leftover.length > 0 ? `- 遗留：重启前遗留的已挂起任务：${leftover.join("、")}` : "";
}

/** S5 循环级体（等待超时——loopEnd=timeout：循环级固定行来自 prompts/loop-timeout.md 构建期内联
 *  常量（prompt-consolidation）——进度/处置/取证；「遗留」行与任务级组为整行占位符，读数缺席
 *  整行删除。任务级组每个已阻塞任务一组、行同 S2（taskGroupOf 单源）。超时不触发复盘——
 *  复盘与沉淀指引只在 S4 全部完成场景（spec S5）。 */
function renderS5Body(record: LoopRecord, extras: StateSectionExtras | undefined): string {
  const counts = extras?.progress ?? record.progress ?? { completed: 0, pending: 0, blocked: 0 };
  const byTask = blockedInfoByTaskOf(record, extras);
  const taskGroups = Object.entries(byTask)
    .map(([taskKey, taskExtras]) => taskGroupOf(taskKey, taskExtras.reason !== undefined ? reasonSummary(taskExtras.reason) : "", "", blockedExtrasLines(taskExtras)))
    .join("\n\n");
  return replaceWholeLinePlaceholders(
    interpolate(LOOP_TIMEOUT_MD, {
      slug: record.source.slug,
      completed: String(counts.completed),
      pending: String(counts.pending),
      blocked: String(counts.blocked),
    }),
    [["遗留行", leftoverLineOf(record)], ["任务级组", taskGroups]],
  ).trimEnd();
}

/**
 * 等待处理终态读数（settleLoopRecord / haltLoop 写点——渲染面纯投影消费；缺席 = 旧登记兼容）：
 * loopEnd ∈ finished-all | timeout | halted | stopped；halt 仅 loopEnd=halted 携带。
 */
export interface AwaitingEndView {
  readonly loopEnd?: string;
  /** 连续派发失败读数（S6「事件」「错误」行数据源——spawnFailures streak + 最近一次错误原文） */
  readonly halt?: { readonly failures: number; readonly error: string };
}

function awaitingEndOf(record: LoopRecord): AwaitingEndView {
  return record as AwaitingEndView;
}

/** 单行化（错误原文首行——S6「错误」行；不截断） */
function firstLineOf(text: string): string {
  return (text.split("\n")[0] ?? "").trim();
}

/**
 * S4 循环级体（全部完成——loopEnd=finished-all 专属：循环级组 = 进度/状态/规格/修复轮次/
 * 飞轮（实时数值：一次通过率、返工增量比、修正波次、fix 密度、越阈判定与阈值）；
 * 越阈时其后出现「越阈」行。数值全部读登记（进度 record.progress、飞轮 record.flywheel、
 * 规格 record.specDoc——循环全部完成时点经目录注册表解析写回，渲染径零数据库调用）；
 * 轮次上限不在此存（settings reviewAutoFixRounds 当前值语义——extras.roundLimit，缺席默认 1）。
 * 缺席行省略：flywheel 缺席 = 飞轮/修复轮次/越阈行整行省略；specDoc 缺席 = 规格行省略。
 */
function renderS4Body(record: LoopRecord, extras: StateSectionExtras | undefined): string {
  const counts = record.progress ?? { completed: 0, pending: 0, blocked: 0 };
  const flywheel = record.flywheel;
  const specDoc = (record as { specDoc?: string }).specDoc;
  const lines = [
    `【任务循环·全部完成】${record.source.slug}`,
    "循环级",
    `- 进度: 已完成 ${counts.completed} · 待处理 ${counts.pending} · 已阻塞 ${counts.blocked}`,
    "- 状态: 循环已结束，收口待办。",
  ];
  if (specDoc !== undefined) lines.push(`- 规格: ${specDoc}`);
  if (flywheel !== undefined) {
    lines.push(`- 修复轮次: 已用 ${flywheel.usedRounds} / 上限 ${extras?.roundLimit ?? 1}`);
    lines.push(
      `- 飞轮: 一次通过率 ${percentOf(flywheel.passRate)} · 返工增量比 ${percentOf(flywheel.reworkRatio)} · 修正波次 ${flywheel.waveCount} · fix 密度 ${percentOf(flywheel.fixDensity)} · ${flywheel.overThreshold ? "已越阈" : "未越阈"}，阈值 ${flywheel.threshold}`,
    );
    if (flywheel.overThreshold) lines.push("- 越阈: 复盘与沉淀照常完成，并登记卷宗。");
  }
  lines.push(
    S4_LEAD_LINE,
    S4_SEGMENT_1,
    extras?.expertsAvailable === false ? S4_REVIEW_FALLBACK_LINE : S4_REVIEW_LINE,
    ...S4_CLOSING_LINES_HEAD,
    S4_SEGMENT_2,
    s4RetroInputLineOf(record.runtimeDir),
    ...S4_CLOSING_LINES_TAIL,
    ...(extras?.chainHint !== undefined ? s4ChainLinesOf(extras.chainHint) : []),
    S4_SEGMENT_3,
    S4_REPORT_LINE,
  );
  appendLeftoverLine(lines, record);
  return lines.join("\n");
}

/** 百分数（飞轮行——一位小数、整数不带小数位：100% / 62.5%） */
function percentOf(value: number): string {
  return `${(value * 100).toFixed(1).replace(/\.0$/, "")}%`;
}

/**
 * S6 循环级体（连续派发失败——loopEnd=halted 专属：循环级固定行来自 prompts/loop-halt.md
 * 构建期内联常量（prompt-consolidation）——事件（失败次数）/阶段/处置；「错误」行读数
 * （最近一次错误首行）缺席整行省略、「遗留」行为整行占位符；任务级组不在本场景。
 */
function renderS6Body(record: LoopRecord, halt: AwaitingEndView["halt"]): string {
  const error = halt !== undefined ? firstLineOf(halt.error) : "";
  const errorLine = error !== "" ? `- 错误：${error}` : "";
  return replaceWholeLinePlaceholders(
    interpolate(LOOP_HALT_MD, { slug: record.source.slug, failures: String(halt?.failures ?? 0) }),
    [["错误行", errorLine], ["遗留行", leftoverLineOf(record)]],
  ).trimEnd();
}

/**
 * 任务级视图（taskKey + 任务状态词——挂起相位取升级事件任务：task-paused → 已挂起、
 * 其余 → 已阻塞；运行中相位取在飞任务 → 进行中。缺席 = undefined = 任务级组整组省略）。
 */
function taskViewOf(record: LoopRecord, phase: LoopPhase): { readonly key: string; readonly statusWord: string } | undefined {
  const escalation = record.suspended?.escalation;
  if (escalation !== undefined) {
    const narrative = escalationNarrative(escalation);
    if (narrative.taskKey !== "") {
      return { key: narrative.taskKey, statusWord: taskStateWord(escalation.kind === "task-paused" ? "suspended" : "blocked") };
    }
  }
  if (phase === "running" && record.inFlight !== undefined) {
    return { key: record.inFlight.taskKey, statusWord: taskStateWord("in_progress") };
  }
  return undefined;
}

/**
 * 状态段骨架（单登记单段——S1 运行中 = spec prompt-cache-stability 方案节三行正文（标题 +
 * 循环/状态两行，相位内零读数）；其余场景标题行 `【任务循环·<循环状态词>】<容器>` +
 * 循环级组在前、任务级组在后，组首行标明层级，组内一行一条「- 键: 值」）。
 * S2 挂起（blocked-ask-user）走专用体：循环级 进度/状态/处置/取证/续跑 + 任务级六项；
 * S2b 暂停在飞任务（task-paused）走专用体：循环级 进度/状态/续跑 + 任务级原因（无处置与取证行）；
 * S3 挂起（deadlock）走专用体：循环级 进度/状态（总数）/处置/取证/续跑 + 逐任务六项
 * （前 3 个）；S5 等待超时（awaiting + loopEnd=timeout）走专用体：进度/处置/取证 + 逐任务
 * 六项；S6 连续派发失败（awaiting + loopEnd=halted）走专用体：事件（失败次数）/阶段/
 * 错误（首行）/处置。S4 全部完成（awaiting + loopEnd=finished-all）走专用体：进度/状态/
 * 规格/修复轮次/飞轮（数值全读登记）+ 越阈时「越阈」行。重启重建的 suspend 登记
 * （awaiting + rebuild.lastLoopState.verb=suspend——重建写点经 awaitHandling 入等待处理册）
 * 走 S3 体且状态行换写「循环受阻——进程重启后循环无法续跑」。等待处理各场景体与
 * awaiting 通用骨架一律输出「遗留」行（rebuild.leftoverSuspended 非空即追加）。
 * S7 用户主动停止不进等待处理册（registry.remove）——零注入。
 * （均场景总表逐字正本；机制侧补齐值经 extras 传入，缺席行省略。）
 */
export function renderStateSection(record: LoopRecord, phase: LoopPhase, extras?: StateSectionExtras): string {
  const escalation = record.suspended?.escalation;
  if (phase === "suspended" && escalation?.kind === "task-paused") {
    return renderS2bBody(record, extras, escalation);
  }
  if (phase === "suspended" && escalation?.kind === "blocked-ask-user") {
    return renderS2Body(record, extras, escalation);
  }
  if (phase === "suspended" && escalation?.kind === "deadlock") {
    return renderS3Body(record, extras, escalation);
  }
  if (phase === "awaiting" && record.rebuild?.lastLoopState.verb === "suspend") {
    // 重建 suspend（重启重建径——登记经 awaitHandling 入等待处理册，相位恒为 awaiting）：
    // 按 S3 体渲染，状态行换写「循环受阻——进程重启后循环无法续跑」（prompt-consolidation S3）。
    return renderS3Body(record, extras, escalation?.kind === "deadlock" ? escalation : rebuiltSuspendEscalationOf(record));
  }
  if (phase === "awaiting" && awaitingEndOf(record).loopEnd === "finished-all") {
    return renderS4Body(record, extras);
  }
  if (phase === "awaiting" && awaitingEndOf(record).loopEnd === "timeout") {
    return renderS5Body(record, extras);
  }
  if (phase === "awaiting" && awaitingEndOf(record).loopEnd === "halted") {
    return renderS6Body(record, awaitingEndOf(record).halt);
  }
  // S1 运行中（prompt-consolidation：正文正本 = prompts/loop-running.md 构建期内联常量
  // ——标题 + 协作规则 + 循环/状态两行；<slug> 占位符由渲染函数填登记 slug；相位内零读数）。
  if (phase === "running") {
    return interpolate(LOOP_RUNNING_MD, { slug: record.source.slug });
  }
  const stateWord = PHASE_STATE_WORD[phase];
  const lines = [`【任务循环·${stateWord}】${record.source.slug}`, "循环级"];
  lines.push(`- 状态: ${stateWord}`);
  if (phase === "awaiting") appendLeftoverLine(lines, record);
  const task = taskViewOf(record, phase);
  if (task !== undefined) {
    lines.push(`任务级: ${task.key}`, `- 状态: ${task.statusWord}`);
  }
  return lines.join("\n");
}

/**
 * loop-injection 发射缝（状态日志——end-of-loop-instruction 1.11：某会话渲染出的注入文本
 * 与上一次记录不同时经此缝向 dispatch.jsonl 追加一条 loop-injection；文本未变不重复记，
 * 全文不截断。loop-state/loop-injection/loop-rebuild 三类状态日志事件不产生诊断日志；
 * loop-injection-fallback 与 loop-injection-sanitize 两类兜底事件同时发 warn 诊断告警——
 * 本缝零 diag、发射失败 fail-soft 静默的口径只适用前者）。
 */
export interface LoopInjectionStatusLog {
  readonly emit: (event: ForgePluginEvent) => void;
}

/** 会话 → 上一次记录的注入全文（去重记忆——renderInjection 发射径单源；进程内态） */
const LAST_INJECTION_TEXT = new Map<string, string>();

/** 清空注入去重记忆（测试面——跨用例隔离；含 S4 轮次上限设置快照） */
export function resetLoopInjectionLog(): void {
  LAST_INJECTION_TEXT.clear();
  ROUND_LIMIT_SNAPSHOT = undefined;
}

/**
 * S4 修复轮次上限的设置快照（settings flywheel.reviewAutoFixRounds 当前值语义——渲染径读
 * 设置不走任务库）。渲染出口全同步（零 await 缝）而 settings.get 为异步 → 每次渲染入口
 * fire-and-forget 预取刷新本快照（fail-soft：读故障零改写）、渲染径零 await 读最近已知值；
 * 键缺席/未预取 = 默认 FLYWHEEL_REVIEW_AUTO_FIX_ROUNDS_DEFAULT（1）。改设置后下一回合渲染
 * 的上限随之变化（AC 口径）。
 */
let ROUND_LIMIT_SNAPSHOT: number | undefined;

/** 轮次上限读数（渲染入口调用——settings 缺席 = 纯快照/默认读数，零预取） */
function roundLimitOf(settings?: Pick<ForgeSettingsService, "get">): number {
  if (settings !== undefined) {
    void settings
      .get()
      .then((value) => {
        ROUND_LIMIT_SNAPSHOT = value.flywheel?.reviewAutoFixRounds ?? FLYWHEEL_REVIEW_AUTO_FIX_ROUNDS_DEFAULT;
      })
      .catch(() => {
        // 读故障 fail-soft——快照保持原值，渲染不因设置读失败中断
      });
  }
  return ROUND_LIMIT_SNAPSHOT ?? FLYWHEEL_REVIEW_AUTO_FIX_ROUNDS_DEFAULT;
}

/** 兜底状态日志事件发射（fail-soft——发射缝缺席/抛错均静默，不拖垮渲染闭包） */
function emitStatusEvent(
  statusLog: LoopInjectionStatusLog | undefined,
  agentId: string,
  contextSlug: string,
  type: "loop-injection-fallback" | "loop-injection-sanitize",
  payload: LoopInjectionFallbackPayload | LoopInjectionSanitizePayload,
): void {
  if (statusLog === undefined || contextSlug === "") return;
  try {
    statusLog.emit({ ts: Date.now(), sessionId: agentId, slug: contextSlug, type, payload } as ForgePluginEvent);
  } catch {
    return;
  }
}

/**
 * 渲染出口的 loop-injection 发射（缝在场 ∧ 全文非空 ∧ 与上一次记录不同才发——空注入
 * 不记也无容器可归属；事件失败 fail-soft 静默，零诊断日志）。
 */
function emitLoopInjection(statusLog: LoopInjectionStatusLog | undefined, agentId: string, contextSlug: string, text: string): void {
  if (statusLog === undefined || text === "" || contextSlug === "" || LAST_INJECTION_TEXT.get(agentId) === text) return;
  try {
    statusLog.emit({
      ts: Date.now(),
      sessionId: agentId,
      slug: contextSlug,
      type: "loop-injection",
      payload: { text, sessionId: agentId, contextSlug },
    } as ForgePluginEvent);
  } catch {
    return;
  }
  LAST_INJECTION_TEXT.set(agentId, text);
}

/**
 * section 回调体：遍历登记双册，按「归属 / 挂起 / 接管集」投影渲染状态段（零影子状态）。
 * 资格：running 仅 owner；suspended 与 awaiting owner∪接管集。段序 = 运行中在前，
 * 挂起与等待处理按进入该状态的先后在后（挂起按 since 升序；等待处理册按转册先后）。
 * 同一会话多条命中登记各渲染一段（协作规则只在运行中场景出现、整体至多一次，先于状态段）。
 * 占位符残留段尖括号净化 + 落盘告警（loop-injection-sanitize 语义），段保留不整段丢弃。
 * 渲染失败兜底（end-of-loop-instruction 2.13）：状态段渲染抛错 → 走兜底段——仍输出标题行
 * （含容器名）与一行「状态详情不可用，用 query_task 查询」，并按 loop-injection-fallback
 * 发 warn 告警（容器、会话、错误原文）——注入段永不整段丢弃。
 */
export function renderInjection(
  agentId: string,
  registry: Pick<LoopAwaitingRegistry, "all" | "awaitingAll">,
  diag?: ForgeDiagEmitFace,
  statusLog?: LoopInjectionStatusLog,
  settings?: Pick<ForgeSettingsService, "get">,
  /** 编排链提示读缝（forge-schedule-command §8——组装方现查投影传入；缺席 = 零追加） */
  chainHintOf?: (contextSlug: string) => ChainHint | undefined,
): string {
  // S4 轮次上限渲染时点读设置（当前值语义——渲染径零 await，异步预取刷新快照见 roundLimitOf）
  const roundLimit = roundLimitOf(settings);
  const entitled = (record: LoopRecord): boolean => record.ownerSessionId === agentId || record.takeoverSessions.has(agentId);
  const active = registry.all();
  const sections: readonly { readonly record: LoopRecord; readonly phase: LoopPhase }[] = [
    ...active.filter((record) => record.suspended === undefined && entitled(record)).map((record) => ({ record, phase: "running" as const })),
    ...active
      .filter((record) => record.suspended !== undefined && entitled(record))
      .sort((a, b) => (a.suspended?.since ?? 0) - (b.suspended?.since ?? 0))
      .map((record) => ({ record, phase: "suspended" as const })),
    ...registry.awaitingAll().filter(entitled).map((record) => ({ record, phase: "awaiting" as const })),
  ];
  if (sections.length === 0) return "";
  const warn = (message: string, contextSlug: string): void => {
    emitForgeDiag(diag, { level: "warn", event: "loop-injection-sanitize", message });
    // 实际值尖括号被净化 → 同步追加 loop-injection-sanitize 状态日志（含容器与被净化的行）
    emitStatusEvent(statusLog, agentId, contextSlug, "loop-injection-sanitize", { line: message, contextSlug });
  };
  /** 单段渲染（兜底径——渲染抛错不整段丢弃：标题行 + 容器名 + 不可用提示 + fallback 告警） */
  const renderOneSection = ({ record, phase }: { readonly record: LoopRecord; readonly phase: LoopPhase }): string => {
    const contextSlug = record.source.slug;
    try {
      const chainHint = chainHintOf?.(contextSlug);
      const extras: StateSectionExtras = { roundLimit, ...(chainHint !== undefined ? { chainHint } : {}) };
      return checkPlaceholders(FORGE_TASK_LOOP_SECTION_NAME, contextSlug, renderStateSection(record, phase, extras), warn);
    } catch (error) {
      const errorText = error instanceof Error ? error.message : String(error);
      emitForgeDiag(diag, {
        level: "warn",
        event: "loop-injection-fallback",
        message:
          `[forge:task-loop] 状态段渲染抛错，走兜底输出（loop-injection-fallback）：` +
          `容器=${contextSlug} 会话=${agentId} 错误=${errorText}`,
      });
      // 渲染走兜底 → 同步追加 loop-injection-fallback 状态日志（含容器、会话与错误原文）
      emitStatusEvent(statusLog, agentId, contextSlug, "loop-injection-fallback", {
        sessionId: agentId,
        error: errorText,
        contextSlug,
      });
      return sanitizeAngleBrackets(
        `【任务循环·${PHASE_STATE_WORD[phase]}】${contextSlug}\n状态详情不可用，用 query_task 查询`,
      );
    }
  };
  const parts = sections.map(renderOneSection);
  const text = parts.filter((part) => part !== "").join("\n\n");
  // 渲染出口状态日志（end-of-loop-instruction 1.11——文本与上一次记录不同才追加 loop-injection）
  emitLoopInjection(statusLog, agentId, sections[0]!.record.source.slug, text);
  return text;
}


