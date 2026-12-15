import { describe, expect, it } from 'vitest'
import { arrangeModeOf, SIDE_BY_SIDE_MIN_CONTAINER_WIDTH } from './arrange.js'

describe('arrangeModeOf（排布判定纯函数——容器宽度唯一判定依据）', () => {
  it('宽度等于并排下限输出并排', () => {
    expect(arrangeModeOf(SIDE_BY_SIDE_MIN_CONTAINER_WIDTH)).toBe('side-by-side')
    expect(arrangeModeOf(900)).toBe('side-by-side')
  })

  it('宽度小于并排下限输出纵向堆叠', () => {
    expect(arrangeModeOf(899)).toBe('stacked')
    expect(arrangeModeOf(788)).toBe('stacked')
    expect(arrangeModeOf(0)).toBe('stacked')
  })

  it('宽度大于并排下限输出并排', () => {
    expect(arrangeModeOf(1440)).toBe('side-by-side')
    expect(arrangeModeOf(2100)).toBe('side-by-side')
  })
})
