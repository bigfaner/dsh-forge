// @dsh-forge/lib-session-log 单测：从尾读——自最后一帧倒序扫描，返回指定类型的最后一条
// 事件，命中即停。能红证明：注入记录被解帧序号的 spy，断言命中后不再解码更早的帧；
// 另用坏帧哨兵法辅证——更早的帧在魔数后放损坏字节，实现正确时碰不到（结果不受影响）。
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { readLastSessionEvent, type SessionEvent } from '../src/index.js'

const event = (type: string, seq: number): SessionEvent => ({ type, seq })

function frame(lines: readonly string[]): Buffer {
  return zstdCompressSync(lines.join('\n') + '\n')
}

const FRAME_1 = [event('message', 1), event('tool', 2)].map((e) =>
  JSON.stringify(e),
)
const FRAME_2 = [
  event('message', 3),
  event('message', 4),
  event('tool', 5),
].map((e) => JSON.stringify(e))

describe('readLastSessionEvent（从尾读）', () => {
  it('返回指定类型的最后一条事件（最后一帧内的最后一条命中）', () => {
    const raw = Buffer.concat([frame(FRAME_1), frame(FRAME_2)])
    expect(readLastSessionEvent(raw, 'message')).toEqual(event('message', 4))
  })

  it('最后一帧无命中时向前帧回溯，取更早帧的最后一条', () => {
    const raw = Buffer.concat([
      frame(FRAME_1),
      frame([JSON.stringify(event('system', 9))]),
    ])
    expect(readLastSessionEvent(raw, 'tool')).toEqual(event('tool', 2))
  })

  it('命中即停：命中后不再解码更早的帧（被解帧序号 spy）', () => {
    const raw = Buffer.concat([frame(FRAME_1), frame(FRAME_2)])
    const decodedFrames: number[] = []
    const result = readLastSessionEvent(raw, 'message', {
      decompressFrame: (f) => {
        decodedFrames.push(f.length)
        return zstdDecompressSync(f)
      },
    })
    expect(result).toEqual(event('message', 4))
    expect(decodedFrames).toHaveLength(1)
  })

  it('坏帧哨兵：更早的帧在魔数后放损坏字节，实现正确时碰不到、结果不受影响', () => {
    const corruptEarlier = Buffer.concat([
      Buffer.from([0x28, 0xb5, 0x2f, 0xfd]),
      Buffer.from('corrupt-payload'),
    ])
    const raw = Buffer.concat([corruptEarlier, frame(FRAME_2)])
    expect(readLastSessionEvent(raw, 'tool')).toEqual(event('tool', 5))
  })

  it('全文件无命中返回 undefined', () => {
    const raw = Buffer.concat([frame(FRAME_1), frame(FRAME_2)])
    expect(readLastSessionEvent(raw, 'absent')).toBeUndefined()
  })

  it('未压缩 .jsonl 也从尾读', () => {
    const raw = Buffer.from(
      [
        JSON.stringify(event('message', 1)),
        JSON.stringify(event('message', 2)),
      ].join('\n') + '\n',
    )
    expect(readLastSessionEvent(raw, 'message')).toEqual(event('message', 2))
  })

  it('空输入返回 undefined', () => {
    expect(readLastSessionEvent(Buffer.alloc(0), 'message')).toBeUndefined()
  })
})
