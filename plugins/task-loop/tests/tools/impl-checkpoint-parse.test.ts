// record_impl_checkpoint 参数收窄测试（bug 6171ecd4）：mark 的「review-wave-<n>」带序数形态
// 等价于字面量 review-wave-N + wave_seq；与显式 wave_seq 冲突即拒；词表外仍拒。
import { describe, expect, it } from "vitest";
import { parseRecordImplCheckpointArgs } from "../../host/tools/impl-checkpoint.js";

const BASE = { slug: "alpha", base_commit_hash: "abc1234" };
const SNAP_DEFAULT = { tasksTotal: 0, commitsTotal: 0, fixesTotal: 0, evidenceDebtsTotal: 0 };

describe("parseRecordImplCheckpointArgs：mark 波序数形态", () => {
  it("review-wave-<n> 归一为 review-wave-N + wave_seq", () => {
    expect(parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-1" })).toEqual({
      slug: "alpha",
      mark: "review-wave-N",
      waveSeq: 1,
      baseCommitHash: "abc1234",
      snapshots: SNAP_DEFAULT,
    });
    expect(parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-7" })).toMatchObject({
      mark: "review-wave-N",
      waveSeq: 7,
    });
  });

  it("字面量 review-wave-N 与显式 wave_seq 既有行为不变", () => {
    expect(parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-N" })).toMatchObject({
      mark: "review-wave-N",
    });
    expect(parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-N" })["waveSeq"]).toBeUndefined();
    expect(parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-N", wave_seq: 3 })).toMatchObject({
      mark: "review-wave-N",
      waveSeq: 3,
    });
  });

  it("带序数形态与显式 wave_seq 同给：一致则放行，冲突即拒（信息点明两者）", () => {
    expect(
      parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-2", wave_seq: 2 }),
    ).toMatchObject({ mark: "review-wave-N", waveSeq: 2 });
    expect(() =>
      parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-2", wave_seq: 5 }),
    ).toThrow(/review-wave-2.*wave_seq.*5/);
  });

  it("非波标记携带 wave_seq 由域侧拒绝——收窄层原样透传（不在本层改写）", () => {
    expect(() => parseRecordImplCheckpointArgs({ ...BASE, mark: "merged", wave_seq: 1 })).not.toThrow();
  });

  it("词表外与非法序数仍拒", () => {
    expect(() => parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-0" })).toThrow(/mark must be one of/);
    expect(() => parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-x" })).toThrow(/mark must be one of/);
    expect(() => parseRecordImplCheckpointArgs({ ...BASE, mark: "review-wave-" })).toThrow(/mark must be one of/);
    expect(() => parseRecordImplCheckpointArgs({ ...BASE, mark: "review-waves-1" })).toThrow(/mark must be one of/);
  });
});
