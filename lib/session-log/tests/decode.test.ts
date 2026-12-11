// @dsh-forge/lib-session-log 单测：整文件解码（手拼多帧 zstd 夹具 / 未压缩 jsonl 直读 /
// 误报帧容错）、按事件类型过滤（解析后即弃——解码 spy + 内存形态佐证）。
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  decodeSessionLog,
  filterByType,
  type SessionEvent,
} from '../src/index.js'

const event = (type: string, seq: number): SessionEvent => ({ type, seq })

/** 多帧夹具：每帧独立 zstd 压缩后首尾拼接（帧内各带全部 JSONL 行） */
function multiFrameFixture(frames: readonly string[][]): Buffer {
  return Buffer.concat(
    frames.map((lines) => zstdCompressSync(lines.join('\n') + '\n')),
  )
}

const EVENTS_A = [event('system', 1), event('message', 2)]
const EVENTS_B = [event('tool', 3), event('message', 4)]

describe('decodeSessionLog（整文件解码）', () => {
  it('多帧 zstd 拼接日志产出全部帧内事件（帧序不变）', () => {
    const raw = multiFrameFixture([
      EVENTS_A.map((e) => JSON.stringify(e)),
      EVENTS_B.map((e) => JSON.stringify(e)),
    ])
    expect(decodeSessionLog(raw)).toEqual([...EVENTS_A, ...EVENTS_B])
  })

  it('未压缩 .jsonl 直读（无 zstd 魔数，逐行解析）', () => {
    const raw = Buffer.from(
      [...EVENTS_A, ...EVENTS_B].map((e) => JSON.stringify(e)).join('\n') +
        '\n',
    )
    expect(decodeSessionLog(raw)).toEqual([...EVENTS_A, ...EVENTS_B])
  })

  it('空输入产出空列表', () => {
    expect(decodeSessionLog(Buffer.alloc(0))).toEqual([])
  })

  it('帧界魔数误报（压缩载荷内偶现字节序）跳过可解帧不中断', () => {
    // 帧 2 开头伪装魔数但载荷非 zstd——只有真帧 1 的事件产出
    const frame1 = zstdCompressSync(
      EVENTS_A.map((e) => JSON.stringify(e)).join('\n') + '\n',
    )
    const fake = Buffer.concat([
      Buffer.from([0x28, 0xb5, 0x2f, 0xfd]),
      Buffer.from('not-zstd'),
    ])
    expect(decodeSessionLog(Buffer.concat([frame1, fake]))).toEqual(EVENTS_A)
  })

  it('帧内非 JSON 行跳过', () => {
    const raw = multiFrameFixture([
      ['{broken', JSON.stringify(event('system', 1))],
    ])
    expect(decodeSessionLog(raw)).toEqual([event('system', 1)])
  })

  it('合法 JSON 但形状不符的行同样跳过', () => {
    const raw = multiFrameFixture([
      ['{"foo":1}', JSON.stringify(event('system', 1))],
    ])
    expect(decodeSessionLog(raw, { types: ['system'] })).toEqual([
      event('system', 1),
    ])
  })
})

describe('decodeSessionLog 按类型过滤', () => {
  const raw = multiFrameFixture([
    EVENTS_A.map((e) => JSON.stringify(e)),
    EVENTS_B.map((e) => JSON.stringify(e)),
  ])

  it('只返回指定类型的事件', () => {
    expect(decodeSessionLog(raw, { types: ['message'] })).toEqual([
      event('message', 2),
      event('message', 4),
    ])
  })

  it('非目标事件解析后即丢弃：全帧均被解压（spy 计数），但结果零累积非目标事件', () => {
    const framesSeen: number[] = []
    const result = decodeSessionLog(
      raw,
      { types: ['tool'] },
      {
        decompressFrame: (frame) => {
          framesSeen.push(frame.length)
          return zstdDecompressSync(frame)
        },
      },
    )
    expect(framesSeen).toHaveLength(2)
    expect(result).toEqual([event('tool', 3)])
    expect(result.every((e) => e.type === 'tool')).toBe(true)
  })

  it('types 为空数组等价于不过滤', () => {
    const all = decodeSessionLog(raw)
    expect(decodeSessionLog(raw, { types: [] })).toEqual(all)
  })
})

describe('filterByType（已解码列表过滤，口径与 decode types 一致）', () => {
  const events = [...EVENTS_A, ...EVENTS_B]

  it('命中类型保留、其余丢弃', () => {
    expect(filterByType(events, ['system', 'tool'])).toEqual([
      event('system', 1),
      event('tool', 3),
    ])
  })

  it('空类型数组原样返回（同一引用，零拷贝）', () => {
    expect(filterByType(events, [])).toBe(events)
  })
})
