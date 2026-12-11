import { describe, expect, it } from 'vitest'
import {
  optionalBoolean,
  optionalEnum,
  optionalFraction,
  optionalNonNegativeInteger,
  optionalPair,
  optionalPositiveInteger,
  optionalString,
  optionalStringArray,
  requireArgsObject,
  requiredEnum,
  requiredString,
  ToolArgsError,
} from './args.js'

const TOOL = 'demo'
const VOCAB = ['alpha', 'beta'] as const

describe('requireArgsObject', () => {
  it('accepts an object root', () => {
    expect(requireArgsObject({ a: 1 }, TOOL)).toEqual({ a: 1 })
  })

  it('rejects non-object roots with ToolArgsError', () => {
    for (const bad of [null, undefined, 42, 'x', true]) {
      expect(() => requireArgsObject(bad, TOOL)).toThrowError(ToolArgsError)
      try {
        requireArgsObject(bad, TOOL)
        expect.unreachable()
      } catch (e) {
        const err = e as ToolArgsError
        expect(err.code).toBe('ERR_TOOL_ARGS_INVALID')
        expect(err.message).toBe('demo: arguments must be an object')
      }
    }
  })
})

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

describe('optionalBoolean', () => {
  it('absent key yields undefined, boolean passes', () => {
    expect(optionalBoolean({}, 'k', TOOL)).toBeUndefined()
    expect(optionalBoolean({ k: true }, 'k', TOOL)).toBe(true)
  })

  it('rejects non-boolean with exact message', () => {
    expect(() => optionalBoolean({ k: 'yes' }, 'k', TOOL)).toThrowError(
      new ToolArgsError('demo: k must be a boolean'),
    )
  })
})

describe('optionalEnum', () => {
  it('absent key yields undefined, vocabulary member passes', () => {
    expect(optionalEnum({}, 'k', VOCAB, TOOL)).toBeUndefined()
    expect(optionalEnum({ k: 'beta' }, 'k', VOCAB, TOOL)).toBe('beta')
  })

  it('rejects out-of-vocabulary with exact message', () => {
    expect(() => optionalEnum({ k: 'gamma' }, 'k', VOCAB, TOOL)).toThrowError(
      new ToolArgsError('demo: k must be one of [alpha, beta]'),
    )
    expect(() => optionalEnum({ k: 1 }, 'k', VOCAB, TOOL)).toThrowError(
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

describe('optionalNonNegativeInteger', () => {
  it('absent key yields undefined, 0 passes', () => {
    expect(optionalNonNegativeInteger({}, 'k', TOOL)).toBeUndefined()
    expect(optionalNonNegativeInteger({ k: 0 }, 'k', TOOL)).toBe(0)
  })

  it('rejects negative / fractional / non-number with exact message', () => {
    for (const v of [-1, 1.5, 'x', NaN, Infinity]) {
      expect(() =>
        optionalNonNegativeInteger({ k: v }, 'k', TOOL),
      ).toThrowError(
        new ToolArgsError('demo: k must be a non-negative integer'),
      )
    }
  })
})

describe('optionalPositiveInteger', () => {
  it('absent key yields undefined, positive integer passes', () => {
    expect(optionalPositiveInteger({}, 'k', TOOL)).toBeUndefined()
    expect(optionalPositiveInteger({ k: 3 }, 'k', TOOL)).toBe(3)
  })

  it('rejects 0 with positive message', () => {
    expect(() => optionalPositiveInteger({ k: 0 }, 'k', TOOL)).toThrowError(
      new ToolArgsError('demo: k must be a positive integer (>= 1)'),
    )
  })

  it('rejects negative / fractional / non-number with non-negative message', () => {
    for (const v of [-1, 1.5, 'x']) {
      expect(() => optionalPositiveInteger({ k: v }, 'k', TOOL)).toThrowError(
        new ToolArgsError('demo: k must be a non-negative integer'),
      )
    }
  })
})

describe('optionalPair', () => {
  it('both absent yields undefined; both given passes', () => {
    expect(optionalPair({}, 'a', 'b', TOOL)).toBeUndefined()
    expect(optionalPair({ a: 'x', b: 'y' }, 'a', 'b', TOOL)).toEqual({
      first: 'x',
      second: 'y',
    })
  })

  it('rejects half pair with exact message', () => {
    for (const a of [{ a: 'x' }, { b: 'y' }]) {
      expect(() => optionalPair(a, 'a', 'b', TOOL)).toThrowError(
        new ToolArgsError(
          'demo: a and b must be given together (both or neither)',
        ),
      )
    }
  })

  it('rejects non-string value via string message', () => {
    expect(() => optionalPair({ a: 'x', b: 1 }, 'a', 'b', TOOL)).toThrowError(
      new ToolArgsError('demo: b must be a string'),
    )
  })
})
