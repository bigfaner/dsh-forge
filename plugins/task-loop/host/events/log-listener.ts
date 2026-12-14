// task-loop 派发日志监听器 = {slug}/dispatch.jsonl 唯一写者（派发/执行/结算事件流；任务 3.3；tech-design Interface 3 + 图 5 节点 D–H）。
// 链路：tool 执行 emit → 总线（bus.ts）→ 本监听器（标准化 → 归属判定）→ 容器维度追加落盘。
// 归属三分支（监听器归属判定——图 5 节点 E）：事件带任务 → 任务容器 slug
// （taskKey = 'slug/localId' 复合自然键前缀，与 task_records 追溯键同口径）；无任务 →
// contextSlug（no-ready-task 载荷语境；缺省回落信封 slug = 发射侧语境回声）；皆无 →
// '_pool' 兜底。标准行 slug 恒 = 归属判定产物——串联读法「slug 过滤 = 容器全程」的单源。
// 路径：{容器目录}/{slug}/dispatch.jsonl——容器目录 = {tasksHome}/{flatten}@{hash8} 经注入解析
// （workspace paths 同源；derive-dir 单源在 core，插件不复制——事件 → 工作区映射归装配方闭包）。
// 敏感度边界（Security ③ / Hard Rules）：载荷面只承载 digest（dispatchDigest）——不含凭据、
// 不含派发提示全文（loop-injection 状态日志的注入全文允许落盘，属状态面非派发提示）；
// logs = agent 面执行运营日志，UI 面状态审计 = feature_records/
// task_records（DB）——两纪律不混不重复。
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { FORGE_DISPATCH_LOG_FILE } from '@dsh-forge/lib-api/forge-dir-segments'
import {
  FORGE_PLUGIN_EVENT_TYPES,
  type ForgePluginEvent,
} from '@dsh-forge/lib-api/dto/forge'
import { consoleDiagFallback, type DiagLevel } from '@dsh-forge/lib-diag'
import { decodeJson } from '../domain/tasks/json-decode.js'
// 派发事件日志文件名单源 = contracts forge-dir-segments。
import type { ForgeEventBus } from './bus.js'

/** 兜底文件 slug（{_pool}/dispatch.jsonl——皆无归属事件的纯兜底面） */
export const FORGE_LOG_POOL_SLUG = '_pool'

type ForgeEventPayload = ForgePluginEvent['payload']
type TaskKeyPayload = Extract<ForgeEventPayload, { taskKey: string }>
type ContextSlugPayload = Extract<ForgeEventPayload, { contextSlug?: string }>

function hasTaskKeyPayload(
  payload: ForgeEventPayload,
): payload is TaskKeyPayload {
  return 'taskKey' in payload
}

function hasContextSlugPayload(
  payload: ForgeEventPayload,
): payload is ContextSlugPayload {
  return 'contextSlug' in payload
}

/** 归属三分支判定（图 5 节点 E——监听器单源；畸形输入防御性落 _pool） */
export function resolveLogSlug(event: ForgePluginEvent): string {
  const payload = event.payload
  // 分支①：事件带任务（task-claimed/spawned/submitted/worker-done 载荷恒含 taskKey）
  // → 任务容器 slug = taskKey 前缀
  if (hasTaskKeyPayload(payload)) {
    const taskKey = payload.taskKey
    if (taskKey !== '') {
      const sep = taskKey.indexOf('/')
      if (sep > 0) return taskKey.slice(0, sep)
    }
  }
  // 分支②：无任务 → contextSlug（no-ready-task 载荷）；缺省回落信封 slug（发射侧语境回声）
  if (hasContextSlugPayload(payload)) {
    const contextSlug = payload.contextSlug
    if (typeof contextSlug === 'string' && contextSlug !== '')
      return contextSlug
  }
  if (typeof event.slug === 'string' && event.slug !== '') return event.slug
  // 分支③：皆无 → _pool 兜底
  return FORGE_LOG_POOL_SLUG
}

/** 事件标准化（唯一写者的行形状锚）：slug = 归属判定产物（原始信封 slug 被判定结果
 *  覆写——行面单源）；键序 = 信封声明序 ts/sessionId/slug/type/payload（发射侧按
 *  contracts 声明序构造信封——spread 保 type↔payload 判别联合相关性）。 */
export function standardizeEvent(event: ForgePluginEvent): ForgePluginEvent {
  return { ...event, slug: resolveLogSlug(event) }
}

/** 日志文件路径（{containerDir}/{slug}/dispatch.jsonl） */
export function forgeLogFileOf(containerDir: string, slug: string): string {
  return join(containerDir, slug, FORGE_DISPATCH_LOG_FILE)
}

/** 监听器依赖（注入的 tasksHome 语境——workspace paths 同源） */
export interface ForgeLogListenerOptions {
  /** 容器库目录解析：返回 {tasksHome}/{flatten}@{hash8}（事件 → 工作区映射归装配方
   *  闭包承载——本模块零 core import，derive-dir 单源不动）。
   *  3.4 接线增补：undefined = 该事件会话未解析到容器库目录（sink.prepare 未达/
   *  解析失败）——本行静默丢弃（fail-soft），**绝不回落相对路径**（#61：守卫 =
   *  isAbsolute——'D:/...' 型盘符拼写 POSIX 下为相对路径，join 后以进程 CWD 为根
   *  写散落文件，曾致仓库根 logs/ 污染与真实盘符根树——单源机械防线） */
  resolveContainerDir(event: ForgePluginEvent): string | undefined
  /** 诊断发射缝（目录解析不出/loop-state 落盘失败告警走 diag 面——AGENTS §7 不静默；
   *  缺席 = console 按级兜底） */
  readonly diag?: (line: string, level?: DiagLevel) => void
}

/** 日志监听器（订阅面 handler 形状；attachForgeLogListener 挂总线） */
export interface ForgeLogListener {
  /** 单事件处理：标准化 → 归属判定 → JSONL 追加行落盘 */
  handle(event: ForgePluginEvent): void
}

/** 建监听器（唯写者；写径 fail-soft——日志缺席不拖垮工具执行闭包，零日志代码纪律的另一半；
 *  目录解析不出与 loop-state 落盘失败 = 诊断告警不静默，其余事件保持静默 fail-soft） */
export function createForgeLogListener(
  options: ForgeLogListenerOptions,
): ForgeLogListener {
  const warn = (line: string): void =>
    (options.diag ?? consoleDiagFallback)(line, 'warn')
  return {
    handle(event: ForgePluginEvent): void {
      try {
        const line = standardizeEvent(event)
        const containerDir = options.resolveContainerDir(event)
        // 未解析/非绝对同丢行：相对拼写 join 后以进程 CWD 为根写散落文件（#61——单源机械防线）；
        // 丢行即告警不静默（落盘前提缺席可观测——end-of-loop-instruction 1.10）
        if (typeof containerDir !== 'string' || !isAbsolute(containerDir)) {
          warn(
            `[task-loop] 事件落盘容器目录解析不出（${containerDir === undefined ? '未解析' : '非绝对路径'}）——行丢弃不落盘：slug=${line.slug} type=${event.type} session=${event.sessionId}`,
          )
          return
        }
        const file = forgeLogFileOf(containerDir, line.slug)
        mkdirSync(dirname(file), { recursive: true })
        appendFileSync(file, `${JSON.stringify(line)}\n`, 'utf8')
      } catch (cause) {
        // fail-soft 降级（本机文件面，Security ③ 同级敏感度）——发射方零感知；
        // loop-state 落盘失败告警不静默（循环状态持久化行未写必须可查——1.10 告警纪律）
        if (event.type === 'loop-state') {
          const slug = resolveLogSlug(event)
          warn(
            `[task-loop] loop-state 事件落盘失败 (${slug})：${cause instanceof Error ? cause.message : String(cause)}`,
          )
        }
      }
    },
  }
}

/** 挂接缝（AC4）：总线 → 监听器订阅；返回退订器（装配方 disposer 合并位——3.4/3.5 接线） */
export function attachForgeLogListener(
  bus: ForgeEventBus,
  options: ForgeLogListenerOptions,
): () => void {
  return bus.on(createForgeLogListener(options).handle)
}

/** 派发日志行 schema（信封 + 封闭 type 词表 + payload 对象形；载荷形状由单一写者保证）。 */
const FORGE_EVENT_ROW_SCHEMA = z.looseObject({
  ts: z.number(),
  sessionId: z.string(),
  slug: z.string(),
  type: z.enum(FORGE_PLUGIN_EVENT_TYPES),
  payload: z.looseObject({}),
})

/** JSONL 读回（串联读法载面：taskKey 过滤 → claim/spawn/submit/worker-done 会话链重组；
 *  slug 过滤 = 容器全程）。文件缺席/坏行（追加写半行、信封劣形等运营残渣）跳过不抛——读面 fail-soft。 */
export function readForgeEventLog(file: string): ForgePluginEvent[] {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const events: ForgePluginEvent[] = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    const row = decodeJson(
      line,
      FORGE_EVENT_ROW_SCHEMA,
      undefined,
      'dispatch.jsonl',
    )
    if (row !== undefined) events.push(row as ForgePluginEvent)
  }
  return events
}
