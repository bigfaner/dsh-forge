import type { ReactNode } from 'react'
import type { WorkbenchBlockSpec } from '../layout/index.js'

export interface MainBlocksContent {
  readonly roadmap: ReactNode
  readonly specs: ReactNode
  readonly attention: ReactNode
  readonly bugs: ReactNode
}

export function mainRegionBlocks(
  content: MainBlocksContent,
): readonly WorkbenchBlockSpec[] {
  return [
    { kind: 'roadmap', content: content.roadmap },
    { kind: 'specs', content: content.specs },
    { kind: 'attention', secondary: true, content: content.attention },
    { kind: 'bugs', secondary: true, content: content.bugs },
  ]
}
