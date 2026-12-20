// submit_task 工具层契约测试（plugin-task-loop——阶段一入参面
// 收口 28→14；——facets 顶层入参退役 14→13，强制域门改读
// 任务定义 tiers 列）：顶层恰 13 项必填前三；gate/blocked/files/evidence/evidence_debt 对象化；
// ac_results 只带 {met, evidence?}——条数同数门 + 判据原文服务端补齐；文件并集去掉
// removed；互斥与在场性门；落库 fields 不带 testsPassed/testsFailed/coverage。
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  ToolArgsError,
} from '@deepseek-ai/dsh-tools'
import { BlockClassificationRequiredError } from '../../host/domain/tasks/errors.js'
import {
  acResultsOf,
  blockedOf,
  createSubmitTaskTool,
  expectedEvidenceSkeleton,
  filesUnionOf,
  gateOf,
} from '../../host/tools/submit-task.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import { toolRunCtx } from '../support/tool-run-ctx.js'
import type { TaskSettledPayload } from '@dsh-forge/lib-api/plugin-events'
import type { ToolArgsRecord, ToolArgValue } from '../../host/tools/args.js'

type JsonSchemaLike = {
  description?: string
  properties?: Record<string, JsonSchemaLike>
  items?: JsonSchemaLike
}

const FULL_GATE = { compile: true, fmt: true, lint: true, test: true }

let h: TasksHarness
let exec: (
  args: Record<string, ToolArgValue>,
) => Promise<{ taskId: string; status: string }>
let tool: ReturnType<typeof createSubmitTaskTool>

beforeEach(() => {
  h = createTasksHarness()
  tool = createSubmitTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
  })
  exec = async (args: Record<string, ToolArgValue>) =>
    (await tool.execute(
      { slug: 'alpha', local_id: '1', ...args },
      {},
    )) as Awaited<ReturnType<typeof exec>>
})

/** 种 in_progress 任务（ac_json 可选——AC 证据门用；type 默认 coding-feature；localId 缺省 "1"；tiers 列可选——强制域门用） */
function seedInProgress(
  acJson: string[] | null,
  type = 'coding-feature',
  localId = '1',
  tiers?: readonly string[],
): string {
  return seedTask(h, 'alpha', localId, {
    status: 'in_progress',
    type,
    ...(acJson !== null
      ? { acJson: JSON.stringify(acJson) }
      : { acJson: null }),
    ...(tiers !== undefined ? { tiers } : {}),
  })
}

/**
 * 检出根注入缝（测试侧组合根装配，替身只在测试进程）：临时检出根内按容器 slug（alpha）
 * 段真建欠账 spec 文件，并重建工具注入 resolveCheckoutRoot——生产装配恒组装该缝
 * （createTasksService），夹具不注入即「缝缺席」，走通用例须注入。
 */
function withCheckoutRoot(): void {
  const root = mkdtempSync(join(tmpdir(), 'submit-checkout-'))
  const spec = join(root, 'e2e', 'specs', 'alpha', 'a.spec.ts')
  mkdirSync(join(spec, '..'), { recursive: true })
  writeFileSync(spec, '', 'utf8')
  tool = createSubmitTaskTool({
    verbDeps: { ...h.verbDeps, resolveCheckoutRoot: async () => root },
    resolveProjectKey: () => h.projectKey,
  })
}

describe('入参面 14 项（顶层 schema 键集与必填）', () => {
  it('properties 恰为 14 项、required 为 slug/local_id/result', () => {
    const props = Object.keys(
      (tool.parameters as { properties: Record<string, object> }).properties,
    ).sort()
    expect(props).toEqual(
      [
        'ac_results',
        'blocked',
        'commit_hash',
        'evidence',
        'evidence_debt',
        'files',
        'gate',
        'key_decisions',
        'local_id',
        'notes',
        'preflight',
        'result',
        'slug',
        'summary',
      ].sort(),
    )
    expect(tool.parameters.required).toEqual(['slug', 'local_id', 'result'])
    // 入参根开放（作者方言隐式——顶层严格按裁决删除；未知键由注册缝丢弃层过滤）
    expect(
      (tool.parameters as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBeUndefined()
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('入参前置校验（defineTool）：slug 非字符串即拒 ToolArgsError，执行体不触达', async () => {
    await expect(
      tool.execute({ slug: 123, local_id: '1', result: 'success' }, {}),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ slug: 123, local_id: '1', result: 'success' }, {}),
    ).rejects.toThrow(/slug/)
  })

  it('slug / local_id / result 缺席即拒；result 非法词表拒', async () => {
    await expect(tool.execute({ local_id: '1' }, {})).rejects.toThrow(/slug/)
    await expect(tool.execute({ slug: 'alpha' }, {})).rejects.toThrow(
      /local_id/,
    )
    await expect(
      tool.execute({ slug: 'alpha', local_id: '1' }, {}),
    ).rejects.toThrow(/result/)
    await expect(exec({ result: 'nope' })).rejects.toThrow(ToolArgsError)
    await expect(exec({ result: 'nope' })).rejects.toThrow(/result/)
    await expect(tool.execute('nope', {})).rejects.toThrow(ToolArgsError)
  })

  it('result=success 未带 summary → 域门拒', async () => {
    seedInProgress(null)
    await expect(exec({ result: 'success' })).rejects.toThrow()
    await expect(exec({ result: 'success', summary: '  ' })).rejects.toThrow()
  })
})

describe('gate 对象（all-or-none + coverage 0–1）', () => {
  it('四布尔同给走通；缺一拒；空 gate 对象拒；孤 coverage 拒', () => {
    expect(gateOf({ gate: { ...FULL_GATE, coverage: 0.8 } })).toMatchObject({
      compile: true,
      fmt: true,
      lint: true,
      test: true,
      coverage: 0.8,
    })
    expect(gateOf({})).toBeUndefined()
    expect(() => gateOf({ gate: { compile: true, test: true } })).toThrow(
      /all-or-none/,
    )
    expect(() => gateOf({ gate: {} })).toThrow(/all-or-none/)
    expect(() => gateOf({ gate: { coverage: 0.8 } })).toThrow(
      /gate\.coverage — expected the four gate results/,
    )
  })

  it('coverage 超 0–1 拒（方言外约束——执行点 gateOf，schema 不承载上下界）', () => {
    expect(() => gateOf({ gate: { ...FULL_GATE, coverage: 1.2 } })).toThrow(
      /between 0 and 1/,
    )
    expect(() => gateOf({ gate: { ...FULL_GATE, coverage: -0.1 } })).toThrow(
      /between 0 and 1/,
    )
  })

  it('coverage 0–1 越界经工具 execute 在执行点被拒（AC——defineTool 前置校验放行 number，越界由 gateOf 拒）', async () => {
    seedInProgress(null)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        gate: { ...FULL_GATE, coverage: 1.5 },
      }),
    ).rejects.toThrow(/coverage must be a number between 0 and 1/)
  })

  it('AC 证据门：带判据任务 gate.test!==true 拒；全绿 gate + 同数核销走通', async () => {
    seedInProgress(['A'], 'coding-feature', '2')
    await expect(
      exec({
        local_id: '2',
        result: 'success',
        summary: 'done',
        gate: { ...FULL_GATE, test: false },
        ac_results: [{ met: true }],
      }),
    ).rejects.toThrow()
    // 全绿 gate + 同数核销走通
    const r = await exec({
      local_id: '2',
      result: 'success',
      summary: 'done',
      gate: FULL_GATE,
      ac_results: [{ met: true }],
    })
    expect(r.status).toBe('completed')
  })
})

describe('ac_results（同数同序 + 判据原文服务端补齐）', () => {
  it('条数与定义不等即拒（含省略按 0 计 vs 定义 1 条）', async () => {
    seedInProgress(['判据 A', '判据 B'])
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        gate: FULL_GATE,
        ac_results: [{ met: true }],
      }),
    ).rejects.toThrow(/exactly 2 item/)
    await expect(
      exec({ result: 'success', summary: 'done', gate: FULL_GATE }),
    ).rejects.toThrow(/exactly 2 item/)
  })

  it('同数时落库判据文本 = 定义同序原文（agent 不回抄 criterion）', async () => {
    const id = seedInProgress(['判据 A', '判据 B'])
    const r = await exec({
      result: 'success',
      summary: 'done',
      gate: FULL_GATE,
      ac_results: [
        { met: true, evidence: 'vitest run — 3 passed' },
        { met: true },
      ],
    })
    expect(r.status).toBe('completed')
    const acRow = h.db
      .prepare(`SELECT ac_results_json FROM task_settlements WHERE task_id = ?`)
      .get(id) as { ac_results_json: string }
    expect(JSON.parse(acRow.ac_results_json)).toEqual([
      { criterion: '判据 A', met: true, evidence: 'vitest run — 3 passed' },
      { criterion: '判据 B', met: true },
    ])
  })

  it('定义无判据的非修复任务省略 ac_results 可通过；met=false 单项拒；形状错拒', async () => {
    const id = seedInProgress(null)
    const r = await exec({ result: 'success', summary: 'done' })
    expect(r.status).toBe('completed')
    const acRow = h.db
      .prepare(`SELECT ac_results_json FROM task_settlements WHERE task_id = ?`)
      .get(id) as { ac_results_json: string }
    expect(JSON.parse(acRow.ac_results_json)).toEqual([])

    seedInProgress(['A'], 'coding-feature', '2')
    await expect(
      exec({
        local_id: '2',
        result: 'success',
        summary: 'done',
        gate: FULL_GATE,
        ac_results: [{ met: false }],
      }),
    ).rejects.toThrow()

    expect(() =>
      acResultsOf({ ac_results: [{ met: 'yes' }] }, ['A'], 'submit_task'),
    ).toThrow(/ac_results\[0\]\.met/)
    expect(() =>
      acResultsOf(
        { ac_results: [{ met: true, evidence: '' }] },
        ['A'],
        'submit_task',
      ),
    ).toThrow(/ac_results\[0\]\.evidence/)
    expect(() =>
      acResultsOf({ ac_results: ['A'] }, ['A'], 'submit_task'),
    ).toThrow(/ac_results\[0\] — expected an object/)
    expect(acResultsOf({}, [], 'submit_task')).toBeUndefined()
  })

  it('ac_results[].evidence 文本含不存在的文件路径 → 结算不受影响（文本路径识别已移除）', async () => {
    seedInProgress(['A'])
    const missing = join(tmpdir(), `redesign-ac-absent-${process.pid}.md`)
    const r = await exec({
      result: 'success',
      summary: 'done',
      gate: FULL_GATE,
      ac_results: [{ met: true, evidence: `${missing} 已落盘` }],
    })
    expect(r.status).toBe('completed')
  })
})

describe('files 对象（created/modified/removed → 有序并集去 removed）', () => {
  it('filesUnionOf：created+modified 去重保序去掉 removed', () => {
    expect(
      filesUnionOf({
        created: ['a.ts', 'b.ts'],
        modified: ['b.ts', 'c.ts'],
        removed: ['b.ts'],
      }),
    ).toEqual(['a.ts', 'c.ts'])
    expect(filesUnionOf({ created: [], modified: [], removed: [] })).toEqual([])
  })

  it('落库 evidence_json.files = created+modified 有序并集去掉 removed', async () => {
    const id = seedInProgress(null)
    await exec({
      result: 'success',
      summary: 'done',
      files: {
        created: ['src/a.ts', 'src/b.ts'],
        modified: ['src/b.ts', 'src/c.ts'],
        removed: ['src/b.ts'],
      },
      commit_hash: 'abc1234',
    })
    const row = h.db
      .prepare(`SELECT evidence_json FROM task_settlements WHERE task_id = ?`)
      .get(id) as { evidence_json: string }
    const evidence = JSON.parse(row.evidence_json) as {
      files?: string[]
      fields?: { filesCreated?: string[]; filesModified?: string[] }
    }
    expect(evidence.files).toEqual(['src/a.ts', 'src/c.ts'])
    expect(evidence.fields?.filesCreated).toEqual(['src/a.ts', 'src/b.ts'])
    expect(evidence.fields?.filesModified).toEqual(['src/b.ts', 'src/c.ts'])
  })

  it('success 结算申报了交付文件却不带 commit_hash → 拒（ERR_DELIVERY_COMMIT_REQUIRED），任务留在 in_progress（bug 43f241c7）', async () => {
    const id = seedInProgress(null)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        files: { created: ['src/a.ts'], modified: ['src/b.ts'] },
      }),
    ).rejects.toMatchObject({ code: 'ERR_DELIVERY_COMMIT_REQUIRED' })
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'in_progress' })
    expect(
      (
        h.db.prepare(`SELECT COUNT(*) AS n FROM task_settlements`).get() as {
          n: number
        }
      ).n,
    ).toBe(0)
    // 补上 commit_hash 后同一申报走通
    await exec({
      result: 'success',
      summary: 'done',
      files: { created: ['src/a.ts'], modified: ['src/b.ts'] },
      commit_hash: 'abc1234',
    })
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'completed' })
  })

  it('success 结算零文件申报（纯分析/核对类任务）不带 commit_hash → 放行', async () => {
    const id = seedInProgress(null)
    await exec({ result: 'success', summary: 'done' })
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'completed' })
  })

  it('files 非对象 / 组元素非字符串拒', async () => {
    seedInProgress(null)
    await expect(
      exec({ result: 'success', summary: 'done', files: ['a.ts'] }),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      exec({ result: 'success', summary: 'done', files: ['a.ts'] }),
    ).rejects.toThrow(/files/)
    await expect(
      exec({ result: 'success', summary: 'done', files: { created: [1] } }),
    ).rejects.toThrow(/created/)
  })
})

describe('evidence / evidence_debt（可并存 + artifacts 在场性）', () => {
  it('并存走通：debt 覆盖 e2e 档，evidence.tiers 承载集成/单元测试路径', async () => {
    withCheckoutRoot()
    const dir = mkdtempSync(join(tmpdir(), 'redesign-coexist-'))
    const unit = join(dir, 'probe.test.ts')
    writeFileSync(unit, "it('x', () => {});", 'utf8')
    seedInProgress(null, 'coding-feature', '1', ['ui', 'pure-logic'])
    const r = await exec({
      result: 'success',
      summary: 'done',
      evidence: { face: 'ui', artifacts: [unit], tiers: { unit: [unit] } },
      evidence_debt: { suite: 'e2e', specs: ['e2e/specs/alpha/a.spec.ts'] },
    })
    expect(r.status).toBe('completed')
  })

  it('evidence 半形拒（face 无 artifacts / artifacts 空）', async () => {
    seedInProgress(null)
    await expect(
      exec({ result: 'success', summary: 'done', evidence: { face: 'ui' } }),
    ).rejects.toThrow(/given together/)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'ui', artifacts: [] },
      }),
    ).rejects.toThrow(/given together/)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e' },
      }),
    ).rejects.toThrow(/given together/)
  })

  it('evidence.artifacts 任一文件缺席 → success 拒并信封指认；全在场走通', async () => {
    seedInProgress(null)
    const missing = join(
      tmpdir(),
      `redesign-artifact-absent-${process.pid}.png`,
    )
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'ui', artifacts: [missing] },
      }),
    ).rejects.toThrow(
      /evidence\.artifacts — expected every referenced artifact to exist on disk/,
    )

    const dir = mkdtempSync(join(tmpdir(), 'redesign-evidence-'))
    const present = join(dir, 'walk.png')
    writeFileSync(present, 'ok', 'utf8')
    const r = await exec({
      result: 'success',
      summary: 'done',
      evidence: { face: 'ui', artifacts: [present], note: '走查截图' },
    })
    expect(r.status).toBe('completed')
    const row = h.db
      .prepare(`SELECT evidence_json FROM task_settlements WHERE task_id = ?`)
      .get('t-alpha-1') as { evidence_json: string }
    const evidence = JSON.parse(row.evidence_json) as {
      fields?: { runtimeEvidence?: { face: string; artifacts: string[] } }
    }
    expect(evidence.fields?.runtimeEvidence).toMatchObject({
      face: 'ui',
      artifacts: [present],
    })
  })

  it('任务定义 tiers 含非豁免档未附 evidence/evidence_debt → 拒；evidence_debt 声明走通（debt 并 gates 键）', async () => {
    seedInProgress(null, 'coding-feature', '1', ['web-server'])
    await expect(exec({ result: 'success', summary: 'done' })).rejects.toThrow()
    withCheckoutRoot()
    const id = seedInProgress(null, 'coding-feature', '2', ['web-server'])
    const r = await exec({
      local_id: '2',
      result: 'success',
      summary: 'done',
      evidence_debt: {
        suite: 'e2e',
        specs: ['e2e/specs/alpha/a.spec.ts'],
        note: '欠真机 e2e',
      },
    })
    expect(r.status).toBe('completed')
    const row = h.db
      .prepare(`SELECT evidence_json FROM task_settlements WHERE task_id = ?`)
      .get(id) as { evidence_json: string }
    const evidence = JSON.parse(row.evidence_json) as {
      fields?: { tiers?: string[] }
      gates?: { evidenceDebt?: { suite: string; note?: string } }
    }
    expect(evidence.fields?.tiers).toBeUndefined() // 单测结算无 evidence.tiers——落库 fields 不带 tiers
    expect(evidence.gates?.evidenceDebt).toMatchObject({
      suite: 'e2e',
      note: '欠真机 e2e',
    })
  })
})

describe('交付档位结算门（design §4——校验顺序 ①形状 ②e2e 欠账 ③逐档非空）', () => {
  /** 临时目录内落一份盘上在场的证据文件（在场性门靶） */
  function fileOnDisk(name: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'tier-gate-'))
    const file = join(dir, name)
    writeFileSync(file, 'x', 'utf8')
    return file
  }

  async function rejectionOf(
    p: Promise<{ taskId: string; status: string }>,
  ): Promise<Error & { code?: string }> {
    try {
      await p
    } catch (e) {
      return e as Error & { code?: string }
    }
    throw new Error('expected rejection but settled successfully')
  }

  it('① 形状：tiers 内路径不在 artifacts → 拒写 ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS', async () => {
    seedInProgress(null, 'coding-feature', '1', ['api'])
    const present = fileOnDisk('probe.integration.test.ts')
    const outside = join(
      tmpdir(),
      `tier-gate-not-listed-${process.pid}.integration.test.ts`,
    )
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence: {
          face: 'ui',
          artifacts: [present],
          tiers: { integration: [outside] },
        },
      }),
    )
    expect(err.code).toBe('ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS')
    expect(err.message).toContain(outside)
  })

  it('① 形状：tiers 缺省的组视为空——集成档 evidence 无 tiers.integration → ③ 逐档门拒（不误报形状）', async () => {
    seedInProgress(null, 'coding-feature', '1', ['api'])
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'ui', artifacts: [fileOnDisk('run.log')] },
      }),
    )
    expect(err.code).toBe('ERR_RUNTIME_EVIDENCE_REQUIRED')
    expect(err.message).toContain('未满足档位: [internal-api]')
  })

  it('校验顺序：① 形状先于 ② 欠账——tiers 越界与伪 debt 并存时报形状错', async () => {
    seedInProgress(null, 'coding-feature', '1', ['api'])
    const present = fileOnDisk('probe.integration.test.ts')
    const outside = join(
      tmpdir(),
      `tier-gate-order-${process.pid}.integration.test.ts`,
    )
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence: {
          face: 'ui',
          artifacts: [present],
          tiers: { integration: [outside] },
        },
        evidence_debt: {
          suite: 'e2e',
          specs: ['plugins/task-loop/tests/tools/submit-task.test.ts'],
        },
      }),
    )
    expect(err.code).toBe('ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS')
  })

  it('② 欠账只对 e2e 档开放：internal-api 档申报 debt → 拒写 ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE', async () => {
    seedInProgress(null, 'coding-feature', '1', ['api'])
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e', specs: ['e2e/specs/a.spec.ts'] },
      }),
    )
    expect(err.code).toBe('ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE')
    expect(err.message).toContain('internal-api')
  })

  it('② 校验顺序（spec 顺序不变量）：非 e2e 档且检出根缝缺席 → 仍报 ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE（盘面校验不抢先）', async () => {
    // verbDeps 缺席 resolveCheckoutRoot = 检出根缝缺席；卡 tiers 不含 ui/public-api——
    // 欠账盘面校验发生在档位合规之后，错误码必须是档位门而非检出根不可得。
    seedInProgress(null, 'coding-feature', '1', ['api'])
    expect(h.verbDeps.resolveCheckoutRoot).toBeUndefined()
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e', specs: ['e2e/specs/a.spec.ts'] },
      }),
    )
    expect(err.code).toBe('ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE')
  })

  it('② 同上：legacy mq 档换算后同拒', async () => {
    seedInProgress(null, 'coding-feature', '1', ['mq'])
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e', specs: ['e2e/specs/a.spec.ts'] },
      }),
    ).rejects.toMatchObject({ code: 'ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE' })
  })

  it('③ internal-api：tiers.integration 非空（路径取自 artifacts、盘上在场）→ 结算成功', async () => {
    const id = seedInProgress(null, 'coding-feature', '1', ['api'])
    const file = fileOnDisk('probe.integration.test.ts')
    const r = await exec({
      result: 'success',
      summary: 'done',
      evidence: {
        face: 'ui',
        artifacts: [file],
        tiers: { integration: [file] },
        note: '进程内集成测试',
      },
    })
    expect(r.status).toBe('completed')
    const row = h.db
      .prepare(`SELECT evidence_json FROM task_settlements WHERE task_id = ?`)
      .get(id) as { evidence_json: string }
    const evidence = JSON.parse(row.evidence_json) as {
      fields?: {
        runtimeEvidence?: {
          face: string
          artifacts: string[]
          tiers?: { integration: string[]; unit: string[] }
        }
      }
    }
    expect(evidence.fields?.runtimeEvidence).toMatchObject({
      face: 'ui',
      tiers: { integration: [file], unit: [] },
    })
  })

  it('③ function：tiers.unit 非空才可结算；缺省 → 未满足档位 [function]', async () => {
    seedInProgress(null, 'coding-feature', '1', ['pure-logic'])
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'ui', artifacts: [fileOnDisk('run.log')] },
      }),
    )
    expect(err.message).toContain('未满足档位: [function]')

    const unit = fileOnDisk('probe.test.ts')
    const r = await exec({
      result: 'success',
      summary: 'done',
      evidence: { face: 'ui', artifacts: [unit], tiers: { unit: [unit] } },
    })
    expect(r.status).toBe('completed')
  })

  it('③ 多档为「且」：ui + function 只满足 debt（覆盖 ui）→ 错误点名 function 不点 ui', async () => {
    seedInProgress(null, 'coding-feature', '1', ['ui', 'pure-logic'])
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e', specs: ['e2e/specs/a.spec.ts'] },
      }),
    )
    expect(err.code).toBe('ERR_RUNTIME_EVIDENCE_REQUIRED')
    expect(err.message).toContain('未满足档位: [function]')
    expect(err.message).not.toContain('未满足档位: [ui')
  })

  it('③ 多档为「且」：ui + internal-api，debt 覆盖 ui 档但 integration 仍须非空', async () => {
    seedInProgress(null, 'coding-feature', '1', ['ui', 'api'])
    const err = await rejectionOf(
      exec({
        result: 'success',
        summary: 'done',
        evidence_debt: { suite: 'e2e', specs: ['e2e/specs/a.spec.ts'] },
      }),
    )
    expect(err.message).toContain('未满足档位: [internal-api]')
  })

  it('③ e2e 档机械门只判证据在场与否，不判证据内容：ui 档 evidence 无 tiers → 结算成功', async () => {
    const id = seedInProgress(null, 'coding-feature', '1', ['ui'])
    const shot = fileOnDisk('walk.png')
    const r = await exec({
      result: 'success',
      summary: 'done',
      evidence: { face: 'ui', artifacts: [shot] },
    })
    expect(r.status).toBe('completed')
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'completed' })
  })

  it('只含 chore / docs 档不设门：plain success 直通', async () => {
    const id = seedInProgress(null, 'coding-feature', '1', ['chore'])
    const r = await exec({ result: 'success', summary: 'done' })
    expect(r.status).toBe('completed')
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'completed' })
  })

  it('evidence.face 值域收窄为 ui | public-api：schema enum 承担', async () => {
    seedInProgress(null)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'api', artifacts: [fileOnDisk('x.log')] },
      }),
    ).rejects.toThrow(ToolArgsError)
  })
})

describe('blocked 对象（reason + kind 必带，recurrence_of 成组）', () => {
  it('blocked + reason + kind 走通 → status blocked（kind 落 fields.blockClassification）', async () => {
    const id = seedInProgress(null)
    const r = await exec({
      result: 'blocked',
      blocked: { reason: '外部依赖缺席', kind: 'new-problem' },
    })
    expect(r.status).toBe('blocked')
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'blocked' })
  })

  it('result=blocked 缺 blocked / 缺 reason / kind 非法 → 拒', async () => {
    seedInProgress(null)
    await expect(exec({ result: 'blocked' })).rejects.toThrow()
    await expect(
      exec({ result: 'blocked', blocked: { kind: 'new-problem' } }),
    ).rejects.toThrow(/blocked\.reason/)
    await expect(
      exec({ result: 'blocked', blocked: { reason: 'x', kind: 'whatever' } }),
    ).rejects.toThrow(/blocked\.kind/)
  })

  it('recurrence_of 无 kind 拒；success 带 blocked 拒', async () => {
    seedInProgress(null)
    await expect(
      exec({
        result: 'blocked',
        blocked: { reason: 'x', recurrence_of: 'bug-1' },
      }),
    ).rejects.toThrow(/blocked\.kind/)
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        blocked: { reason: 'x', kind: 'new-problem' },
      }),
    ).rejects.toThrow(/expected result=blocked when blocked is given/)
  })
})

describe('落库 fields 收口（无 testsPassed/testsFailed/coverage；keyDecisions 同步）', () => {
  it('工具面已无数字摘要入参；给 key_decisions 落 keyDecisions', async () => {
    const id = seedInProgress(null)
    await exec({
      result: 'success',
      summary: 'done',
      key_decisions: ['d1'],
      notes: 'n',
      commit_hash: 'abc1234',
    })
    const row = h.db
      .prepare(
        `SELECT evidence_json, commit_hash FROM task_settlements WHERE task_id = ?`,
      )
      .get(id) as {
      evidence_json: string
      commit_hash: string | null
    }
    const evidence = JSON.parse(row.evidence_json) as {
      fields?: Record<string, ToolArgValue>
    }
    expect(evidence.fields).toMatchObject({ keyDecisions: ['d1'], notes: 'n' })
    expect(Object.keys(evidence.fields ?? {})).not.toContain('testsPassed')
    expect(Object.keys(evidence.fields ?? {})).not.toContain('testsFailed')
    expect(Object.keys(evidence.fields ?? {})).not.toContain('coverage')
    expect(evidence.fields?.keyDecisions).toEqual(['d1'])
    expect(evidence.fields?.notes).toBe('n')
    expect(row.commit_hash).toBe('abc1234')
  })
})

describe('schema 形状（对象逐键类型+说明；enum 与上下界进 schema）', () => {
  const params = () =>
    (
      tool.parameters as {
        properties: Record<
          string,
          {
            type: string
            enum?: string[]
            minimum?: number
            maximum?: number
            properties?: Record<string, { type: string; description?: string }>
            items?: { type: string }
          }
        >
        description?: string
      }
    ).properties

  it('gate/files/evidence/evidence_debt/blocked 为 object 且逐键带类型与说明；ac_results 项为 object', () => {
    const p = params()
    for (const key of [
      'gate',
      'files',
      'evidence',
      'evidence_debt',
      'blocked',
    ]) {
      expect(p[key]?.type).toBe('object')
      expect(Object.keys(p[key]?.properties ?? {}).length).toBeGreaterThan(0)
      for (const nested of Object.values(p[key]?.properties ?? {})) {
        expect(typeof nested.type).toBe('string')
        expect(typeof nested.description).toBe('string')
      }
    }
    expect(p['ac_results']?.type).toBe('array')
    expect(p['ac_results']!.items!.type).toBe('object')
  })

  it('result 与 blocked.kind 取值进 enum；evidence.face 值域收窄为 ui | public-api；gate.coverage 无上下界（0–1 越界由执行点拒）', () => {
    const p = params()
    expect(p['result']?.enum).toEqual(['success', 'blocked'])
    expect(
      (
        p['blocked']?.properties as
          | Record<string, { enum?: string[] }>
          | undefined
      )?.['kind']?.enum,
    ).toEqual(['new-problem', 'same-family-recurrence'])
    expect(
      (
        p['evidence']?.properties as
          | Record<string, { enum?: string[] }>
          | undefined
      )?.['face']?.enum,
    ).toEqual(['ui', 'public-api'])
    expect(p['gate']?.properties?.['coverage']).toMatchObject({
      type: 'number',
    })
    expect(p['gate']?.properties?.['coverage']).not.toHaveProperty('minimum')
    expect(p['gate']?.properties?.['coverage']).not.toHaveProperty('maximum')
  })

  it('evidence.tiers 进 schema：integration / unit 两组路径数组', () => {
    const p = params()
    const tiers = (
      p['evidence']?.properties as
        | Record<
            string,
            {
              type: string
              properties?: Record<
                string,
                { type: string; description?: string }
              >
            }
          >
        | undefined
    )?.['tiers']
    expect(tiers).toMatchObject({ type: 'object' })
    expect(tiers?.properties?.['integration']?.type).toBe('array')
    expect(tiers?.properties?.['unit']?.type).toBe('array')
    expect(typeof tiers?.properties?.['integration']?.description).toBe(
      'string',
    )
    expect(typeof tiers?.properties?.['unit']?.description).toBe('string')
  })
})

describe('description 与参数说明（不重复 schema；退役参数名不出现）', () => {
  /**退役参数名清单（files 平铺数组形退役但 files 对象为现役名，不扫） */
  const RETIRED = [
    'files_created',
    'files_modified',
    'gate_compile',
    'gate_fmt',
    'gate_lint',
    'gate_test',
    'gate_coverage',
    'coverage',
    'tests_passed',
    'tests_failed',
    'runtime_evidence_face',
    'runtime_evidence_artifacts',
    'runtime_evidence_note',
    'evidence_debt_suite',
    'evidence_debt_specs',
    'evidence_debt_note',
    'reason',
    'block_classification_kind',
    'block_classification_recurrence_of',
  ]

  /** 整词匹配且前一字符不是 `.`（嵌套键 gate.coverage / blocked.reason 不算） */
  function retiredHits(text: string): string[] {
    return RETIRED.filter((name) =>
      new RegExp(`(?<![.])\\b${name}\\b`).test(text),
    )
  }

  it('description 与全部参数说明（含嵌套键）不含退役参数名', () => {
    const texts: string[] = [tool.description ?? '']
    const walk = (node: JsonSchemaLike): void => {
      if (typeof node['description'] === 'string')
        texts.push(node['description'])
      for (const child of Object.values(node['properties'] ?? {})) walk(child)
      if (node['items'] !== undefined) walk(node['items'])
    }
    walk(tool.parameters as JsonSchemaLike)
    for (const text of texts) {
      expect(retiredHits(text)).toEqual([])
    }
  })

  it('description 不复述 schema 已声明的枚举值与上下界', () => {
    expect(tool.description).not.toContain('new-problem')
    expect(tool.description).not.toContain('same-family-recurrence')
    expect(tool.description).not.toMatch(/0-1/)
  })

  it('description 与参数说明（含嵌套键）不含 JSON 类型词与数字上下界', () => {
    const texts: string[] = [tool.description ?? '']
    const walk = (node: JsonSchemaLike): void => {
      if (typeof node['description'] === 'string')
        texts.push(node['description'])
      for (const child of Object.values(node['properties'] ?? {})) walk(child)
      if (node['items'] !== undefined) walk(node['items'])
    }
    walk(tool.parameters as JsonSchemaLike)
    const TYPE_WORD = /\b(object|array|string|number|boolean|integer|enum)\b/i
    const NUM_BOUNDS = /\b(up to \d+|\d+\s*(?:–|-|to)\s*\d+)\b/
    for (const text of texts) {
      expect(TYPE_WORD.test(text), text).toBe(false)
      expect(NUM_BOUNDS.test(text), text).toBe(false)
    }
  })

  it('description 含九项内容：职责定位/条件必填/并存语义/ac_results 约定/artifacts 在场/debt 派生/代结算', () => {
    const d = tool.description ?? ''
    expect(d).toContain('Submit the outcome of a claimed task')
    expect(d).toContain('result=success requires a one-line summary')
    expect(d).toContain('all-or-none')
    expect(d).toContain('may be combined with evidence_debt')
    expect(d).toContain('same count and order as the task definition')
    expect(d).toContain('main agent may settle on behalf')
    expect(d).toContain('omitting ac_results counts as 0 items')
    expect(d).toContain('must exist on disk')
    expect(d).toContain('auto-creates a dependent test-run debt task')
  })

  it('结算门不含任何测试文件名模式：description 与全部参数说明不含 *.integration.test 等命名后缀', () => {
    const texts: string[] = [tool.description ?? '']
    const walk = (node: JsonSchemaLike): void => {
      if (typeof node['description'] === 'string')
        texts.push(node['description'])
      for (const child of Object.values(node['properties'] ?? {})) walk(child)
      if (node['items'] !== undefined) walk(node['items'])
    }
    walk(tool.parameters as JsonSchemaLike)
    for (const text of texts) {
      expect(text).not.toMatch(/integration\.test|\bspec\.ts\b/)
    }
  })
})

describe('守卫：submit-task 技能文档不含退役参数名的键位引用', () => {
  const SKILL_PATH = `${fileURLToPath(new URL('../..', import.meta.url))}skills/submit-task/SKILL.md`
  const doc = readFileSync(SKILL_PATH, 'utf8')

  /** 键位写法收集：围栏代码块内容 + 反引号内文本（豁免词 files/reason/coverage 不扫） */
  function keyStyleSpans(text: string): string {
    const spans: string[] = []
    const stripped = text.replace(/```[\s\S]*?```/g, (m) => {
      spans.push(m)
      return ''
    })
    for (const m of stripped.matchAll(/`[^`\n]*`/g)) spans.push(m[0])
    return spans.join('\n')
  }

  /**退役参数名清单（files / reason / coverage 豁免；嵌套键 gate.coverage / blocked.reason 由负向前瞻排除） */
  const RETIRED_DOC = [
    'files_created',
    'files_modified',
    'gate_compile',
    'gate_fmt',
    'gate_lint',
    'gate_test',
    'gate_coverage',
    'tests_passed',
    'tests_failed',
    'runtime_evidence_face',
    'runtime_evidence_artifacts',
    'runtime_evidence_note',
    'evidence_debt_suite',
    'evidence_debt_specs',
    'evidence_debt_note',
    'block_classification_kind',
    'block_classification_recurrence_of',
    'ac_criteria',
    'ac_met',
    'ac_evidence',
    'runtime_surface',
    'runtime_face',
  ]

  it('键位写法（反引号内 / 代码块内 / 冒号前缀）零退役参数名', () => {
    const spans = keyStyleSpans(doc)
    for (const name of RETIRED_DOC) {
      expect(new RegExp(`(?<![.\\w])\\b${name}\\b`).test(spans), name).toBe(
        false,
      )
    }
  })

  it('新入参面关键键在位：gate 同给 / files 三组 / ac_results 单数组 / evidence 两形对象键', () => {
    expect(doc).toContain('`ac_results`')
    expect(doc).toContain('{ created[], modified[], removed[] }')
    expect(doc).toContain(
      '`evidence` = `{ face, artifacts[], tiers: { integration[], unit[] }, note? }`',
    )
    expect(doc).toContain('`evidence_debt` = `{ suite, specs[], note? }`')
  })

  it('技能先预检取骨架：preflight 在位且形状约束与工具校验同形（ac_results 无判据原文键 / evidence 的 face 与 artifacts 必须同给）', () => {
    expect(doc).toContain('## 先预检取骨架')
    expect(doc).toContain('preflight: true')
    expect(doc).toContain('不落账')
    expect(doc).not.toMatch(/\{\s*criterion\s*:/)
    expect(doc).toContain('`ac_results` 条数 = 本任务验收判据条数、同序')
    expect(doc).toContain('`face` 与 `artifacts` 必须同给')
    expect(doc).toContain('`tiers` 里的每个路径必须同时出现在 `artifacts` 中')
  })
})

describe('错误信息四要素（参数路径 + 期望 + 实际 + 改法）', () => {
  it('gate all-or-none：路径/期望/实际（2 of 4）/改法齐备', () => {
    let msg = ''
    try {
      gateOf({ gate: { compile: true, test: true } })
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toContain('gate.compile/gate.fmt/gate.lint/gate.test')
    expect(msg).toContain('expected all four gate booleans given together')
    expect(msg).toContain('got 2 of 4')
    expect(msg).toContain(
      'give gate.compile, gate.fmt, gate.lint and gate.test together',
    )
  })

  it('blocked.kind 缺席（成组语义——result=blocked 必带 kind；词表由 schema enum 前置校验）', () => {
    let msg = ''
    try {
      blockedOf({ blocked: { reason: 'x' } }, 'blocked', 'submit_task')
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toContain(
      'blocked.kind — expected one of [new-problem, same-family-recurrence]',
    )
    expect(msg).toContain('got absent')
    expect(msg).toContain('set blocked.kind')
  })

  it('ac_results 条数不等：期望条数与实际条数写明', async () => {
    seedInProgress(['判据 A', '判据 B'])
    await expect(
      exec({
        result: 'success',
        summary: 'done',
        gate: FULL_GATE,
        ac_results: [{ met: true }],
      }),
    ).rejects.toThrow(/ac_results — expected exactly 2 item\(s\).*got 1;/s)
  })

  it('evidence.artifacts 多文件缺席：逐条列出缺席路径', async () => {
    seedInProgress(null)
    const a = join(tmpdir(), `redesign-miss-a-${process.pid}.png`)
    const b = join(tmpdir(), `redesign-miss-b-${process.pid}.png`)
    let msg = ''
    try {
      await exec({
        result: 'success',
        summary: 'done',
        evidence: { face: 'ui', artifacts: [a, b] },
      })
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toContain(
      'evidence.artifacts — expected every referenced artifact to exist on disk',
    )
    expect(msg).toContain('missing 2 path(s)')
    expect(msg).toContain(a)
    expect(msg).toContain(b)
    expect(msg).toContain('archive the forensic artifacts')
  })

  it('逐档缺证据错误：未满足档位点名 + 按档改法（design §4 文案结构）', async () => {
    seedInProgress(null, 'coding-feature', '1', ['ui', 'docs'])
    let msg = ''
    try {
      await exec({ result: 'success', summary: 'done' })
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toContain('未满足档位: [ui]')
    expect(msg).toContain('真机 evidence 或 evidence_debt')
    expect(msg).not.toContain('docs')

    seedInProgress(null, 'coding-feature', '2', ['api'])
    try {
      await exec({ local_id: '2', result: 'success', summary: 'done' })
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toContain('未满足档位: [internal-api]')
    expect(msg).toContain('补集成测试证据')
    expect(msg).toContain('补单元测试证据')
  })

  it('域动词错误（summary 缺席 / gate.test 不足）同样四要素齐备', async () => {
    seedInProgress(null)
    await expect(exec({ result: 'success' })).rejects.toThrow(
      /summary — expected a non-empty string \(required for result=success\), got absent\/empty; give a one-line result sentence/,
    )
    seedInProgress(['A'], 'coding-feature', '2')
    await expect(
      exec({
        local_id: '2',
        result: 'success',
        summary: 'done',
        gate: { ...FULL_GATE, test: false },
        ac_results: [{ met: true }],
      }),
    ).rejects.toThrow(
      /gate\.test — expected gate\.test=true.*got gate\.test !== true;.*resubmit with gate\.test=true/s,
    )
  })

  it('blocked.kind 域动词校验错误：路径（工具入参名）/期望/实际/改法四要素', () => {
    const msg = new BlockClassificationRequiredError({ verb: 'submitTask' })
      .message
    expect(msg).toContain(
      'blocked.kind — expected result=blocked to carry blocked.kind',
    )
    expect(msg).toContain('got no blocked.kind')
    expect(msg).toContain('set blocked.kind')
    expect(msg).toContain('blocked.recurrence_of')
  })
})

// ── forge/task-settled 告知事件（success 结算发、blocked
// 不发；载荷只带定位键——Goal 推进所需 AC 结算数据由 spec 监听体经
// forge/task-settlements-query 回查，不入载荷）──

describe('success 结算后发射 forge/task-settled（plugin-interaction-contract M1）', () => {
  const execWithCwd = {
    agent: {
      session: { id: 's-1', header: { cwd: 'Z:\\project\\submit-pin' } },
    },
  } as ReturnType<typeof toolRunCtx>

  function toolWithEmit(
    calls: TaskSettledPayload[],
  ): ReturnType<typeof createSubmitTaskTool> {
    return createSubmitTaskTool({
      verbDeps: h.verbDeps,
      resolveProjectKey: () => h.projectKey,
      emitTaskSettled: (payload) => {
        calls.push(payload)
      },
    })
  }

  it('success 结算后发射恰一次，载荷 = 定位键 + result success', async () => {
    seedInProgress(null)
    const calls: TaskSettledPayload[] = []
    const out = (await toolWithEmit(calls).execute(
      {
        slug: 'alpha',
        local_id: '1',
        result: 'success',
        summary: 'done',
        gate: FULL_GATE,
      },
      execWithCwd,
    )) as { status: string }
    expect(out.status).toBe('completed')
    expect(calls).toEqual([
      {
        projectKey: h.projectKey,
        containerSlug: 'alpha',
        taskLocalId: '1',
        result: 'success',
      },
    ])
  })

  it('blocked 结算不发射', async () => {
    seedInProgress(null, 'coding-feature', '2')
    const calls: TaskSettledPayload[] = []
    const out = (await toolWithEmit(calls).execute(
      {
        slug: 'alpha',
        local_id: '2',
        result: 'blocked',
        blocked: { reason: '缺依赖', kind: 'new-problem' },
      },
      execWithCwd,
    )) as { status: string }
    expect(out.status).toBe('blocked')
    expect(calls).toEqual([])
  })

  it('发射缝缺席（未注入）：零发射不抛，结算照常 completed（cordis emit 分发不向发射方抛监听方异常——发射点不 try/catch）', async () => {
    seedInProgress(null, 'coding-feature', '4')
    const noEmit = createSubmitTaskTool({
      verbDeps: h.verbDeps,
      resolveProjectKey: () => h.projectKey,
    })
    const noEmitOut = (await noEmit.execute(
      {
        slug: 'alpha',
        local_id: '4',
        result: 'success',
        summary: 'done',
        gate: FULL_GATE,
      },
      execWithCwd,
    )) as { status: string }
    expect(noEmitOut.status).toBe('completed')
  })
})

describe('preflight（按本任务定义出骨架 + 逐字段预检，不落账）', () => {
  interface PreflightOut {
    status: string
    receipt: { skeleton: string; unmet: string[]; acCount: number }
  }
  async function preflight(
    localId: string,
    args: Record<string, ToolArgValue>,
  ): Promise<PreflightOut> {
    const out = (await tool.execute(
      { slug: 'alpha', local_id: localId, preflight: true, ...args },
      {},
    )) as ToolArgsRecord
    const receipt = out['preflight'] as ToolArgsRecord
    return {
      status: String(out['status']),
      receipt: {
        skeleton: String(receipt['skeleton']),
        unmet: (receipt['unmet'] as readonly ToolArgValue[]).map(String),
        acCount: Number(receipt['acCount']),
      },
    }
  }
  const settlementCount = (): number =>
    (
      h.verbDeps.db
        .prepare('SELECT COUNT(*) AS n FROM task_settlements')
        .get() as {
        n: number
      }
    ).n

  it('入参不全：逐字段报未满足项，骨架按判据数与档位成形；零结算行、状态不变', async () => {
    seedInProgress(['判据 A', '判据 B'], 'coding-feature', '9', [
      'ui',
      'function',
    ])
    const r = await preflight('9', {
      result: 'success',
      ac_results: [{ met: true }, { met: true }, { met: true }],
    })
    expect(r.status).toBe('in_progress')
    expect(settlementCount()).toBe(0)
    expect(r.receipt.acCount).toBe(2)
    expect(r.receipt.skeleton).toContain('× 2，同数同序')
    expect(r.receipt.skeleton).toContain('face: "ui"')
    expect(r.receipt.skeleton).toContain('unit: ["<单测文件>"]')
    const joined = r.receipt.unmet.join('\n')
    expect(joined).toContain(
      'ac_results — submit_task: ac_results — expected exactly 2 item(s)',
    )
    expect(joined).toContain('merge them back into one item')
    expect(joined).toContain('gate — 缺席')
    expect(joined).toContain('summary — 缺席')
    expect(joined).toContain('本任务档位须附证据')
  })

  it('入参齐备：未满足项为空；随后按骨架正式提交成功（恰一条结算行）', async () => {
    const testFile = join(tmpdir(), `preflight-unit-${process.pid}.test.ts`)
    writeFileSync(testFile, '', 'utf8')
    seedInProgress(['判据 A'], 'coding-feature', '10', ['function'])
    const args = {
      result: 'success',
      summary: 'done',
      gate: { ...FULL_GATE },
      ac_results: [{ met: true, evidence: 'covered — passed' }],
      evidence: {
        face: 'ui',
        artifacts: [testFile],
        tiers: { unit: [testFile] },
      },
    }
    const r = await preflight('10', { ...args })
    expect(r.receipt.unmet).toEqual([])
    expect(settlementCount()).toBe(0)
    const settled = await exec({ local_id: '10', ...args })
    expect(settled.status).toBe('completed')
    expect(settlementCount()).toBe(1)
  })

  it('blocked 形态：骨架带 blocked 载荷，不给 evidence', async () => {
    seedInProgress([], 'coding-feature', '11', ['ui'])
    const r = await preflight('11', {
      result: 'blocked',
      blocked: { reason: 'env down', kind: 'new-problem' },
    })
    expect(r.receipt.skeleton).toContain('result: "blocked"')
    expect(r.receipt.skeleton).toContain('blocked: { reason:')
    expect(r.receipt.skeleton).not.toContain('evidence:')
  })

  it('expectedEvidenceSkeleton：仅 chore/docs 或未声明 → 无证据形；真机档叠加单测档 → face + artifacts + tiers.unit', () => {
    expect(expectedEvidenceSkeleton(['docs'])).toBeUndefined()
    expect(expectedEvidenceSkeleton(['chore'])).toBeUndefined()
    expect(expectedEvidenceSkeleton([])).toBeUndefined()
    expect(expectedEvidenceSkeleton(['public-api', 'function'])).toBe(
      '{ face: "public-api", artifacts: ["<截图/日志/trace 路径>", "<单测文件>"], tiers: { unit: ["<单测文件>"] } }',
    )
  })

  it('回执渲染：标明未落账并带骨架与未满足项', () => {
    const text = tool.output.render(
      {},
      {
        taskId: 't',
        status: 'in_progress',
        restored: [],
        preflight: {
          taskRef: 'alpha/1',
          skeleton: 'submit_task({ … })',
          unmet: ['gate — 缺席'],
          acCount: 1,
        },
      },
    )
    expect(JSON.stringify(text)).toContain('preflight（未落账）')
    expect(JSON.stringify(text)).toContain('submit_task({ … })')
    expect(JSON.stringify(text)).toContain('gate — 缺席')
  })
})
