import { describe, expect, it } from 'vitest'
import { tailSpanOf } from './composer-span.js'

describe('tailSpanOf（composer 尾部 span 单源）', () => {
  it('空草稿：start = end = 0，draftRev 原样透传', () => {
    expect(tailSpanOf({ draft: '', draftRev: 0 })).toEqual({
      start: 0,
      end: 0,
      draftRev: 0,
    })
    expect(tailSpanOf({ draft: '', draftRev: 9, occurrences: [] })).toEqual({
      start: 0,
      end: 0,
      draftRev: 9,
    })
  })

  it('纯文本草稿（无 occurrences）：偏移 = draft.length', () => {
    expect(tailSpanOf({ draft: 'hello', draftRev: 7 })).toEqual({
      start: 5,
      end: 5,
      draftRev: 7,
    })
  })

  it('含多个 chip occurrences：13 - ((4-1)+(5-1)+(2-1)) = 5', () => {
    expect(
      tailSpanOf({
        draft: 'ab〔x〕cd〔yy〕ef',
        draftRev: 3,
        occurrences: [{ length: 4 }, { length: 5 }, { length: 2 }],
      }),
    ).toEqual({ start: 5, end: 5, draftRev: 3 })
  })

  it('畸形 occurrences：空对象/负长度/非有限长度兜底为 0 扣除', () => {
    expect(
      tailSpanOf({
        draft: 'abc',
        draftRev: 1,
        occurrences: [
          {},
          { length: 0 },
          { length: -5 },
          { length: Number.NaN },
          { length: Number.POSITIVE_INFINITY },
          { length: Number.NEGATIVE_INFINITY },
          { length: 1 },
        ],
      }),
    ).toEqual({ start: 3, end: 3, draftRev: 1 })
  })

  it('occurrences 扣减超过草稿长度时不产生负偏移语义（如实返回差值）', () => {
    expect(
      tailSpanOf({
        draft: 'ab',
        draftRev: 2,
        occurrences: [{ length: 10 }],
      }),
    ).toEqual({ start: -7, end: -7, draftRev: 2 })
  })
})
