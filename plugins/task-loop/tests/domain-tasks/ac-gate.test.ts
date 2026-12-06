// AC 建卡门测试（spec task-loop-ac-required-on-create——addTask / updateTask 域层单条门）。
// 判据单源 = ac-predicate.ts 纯谓词；缺席、空数组、任一条 trim 后为空白三者同拒（ERR_AC_REQUIRED），
// 零落库；updateTask 给定且不合格 → 拒（带 taskRef、ac_json 不变），存量 0 AC 任务追加非空 AC 仍合法。
import { beforeEach, describe, expect, it } from 'vitest'
import { acceptanceCriteriaIssue } from '../../host/domain/tasks/ac-predicate.js'
import { AcceptanceCriteriaRequiredError } from '../../host/domain/tasks/errors.js'
import { addTask } from '../../host/domain/tasks/add.js'
import { updateTask } from '../../host/domain/tasks/update.js'
import {
  countRows,
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from './harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

describe('acceptanceCriteriaIssue 判据单源谓词', () => {
  it('缺席 → 不合格原因', () => {
    expect(acceptanceCriteriaIssue(undefined)).toBeDefined()
  })

  it('空数组 → 不合格原因', () => {
    expect(acceptanceCriteriaIssue([])).toBeDefined()
  })

  it('任一条 trim 后空白 → 第 N 条原因', () => {
    expect(acceptanceCriteriaIssue(['合格判据', '   '])).toMatch(/第 2 条/)
    expect(acceptanceCriteriaIssue(['\t'])).toMatch(/第 1 条/)
  })

  it('全部非空字符串 → 合格（undefined）', () => {
    expect(acceptanceCriteriaIssue(['a', 'b'])).toBeUndefined()
  })
})

describe('addTask AC 建卡门（零落库）', () => {
  it.each([
    ['缺席', undefined],
    ['空数组', []],
    ['空白条目', ['ok', '   ']],
  ])('AC %s → ERR_AC_REQUIRED，零落库', async (_name, ac) => {
    await expect(
      addTask(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'A',
        ...(ac === undefined
          ? {}
          : { acceptanceCriteria: ac as readonly string[] }),
      }),
    ).rejects.toMatchObject({
      code: 'ERR_AC_REQUIRED',
      name: 'AcceptanceCriteriaRequiredError',
    })
    expect(countRows(h, 'task_tasks')).toBe(0)
    expect(countRows(h, 'task_edges')).toBe(0)
    expect(countRows(h, 'task_records')).toBe(0)
  })

  it('非空 AC 正常建卡', async () => {
    const r = await addTask(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      acceptanceCriteria: ['判据一'],
    })
    expect(r.reused).toBe(false)
    expect(countRows(h, 'task_tasks')).toBe(1)
  })
})

describe('updateTask AC 判据门', () => {
  it('给定空数组 → ERR_AC_REQUIRED（data 带 taskRef），ac_json 不变', async () => {
    const t = seedTask(h, 'alpha', '1', { status: 'pending', acJson: null })
    const err = await updateTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: '1' },
      acceptanceCriteria: [],
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AcceptanceCriteriaRequiredError)
    expect((err as AcceptanceCriteriaRequiredError).data.taskRef).toEqual({
      slug: 'alpha',
      localId: '1',
    })
    const row = h.db
      .prepare(`SELECT ac_json FROM task_tasks WHERE id = ?`)
      .get(t) as { ac_json: string | null }
    expect(row.ac_json).toBeNull()
  })

  it('给定含空白条目 → 拒，ac_json 不变', async () => {
    const t = seedTask(h, 'alpha', '1', {
      status: 'pending',
      acJson: JSON.stringify(['旧判据']),
    })
    await expect(
      updateTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId: '1' },
        acceptanceCriteria: ['新判据', ' '],
      }),
    ).rejects.toMatchObject({ code: 'ERR_AC_REQUIRED' })
    const row = h.db
      .prepare(`SELECT ac_json FROM task_tasks WHERE id = ?`)
      .get(t) as { ac_json: string }
    expect(JSON.parse(row.ac_json)).toEqual(['旧判据'])
  })

  it('存量 0 AC 任务（pending）追加非空 AC → 成功写入 ac_json + update-ac 审计行', async () => {
    const t = seedTask(h, 'alpha', '1', { status: 'pending', acJson: null })
    const snap = await updateTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: '1' },
      acceptanceCriteria: ['新判据'],
    })
    expect(snap.acceptanceCriteria).toEqual(['新判据'])
    const row = h.db
      .prepare(`SELECT ac_json FROM task_tasks WHERE id = ?`)
      .get(t) as { ac_json: string }
    expect(JSON.parse(row.ac_json)).toEqual(['新判据'])
    expect(
      h.db
        .prepare(
          `SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'update-ac'`,
        )
        .get(t),
    ).toMatchObject({ n: 1 })
  })
})
