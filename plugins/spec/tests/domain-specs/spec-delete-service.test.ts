// deleteSpecByKey 服务动词测试（spec-discard-and-delete 任务 28/29/32，架构 §6.1/§6.4/§6.5/§7）——
// 状态守卫（draft / discarded 放行，其余态 ERR_SPEC_DELETE_NOT_ALLOWED）+ 任务卡守卫
// 三分支 fail-closed（ERR_SPEC_TASK_CARDS_PRESENT，data.reason 区分——接口级替身注入
// taskCardsOf，不在测试进程内组装真实 task-loop）+ 单事务删除（行级级联 docs → acs →
// goals → specs；transitions/reviews 保留）+ 提交后盘上文档移除（removeSpecDoc 缝注桩，
// INV-12 时序 / INV-22b 移除前重查 / 失败 error 留痕）。真库 in-memory。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { SPEC_STATUSES } from '../../host/db/row-types.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import { createEnterSpecTool } from '../../host/tools/enter-spec.js'
import {
  FORGE_SPEC_EVENT_TYPE,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import { execOf, sessionOf, turnBoundaryFace } from '../support/index.js'
import type { DocsRepoFace } from '../../host/db/repositories/docs-repo.js'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
  SpecError,
} from '../../host/domain/specs/service.js'
import type { ForgeTasksContainerCardsFace } from '../../host/assembly/task-cards-face.js'

const CWD = 'Z:\\project\\demo'
const PROJECT_KEY = deriveDirName(CWD)
// 主根键刻意取与命中键不同的值——证明任务卡查询键走 mainRootKey 而非命中键（架构 §7.2）
const MAIN_ROOT_KEY = 'demo-main-root'
const SLUG = 'demo-spec'
const DOC = '.forge/specs/demo-spec/spec.md'

/** 接口级替身：恒回空卡清单的守卫缝（无任务容器放行形态）。 */
function emptyCardsFace(): ForgeTasksContainerCardsFace {
  return { listTasks: () => Promise.resolve([]) }
}

/** 接口级替身卡片（守卫只判非空——零字段消费，形随 lib-api TaskCard 行）。 */
const stubCard = (taskId: string): TaskCard => ({
  taskId,
  slug: SLUG,
  localId: taskId,
  title: taskId,
  taskType: 'chore',
  taskStatus: 'in_progress',
  prerequisites: [],
  sessionCount: 0,
})

/** 文件移除缝缺省桩（no-op——在场形态；缺席形态由用例自行组装服务构造）。 */
const noopRemoveSpecDoc = (): void => {}

function harness(
  taskCardsOf: () => ForgeTasksContainerCardsFace | undefined = emptyCardsFace,
  docsFace?: DocsRepoFace,
  removeSpecDoc: (
    relPath: string,
    projectKey: string,
    cwd: string,
  ) => void = noopRemoveSpecDoc,
) {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  const diagPayloads: Omit<DiagEventPayload, 'process'>[] = []
  const service: ForgeSpecsService = createForgeSpecsService({
    db: domain.db,
    // DocsRepoFace 收窄缝（架构 §6.3）：测试侧组合根注入替身 docs 面，真实现缺省。
    repos: docsFace ? { ...domain.repos, docs: docsFace } : domain.repos,
    writeSpecDoc: () => {},
    removeSpecDoc,
    taskCardsOf,
    onDiag: (payload) => diagPayloads.push(payload),
  })
  const seed = () =>
    service.createSpec({
      cwd: CWD,
      slug: SLUG,
      title: '演示规格',
      goals: [{ title: '目标一', acs: ['判据 A'] }],
      docRelPath: DOC,
    })
  const transitionTo = (
    to:
      | 'awaiting_approval'
      | 'approved'
      | 'in_progress'
      | 'awaiting_acceptance'
      | 'discarded',
  ) =>
    service.transitionSpec({
      cwd: CWD,
      slug: SLUG,
      to,
      note: '流转',
      actor: 'ui',
    })
  const counts = () => ({
    specs: countOf(domain, 'spec_specs'),
    goals: countOf(domain, 'spec_goals'),
    acs: countOf(domain, 'spec_acs'),
    docs: countOf(domain, 'spec_docs'),
  })
  return { domain, service, seed, transitionTo, counts, diagPayloads }
}

function countOf(domain: SpecDomainDb, table: string): number {
  return (
    domain.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
      n: number
    }
  ).n
}

async function codeOf<T>(fn: () => Promise<T>): Promise<{
  code: string
  data: SpecError['data']
}> {
  try {
    await fn()
  } catch (e) {
    expect(e).toBeInstanceOf(SpecError)
    const err = e as SpecError
    return { code: err.code, data: err.data }
  }
  throw new Error('expected SpecError')
}

describe('deleteSpecByKey 开放状态放行', () => {
  it('draft 状态删除成功：返回登记路径，specs/goals/acs/docs 行全删（internal-api）', async () => {
    const h = harness()
    try {
      h.seed()
      expect(h.counts()).toEqual({ specs: 1, goals: 1, acs: 1, docs: 1 })

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.domain.db.close()
    }
  })

  it('discarded 状态删除成功（internal-api）', async () => {
    const h = harness()
    try {
      h.seed()
      h.transitionTo('discarded')

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 状态守卫拒绝（internal-api）', () => {
  const nonDeletable = [
    'awaiting_approval',
    'approved',
    'in_progress',
    'awaiting_acceptance',
  ] as const

  for (const status of nonDeletable) {
    it(`${status} → ERR_SPEC_DELETE_NOT_ALLOWED，data 携 slug 与 status，零删除`, async () => {
      const h = harness()
      try {
        h.seed()
        // 逐态走到目标状态：awaiting_approval 一步；其余沿链推进
        h.transitionTo('awaiting_approval')
        if (status !== 'awaiting_approval') h.transitionTo('approved')
        if (status === 'in_progress' || status === 'awaiting_acceptance')
          h.transitionTo('in_progress')
        if (status === 'awaiting_acceptance')
          h.transitionTo('awaiting_acceptance')
        const before = h.counts()

        const { code, data } = await codeOf(() =>
          h.service.deleteSpecByKey({
            projectKey: PROJECT_KEY,
            slug: SLUG,
            mainRootKey: MAIN_ROOT_KEY,
          }),
        )

        expect(code).toBe('ERR_SPEC_DELETE_NOT_ALLOWED')
        expect(data).toEqual({ slug: SLUG, status })
        expect(h.counts()).toEqual(before)
      } finally {
        h.domain.db.close()
      }
    })
  }

  it('spec 不存在 → ERR_SPEC_NOT_FOUND', async () => {
    const h = harness()
    try {
      const { code } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: 'p',
          slug: 'absent',
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )
      expect(code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 任务卡守卫三分支 fail-closed（internal-api，架构 §7.3）', () => {
  it('cards-present：容器下存在任务卡（任意状态形态非空即拒）→ ERR_SPEC_TASK_CARDS_PRESENT reason=cards-present，零删除 + warn 诊断', async () => {
    // 卡片形对守卫不透明——非空即拒，不按状态字段区分（跨插件零字段消费）
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () => Promise.resolve([stubCard('t1')]),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({
        slug: SLUG,
        reason: 'cards-present',
        cardCount: 1,
      })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads).toHaveLength(1)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
        // 诊断 projectId = 守卫查询键（主根键取法——架构 §7.2）
        projectId: MAIN_ROOT_KEY,
      })
      expect(h.diagPayloads[0]!.message).toContain('cards-present')
    } finally {
      h.domain.db.close()
    }
  })

  it('service-absent：守卫缝缺席（task-loop 服务不在场）→ reason=service-absent，零删除', async () => {
    const h = harness(() => undefined)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({ slug: SLUG, reason: 'service-absent' })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('service-absent（劣形）：face 在场但查询回 undefined → reason=service-absent', async () => {
    // 劣形替身构造：守卫缝契约允许 undefined 应答（劣形即降级形态，face 类型原生承载）
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () => Promise.resolve(undefined),
    }
    const h = harness(() => face)
    try {
      h.seed()

      const { data } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(data).toEqual({ slug: SLUG, reason: 'service-absent' })
    } finally {
      h.domain.db.close()
    }
  })

  it('query-failed：listTasks 抛错 → reason=query-failed，零删除', async () => {
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () => Promise.reject(new Error('task-loop 查询失败')),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({ slug: SLUG, reason: 'query-failed' })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('空卡清单放行：face 在场且返回 [] → 删除成功（无任务容器正径）', async () => {
    const h = harness()
    try {
      h.seed()

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts().specs).toBe(0)
      // 成功埋点（架构 §6.4）：info 级 spec-deleted，唯一诊断
      expect(h.diagPayloads).toHaveLength(1)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-deleted',
        level: 'info',
        projectId: PROJECT_KEY,
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('每次拒绝调用期现查：缝由在场变缺席，同一装配两次删除分别按 cards-present / service-absent 拒（AGENTS 1.6 不缓存）', async () => {
    let face: ForgeTasksContainerCardsFace | undefined = {
      listTasks: () => Promise.resolve([stubCard('t1')]),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const first = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )
      expect(first.data).toEqual({
        slug: SLUG,
        reason: 'cards-present',
        cardCount: 1,
      })
      face = undefined
      const second = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )
      expect(second.data).toEqual({ slug: SLUG, reason: 'service-absent' })
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 事务原子性（任务 27，架构 §6.2 / INV-10）', () => {
  it('docs 面注入失败 → 整个删除事务回滚：spec 主行与 goals/acs/docs 子行原样在（internal-api）', async () => {
    // 替身只拦删除链首步（deleteBySpec）抛错——被测对象是 deleteSpecByKey
    // 生产路径的 withTransaction 事务体，测试零事务组装；删除路径不触达其余方法。
    const failingDocs: DocsRepoFace = {
      upsert: () => {},
      getBySpec: () => undefined,
      relPathTaken: () => false,
      deleteBySpec: () => {
        throw new Error('injected: docs delete failed')
      },
    }
    const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
    try {
      const service: ForgeSpecsService = createForgeSpecsService({
        db: domain.db,
        repos: { ...domain.repos, docs: failingDocs },
        writeSpecDoc: () => {},
        taskCardsOf: emptyCardsFace,
        onDiag: () => {},
      })
      service.createSpec({
        cwd: CWD,
        slug: SLUG,
        title: '演示规格',
        goals: [{ title: '目标一', acs: ['判据 A'] }],
        docRelPath: DOC,
      })
      const before = {
        specs: countOf(domain, 'spec_specs'),
        goals: countOf(domain, 'spec_goals'),
        acs: countOf(domain, 'spec_acs'),
        docs: countOf(domain, 'spec_docs'),
      }

      await expect(
        service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      ).rejects.toThrowError(/injected/)

      // 注入失败 → withTransaction 整体回滚：主行与子行全部原样在，无半删残留
      expect({
        specs: countOf(domain, 'spec_specs'),
        goals: countOf(domain, 'spec_goals'),
        acs: countOf(domain, 'spec_acs'),
        docs: countOf(domain, 'spec_docs'),
      }).toEqual(before)
      const spec = domain.repos.specs.getBySlug(PROJECT_KEY, SLUG)
      expect(spec?.specStatus).toBe('draft')
      const goals = domain.repos.specs.listGoalsBySpec(spec!.id)
      expect(goals).toHaveLength(1)
      expect(domain.repos.specs.listAcsByGoal(goals[0]!.id)).toHaveLength(1)
    } finally {
      domain.db.close()
    }
  })
})

describe('deleteSpecByKey 删除后 slug 复用（任务 27，internal-api）', () => {
  it('删除后同 slug 可再次创建新 spec（internal-api）', async () => {
    const h = harness()
    try {
      h.seed()
      await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })
      expect(h.counts().specs).toBe(0)

      h.seed()

      const spec = h.service.getSpec({ cwd: CWD, slug: SLUG })
      expect(spec?.spec.slug).toBe(SLUG)
      expect(spec?.spec.specStatus).toBe('draft')
      expect(h.counts()).toEqual({ specs: 1, goals: 1, acs: 1, docs: 1 })
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 主根键取法与两处重查（任务 31，架构 §6.1 第 4 条 / §7.2）', () => {
  it('任务卡查询键 = mainRootKey 主根键而非命中键：worktree 命中键删 spec 行、卡按主根键查（internal-api）', async () => {
    const queriedKeys: string[] = []
    const h = harness(() => ({
      listTasks: ({ projectKey }) => {
        queriedKeys.push(projectKey)
        return Promise.resolve([])
      },
    }))
    try {
      h.seed()

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(result.docRelPaths).toEqual([DOC])
      // 两次查询（守卫 + 提交前复查）全部以主根键发出，零命中键查询
      expect(queriedKeys).toEqual([MAIN_ROOT_KEY, MAIN_ROOT_KEY])
      expect(queriedKeys).not.toContain(PROJECT_KEY)
    } finally {
      h.domain.db.close()
    }
  })

  it('主根键下存在任务卡 → 拒绝（worktree 检出下发起删除同拒，internal-api）', async () => {
    const h = harness(() => ({
      listTasks: () => Promise.resolve([stubCard('t1')]),
    }))
    try {
      h.seed()
      const before = h.counts()

      const { code } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(h.counts()).toEqual(before)
    } finally {
      h.domain.db.close()
    }
  })

  it('提交前任务卡复查查到新卡 → ERR_SPEC_TASK_CARDS_PRESENT，零删除（internal-api）', async () => {
    // 守卫首查空、复查非空——模拟「守卫通过后、提交前新卡入容器」被复查拦截
    let calls = 0
    const h = harness(() => ({
      listTasks: () => {
        calls += 1
        return Promise.resolve(calls === 1 ? [] : [stubCard('late-card')])
      },
    }))
    try {
      h.seed()
      const before = h.counts()

      const { data } = await codeOf(() =>
        h.service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      expect(calls).toBe(2)
      expect(data).toEqual({
        slug: SLUG,
        reason: 'cards-present',
        cardCount: 1,
      })
      expect(h.counts()).toEqual(before)
    } finally {
      h.domain.db.close()
    }
  })

  it('事务内重查：守卫通过后 spec 现值离开开放集 → ERR_SPEC_DELETE_NOT_ALLOWED 同码回滚零删除（竞窗①）', async () => {
    const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
    try {
      let service!: ForgeSpecsService
      // 复查窗口内并发流转注入点：守卫首查时把 spec 流出开放集（→ awaiting_approval）
      let flipped = false
      const face: ForgeTasksContainerCardsFace = {
        listTasks: () => {
          if (!flipped) {
            flipped = true
            service.transitionSpec({
              cwd: CWD,
              slug: SLUG,
              to: 'awaiting_approval',
              note: '守卫后并发流转',
              actor: 'ui',
            })
          }
          return Promise.resolve([])
        },
      }
      service = createForgeSpecsService({
        db: domain.db,
        repos: domain.repos,
        writeSpecDoc: () => {},
        taskCardsOf: () => face,
        onDiag: () => {},
      })
      service.createSpec({
        cwd: CWD,
        slug: SLUG,
        title: '演示规格',
        goals: [{ title: '目标一', acs: ['判据 A'] }],
        docRelPath: DOC,
      })
      const before = {
        specs: countOf(domain, 'spec_specs'),
        goals: countOf(domain, 'spec_goals'),
        acs: countOf(domain, 'spec_acs'),
        docs: countOf(domain, 'spec_docs'),
      }

      const { code, data } = await codeOf(() =>
        service.deleteSpecByKey({
          projectKey: PROJECT_KEY,
          slug: SLUG,
          mainRootKey: MAIN_ROOT_KEY,
        }),
      )

      // 事务体内重查发现现值 awaiting_approval → 同码拒绝，事务回滚零删除
      expect(code).toBe('ERR_SPEC_DELETE_NOT_ALLOWED')
      expect(data).toEqual({ slug: SLUG, status: 'awaiting_approval' })
      expect({
        specs: countOf(domain, 'spec_specs'),
        goals: countOf(domain, 'spec_goals'),
        acs: countOf(domain, 'spec_acs'),
        docs: countOf(domain, 'spec_docs'),
      }).toEqual(before)
      expect(service.getSpec({ cwd: CWD, slug: SLUG })?.spec.specStatus).toBe(
        'awaiting_approval',
      )
    } finally {
      domain.db.close()
    }
  })
})

describe('deleteSpecByKey 提交后盘上文档移除（任务 32，架构 §6.4 / INV-12 / INV-22b）', () => {
  it('删除事务提交后盘上登记文档被移除：移除缝收 (relPath, projectKey, cwd)，且移除时 spec 行已删（internal-api）', async () => {
    const root = mkdtempRoot()
    try {
      const absDoc = join(root, DOC)
      mkdirSync(dirname(absDoc), { recursive: true })
      writeFileSync(absDoc, '# demo\n', 'utf8')
      const calls: Array<{
        relPath: string
        projectKey: string
        cwd: string
        specRowsAtCall: number
      }> = []
      const h = harness(undefined, undefined, (relPath, projectKey, cwd) => {
        // 移除时点观测：spec 行数此刻必须为 0——证明移除发生在事务提交之后（INV-12）
        calls.push({
          relPath,
          projectKey,
          cwd,
          specRowsAtCall: countOf(h.domain, 'spec_specs'),
        })
        rmSync(absDoc)
      })
      h.seed()
      expect(existsSync(absDoc)).toBe(true)

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
        cwd: CWD,
      })

      expect(result.docRelPaths).toEqual([DOC])
      // 移除缝恰一次、参数为登记路径 + 归属键 + cwd 透传；盘上文件已消失
      expect(calls).toEqual([
        { relPath: DOC, projectKey: PROJECT_KEY, cwd: CWD, specRowsAtCall: 0 },
      ])
      expect(existsSync(absDoc)).toBe(false)
      // 成功埋点仍在：info 级 spec-deleted
      expect(h.diagPayloads.at(-1)).toMatchObject({
        event: 'spec-deleted',
        level: 'info',
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('移除前重查到登记路径已被新 spec 行占用 → 跳过移除 + warn 留痕，移除缝零调用（INV-22b 场景 B）', async () => {
    const removed: string[] = []
    // docs 替身按调用序变档：createSpec 的路径查重（第 1 次）返回 false 放行建 spec；
    // 删除提交后的移除前重查（第 2 次）返回 true——同 slug 新 spec 已登记同一路径。
    let relPathChecks = 0
    const occupiedDocs: DocsRepoFace = {
      upsert: () => {},
      getBySpec: () => undefined,
      relPathTaken: () => {
        relPathChecks += 1
        return relPathChecks >= 2
      },
      deleteBySpec: () => ({
        specId: 'removed-spec',
        relPath: DOC,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    }
    const h = harness(undefined, occupiedDocs, (relPath) => {
      removed.push(relPath)
    })
    h.seed()

    const result = await h.service.deleteSpecByKey({
      projectKey: PROJECT_KEY,
      slug: SLUG,
      mainRootKey: MAIN_ROOT_KEY,
    })

    // spec 行照删（返回登记路径），但文件移除被跳过——文件现属新登记，不可删
    expect(result.docRelPaths).toEqual([DOC])
    expect(removed).toEqual([])
    // 诊断恰两条：warn 跳过留痕 + info 成功埋点
    expect(h.diagPayloads).toHaveLength(2)
    expect(h.diagPayloads[0]).toMatchObject({
      event: 'spec-doc-remove-skipped',
      level: 'warn',
      projectId: PROJECT_KEY,
    })
    expect(h.diagPayloads[0]!.message).toContain(DOC)
  })

  it('文档移除失败：spec 行已删不回滚 + error 级 spec-doc-remove-failed 诊断携 slug/relPath/原因，不中断（function）', async () => {
    const h = harness(undefined, undefined, () => {
      throw new Error('disk full')
    })
    h.seed()

    // 移除失败不外抛——删除调用本身成功返回
    const result = await h.service.deleteSpecByKey({
      projectKey: PROJECT_KEY,
      slug: SLUG,
      mainRootKey: MAIN_ROOT_KEY,
    })

    expect(result.docRelPaths).toEqual([DOC])
    expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    expect(h.service.getSpec({ cwd: CWD, slug: SLUG })).toBeUndefined()
    // 诊断恰两条：error 失败留痕（携 slug/relPath/原因）+ info 成功埋点
    expect(h.diagPayloads).toHaveLength(2)
    expect(h.diagPayloads[0]).toMatchObject({
      event: 'spec-doc-remove-failed',
      level: 'error',
      projectId: PROJECT_KEY,
    })
    expect(h.diagPayloads[0]!.message).toContain(SLUG)
    expect(h.diagPayloads[0]!.message).toContain(DOC)
    expect(h.diagPayloads[0]!.message).toContain('disk full')
    expect(h.diagPayloads[1]).toMatchObject({
      event: 'spec-deleted',
      level: 'info',
    })
  })

  it('移除缝缺席：跳过移除并留 error 级诊断（诚实降级），spec 行照删（function）', async () => {
    const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
    try {
      const diagPayloads: Omit<DiagEventPayload, 'process'>[] = []
      const service: ForgeSpecsService = createForgeSpecsService({
        db: domain.db,
        repos: domain.repos,
        writeSpecDoc: () => {},
        // 缺席形态：不注入 removeSpecDoc（§6.4 诚实降级面）
        taskCardsOf: emptyCardsFace,
        onDiag: (payload) => diagPayloads.push(payload),
      })
      service.createSpec({
        cwd: CWD,
        slug: SLUG,
        title: '演示规格',
        goals: [{ title: '目标一', acs: ['判据 A'] }],
        docRelPath: DOC,
      })

      const result = await service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(
        (
          domain.db.prepare('SELECT COUNT(*) AS n FROM spec_specs').get() as {
            n: number
          }
        ).n,
      ).toBe(0)
      // 诊断恰两条：error 缺席留痕 + info 成功埋点
      expect(diagPayloads).toHaveLength(2)
      expect(diagPayloads[0]).toMatchObject({
        event: 'spec-doc-remove-failed',
        level: 'error',
        projectId: PROJECT_KEY,
      })
      expect(diagPayloads[0]!.message).toContain('removeSpecDoc')
      expect(diagPayloads[0]!.message).toContain(DOC)
    } finally {
      domain.db.close()
    }
  })
})

describe('deleteSpecByKey 删除后三查询面不可达（任务 33，function）', () => {
  it('listSpecs 默认视图与显式全状态筛选（含 discarded）均不返回该 slug', async () => {
    const h = harness()
    try {
      h.seed()
      h.transitionTo('discarded')
      await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      // 默认视图（服务层单点过滤）不含已删 slug
      expect(
        h.service.listSpecs({ cwd: CWD }).map((s) => s.slug),
      ).not.toContain(SLUG)
      // 显式全状态筛选（最宽可达视图）也不返回——删除后零残留，不是被默认过滤掩盖
      expect(
        h.service.listSpecs({ cwd: CWD, statusFilter: [...SPEC_STATUSES] }),
      ).toEqual([])
    } finally {
      h.domain.db.close()
    }
  })

  it('getSpec（query_spec 后端）与 getSpecAnchor（锚定缝）均查不到', async () => {
    const h = harness()
    try {
      h.seed()
      await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      expect(h.service.getSpec({ cwd: CWD, slug: SLUG })).toBeUndefined()
      expect(h.service.getSpecAnchor({ cwd: CWD, slug: SLUG })).toBeUndefined()
    } finally {
      h.domain.db.close()
    }
  })

  it('enter_spec 锚定已删 slug → 失败 DTO ERR_SPEC_NOT_FOUND，零写入零挂起', async () => {
    const h = harness()
    try {
      h.seed()
      await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
        mainRootKey: MAIN_ROOT_KEY,
      })

      // enter_spec 的存在性/锚定缝接真服务读面（生产装配同一 read 单源），
      // 意图写入缝在测试侧组合根以替身组装。
      const appended: {
        type: typeof FORGE_SPEC_EVENT_TYPE
        data: ForgeSpecState
      }[] = []
      const pending = new PendingSpecIntents()
      const session = sessionOf()
      const tool = createEnterSpecTool({
        loggedOf: () => ({ active: false, slug: null }),
        intent: {
          sink: { append: (_s, type, data) => appended.push({ type, data }) },
          agentsOf: () => turnBoundaryFace(),
          pending,
        },
        querySpec: (slug) =>
          h.service.getSpec({ cwd: CWD, slug })?.spec.specStatus,
        queryAnchor: (slug) => h.service.getSpecAnchor({ cwd: CWD, slug }),
      })
      const out = (await tool.execute({ slug: SLUG }, execOf(CWD))) as {
        ok: boolean
        code: string
      }

      // callToolFace 把 typed SpecError 收敛为失败 DTO（enter-spec.test.ts 先例）
      expect(out.ok).toBe(false)
      expect(out.code).toBe('ERR_SPEC_NOT_FOUND')
      expect(appended).toEqual([])
      expect(pending.get(session)).toBeUndefined()
    } finally {
      h.domain.db.close()
    }
  })
})

/** 测试临时根（mkdtemp 单源——每用例独立目录，用例自清理）。 */
function mkdtempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'dsh-spec-delete-'))
}
