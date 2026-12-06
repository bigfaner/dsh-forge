// 挂起判定纯函数（spec-review-and-design 任务 2.4）：
//  - 结构 pin：turn-open.ts 的 import 面不含 cordis（读模块源码断言）；
//  - 纯函数：对相同输入恒给出相同输出（同一输入重复求值深度相等）。
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasOpenTurn, type TurnBoundary } from '../../host/collab/turn-open.js'

const moduleDir = new URL('../../host/collab/', import.meta.url)
const moduleSource = readFileSync(new URL('turn-open.ts', moduleDir), 'utf8')

const cases: readonly TurnBoundary[] = [
  { openTurnStartSeq: null },
  { openTurnStartSeq: 0 },
  { openTurnStartSeq: 1 },
  { openTurnStartSeq: Number.MAX_SAFE_INTEGER },
  { openTurnStartSeq: -1 },
]

describe('turn-open', () => {
  it('模块 import 面不含 cordis', () => {
    expect(moduleSource).not.toMatch(/from\s+["'][^"']*cordis/)
    expect(moduleSource).not.toMatch(/import\s+[^"']*["'][^"']*cordis["']/)
  })

  it.each(cases)(
    'hasOpenTurn($openTurnStartSeq) 确定性：相同输入相同输出',
    (boundary) => {
      const first = hasOpenTurn(boundary)
      const second = hasOpenTurn(boundary)
      expect(second).toBe(first)
      expect(first).toBe(boundary.openTurnStartSeq !== null)
    },
  )
})
