// 删除守卫跨插件贯通（spec-discard-and-delete disc-1）：spec + task-loop 双真实插件装
// 同一真实 cordis Context，spec 删除守卫经 forge/task-cards-query serial 查询事件现发取数
// （forgeTasks 服务键 M2 退役后的既定径）——
//   ① 容器零卡：deleteSpecByKey 放行（spec 行删除落库）；
//   ② 容器有卡（add_tasks 真实建卡）：删除被拒 ERR_SPEC_TASK_CARDS_PRESENT
//      reason=cards-present（卡数随 data 携带）；
//   ③ task-loop 卸载后守卫查询无应答 → service-absent fail-closed（宁拒勿删）。
// 删除驱动面 = m.specs.deleteSpecByKey（域服务单源——被装 spec 插件同一删除动词实现），
// 取数闭包 = 生产装配同款 taskCardsFaceOf(ctx)（assemble.ts 装配位注入）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { projectKeyOf as deriveProjectKey } from '../../lib/path/src/project-key.js'
import { cleanupTempRoots, execOf, mountPlugins } from './assemble.js'

// worker spawn 替身（进程外装配面——本文件无循环启动用例，防装配链拉真 spawn；smoke 先例同构）
vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

afterEach(() => {
  cleanupTempRoots()
})

/** 种一个 draft spec（直连域装配 seed 面——deleteSpecByKey 判据：draft 可硬删） */
function seedDraftSpec(
  m: Awaited<ReturnType<typeof mountPlugins>>,
  slug: string,
): string {
  m.specs!.createSpec({
    cwd: m.root,
    slug,
    title: '删除守卫探针',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: `.forge/specs/${slug}/spec.md`,
  })
  return deriveProjectKey(m.root)
}

describe('删除守卫跨插件贯通：forge/task-cards-query 经真实 cordis serial 取数', () => {
  it('容器零卡 → 删除放行（spec 行落库删除）', async () => {
    const m = await mountPlugins()
    try {
      await Promise.all([m.fibers.spec, m.fibers.taskLoop])
      const projectKey = seedDraftSpec(m, 'zero-cards')
      const result = await m.specs!.deleteSpecByKey({
        projectKey,
        slug: 'zero-cards',
        mainRootKey: projectKey,
        cwd: m.root,
      })
      expect(result.docRelPaths).toEqual([`.forge/specs/zero-cards/spec.md`])
      expect(
        m.specs!.getSpecByKey({ projectKey, slug: 'zero-cards' }),
      ).toBeUndefined()
    } finally {
      await m.dispose()
    }
  })

  it('容器有卡（add_tasks 真实建卡）→ 删除被拒 reason=cards-present', async () => {
    const m = await mountPlugins()
    try {
      await Promise.all([m.fibers.spec, m.fibers.taskLoop])
      const projectKey = seedDraftSpec(m, 'with-cards')
      const added = (await m.byName.get('add_tasks')!.execute(
        {
          slug: 'with-cards',
          tasks: [
            {
              local_id: '1',
              title: '守卫探针卡',
              expert: 'feature-builder',
              tiers: ['function'],
              acceptance_criteria: ['判据 A'],
            },
          ],
        },
        execOf(m.root),
      )) as { ok: boolean }
      expect(added.ok).toBe(true)
      await expect(
        m.specs!.deleteSpecByKey({
          projectKey,
          slug: 'with-cards',
          mainRootKey: projectKey,
          cwd: m.root,
        }),
      ).rejects.toMatchObject({
        code: 'ERR_SPEC_TASK_CARDS_PRESENT',
        data: { slug: 'with-cards', reason: 'cards-present', cardCount: 1 },
      })
      // 宁拒勿删：spec 行仍在库
      expect(
        m.specs!.getSpecByKey({ projectKey, slug: 'with-cards' })?.spec.slug,
      ).toBe('with-cards')
    } finally {
      await m.dispose()
    }
  })

  it('task-loop 卸载后守卫查询无应答 → service-absent fail-closed（宁拒勿删）', async () => {
    const m = await mountPlugins()
    try {
      await Promise.all([m.fibers.spec, m.fibers.taskLoop])
      const projectKey = seedDraftSpec(m, 'loop-gone')
      await m.fibers.taskLoop.then((f) =>
        (f as { dispose(): unknown }).dispose(),
      )
      await expect(
        m.specs!.deleteSpecByKey({
          projectKey,
          slug: 'loop-gone',
          mainRootKey: projectKey,
          cwd: m.root,
        }),
      ).rejects.toMatchObject({
        code: 'ERR_SPEC_TASK_CARDS_PRESENT',
        data: { slug: 'loop-gone', reason: 'service-absent' },
      })
    } finally {
      await m.dispose()
    }
  })
})
