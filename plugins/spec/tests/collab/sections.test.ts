// 单测 —— 状态段头（spec-stage-handoff 12）：查询切片 getSpecAnchor + 渲染纯函数 renderSpecStatusHeader。
// 断言落在服务返回值与渲染函数返回值上；示例形态取 prompt-sections 6.2、6.9、6.10。
import { describe, expect, it } from 'vitest'
import { projectKeyOf } from '@dsh-forge/lib-path'
import { openSpecDb } from '../../host/db/connection.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import { renderSpecStatusHeader } from '../../host/collab/sections.js'
import type { SpecAnchorSnapshot } from '../../host/domain/specs/service.js'

const CWD = 'Z:\\project\\demo'

/** ISO 时刻表（单调递增——台账按 created_at 排序）。 */
const T = {
  created: '2026-12-01T01:00:00.000Z',
  sentToReview: '2026-12-01T02:20:00.000Z',
  rejected: '2026-12-01T03:00:00.000Z',
  sentAgain: '2026-12-01T04:30:00.000Z',
} as const

function harness() {
  const domain = openSpecDb('.', { file: ':memory:' })
  const times = [T.created, T.sentToReview, T.rejected, T.sentAgain]
  const service = createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
    now: () => times.shift() ?? T.created,
  })
  const goals = [{ title: '目标一', acs: ['判据 A'] }]
  const createSpec = (slug: string, milestoneId?: string) =>
    service.createSpec({
      cwd: CWD,
      slug,
      title: `规格 ${slug}`,
      goals,
      docRelPath: `.forge/specs/${slug}/spec.md`,
      ...(milestoneId !== undefined ? { milestoneId } : {}),
    })
  return { domain, service, createSpec }
}

describe('getSpecAnchor（状态段查询切片：状态 / 挂链 / 进入时间）', () => {
  it('未挂 milestone：milestone 为 null；草稿无流转记录 → 进入时间 = spec 创建时间', () => {
    const h = harness()
    try {
      h.createSpec('order-export')
      expect(
        h.service.getSpecAnchor({ cwd: CWD, slug: 'order-export' }),
      ).toEqual({
        specStatus: 'draft',
        milestone: null,
        enteredAt: T.created,
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('挂了 milestone：带 milestone 标题、序号与所属 roadmap 标题', () => {
    const h = harness()
    try {
      h.domain.repos.roadmaps.insertRoadmap({
        id: 'rm-1',
        projectKey: projectKeyOf(CWD),
        slug: 'demo-roadmap',
        title: '账号体系升级',
        brief: null,
        acJson: [],
        roadmapStatus: 'in_progress',
        createdAt: T.created,
        updatedAt: T.created,
      })
      h.domain.repos.milestones.insertMilestone({
        id: 'ms-1',
        roadmapId: 'rm-1',
        title: '登录改造',
        brief: null,
        acJson: [],
        milestoneStatus: 'in_progress',
        createdAt: T.created,
        updatedAt: T.created,
      })
      h.domain.repos.milestones.insertMilestone({
        id: 'ms-2',
        roadmapId: 'rm-1',
        title: '第二里程碑',
        brief: null,
        acJson: [],
        milestoneStatus: 'in_progress',
        createdAt: T.created,
        updatedAt: T.created,
      })
      h.createSpec('user-auth-refactor', 'ms-1')
      expect(
        h.service.getSpecAnchor({ cwd: CWD, slug: 'user-auth-refactor' })
          ?.milestone,
      ).toEqual({
        title: '登录改造',
        seq: 1,
        roadmapTitle: '账号体系升级',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('进入时间 = 最近一条目标态为当前状态的流转记录（驳回后再送审取后一条）', () => {
    const h = harness()
    try {
      h.createSpec('user-auth-refactor')
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'user-auth-refactor',
        to: 'awaiting_approval',
        actor: 'ui',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'user-auth-refactor',
        to: 'draft',
        note: '补齐验收判据',
        actor: 'ui',
      })
      const backToDraft = h.service.getSpecAnchor({
        cwd: CWD,
        slug: 'user-auth-refactor',
      })
      expect(backToDraft?.specStatus).toBe('draft')
      expect(backToDraft?.enteredAt).toBe(T.rejected)

      h.service.transitionSpec({
        cwd: CWD,
        slug: 'user-auth-refactor',
        to: 'awaiting_approval',
        actor: 'ui',
      })
      const snapshot = h.service.getSpecAnchor({
        cwd: CWD,
        slug: 'user-auth-refactor',
      })
      expect(snapshot?.specStatus).toBe('awaiting_approval')
      expect(snapshot?.enteredAt).toBe(T.sentAgain)
    } finally {
      h.domain.db.close()
    }
  })

  it('锚在 spec 表查不到 → undefined', () => {
    const h = harness()
    try {
      expect(
        h.service.getSpecAnchor({ cwd: CWD, slug: 'no-such-spec' }),
      ).toBeUndefined()
    } finally {
      h.domain.db.close()
    }
  })
})

describe('renderSpecStatusHeader（纯渲染：锚 slug + 查询切片 → 状态段头三行）', () => {
  const linked: SpecAnchorSnapshot = {
    specStatus: 'draft',
    milestone: { title: '登录改造', seq: 2, roadmapTitle: '账号体系升级' },
    enteredAt: '2026-12-01T02:20:00.000Z',
  }

  it('挂了 milestone：三行依次为当前锚、挂链、阶段与进入时间（prompt-sections 6.2）', () => {
    const lines = renderSpecStatusHeader('user-auth-refactor', linked).split(
      '\n',
    )
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('【Spec 状态】当前锚 user-auth-refactor；')
    expect(lines[1]).toBe(
      '属于 roadmap「账号体系升级」的 milestone「登录改造」（序号 2）；',
    )
    expect(lines[2]).toMatch(
      /^当前阶段：草稿（draft），自 2026-12-01 \d{2}:\d{2} 起；$/,
    )
  })

  it('未挂 milestone：挂链行写独立 Spec（prompt-sections 6.10）', () => {
    const lines = renderSpecStatusHeader('order-export', {
      ...linked,
      milestone: null,
    }).split('\n')
    expect(lines[1]).toBe('独立 Spec，不隶属于任何 roadmap 或 milestone；')
  })

  it.each([
    ['awaiting_approval', '待评审'],
    ['approved', '已批准'],
    ['in_progress', '实现中'],
    ['awaiting_acceptance', '待验收'],
    ['completed', '已完成'],
    ['discarded', '已废弃'],
  ] as const)('%s 的中文阶段名为 %s，括号内带状态值', (specStatus, label) => {
    const line = renderSpecStatusHeader('s', { ...linked, specStatus }).split(
      '\n',
    )[2]
    expect(line).toMatch(
      new RegExp(`^当前阶段：${label}（${specStatus}），自 `),
    )
  })

  it('锚查不到：只有「已失效」一行（prompt-sections 6.9）', () => {
    expect(renderSpecStatusHeader('user-auth-refactor', undefined)).toBe(
      '【Spec 状态】当前锚 user-auth-refactor 已失效（spec 表中查不到）。',
    )
  })

  it('输出不含会被官方当作变量引用的双花括号，也不含尖括号占位', () => {
    for (const snapshot of [
      linked,
      { ...linked, milestone: null },
      undefined,
    ]) {
      const text = renderSpecStatusHeader('user-auth-refactor', snapshot)
      expect(text).not.toContain('{{')
      expect(text).not.toMatch(/<[a-z]/)
    }
  })
})
