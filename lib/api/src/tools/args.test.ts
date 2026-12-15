import { describe, expect, it } from 'vitest'
import {
  optionalFraction,
  optionalString,
  optionalStringArray,
  requiredEnum,
  requiredString,
  ToolArgsError,
} from './args.js'

const TOOL = 'demo'
const VOCAB = ['alpha', 'beta'] as const

describe('optionalString', () => {
  it('absent key yields undefined', () => {
    expect(optionalString({}, 'k', TOOL)).toBeUndefined()
  })

  it('empty string is treated as absent', () => {
    expect(optionalString({ k: '' }, 'k', TOOL)).toBeUndefined()
  })

  it('rejects non-string with exact message', () => {
    expect(() => optionalString({ k: 1 }, 'k', TOOL)).toThrowError(
      new ToolArgsError('demo: k must be a string'),
    )
  })
})

describe('requiredString', () => {
  it('accepts a non-empty string', () => {
    expect(requiredString({ k: 'v' }, 'k', TOOL)).toBe('v')
  })

  it('rejects missing / empty with non-empty message', () => {
    for (const a of [{}, { k: '' }]) {
      expect(() => requiredString(a, 'k', TOOL)).toThrowError(
        new ToolArgsError('demo: k must be a non-empty string'),
      )
    }
  })

  it('rejects non-string with string message first', () => {
    expect(() => requiredString({ k: 1 }, 'k', TOOL)).toThrowError(
      new ToolArgsError('demo: k must be a string'),
    )
  })
})

describe('optionalEnum（经 requiredEnum 外显面承载——私有化后可观察径）', () => {
  it('vocabulary member passes through', () => {
    expect(requiredEnum({ k: 'beta' }, 'k', VOCAB, TOOL)).toBe('beta')
  })

  it('rejects out-of-vocabulary with exact message', () => {
    expect(() => requiredEnum({ k: 'gamma' }, 'k', VOCAB, TOOL)).toThrowError(
      new ToolArgsError('demo: k must be one of [alpha, beta]'),
    )
    expect(() => requiredEnum({ k: 1 }, 'k', VOCAB, TOOL)).toThrowError(
      new ToolArgsError('demo: k must be one of [alpha, beta]'),
    )
  })
})

describe('requiredEnum', () => {
  it('rejects missing key with vocabulary message', () => {
    expect(() => requiredEnum({}, 'k', VOCAB, TOOL)).toThrowError(
      new ToolArgsError('demo: k must be one of [alpha, beta]'),
    )
  })
})

describe('optionalStringArray', () => {
  it('absent key yields undefined, string array passes', () => {
    expect(optionalStringArray({}, 'k', TOOL)).toBeUndefined()
    expect(optionalStringArray({ k: ['a', 'b'] }, 'k', TOOL)).toEqual([
      'a',
      'b',
    ])
  })

  it('rejects non-array / empty element with exact message', () => {
    for (const v of ['x', ['a', ''], [1]]) {
      expect(() => optionalStringArray({ k: v }, 'k', TOOL)).toThrowError(
        new ToolArgsError('demo: k must be an array of non-empty strings'),
      )
    }
  })
})

describe('optionalFraction', () => {
  it('absent key yields undefined, 0 and 1 pass', () => {
    expect(optionalFraction({}, 'k', TOOL)).toBeUndefined()
    expect(optionalFraction({ k: 0 }, 'k', TOOL)).toBe(0)
    expect(optionalFraction({ k: 1 }, 'k', TOOL)).toBe(1)
    expect(optionalFraction({ k: 0.5 }, 'k', TOOL)).toBe(0.5)
  })

  it('rejects out-of-range / non-number with exact message', () => {
    for (const v of [-0.1, 1.1, 'x', NaN, Infinity]) {
      expect(() => optionalFraction({ k: v }, 'k', TOOL)).toThrowError(
        new ToolArgsError('demo: k must be a number between 0 and 1'),
      )
    }
  })
})
