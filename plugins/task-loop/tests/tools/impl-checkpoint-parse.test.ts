// record_impl_checkpoint 参数收窄测试（bug 6171ecd4）：mark 的「review-wave-<n>」带序数形态
// 归一为字面量 review-wave-N + waveSeq；不带序数不传 waveSeq（域侧自动递增）；词表外与非法序数仍拒。
// 入参面自 task-tools-submit-checkpoints 起恰为 slug、mark——wave_seq / base_commit_hash / snapshots
// 均由服务端取，不再是入参。
import { describe, expect, it } from 'vitest'
import { parseRecordImplCheckpointArgs } from '../../host/tools/impl-checkpoint.js'

describe('parseRecordImplCheckpointArgs：mark 波序数形态', () => {
  it('review-wave-<n> 归一为 review-wave-N + waveSeq（序数即波序数来源）', () => {
    expect(
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-1' }),
    ).toEqual({
      slug: 'alpha',
      mark: 'review-wave-N',
      waveSeq: 1,
    })
    expect(
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-7' }),
    ).toEqual({
      slug: 'alpha',
      mark: 'review-wave-N',
      waveSeq: 7,
    })
  })

  it('字面量 review-wave-N：不携带 waveSeq（域侧既有规则自动递增）', () => {
    expect(
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-N' }),
    ).toEqual({
      slug: 'alpha',
      mark: 'review-wave-N',
    })
  })

  it('非波标记不携带 waveSeq', () => {
    for (const mark of [
      'first-pass-complete',
      'retro-done',
      'stabilized',
      'merged',
      'derived-to-child',
    ]) {
      expect(parseRecordImplCheckpointArgs({ slug: 'alpha', mark })).toEqual({
        slug: 'alpha',
        mark,
      })
    }
  })

  it('顶层恰 slug、mark——退役入参不再进入解析结果', () => {
    const parsed = parseRecordImplCheckpointArgs({
      slug: 'alpha',
      mark: 'review-wave-2',
      wave_seq: 9, // 刻意退役入参：词表归一后不入解析结果
      base_commit_hash: 'abc1234',
      snapshots: { tasksTotal: 1 },
    } as unknown as Parameters<typeof parseRecordImplCheckpointArgs>[0])
    expect(parsed).toEqual({ slug: 'alpha', mark: 'review-wave-N', waveSeq: 2 })
  })

  it('词表外与非法序数仍拒', () => {
    expect(() =>
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-0' }),
    ).toThrow(/mark must be one of/)
    expect(() =>
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-x' }),
    ).toThrow(/mark must be one of/)
    expect(() =>
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-wave-' }),
    ).toThrow(/mark must be one of/)
    expect(() =>
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'review-waves-1' }),
    ).toThrow(/mark must be one of/)
  })
})
