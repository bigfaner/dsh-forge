// 事件发射面（任务 3.4；tech-design Interface 3 + 图 5 节点 A/B）：tool 执行只经本 sink
// emit 事件（零日志代码纪律——落盘归监听器唯一写者）；sink 同时承载「事件 → 工作区」
// 映射闭包（3.3 装配方职责移交 3.4）：tool 执行点持有会话 cwd（官方 session.header.cwd），
// prepare 先行解析并按 sessionId 记忆容器库目录（{tasksHome}/{flatten}@{hash8}——经注入
// resolveDir 闭包调用 core deriveTaskStoreDir 单源，插件不复制派生逻辑）；监听器
// resolveContainerDir 经 dirOf 消费同一记忆。失败语义：解析失败/缺席 = 不记忆（监听器
// fail-soft 丢行——日志缺席不拖垮工具执行闭包）；emit 面零吞（bus 信封守卫 fail-loud）。
// 时间戳单源 Date.now()（信封 ts epoch 毫秒）。
import type { ForgePluginEvent } from "@dsh-forge/lib-api/dto/forge";
import type { ForgeEventBus } from "./bus.js";
import type { ForgeToolFailure } from "@dsh-forge/lib-api/tools/format";
import type { ToolSessionContext } from "../tools/session.js";

/** sink 依赖（bus = 3.3 装配单例；resolveDir = core deriveTaskStoreDir 包装闭包） */
export interface ForgeEventSinkDeps {
  readonly bus: ForgeEventBus;
  /** cwd → 容器库目录（core 单源派生；异常/缺席 = undefined——fail-soft 不记忆） */
  resolveDir(workspaceDir: string): Promise<string | undefined>;
}

/**
 * tool 面事件发射器（emit 直通总线 + 会话目录记忆）。
 * prepare 契约：每次 tool 执行的首个 emit 前 await（首调解析后记忆，后续 no-op）；
 * 同会话后续事件（含 worker 会话自身 emit——子会话继承父工作目录）命中记忆。
 */
export interface ForgeEventSink {
  /** 发射（bus 直通——信封守卫 fail-loud 由总线承担） */
  emit(event: ForgePluginEvent): void;
  /** 记忆会话 → 容器库目录（幂等；cwd 缺席 = fail-loud 缺少项目主检出，解析失败 = 不记忆） */
  prepare(session: ToolSessionContext): Promise<void>;
  /**
   * 直记会话 → 容器库目录（宿主派发循环径——循环不经 tool 执行点，prepare 的 cwd 缝
   * 不可达；装配面在循环启动时点以 projectId 反解容器库目录直记，<slug>/dispatch.jsonl
   * 里程碑不断流。幂等——已记忆会话不覆写，tool 径 prepare 语义优先。）
   */
  remember(sessionId: string, dir: string): void;
  /** 监听器消费面：sessionId → 容器库目录（未知 = undefined——fail-soft 丢行） */
  dirOf(sessionId: string): string | undefined;
}

/** 建事件发射器（装配单例——与 bus 同生命周期） */
export function createForgeEventSink(deps: ForgeEventSinkDeps): ForgeEventSink {
  const dirs = new Map<string, string>();
  return {
    emit(event): void {
      deps.bus.emit(event);
    },
    async prepare(session): Promise<void> {
      if (session.sessionId === "" || dirs.has(session.sessionId)) return;
      // 会话目录缺席 = fail-loud（forge-dirs-unification §2.6——不静默：缺少项目主检出，
      // 无法派生 project.runtime_dir）；resolveDir 其余解析异常仍 fail-soft 丢行。
      if (session.cwd === undefined || session.cwd.trim() === "") {
        throw new Error("forge 事件 sink：会话目录缺席——缺少项目主检出，无法解析 project.runtime_dir");
      }
      try {
        const dir = await deps.resolveDir(session.cwd);
        if (dir !== undefined && dir !== "") dirs.set(session.sessionId, dir);
      } catch {
        // fail-soft：目录解析失败仅丢该会话日志落位，不影响工具执行
      }
    },
    dirOf(sessionId): string | undefined {
      return dirs.get(sessionId);
    },
    remember(sessionId, dir): void {
      if (sessionId === "" || dir === "" || dirs.has(sessionId)) return;
      dirs.set(sessionId, dir);
    },
  };
}

/**
 * tool-error 事件发射（全 tool 面共用——callToolFace 捕获 typed 错误时经回调触达）。
 * sessionId 空串守卫：无 agent 会话上下文的调用不 emit（信封恒有 sessionId——bus 守卫
 * fail-loud 会拒绝空串；宁可零事件不可断工具）。sink 缺席（旧装配/单测桩）= 零事件降级。
 */
export function emitToolError(
  sink: ForgeEventSink | undefined,
  sessionId: string,
  slug: string,
  verb: string,
  failure: ForgeToolFailure,
): void {
  if (sink === undefined || sessionId === "" || slug === "") return;
  sink.emit({
    ts: Date.now(),
    sessionId,
    slug,
    type: "tool-error",
    payload: { verb, code: failure.code, message: failure.message },
  });
}

/** tool-error 归属 slug 的防御性提取（args 形状未定——typed 错误可能先于参数收窄；
 *  容器语义 slug 化：参数键 = slug 单键，source_kind/source_slug 判别词退役） */
export function slugOfToolArgs(args: unknown): string {
  if (typeof args !== "object" || args === null) return "_pool";
  const slug = (args as { slug?: unknown }).slug;
  if (typeof slug === "string" && slug !== "") return slug;
  return "_pool";
}
