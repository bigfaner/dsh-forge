import { describe, expect, it } from 'vitest'
import { applyMultiSelect } from './multi-select-state.js'

describe('applyMultiSelect', () => {
  it('选「全部」清空其余', () => {
    expect(applyMultiSelect(['a', 'b'], 'all', 'all')).toEqual(['all'])
  })

  it('选中其余项时清除「全部」', () => {
    expect(applyMultiSelect(['all'], 'a', 'all')).toEqual(
      ['all', 'a'].filter((v) => v !== 'all'),
    )
    expect(applyMultiSelect(['all', 'a'], 'b', 'all')).toEqual(['a', 'b'])
  })

  it('切换已选项为取消选中', () => {
    expect(applyMultiSelect(['a', 'b'], 'a', undefined)).toEqual(['b'])
  })

  it('无「全部」档时纯切换', () => {
    expect(applyMultiSelect([], 'a', undefined)).toEqual(['a'])
  })
})
