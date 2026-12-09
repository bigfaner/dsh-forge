// 状态机守卫缝单源（plugin-spec 1.3，code-design §2）——
// 合法边表与迁移判定已收敛 specMachine 单源（status-machine.md §4 条目 3/5/7）：
// 边表事实 = domain/status-machines.ts SPEC_STATES（边表即唯一真源），本文件只保留
// M4 专家门挂缝类型与冻结集合单源。completed 边界裁定（用户裁决随任务简报落）：不可
// reverse（零出边）、终态 updateSpec 全写面拒（冻结快照）、查询/投影读面不受影响。
// spec-discard-and-delete §3.1：冻结集合扩为 {completed, discarded}，discarded 沿用
// completed 的冻结规则。
import type { SpecRow, SpecStatus } from '../../db/row-types.js'
import { SpecError } from './errors.js'

/** M4 专家门挂缝：追加 guard 实现（如 human-only 边前置专家核销检查），零改 transitionSpec 主体。 */
export type SpecTransitionGuard = (input: {
  fromStatus: SpecStatus
  toStatus: SpecStatus
  actor: 'plugin-tool' | 'ui'
  note?: string
}) => void

/** 冻结态集合：终态快照，spec 级写面（updateSpec / replaceSpecGoals）一律拒绝。 */
export const SPEC_FROZEN_STATUSES = [
  'completed',
  'discarded',
] as const satisfies readonly SpecStatus[]

/** 冻结态写面守卫单源：命中集合即 typed 拒绝；查面不经此守卫。 */
export function assertSpecWritable(spec: SpecRow): void {
  if ((SPEC_FROZEN_STATUSES as readonly string[]).includes(spec.specStatus)) {
    throw new SpecError(
      'ERR_SPEC_ARCHIVED_FROZEN',
      `冻结态（${spec.specStatus}）写面拒绝：${spec.slug}`,
      { slug: spec.slug, status: spec.specStatus },
    )
  }
}
