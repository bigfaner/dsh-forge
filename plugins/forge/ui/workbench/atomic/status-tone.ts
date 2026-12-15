import type {
  StateDotState,
  TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives'

export type WorkbenchStatusTone =
  | 'ongoing'
  | 'todo'
  | 'blocked'
  | 'done'
  | 'neutral'
  | 'dangling'

const TAG_TONE_BY_STATUS: Readonly<Record<WorkbenchStatusTone, TagTone>> = {
  ongoing: 'info',
  todo: 'neutral',
  blocked: 'danger',
  done: 'success',
  neutral: 'outline',
  dangling: 'warning',
}

const DOT_STATE_BY_STATUS: Readonly<
  Record<WorkbenchStatusTone, StateDotState>
> = {
  ongoing: 'ongoing',
  todo: 'idle',
  blocked: 'error',
  done: 'done',
  neutral: 'idle',
  dangling: 'warning',
}

export function chipTagTone(status: WorkbenchStatusTone): TagTone {
  return TAG_TONE_BY_STATUS[status]
}

export function dotStateOf(status: WorkbenchStatusTone): StateDotState {
  return DOT_STATE_BY_STATUS[status]
}
