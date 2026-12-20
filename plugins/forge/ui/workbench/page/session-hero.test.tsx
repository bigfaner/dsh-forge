import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SessionSlotSegment } from './session.js'
import type {
  SessionHeroPort,
  SessionHeroSnapshot,
} from '../ports/session-hero.js'

function heroPortOf(
  bound: boolean,
  startForProject = vi.fn(() => Promise.resolve()),
): SessionHeroPort {
  const snapshot: SessionHeroSnapshot = {
    sessionId: bound ? 'session-1' : null,
    bound,
  }
  return {
    subscribe: () => () => undefined,
    snapshotOf: () => snapshot,
    startForProject,
    startWithPicker: vi.fn(() => Promise.resolve()),
  }
}

describe('会话位空态（disc-65：无绑定会话渲染官方机械 hero）', () => {
  it('无绑定会话且 conversation 在位：渲染 hero 并带新建会话入口（官方 dshWbInit 形态）', () => {
    const html = renderToStaticMarkup(
      <SessionSlotSegment
        conversation={<div data-dswf-native-conversation="hidden" />}
        sessionHero={heroPortOf(false)}
        entryId="forge-workbench"
        projectId="p1"
      />,
    )
    expect(html).toContain('data-dswf-native-conversation')
    expect(html).toContain('data-dswf-session-hero')
    expect(html).toContain('开始对话')
    expect(html).toContain('新建工作区并开始对话')
  })

  it('已有绑定会话：只渲染宿主 conversation，零 hero', () => {
    const html = renderToStaticMarkup(
      <SessionSlotSegment
        conversation={<div data-dswf-native-conversation="visible" />}
        sessionHero={heroPortOf(true)}
        entryId="forge-workbench"
        projectId="p1"
      />,
    )
    expect(html).toContain('data-dswf-native-conversation')
    expect(html).not.toContain('data-dswf-session-hero')
  })

  it('conversation 为 null（非激活）：保持既有「暂无会话」空态', () => {
    const html = renderToStaticMarkup(
      <SessionSlotSegment
        conversation={null}
        sessionHero={heroPortOf(false)}
        entryId="forge-workbench"
        projectId="p1"
      />,
    )
    expect(html).not.toContain('data-dswf-session-hero')
    expect(html).toContain('暂无会话')
  })

  it('hero 未装配（服务缺席）：conversation 照常渲染且零 hero（诚实降级）', () => {
    const html = renderToStaticMarkup(
      <SessionSlotSegment
        conversation={<div data-dswf-native-conversation="visible" />}
        entryId="forge-workbench"
        projectId="p1"
      />,
    )
    expect(html).toContain('data-dswf-native-conversation')
    expect(html).not.toContain('data-dswf-session-hero')
  })
})
