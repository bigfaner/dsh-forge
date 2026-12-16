export const BLOCK_KIND = {
  roadmap: 'roadmap',
  spec: 'spec',
  attention: 'attention',
  bugs: 'bugs',
  specBasic: 'spec-basic',
  specReview: 'spec-review',
} as const

export type WorkbenchDomBlockKind = (typeof BLOCK_KIND)[keyof typeof BLOCK_KIND]

export type BlockMinHeightToken = 'row388' | 'row444'

export const BLOCK_MIN_HEIGHT: Readonly<
  Record<WorkbenchDomBlockKind, BlockMinHeightToken | null>
> = {
  roadmap: 'row388',
  spec: 'row388',
  attention: 'row388',
  bugs: 'row444',
  'spec-basic': null,
  'spec-review': null,
}
