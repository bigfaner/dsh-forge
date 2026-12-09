// 提示词正本常量集中导出点——prompts/<kebab>.md 经构建期内联（md-inline 读取器）
// 生成的字符串常量，命名 <KEBAB 转 UPPER_SNAKE>_MD。仅本插件内消费，不入 package
// exports（提示词是插件内部事实）；渲染函数设计为「md 文本 + 运行期事实」纯函数，
// 本模块常量只做薄接线。
import pipeline from '../../prompts/pipeline.md'
import specCollab from '../../prompts/spec-collab.md'
import specStateUnlinked from '../../prompts/spec-state-unlinked.md'
import specStateDraft from '../../prompts/spec-state-draft.md'
import specStateAwaitingApproval from '../../prompts/spec-state-awaiting-approval.md'
import specStateApproved from '../../prompts/spec-state-approved.md'
import specStateInProgress from '../../prompts/spec-state-in-progress.md'
import specStateAwaitingAcceptance from '../../prompts/spec-state-awaiting-acceptance.md'
import specStateCompleted from '../../prompts/spec-state-completed.md'
import specStateDiscarded from '../../prompts/spec-state-discarded.md'
import specStatePendingNotice from '../../prompts/spec-state-pending-notice.md'

export const PIPELINE_MD = pipeline
export const SPEC_COLLAB_MD = specCollab
export const SPEC_STATE_UNLINKED_MD = specStateUnlinked
export const SPEC_STATE_DRAFT_MD = specStateDraft
export const SPEC_STATE_AWAITING_APPROVAL_MD = specStateAwaitingApproval
export const SPEC_STATE_APPROVED_MD = specStateApproved
export const SPEC_STATE_IN_PROGRESS_MD = specStateInProgress
export const SPEC_STATE_AWAITING_ACCEPTANCE_MD = specStateAwaitingAcceptance
export const SPEC_STATE_COMPLETED_MD = specStateCompleted
export const SPEC_STATE_DISCARDED_MD = specStateDiscarded
export const SPEC_STATE_PENDING_NOTICE_MD = specStatePendingNotice
