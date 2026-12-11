// @dsh-forge/lib-session-log —— 会话日志读取基元：整文件解码为事件列表、按事件类型
// 过滤。官方日志落盘为 session.v4.jsonl.zstd（多个 zstd 帧首尾拼接——整文件一次解压
// 只得到首帧，须按帧魔数 28 B5 2F FD 逐帧解），兼容未压缩 .jsonl。解压缝可注入，
// 供测试计数与命中即停类扩展。
import { zstdDecompressSync } from 'node:zlib'
import { z } from 'zod'

/** dsh 会话事件（官方日志 JSONL 行的宽松超集形状） */
export interface SessionEvent {
  readonly type: string
  readonly seq?: number
  readonly data?: {
    readonly name?: string
    readonly arguments?: string
    readonly kind?: string
    readonly text?: string
    readonly message?: {
      readonly content?: readonly {
        readonly type?: string
        readonly text?: string
      }[]
    }
  }
}

const sessionEventSchema: z.ZodType<SessionEvent> = z.object({
  type: z.string(),
  seq: z.number().optional(),
  data: z
    .object({
      name: z.string().optional(),
      arguments: z.string().optional(),
      kind: z.string().optional(),
      text: z.string().optional(),
      message: z
        .object({
          content: z
            .array(
              z.object({
                type: z.string().optional(),
                text: z.string().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
})

/** JSONL 行解析：非 JSON 行与形状不符行同样返回 undefined（跳过） */
function parseSessionEventLine(line: string): SessionEvent | undefined {
  try {
    const parsed = sessionEventSchema.safeParse(JSON.parse(line))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

/** 解码选项：types 为空/缺省保留全部事件；指定时非目标事件在解析后即丢弃 */
export interface DecodeSessionLogOptions {
  readonly types?: readonly string[]
}

/** 可注入缝：单帧 zstd 解压（默认实现 = node:zlib zstdDecompressSync） */
export interface SessionLogDecoderDeps {
  readonly decompressFrame: (frame: Buffer) => Buffer
}

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

const defaultDeps: SessionLogDecoderDeps = {
  decompressFrame: (frame) => zstdDecompressSync(frame),
}

const isZstdFrameStart = (buf: Buffer, offset: number): boolean =>
  offset + ZSTD_MAGIC.length <= buf.length &&
  buf.subarray(offset, offset + ZSTD_MAGIC.length).equals(ZSTD_MAGIC)

/** 帧界扫描：全部 zstd 魔数出现位（压缩载荷内偶现字节序也计入，解压失败帧跳过） */
function frameBounds(raw: Buffer): readonly [number, number][] {
  const starts: number[] = []
  for (let i = 0; i + ZSTD_MAGIC.length <= raw.length; i++) {
    if (isZstdFrameStart(raw, i)) starts.push(i)
  }
  starts.push(raw.length)
  return starts
    .slice(0, -1)
    .map((start, i): [number, number] => [start, starts[i + 1]!])
}

function parseJsonlLines(
  text: string,
  accept: (event: SessionEvent) => boolean,
): SessionEvent[] {
  const events: SessionEvent[] = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    const event = parseSessionEventLine(line)
    if (event !== undefined && accept(event)) events.push(event)
  }
  return events
}

/**
 * 整文件解码 session[.vN].jsonl[.zstd]：
 * - 内容嗅探定形态——首 4 字节为 zstd 魔数按逐帧拼接解压，否则按未压缩 JSONL 直读；
 * - 指定 types 时非目标事件解析后即丢弃，不累积全量列表再筛。
 */
export function decodeSessionLog(
  raw: Buffer,
  options: DecodeSessionLogOptions = {},
  deps: SessionLogDecoderDeps = defaultDeps,
): readonly SessionEvent[] {
  const { types } = options
  const accept =
    types === undefined || types.length === 0
      ? () => true
      : (event: SessionEvent) => types.includes(event.type)

  if (!isZstdFrameStart(raw, 0))
    return parseJsonlLines(raw.toString('utf8'), accept)

  const events: SessionEvent[] = []
  for (const [start, end] of frameBounds(raw)) {
    try {
      const text = deps
        .decompressFrame(raw.subarray(start, end))
        .toString('utf8')
      events.push(...parseJsonlLines(text, accept))
    } catch {
      // magic 误报帧跳过——事件面以可解帧为准
    }
  }
  return events
}

/** 单帧文本中指定类型的最后一条事件（帧内行序即事件序，倒序行扫描取首个命中） */
function lastMatchInFrame(
  text: string,
  type: string,
): SessionEvent | undefined {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (line === '') continue
    const event = parseSessionEventLine(line)
    if (event !== undefined && event.type === type) return event
  }
  return undefined
}

/**
 * 从尾读：自最后一帧倒序扫描，返回指定类型的最后一条事件，命中即停——
 * 命中帧之后的更早帧不再解码。未压缩 .jsonl 与压缩形态同语义。
 */
export function readLastSessionEvent(
  raw: Buffer,
  type: string,
  deps: SessionLogDecoderDeps = defaultDeps,
): SessionEvent | undefined {
  if (!isZstdFrameStart(raw, 0))
    return lastMatchInFrame(raw.toString('utf8'), type)

  const bounds = frameBounds(raw)
  for (let i = bounds.length - 1; i >= 0; i--) {
    const [start, end] = bounds[i]!
    try {
      const text = deps
        .decompressFrame(raw.subarray(start, end))
        .toString('utf8')
      const event = lastMatchInFrame(text, type)
      if (event !== undefined) return event
    } catch {
      // magic 误报帧跳过——事件面以可解帧为准
    }
  }
  return undefined
}

/** 已解码事件列表的按类型过滤（与 decodeSessionLog 的 types 口径一致） */
export function filterByType(
  events: readonly SessionEvent[],
  types: readonly string[],
): readonly SessionEvent[] {
  if (types.length === 0) return events
  return events.filter((event) => types.includes(event.type))
}
