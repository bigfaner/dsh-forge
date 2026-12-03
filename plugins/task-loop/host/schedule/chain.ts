// schedule/chain.ts · 派发编排两道门（forge-schedule-command 架构设计 §4/§7）：
// 门判定纯函数 + 回执 guidance 单源 + createChainGate 工厂——dispatch_task 在
// driver.start 之前消费（挂起 resume 续接 / 等待处理登记重开两条既有径在门之前
// 放行；既有 ownerSingleActiveRejection 一会话一循环守卫不动，其拒绝不进任何
// 失败计数）。
// 门语义：
//   门①（编排门）：链 open 时只放行当前链头——head = slugs 中尚无 retro-done 的
//       第一个（chainHeadOf 推导）；非链头即拒，回执指明当前链头。
//   门②（收口门）：链头的直接后继（下一节点）在上一节点尚无 retro-done 检查点时
//       拒，回执说明上一节点尚未收口（head 推导已收口的链头免检——其前节点必已
//       带 retro-done）。
// 门只读（投影 + 检查点现查）零写入；读缝缺席（投影句柄未就绪 / 检查点读面缺席）
// = 门整体关闭（行为零变化）；查询异常 fail-soft（warn 留痕 + 该 slug 视同无标记，
// 不阻派发）。拒绝路径发 §7 编排门拒绝诊断（event 'forge-schedule'，warn，带
// chainId / 容器 / 原因）。
import {
  appendForgeScheduleEvent,
  chainHeadOf,
  type ForgeScheduleState,
} from "./projection.js";
import type { HandoffSessionFace } from "../progress/index.js";
import { emitForgeDiag, type ForgeDiagEmitFace, type ForgeDiagPayload } from "../faces.js";

/** 检查点读面窄面（真实域服务签名镜像——listCheckpoints 标记过滤，questions.ts 同形） */
export interface ChainGateCheckpointsFace {
  listCheckpoints(q: {
    readonly projectKey: string;
    readonly slug: string;
    readonly marks?: readonly string[];
  }): Promise<readonly unknown[]>;
}

/** 门判定入参（dispatch_task run 现场可得：会话锚 + 会话 id + 项目键 + 容器 slug） */
export interface ChainGateInput {
  /** 会话锚（官方投影 stateOf(session)——exec.agent.session 鸭子读） */
  readonly session: unknown;
  /** 会话 id（诊断载荷 sessionId） */
  readonly sessionId?: string;
  readonly projectKey: string;
  readonly slug: string;
}

/** 门判定（ok: true = 放行；ok: false = 拒——code/message/guidance 自解释） */
export type ChainGateVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: "not-head" | "prev-not-retro-done";
      /** 链 id（诊断载荷；open 态判定拒必携带） */
      readonly chainId?: string;
      readonly message: string;
      readonly guidance: readonly string[];
    };

/** dispatch_task 消费的门面（deps 注入，缺席 = 门关闭——行为零变化） */
export type ChainGateFace = (input: ChainGateInput) => Promise<ChainGateVerdict>;

// ─────────────────────────── 回执 guidance 单源（逐字断言锚） ───────────────────────────

/** 门① guidance（rejectionOf 补 "- " 前缀后的逐字文案） */
export function chainNotHeadGuidance(head: string): string {
  return `该容器不是当前编排链头（链头 ${head}）——编排推进中，请等待链头完成或 /forge-schedule stop 停止编排`;
}

/** 门② guidance（rejectionOf 补 "- " 前缀后的逐字文案） */
export function chainPrevNotRetroDoneGuidance(prev: string): string {
  return `上一节点 ${prev} 的 retro-done 检查点不在场——收口三段完成后编排会自动推进`;
}

// ─────────────────────────── 门判定纯函数（单测锚） ───────────────────────────

/**
 * 门判定本体（纯函数）：链 open 为假 = 无进行中编排恒过；head 缺席（全部节点已带
 * retro-done，编排结束推导）恒过；slug = 链头放行；slug = 链头直接后继走门②（上一
 * 节点无 retro-done 即拒）；其余非链头 slug 走门①（回执指明当前链头）。
 * completionMarks = 编排清单内各 slug 的 retro-done 在场集（消费点现查后传入）。
 */
export function chainGateVerdictOf(input: {
  readonly state: ForgeScheduleState;
  readonly slug: string;
  readonly completionMarks: ReadonlySet<string>;
}): ChainGateVerdict {
  const { state, slug, completionMarks } = input;
  const { head, open } = chainHeadOf(state, (s) => completionMarks.has(s));
  if (!open || head === null) return { ok: true };
  if (slug === head) return { ok: true };
  const headIndex = state.slugs.indexOf(head);
  const slugIndex = state.slugs.indexOf(slug);
  if (slugIndex === headIndex + 1) {
    const prev = state.slugs[headIndex]!;
    if (!completionMarks.has(prev)) {
      return {
        ok: false,
        code: "prev-not-retro-done",
        ...(state.chainId !== null ? { chainId: state.chainId } : {}),
        message: `派发拒绝：上一节点 ${prev} 的 retro-done 检查点不在场，下一节点 ${slug} 尚不能启动`,
        guidance: [chainPrevNotRetroDoneGuidance(prev)],
      };
    }
  }
  return {
    ok: false,
    code: "not-head",
    ...(state.chainId !== null ? { chainId: state.chainId } : {}),
    message: `派发拒绝：${slug} 不是当前编排链头（链头 ${head}）`,
    guidance: [chainNotHeadGuidance(head)],
  };
}

// ─────────────────────────── 门工厂（读缝注入——装配闭包组装） ───────────────────────────

export interface ChainGateDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；缺席 = 门关闭） */
  readonly chainOf: () => { stateOf(session: unknown): ForgeScheduleState } | undefined;
  /** 检查点读面缝（缺席 = 门关闭） */
  readonly checkpointsOf: () => ChainGateCheckpointsFace | undefined;
  /** 诊断发射缝（拒绝路径 warn 留痕；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace;
}

/**
 * 门工厂：注入投影句柄读缝 + 检查点读面 + 诊断面 → dispatch_task 消费的 chainGate。
 * 每次调用现查投影与检查点（无影子状态）；检查点查询逐 slug 失败 fail-soft（warn
 * 留痕 + 视同无标记）。拒绝路径发编排门拒绝诊断（§7——event 'forge-schedule'，
 * warn，载荷带 chainId / slug / projectId / sessionId）。
 */
export function createChainGate(deps: ChainGateDeps): ChainGateFace {
  return async (input: ChainGateInput): Promise<ChainGateVerdict> => {
    const handle = deps.chainOf();
    if (handle === undefined) return { ok: true };
    let state: ForgeScheduleState;
    try {
      state = handle.stateOf(input.session);
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: "warn",
        event: "forge-schedule",
        message: `编排门投影读缝异常——门对本派发放行（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      });
      return { ok: true };
    }
    const checkpoints = deps.checkpointsOf();
    if (checkpoints === undefined || typeof checkpoints.listCheckpoints !== "function") return { ok: true };
    const completionMarks = new Set<string>();
    for (const slug of state.slugs) {
      try {
        const rows = await checkpoints.listCheckpoints({ projectKey: input.projectKey, slug, marks: ["retro-done"] });
        if (rows.length > 0) completionMarks.add(slug);
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: "warn",
          event: "forge-schedule",
          message: `编排门检查点查询异常（slug=${slug} 视同无标记，fail-soft 不阻派发）：${cause instanceof Error ? cause.message : String(cause)}`,
          ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        });
      }
    }
    const verdict = chainGateVerdictOf({ state, slug: input.slug, completionMarks });
    if (!verdict.ok) {
      const payload: ForgeDiagPayload = {
        level: "warn",
        event: "forge-schedule",
        message: `派发被编排门拒绝（${verdict.code}）：${verdict.message}`,
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        ...(verdict.chainId !== undefined ? { chainId: verdict.chainId } : {}),
        slug: input.slug,
        projectId: input.projectKey,
      };
      emitForgeDiag(deps.diag, payload);
    }
    return verdict;
  };
}

// ─────────────────────────── 异常停链统一出口（§6 stopChain） ───────────────────────────

/** 循环异常结束原因（driver 三触发点 + 重建径 timeout/halt 重建的 restart-unresumable——§6 接线点③） */
export type LoopAbnormalEndReason = "timeout" | "halted" | "loop-stopped-by-user" | "restart-unresumable";

/** 循环异常结束通报（driver onLoopAbnormalEnd 消费入参——driver 域零编排知识，只通报） */
export interface LoopAbnormalEndInfo {
  /** 异常结束的容器（应为当前链头） */
  readonly slug: string;
  readonly reason: LoopAbnormalEndReason;
  /** owner 会话 id（诊断载荷 sessionId） */
  readonly ownerSessionId: string;
  /** 项目键（检查点现查取数） */
  readonly projectKey: string;
}

export interface StopChainDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；缺席 = 零停链） */
  readonly chainOf: () => { stateOf(session: unknown): ForgeScheduleState } | undefined;
  /** 会话锚读缝（链创建时捕获的 owner 会话引用——stateOf 强制会话参数；缺席 = 零停链） */
  readonly sessionAnchorOf: () => unknown;
  /** 检查点读面缝（最后节点 retro-done 在场判定的取数源；缺席 = warn 后零停链） */
  readonly checkpointsOf: () => ChainGateCheckpointsFace | undefined;
  /** 诊断发射缝（链停下 info / 写失败 warn；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace;
  /**
   * 链头门（§6 接线点③ 重建径专用——触发条件「该容器是当前链头」）：true 时异常结束
   * 容器不是当前链头（slugs 中尚无 retro-done 的第一个）即零停链。缺省 false——driver
   * 三触发点径行为零变化（运行中的循环恒为链头，无需复检）。
   */
  readonly headOnly?: boolean;
}

/** 停链出口（driver onLoopAbnormalEnd 装配闭包组装产物——fire-and-forget，内部 fail-soft 全包） */
export type StopChainFace = (info: LoopAbnormalEndInfo) => Promise<void>;

/**
 * 统一出口 stopChain（架构设计 §6——幂等停链，每次调用现查投影与检查点，无本地影子状态）：
 *   1. 投影读缝现查：链 open 为假（已写 stopped / 无编排）→ no-op（不重复写）；
 *   2. 异常结束容器不在编排 slugs 内 → no-op（非编排循环零触碰——正常跑完与挂起不接线）；
 *   3. slugs 最后一个节点的 retro-done 检查点在场 → 按编排结束处理，不写 stopped；
 *   4. 否则写 action=stopped 编排事件（appendForgeScheduleEvent 单点——写失败 warn 留痕
 *      不重试）+ 链停下 info 诊断。
 * 检查点查询故障 fail-soft 视同无标记 → 照写 stopped（宁可停链不可静默锁链——投影折叠
 * 对重复 stopped 幂等，误写的代价小于链永久 open 锁死单活门）。
 * 全程 fail-soft：抛错不外溢（driver 侧 fire-and-forget，零循环正确性依赖）。
 */
export function createStopChain(deps: StopChainDeps): StopChainFace {
  let warnedSeamMissing = false;
  const warnOnce = (message: string): void => {
    if (warnedSeamMissing) return;
    warnedSeamMissing = true;
    emitForgeDiag(deps.diag, { level: "warn", event: "forge-schedule", message });
  };
  return async (info: LoopAbnormalEndInfo): Promise<void> => {
    try {
      const handle = deps.chainOf();
      if (handle === undefined) {
        warnOnce("停链出口：投影句柄未就绪/缝缺席——本异常结束零停链（warn 一次）");
        return;
      }
      const session = deps.sessionAnchorOf();
      if (session === undefined) {
        warnOnce("停链出口：链 owner 会话锚缺席（未建链）——本异常结束零停链（warn 一次）");
        return;
      }
      let state: ForgeScheduleState;
      try {
        state = handle.stateOf(session);
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: "warn",
          event: "forge-schedule",
          message: `停链出口投影读取异常——本异常结束零停链（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        });
        return;
      }
      if (!state.open) return; // 已写 stopped / 无编排——不重复写（幂等由投影状态承载）
      if (!state.slugs.includes(info.slug)) return; // 非编排容器——零触碰
      const chainId = state.chainId;
      if (chainId === null) return;
      const checkpoints = deps.checkpointsOf();
      if (checkpoints === undefined || typeof checkpoints.listCheckpoints !== "function") {
        warnOnce("停链出口：检查点读面缺席——无法判最后节点 retro-done，零停链（warn 一次）");
        return;
      }
      const last = state.slugs[state.slugs.length - 1];
      if (last === undefined) return;
      let lastDone = false;
      if (deps.headOnly === true) {
        // 链头门（重建径 §6③——触发条件「该容器是当前链头」）：逐节点现查 retro-done
        // 推导当前链头，异常结束容器不是链头即零停链；head === null（全部节点已带
        // retro-done）= 编排结束推导，同样不写 stopped。
        const completionMarks = new Set<string>();
        for (const slug of state.slugs) {
          try {
            const rows = await checkpoints.listCheckpoints({ projectKey: info.projectKey, slug, marks: ["retro-done"] });
            if (rows.length > 0) completionMarks.add(slug);
          } catch (cause) {
            emitForgeDiag(deps.diag, {
              level: "warn",
              event: "forge-schedule",
              message: `停链出口检查点查询异常（slug=${slug} 视同无标记——宁可停链不可静默锁链）：${cause instanceof Error ? cause.message : String(cause)}`,
            });
          }
        }
        const { head } = chainHeadOf(state, (slug) => completionMarks.has(slug));
        if (head !== info.slug) return; // 非当前链头（含 head=null 全收口推导）——零停链
        lastDone = false; // head 在场 = 链未结束（全收口已在上行返回）
      } else {
        try {
          const rows = await checkpoints.listCheckpoints({ projectKey: info.projectKey, slug: last, marks: ["retro-done"] });
          lastDone = rows.length > 0;
        } catch (cause) {
          emitForgeDiag(deps.diag, {
            level: "warn",
            event: "forge-schedule",
            message: `停链出口检查点查询异常（slug=${last} 视同无标记——宁可停链不可静默锁链）：${cause instanceof Error ? cause.message : String(cause)}`,
          });
        }
      }
      if (lastDone) return; // 最后节点 retro-done 在场——按编排结束处理，不写 stopped
      appendForgeScheduleEvent(
        session as HandoffSessionFace,
        { action: "stopped", chainId, slugs: state.slugs, reason: info.reason },
        deps.diag,
      );
      const payload: ForgeDiagPayload = {
        level: "info",
        event: "forge-schedule",
        message: `编排链停下（reason=${info.reason}，chainId=${chainId}，节点 ${state.slugs.join(" → ")}）——链头 ${info.slug} 的任务循环异常结束`,
        sessionId: info.ownerSessionId,
        chainId,
        slug: info.slug,
        projectId: info.projectKey,
      };
      emitForgeDiag(deps.diag, payload);
    } catch (cause) {
      // fail-soft 全包：停链抛错不外溢（fire-and-forget 消费面）
      emitForgeDiag(deps.diag, {
        level: "warn",
        event: "forge-schedule",
        message: `停链出口异常（fail-soft 不外溢）：${cause instanceof Error ? cause.message : String(cause)}`,
      });
    }
  };
}

// ─────────────────────────── retro-done 写点编排判定（§5 检查点钩子本体） ───────────────────────────

/** 判定入参切片（CheckpointRow 消费子面——判据只需 slug + projectKey） */
export interface RetroDoneRowSlice {
  readonly slug: string;
  readonly projectKey: string;
}

export interface RetroDoneJudgeDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；句柄未就绪/缝缺席 = warn 一次后静默） */
  readonly chainOf: () => { stateOf(session: unknown): ForgeScheduleState } | undefined;
  /** 会话锚读缝（建链时捕获的 owner 会话引用——stateOf 强制会话参数） */
  readonly sessionAnchorOf: () => unknown;
  /** 检查点读面缝（链头现查「尚无 retro-done」的判定输入；缺席 = warn 一次后静默） */
  readonly checkpointsOf: () => ChainGateCheckpointsFace | undefined;
  /** 诊断发射缝（留痕与 fail-soft warn；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace;
}

/** retro-done 写点判定钩子（service onCheckpointAppended 消费面——同步返回，内部 fail-soft 全包） */
export type RetroDoneJudge = (row: RetroDoneRowSlice) => void;

/**
 * 判定本体（架构设计 §5 judgeRetroDone，fail-soft 全包——抛错不外溢出 appendCheckpoint）：
 *   1. 投影读缝现查：chain.open 为假 → 返回（无未结束编排）；
 *   2. 容器（row.slug）不是（记录时点的）当前链头 → 返回（只对链头生效）——判据：本行
 *      落库后链头恰推进到本容器的直接后继（或推空 = 最后节点）；链已推进后的迟到判定
 *      链头不在直接后继位，零动作；
 *   3. 链头 = 最后节点（本行落库后 head = null）→ 编排结束：不写事件（推导收口，
 *      spec 明文），info 诊断留痕；
 *   4. 否则（链头是中间节点）→ info 诊断「链头已收口，待下一派发」后零动作——链头前移
 *      由下一次 dispatch_task 经编排门（§4）自然兑现，本钩子只判不改（不写事件、不启动
 *      循环、不转移任务）。
 * 投影与检查点每次现查不缓存（承重用例 6——链推进后迟到的旧链头判定按非链头静默返回）；
 * 读缝缺席（句柄未就绪/会话锚缺席/检查点读面缺席）= warn 一次后静默（不刷屏）。
 */
export function createRetroDoneJudge(deps: RetroDoneJudgeDeps): RetroDoneJudge {
  let warnedSeamMissing = false;
  const warnOnce = (message: string): void => {
    if (warnedSeamMissing) return;
    warnedSeamMissing = true;
    emitForgeDiag(deps.diag, { level: "warn", event: "forge-schedule", message });
  };
  return (row: RetroDoneRowSlice): void => {
    void (async (): Promise<void> => {
      try {
        const handle = deps.chainOf();
        if (handle === undefined) {
          warnOnce("retro-done 编排判定：投影句柄未就绪/缝缺席——本写点零判定（warn 一次）");
          return;
        }
        const session = deps.sessionAnchorOf();
        if (session === undefined) {
          warnOnce("retro-done 编排判定：链 owner 会话锚缺席（未建链）——本写点零判定（warn 一次）");
          return;
        }
        let state: ForgeScheduleState;
        try {
          state = handle.stateOf(session);
        } catch (cause) {
          emitForgeDiag(deps.diag, {
            level: "warn",
            event: "forge-schedule",
            message: `retro-done 编排判定投影读取异常——本写点零判定（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
          });
          return;
        }
        if (!state.open) return;
        if (!state.slugs.includes(row.slug)) return;
        const checkpoints = deps.checkpointsOf();
        if (checkpoints === undefined || typeof checkpoints.listCheckpoints !== "function") {
          warnOnce("retro-done 编排判定：检查点读面缺席——本写点零判定（warn 一次）");
          return;
        }
        const completionMarks = new Set<string>();
        for (const slug of state.slugs) {
          try {
            const rows = await checkpoints.listCheckpoints({ projectKey: row.projectKey, slug, marks: ["retro-done"] });
            if (rows.length > 0) completionMarks.add(slug);
          } catch (cause) {
            emitForgeDiag(deps.diag, {
              level: "warn",
              event: "forge-schedule",
              message: `retro-done 编排判定检查点查询异常（slug=${slug} 视同无标记，fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
            });
          }
        }
        const { head, open } = chainHeadOf(state, (slug) => completionMarks.has(slug));
        if (!open) return;
        // 「容器是（记录时点的）当前链头」判据：本行落库后链头恰推进到本容器的直接后继
        // （或推空 = 本容器是最后节点）。钩子只在本行写点被触发——若链头不在本容器的直接
        // 后继位（含迟到/链已推进），说明本行不是链头收口写点，零动作（承重用例 6——
        // 现查不缓存，链推进后的迟到旧链头判定不误触发）。
        const index = state.slugs.indexOf(row.slug);
        if (index < 0) return;
        const successor = state.slugs[index + 1] ?? null;
        if (head !== successor) return;
        if (successor === null) {
          // 链头 = 最后节点：全部节点已带 retro-done → 编排结束（推导收口，不写事件）
          const payload: ForgeDiagPayload = {
            level: "info",
            event: "forge-schedule",
            message: `编排结束：最后节点 ${row.slug} 的 retro-done 在场（chainId=${state.chainId ?? "-"}，推导收口不写事件）——向用户发编排总结`,
            ...(state.chainId !== null ? { chainId: state.chainId } : {}),
            slug: row.slug,
            projectId: row.projectKey,
          };
          emitForgeDiag(deps.diag, payload);
          return;
        }
        // 链头是中间节点：推进由下一次 dispatch_task 链头径兑现——本钩子零动作 + info 留痕
        const advance: ForgeDiagPayload = {
          level: "info",
          event: "forge-schedule",
          message: `链头 ${row.slug} 已收口（retro-done 在场，chainId=${state.chainId ?? "-"}），待下一派发推进`,
          ...(state.chainId !== null ? { chainId: state.chainId } : {}),
          slug: row.slug,
          projectId: row.projectKey,
        };
        emitForgeDiag(deps.diag, advance);
      } catch (cause) {
        // fail-soft 全包：钩子抛错不外溢出 appendCheckpoint
        emitForgeDiag(deps.diag, {
          level: "warn",
          event: "forge-schedule",
          message: `retro-done 编排判定异常——检查点写入语义不受影响（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        });
      }
    })();
  };
}
