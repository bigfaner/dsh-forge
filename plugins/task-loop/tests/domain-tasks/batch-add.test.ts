// batchAddTasks 域层批量两遍式写点随迁测试（plugin-task-loop 1.7——code-design §1 RED 面；
// task-tools-card-query——任务项 tiers 必填非空入收集制校验）。
import { beforeEach, describe, expect, it } from 'vitest'
import { addTask, batchAddTasks } from '../../host/domain/tasks/add.js'
import { BatchInvalidError } from '../../host/domain/tasks/errors.js'
import { createTasksHarness, countRows, type TasksHarness } from './harness.js'
import type { TaskScope } from '../../host/domain/tasks/types.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

describe('RED1 收集制校验（非 fail-fast）+ 零落库', () => {
  it('三条各有不同错误 → 一次返回三个错误（各自 index/field/fixHint）+ 零落库', async () => {
    const badContext: { K: string | number } = { K: 1 }
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: '1',
          type: 'coding-feature',
          tiers: ['function'],
          title: '',
        }, // 缺 title
        {
          acceptanceCriteria: ['验收判据'],
          localId: '2',
          title: 'B',
          type: 'coding-feature',
          tiers: ['function'],
          dependsOn: ['ghost'],
        }, // dependsOn 悬空
        {
          acceptanceCriteria: ['验收判据'],
          localId: '3',
          title: 'C',
          type: 'coding-feature',
          tiers: ['function'],
          context: badContext as Readonly<Record<string, string>>,
        }, // context 值非字符串
      ],
    }).catch((e) => e)
    expect(err).toBeInstanceOf(BatchInvalidError)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors).toHaveLength(3)
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'title',
      fixHint: expect.any(String),
    })
    expect(errors[1]).toMatchObject({
      index: 2,
      field: 'context',
      fixHint: expect.stringContaining('KEY=VALUE'),
    })
    expect(errors[2]).toMatchObject({
      index: 1,
      field: 'dependsOn',
      code: 'ERR_DEPENDENCY_DANGLING',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('tiers 必填非空 + 词表封闭（收集制单源——域动词 batchAddTasks 同拒）+ 零落库', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: '1',
          title: 'A',
          type: 'coding-feature',
        }, // tiers 缺席
        {
          acceptanceCriteria: ['验收判据'],
          localId: '2',
          title: 'B',
          type: 'coding-feature',
          tiers: [],
        }, // 空
        {
          acceptanceCriteria: ['验收判据'],
          localId: '3',
          title: 'C',
          type: 'coding-feature',
          tiers: ['quantum'],
        }, // 词表外
      ],
    }).catch((e) => e)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors.map((e) => e.code)).toEqual([
      'ERR_TIERS_REQUIRED',
      'ERR_TIERS_REQUIRED',
      'ERR_TIERS_INVALID',
    ])
    // ERR_TIERS_INVALID 提示列六值及含义（DELIVERY_TIER_MEANINGS 三要素单源派生）
    const invalid = errors[2]!
    for (const tier of [
      'ui',
      'public-api',
      'internal-api',
      'function',
      'chore',
      'docs',
    ]) {
      expect(invalid.fixHint).toContain(tier)
    }
    expect(invalid.fixHint).toContain('交付物：')
    expect(invalid.fixHint).toContain('验证：')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('写入 tiers 保序去重（normalizeTiers 同口径落列）', async () => {
    const r = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'a',
          title: 'A',
          type: 'coding-feature',
          tiers: ['ui', 'ui', 'docs', 'function'],
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'b',
          title: 'B',
          type: 'coding-feature',
          tiers: ['internal-api', 'internal-api', 'function'],
        },
      ],
    })
    const tiersOf = (localId: string): readonly string[] => {
      const taskId = (r.results ?? []).find(
        (x) => x.localId === localId,
      )!.taskId
      const row = h.db
        .prepare(`SELECT tiers FROM task_tasks WHERE id = ?`)
        .get(taskId) as { tiers: string }
      return JSON.parse(row.tiers) as string[]
    }
    expect(tiersOf('a')).toEqual(['ui', 'docs', 'function']) // 保序去重
    expect(tiersOf('b')).toEqual(['internal-api', 'function']) // 存量旧值换算 + 保序去重
  })
})

describe('AC 建卡门（收集制——ERR_AC_REQUIRED，判据单源谓词）', () => {
  it('缺席/空数组/空白条目逐项收集，message 区分两类 + 零落库', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        { localId: '1', title: 'A', tiers: ['function'] }, // AC 缺席
        {
          localId: '2',
          title: 'B',
          tiers: ['function'],
          acceptanceCriteria: [],
        }, // 空数组
        {
          localId: '3',
          title: 'C',
          tiers: ['function'],
          acceptanceCriteria: ['合格判据', '   '],
        }, // 空白条目
      ],
    }).catch((e) => e)
    expect(err).toBeInstanceOf(BatchInvalidError)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors).toHaveLength(3)
    for (const e of errors) {
      expect(e).toMatchObject({
        field: 'acceptanceCriteria',
        code: 'ERR_AC_REQUIRED',
        fixHint: expect.any(String),
      })
    }
    expect(errors[0]!.message).toContain('缺席或为空数组')
    expect(errors[1]!.message).toContain('缺席或为空数组')
    expect(errors[2]!.message).toContain('第 2 条为空白')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('多任务 AC 不合规一次报全（各自 index/localId）+ 零落库', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          localId: 'a',
          title: 'A',
          tiers: ['function'],
          acceptanceCriteria: ['\t'],
        },
        {
          localId: 'b',
          title: 'B',
          tiers: ['function'],
          acceptanceCriteria: ['合格判据'],
        },
        { localId: 'c', title: 'C', tiers: ['function'] },
      ],
    }).catch((e) => e)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({ index: 0, code: 'ERR_AC_REQUIRED' })
    expect(errors[1]).toMatchObject({ index: 2, code: 'ERR_AC_REQUIRED' })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('RED2 批内环', () => {
  it('批内 A↔B 环 → ERR_DEPENDENCY_CYCLE 一次性指出 + 零落库', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'a',
          title: 'A',
          type: 'coding-feature',
          tiers: ['function'],
          dependsOn: ['b'],
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'b',
          title: 'B',
          type: 'coding-feature',
          tiers: ['function'],
          dependsOn: ['a'],
        },
      ],
    }).catch((e) => e)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors[0]).toMatchObject({ code: 'ERR_DEPENDENCY_CYCLE' })
    expect(errors[0]!.message).toContain('a → b → a')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
    expect(countRows(h, 'task_edges')).toBe(0)
  })
})

describe('RED3 全过批：两遍式单事务落库 + reused 按条命中 + tiers 落列', () => {
  it('批内互引连边；库内既有 reused 不阻断他条（逐条结果 + 汇总计数）', async () => {
    // 库内既有任务（无 fix 链源——批条亦无 sourceTask，常规批条恒 added；断言 added=3）
    const existing = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
      brief: '同文',
    })
    const r = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'a',
          title: 'A',
          type: 'coding-feature',
          tiers: ['ui'],
          dependsOn: ['b'],
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'b',
          title: 'B',
          type: 'coding-feature',
          tiers: ['ui'],
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'c',
          title: 'C',
          type: 'coding-feature',
          tiers: ['function'],
          before: ['a'],
        },
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.summary).toMatchObject({ added: 3, reused: 0 })
    // 批内互引：a → b（manual）；c → a（before 反转）
    const edgeAb = h.db
      .prepare(
        `SELECT origin FROM task_edges WHERE task_id = ? AND prerequisite_id = ?`,
      )
      .get(r.results![0]!.taskId, r.results![1]!.taskId)
    expect(edgeAb).toMatchObject({ origin: 'manual' })
    const edgeCa = h.db
      .prepare(
        `SELECT origin FROM task_edges WHERE task_id = ? AND prerequisite_id = ?`,
      )
      .get(r.results![0]!.taskId, r.results![2]!.taskId)
    expect(edgeCa).toMatchObject({ origin: 'manual' })
    const facetsRow = h.db
      .prepare(`SELECT tiers FROM task_tasks WHERE id = ?`)
      .get(r.results![0]!.taskId) as { tiers: string }
    expect(JSON.parse(facetsRow.tiers)).toEqual(['ui'])
    expect(existing.taskId).toBeDefined()
  })

  it('fix 去重命中且既有卡 AC 为空 → 同事务补写 ac_json + update-ac 审计行，回执仍 reused', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['源判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
    })
    h.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json,
         scope_json, context_json, fix_of_task_id, complexity, project_key, created_at, updated_at)
       VALUES ('t-seed-fix', 'alpha', 'fix-0', 'F', '', 'pending', '同文', NULL, NULL, '{}', ?, 'medium', ?, ?, ?)`,
      )
      .run(
        src.taskId,
        h.projectKey,
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
      )
    const r = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['批条补写判据'],
          localId: 'fix-1',
          title: 'F',
          type: 'coding-fix',
          tiers: ['internal-api'],
          brief: '同文',
          context: {},
          sourceTask: { slug: 'alpha', localId: src.localId },
          blockSource: true,
        },
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.summary).toMatchObject({ added: 0, reused: 1 })
    const row = h.db
      .prepare(`SELECT ac_json FROM task_tasks WHERE id = 't-seed-fix'`)
      .get() as { ac_json: string }
    expect(JSON.parse(row.ac_json)).toEqual(['批条补写判据']) // 既有卡被补写，零新卡
    const rec = h.db
      .prepare(
        `SELECT payload_json, actor FROM task_records WHERE task_id = 't-seed-fix' AND verb = 'update-ac'`,
      )
      .get() as {
      payload_json: string
      actor: string
    }
    expect(rec.actor).toBe('core')
    expect(JSON.parse(rec.payload_json)).toEqual(['批条补写判据'])
  })

  it('批内重复 localId 拒全批（ERR_DUP_LOCAL_ID）', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'a',
          title: 'A',
          type: 'coding-feature',
          tiers: ['function'],
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'a',
          title: 'A-dup',
          type: 'coding-feature',
          tiers: ['function'],
        },
      ],
    }).catch((e) => e)
    expect((err as BatchInvalidError).data.errors[0]).toMatchObject({
      code: 'ERR_DUP_LOCAL_ID',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('RED4 scope 形制 + fix 链逐条 + 链深上溯', () => {
  it('scope 形制非法 → 逐条错误一次报全（绝对路径/未知键/跨数组重复）+ 零落库', async () => {
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: '1',
          title: 'A',
          type: 'coding-feature',
          tiers: ['function'],
          scope: { created: ['Z:\\abs\\path.ts'] },
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: '2',
          title: 'B',
          type: 'coding-feature',
          tiers: ['function'],
          scope: { touched: ['x.ts'] } as TaskScope,
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: '3',
          title: 'C',
          type: 'coding-feature',
          tiers: ['function'],
          scope: { created: ['a.ts'], modified: ['a.ts'] },
        },
      ],
    }).catch((e) => e)
    const errors = (err as BatchInvalidError).data.errors
    expect(errors.filter((e) => e.field === 'scope')).toHaveLength(3)
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('fix 链 blockSource 逐条生效（同事务锁源置 blocked + auto-block 记录）；disc 条零边', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
    })
    const r = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'fix-1',
          title: 'F1',
          type: 'coding-fix',
          tiers: ['internal-api'],
          sourceTask: { slug: 'alpha', localId: src.localId },
          blockSource: true,
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'disc-1',
          title: 'F2',
          type: 'coding-fix',
          tiers: ['internal-api'],
          sourceTask: { slug: 'alpha', localId: src.localId },
        },
      ],
    })
    expect(r.ok).toBe(true)
    const srcStatus = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(src.taskId) as { task_status: string }
    expect(srcStatus.task_status).toBe('blocked')
    const fixEdges = h.db
      .prepare(
        `SELECT COUNT(*) AS n FROM task_edges WHERE prerequisite_id IN (?, ?) AND origin = 'fix-chain'`,
      )
      .get(r.results![0]!.taskId, r.results![1]!.taskId) as { n: number }
    expect(fixEdges.n).toBe(1) // 仅 fix-1 挂等待边
  })

  it('链深上限沿 fix_of_task_id 列上溯（收集制——dry-run 即拒，零落库）；disc 继任不耗深', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
    })
    let sourceLocalId = src.localId
    for (let i = 1; i <= 6; i++) {
      const fix = await addTask(h.verbDeps, {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: `F${i}`,
        type: 'coding-fix',
        sourceTask: { slug: 'alpha', localId: sourceLocalId },
        blockSource: true,
      })
      sourceLocalId = fix.localId
    }
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'fix-7',
          title: 'F7',
          type: 'coding-fix',
          tiers: ['internal-api'],
          sourceTask: { slug: 'alpha', localId: sourceLocalId },
          blockSource: true,
        },
      ],
    }).catch((e) => e)
    expect((err as BatchInvalidError).data.errors[0]).toMatchObject({
      code: 'ERR_CHAIN_DEPTH_EXCEEDED',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(7)

    // disc 继任不耗深：未阻塞源上派 disc（不耗深、零等待边），disc 上再派 fix-7 放行（fix 祖先仅一级）
    const s2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S2',
      type: 'coding-feature',
    })
    const disc = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'D',
      type: 'coding-enhancement',
      sourceTask: { slug: 'alpha', localId: s2.localId },
    })
    expect(disc.localId).toBe('disc-1')
    const r2 = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'fix-7',
          title: 'F7b',
          type: 'coding-fix',
          tiers: ['internal-api'],
          sourceTask: { slug: 'alpha', localId: 'disc-1' },
          blockSource: true,
        },
      ],
    })
    expect(r2.ok).toBe(true)
  })

  it('带 sourceTask 项 local_id 形制：fix 项非 fix-N / disc 项非 disc-N → ERR_FIX_LOCAL_ID_FORM 收集拒', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
    })
    const err = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'f1',
          title: 'F',
          type: 'coding-fix',
          tiers: ['internal-api'],
          sourceTask: { slug: 'alpha', localId: src.localId },
          blockSource: true,
        },
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'x1',
          title: 'D',
          type: 'coding-enhancement',
          tiers: ['function'],
          sourceTask: { slug: 'alpha', localId: src.localId },
        },
      ],
    }).catch((e) => e)
    const errors = (err as BatchInvalidError).data.errors
    expect(
      errors.filter((e) => e.code === 'ERR_FIX_LOCAL_ID_FORM'),
    ).toHaveLength(2)
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(1)
  })
})

describe('域动词派生不经子集门（delivery-tiers-unification #4——修复卡/债务卡走域动词）', () => {
  it('fix 链派生经域动词 batchAddTasks 成功落库，零 ERR_TIERS_OUTSIDE_SPEC', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
      tiers: ['function'],
    })
    const r = await batchAddTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      tasks: [
        {
          acceptanceCriteria: ['验收判据'],
          localId: 'fix-1',
          title: 'F1',
          type: 'coding-fix',
          tiers: ['internal-api'], // 派生卡档位继承源卡语义，域动词不做 spec 词表子集检查
          sourceTask: { slug: 'alpha', localId: src.localId },
          blockSource: true,
        },
      ],
    })
    expect(r.ok).toBe(true)
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(2)
  })

  it('域动词派生面（host/domain/tasks/add.ts）零 spec tiers 查询——源码级机检：不 import plugin-events、不含 ERR_TIERS_OUTSIDE_SPEC', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(
      new URL('../../host/domain/tasks/add.ts', import.meta.url),
      'utf8',
    )
    expect(src).not.toContain('plugin-events')
    expect(src).not.toContain('ERR_TIERS_OUTSIDE_SPEC')
  })
})
