import { describe, expect, it } from 'vitest'
import { asRecord } from './as-record.js'

describe('asRecord（对象窄化）', () => {
  it('普通对象 → 原样返回', () => {
    const value = { a: 1 }
    expect(asRecord(value)).toBe(value)
    expect(asRecord({ a: 1 })).toEqual({ a: 1 })
  })

  it('数组 → 原样返回', () => {
    const rows = [1, 2]
    expect(asRecord(rows)).toBe(rows)
  })

  it('null → undefined', () => {
    expect(asRecord(null)).toBeUndefined()
  })

  it('原始值 → undefined', () => {
    expect(asRecord(42)).toBeUndefined()
    expect(asRecord('raw')).toBeUndefined()
    expect(asRecord(false)).toBeUndefined()
  })
})
