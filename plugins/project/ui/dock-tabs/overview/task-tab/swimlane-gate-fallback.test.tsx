// gate-task-type-retirement 补钉（bug 3fde75bc 覆盖真空）：历史 gate 行（词表外旧值）
// 在泳道列表卡的读面回落——`dswf-tt-card-type` 直渲 `card.taskType` 原串 `gate`、零抛错。
// 渲染面 = renderToStaticMarkup（swimlane-view.test.tsx 同形制）。
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import { cardFixture } from './task-tab-model.test.js'
import { SwimlaneView } from './swimlane-view.js'

const NOOP = (): void => {}

describe('历史 gate 行列表卡读面回落（gate 退役——词表外旧值不抛错）', () => {
  it('taskType=gate 卡渲染出原串 gate（类型位直渲，无回落改写）', () => {
    const gateCard = cardFixture({
      taskId: 'g',
      localId: 'g-1',
      taskType: 'gate' as unknown as TaskCard['taskType'],
    })
    const html = renderToStaticMarkup(
      <SwimlaneView cards={[gateCard]} onOpenTask={NOOP} />,
    )
    expect(html).toContain('data-dswf-tt-card="g"')
    expect(html).toContain('dswf-tt-card-type">gate<')
  })
})
