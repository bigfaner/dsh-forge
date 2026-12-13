import { describe, expect, it } from 'vitest'
import {
  acEntryJsonSchema,
  parseAcEntriesJson,
  parseTiersJson,
  tiersJsonSchema,
} from '../../host/db/repositories/row-json.js'

describe('row-json schema 校验取型', () => {
  it('parseTiersJson：合法数组取型通过', () => {
    expect(parseTiersJson('["ui","function"]', 'specs(id=sp-1)')).toEqual([
      'ui',
      'function',
    ])
    expect(parseTiersJson('[]', 'specs(id=sp-1)')).toEqual([])
  })

  it('parseTiersJson：坏 JSON / 非数组 / 非字符串元素 fail-loud', () => {
    expect(() => parseTiersJson('{', 'specs(id=sp-1)')).toThrow(
      /tiers_json 不是合法 JSON/,
    )
    expect(() => parseTiersJson('{"tiers":[]}', 'specs(id=sp-1)')).toThrow(
      /tiers_json 损坏/,
    )
    expect(() => parseTiersJson('[1]', 'specs(id=sp-1)')).toThrow(
      /tiers_json 损坏/,
    )
  })

  it('parseAcEntriesJson：合法条目取型通过（address 可选）', () => {
    expect(
      parseAcEntriesJson(
        '[{"id":"ac-1","criterion":"编译通过"}]',
        'milestones(id=ms-1)',
      ),
    ).toEqual([{ id: 'ac-1', criterion: '编译通过' }])
    expect(
      parseAcEntriesJson(
        '[{"id":"ac-1","criterion":"c","address":"ac-0"}]',
        'm',
      ),
    ).toEqual([{ id: 'ac-1', criterion: 'c', address: 'ac-0' }])
  })

  it('parseAcEntriesJson：缺键（缺 criterion）/ 空 criterion / 坏 JSON fail-loud', () => {
    expect(() =>
      parseAcEntriesJson('[{"id":"ac-1"}]', 'milestones(id=ms-1)'),
    ).toThrow(/ac_json 损坏/)
    expect(() =>
      parseAcEntriesJson(
        '[{"id":"ac-1","criterion":""}]',
        'milestones(id=ms-1)',
      ),
    ).toThrow(/ac_json 损坏/)
    expect(() => parseAcEntriesJson('[]]', 'milestones(id=ms-1)')).toThrow(
      /ac_json 不是合法 JSON/,
    )
  })

  it('schema 直接消费：tiersJsonSchema / acEntryJsonSchema 校验形状', () => {
    expect(tiersJsonSchema.safeParse(['ui']).success).toBe(true)
    expect(tiersJsonSchema.safeParse('ui').success).toBe(false)
    expect(
      acEntryJsonSchema.safeParse({ id: 'ac-1', criterion: 'c' }).success,
    ).toBe(true)
    expect(acEntryJsonSchema.safeParse({ criterion: 'c' }).success).toBe(false)
    expect(
      acEntryJsonSchema.safeParse({ id: '', criterion: 'c' }).success,
    ).toBe(false)
  })
})
