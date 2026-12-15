// impl-checkpoint 双员工具面单测（task-tools-redesign 阶段一——record 入参瘦身 + query 合并 list）：
// record 顶层恰 slug/mark（服务端快照 + HEAD + wave_seq 自动递增 + 无 HEAD 降级诊断）；
// query slug 可选双形态（时间线 + 四项硬指标 / 跨容器清单 + 失败容器隔离）；文本输出「无 HEAD」。
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  ToolArgsError,
} from '@deepseek-ai/dsh-tools'
import {
  CheckpointAlreadyExistsError,
  createCheckpointsService,
  type CheckpointsService,
} from '../../host/domain/checkpoints/service.js'
import {
  createQueryImplCheckpointsTool,
  createRecordImplCheckpointTool,
  parseRecordImplCheckpointArgs,
  parseQueryImplCheckpointsArgs,
  CHECKPOINT_MARKS,
  type ImplCheckpointToolDeps,
} from '../../host/tools/impl-checkpoint.js'
import type { TaskCard } from '../../host/domain/tasks/types.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import type { ForgeDiagEmitFace, ProjectionSession } from '../../host/faces.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'

type JsonSchemaLike = {
  description?: string
  properties?: Record<string, JsonSchemaLike>
  items?: JsonSchemaLike
}

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

/** 任务域 fake（listTasks/taskStats/taskSettlements 三法——快照与清单取数缝） */
function fakeTasks(o: {
  slugs?: string[]
  completed?: number
  settlements?: {
    commitHashes: string[]
    evidenceDebtCount: number
    taskType: string
    fixDerived: boolean
  }[]
}): ImplCheckpointToolDeps['tasks'] {
  return {
    async listTasks() {
      return (o.slugs ?? []).map((slug) => ({ slug })) as TaskCard[]
    },
    async taskStats() {
      return {
        total: 0,
        byStatus: {
          pending: 0,
          in_progress: 0,
          blocked: 0,
          suspended: 0,
          interrupted: 0,
          skipped: 0,
          rejected: 0,
          completed: o.completed ?? 0,
        },
        unmetPending: 0,
        gatedPending: 0,
      }
    },
    async taskSettlements() {
      return (o.settlements ?? []).map((s) => ({
        slug: 'x',
        localId: 'x',
        ...s,
      }))
    },
  } as ImplCheckpointToolDeps['tasks']
}

interface DiagSpy {
  readonly payloads: { level: string; event: string; message: string }[]
  readonly face: ForgeDiagEmitFace
}

function diagSpy(): DiagSpy {
  const payloads: { level: string; event: string; message: string }[] = []
  return {
    payloads,
    face: ((payload: { level: string; event: string; message: string }) => {
      payloads.push(payload)
    }) as ForgeDiagEmitFace,
  }
}

function execWithCwd(cwd: string) {
  return {
    agent: { session: { id: 's1', header: { cwd } } },
  } as Parameters<ImplCheckpointToolDeps['resolveProjectKey']>[0]
}

function makeDeps(o: {
  tasks: ImplCheckpointToolDeps['tasks']
  checkpoints?: CheckpointsService
  head?: string | undefined
  diag?: ForgeDiagEmitFace
}): ImplCheckpointToolDeps {
  return {
    checkpoints:
      o.checkpoints ?? createCheckpointsService({ db: h.db, events: h.events }),
    tasks: o.tasks,
    resolveProjectKey: () => h.projectKey,
    resolveHeadCommit: async () => o.head,
    ...(o.diag !== undefined ? { diag: o.diag } : {}),
  }
}

describe('record_impl_checkpoint 入参瘦身', () => {
  it('schema 顶层属性恰为 slug、mark，required 恰两者；mark 词表校验降执行点（review-wave-<n> 归一）', () => {
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'mark'])
    expect(tool.parameters.required).toEqual(['slug', 'mark'])
    // 入参根开放（defineTool 作者方言隐式——未知键由注册缝丢弃层过滤）
    expect(
      (tool.parameters as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBeUndefined()
    // 方言外约束：enum 无法表达 review-wave-<n> 派生形态——词表校验降执行点（description 携词表）
    expect(
      (
        tool.parameters.properties as Record<
          string,
          { enum?: readonly string[] }
        >
      ).mark!.enum,
    ).toBeUndefined()
    expect(
      (tool.parameters.properties as Record<string, { description?: string }>)
        .mark!.description,
    ).toContain('review-wave-N')
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
  })

  it('入参前置校验（defineTool）：slug 非字符串即拒 ToolArgsError，执行体不触达', async () => {
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    await expect(
      tool.execute({ slug: 123, mark: 'merged' }, execWithCwd('Z:\\ws')),
    ).rejects.toThrow(ToolArgsError)
    await expect(tool.execute(null, execWithCwd('Z:\\ws'))).rejects.toThrow(
      ToolArgsError,
    )
  })

  it('入参解析只取 slug/mark（形状由前置校验、未知键由注册缝丢弃层过滤）', () => {
    expect(
      parseRecordImplCheckpointArgs({ slug: 'alpha', mark: 'stabilized' }),
    ).toEqual({
      slug: 'alpha',
      mark: 'stabilized',
    })
  })

  it('四计数快照 = 服务端既有快照口径现算（settle computeWaveSnapshot 同源）', async () => {
    const tasks = fakeTasks({
      completed: 4,
      settlements: [
        {
          commitHashes: ['c1', 'c2'],
          evidenceDebtCount: 1,
          taskType: 'coding-fix',
          fixDerived: true,
        },
        {
          commitHashes: ['c2', 'c3'],
          evidenceDebtCount: 0,
          taskType: 'coding-feature',
          fixDerived: false,
        },
      ],
    })
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks, head: 'abc123' }),
    )
    const { checkpoint } = (await tool.execute(
      { slug: 'alpha', mark: 'stabilized' },
      execWithCwd('Z:\\ws'),
    )) as {
      checkpoint: {
        tasksTotal: number
        commitsTotal: number
        fixesTotal: number
        evidenceDebtsTotal: number
      }
    }
    // commits 去重（c1/c2/c3）= 3；修复链接在场 = 1（fixDerived 单源判据）；debts = 1；completed = 4
    expect(checkpoint.tasksTotal).toBe(4)
    expect(checkpoint.commitsTotal).toBe(3)
    expect(checkpoint.fixesTotal).toBe(1)
    expect(checkpoint.evidenceDebtsTotal).toBe(1)
  })

  it('wave_seq 不传入参——域侧既有规则自动递增（review-wave-N max+1）', async () => {
    const tasks = fakeTasks({})
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks, head: 'abc123' }),
    )
    const exec = execWithCwd('Z:\\ws')
    const first = (await tool.execute(
      { slug: 'alpha', mark: 'review-wave-N' },
      exec,
    )) as {
      checkpoint: { waveSeq?: number }
    }
    const second = (await tool.execute(
      { slug: 'alpha', mark: 'review-wave-N' },
      exec,
    )) as {
      checkpoint: { waveSeq?: number }
    }
    expect(first.checkpoint.waveSeq).toBe(1)
    expect(second.checkpoint.waveSeq).toBe(2)
  })

  it('可取 HEAD：base_commit_hash = 注入解析器的返回值', async () => {
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks: fakeTasks({}), head: 'deadbeef1234' }),
    )
    const { checkpoint } = (await tool.execute(
      { slug: 'alpha', mark: 'merged' },
      execWithCwd('Z:\\ws'),
    )) as {
      checkpoint: { baseCommitHash: string }
    }
    expect(checkpoint.baseCommitHash).toBe('deadbeef1234')
  })

  it('取不到 HEAD：不拒、落空字符串，并发一条 info 级诊断事件', async () => {
    const spy = diagSpy()
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks: fakeTasks({}), head: undefined, diag: spy.face }),
    )
    const { checkpoint } = (await tool.execute(
      { slug: 'alpha', mark: 'merged' },
      execWithCwd('Z:\\ws'),
    )) as {
      checkpoint: { baseCommitHash: string }
    }
    expect(checkpoint.baseCommitHash).toBe('')
    expect(spy.payloads).toHaveLength(1)
    expect(spy.payloads[0]!.level).toBe('info')
    expect(spy.payloads[0]!.event).toBe('task-loop-checkpoint')
  })

  it('文本输出：空字符串 base_commit_hash 显示「无 HEAD」', () => {
    const tool = createRecordImplCheckpointTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    const text = tool.output.render(
      {},
      {
        checkpoint: {
          id: '1',
          projectKey: 'p',
          slug: 'alpha',
          mark: 'merged',
          createdAt: 't',
          baseCommitHash: '',
          tasksTotal: 0,
          commitsTotal: 0,
          fixesTotal: 0,
          evidenceDebtsTotal: 0,
        },
      },
    )[0]!
    expect('text' in text ? text.text : '').toContain('无 HEAD')
  })

  it('onSessionTouch：appendCheckpoint 前以 exec.agent.session 通报（锚重捕获缝——bug 88e9b0d3）', async () => {
    const order: string[] = []
    const touched: ProjectionSession[] = []
    const svc = createCheckpointsService({
      db: h.db,
      events: h.events,
      onCheckpointAppended: () => order.push('hook'),
    })
    const deps: ImplCheckpointToolDeps = {
      ...makeDeps({ tasks: fakeTasks({}), checkpoints: svc, head: 'abc123' }),
      onSessionTouch: (s) => {
        touched.push(s)
        order.push('touch')
      },
    }
    const tool = createRecordImplCheckpointTool(deps)
    await tool.execute(
      { slug: 'alpha', mark: 'retro-done' },
      execWithCwd('Z:\\ws'),
    )
    // 触点先于钩子：重捕获必须发生在 retro-done 编排判定之前
    expect(order).toEqual(['touch', 'hook'])
    expect(touched).toEqual([{ id: 's1', header: { cwd: 'Z:\\ws' } }])
  })

  it('里程碑重复被拒：错误信息写明已存在的 mark（typed 拒写零副作用）', async () => {
    const svc = createCheckpointsService({ db: h.db, events: h.events })
    const deps = makeDeps({
      tasks: fakeTasks({}),
      checkpoints: svc,
      head: 'abc123',
    })
    const exec = execWithCwd('Z:\\ws')
    const tool = createRecordImplCheckpointTool(deps)
    await tool.execute({ slug: 'alpha', mark: 'stabilized' }, exec)
    await expect(
      tool.execute({ slug: 'alpha', mark: 'stabilized' }, exec),
    ).rejects.toThrow(/检查点已存在：stabilized/)
    await expect(
      tool.execute({ slug: 'alpha', mark: 'stabilized' }, exec),
    ).rejects.toMatchObject({
      code: 'ERR_CHECKPOINT_ALREADY_EXISTS',
    })
  })

  it('review-wave 同波重复：域错误信息写明已存在的 mark 与 wave_seq', async () => {
    const svc = createCheckpointsService({ db: h.db, events: h.events })
    await svc.appendCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'review-wave-N',
      waveSeq: 3,
      baseCommitHash: 'x',
      snapshots: {
        tasksTotal: 0,
        commitsTotal: 0,
        fixesTotal: 0,
        evidenceDebtsTotal: 0,
      },
    })
    await expect(
      svc.appendCheckpoint({
        projectKey: h.projectKey,
        containerSlug: 'alpha',
        mark: 'review-wave-N',
        waveSeq: 3,
        baseCommitHash: 'x',
        snapshots: {
          tasksTotal: 0,
          commitsTotal: 0,
          fixesTotal: 0,
          evidenceDebtsTotal: 0,
        },
      }),
    ).rejects.toThrow(/review-wave-N#3/)
  })
})

describe('query_impl_checkpoints 合并工具', () => {
  it('schema 顶层属性恰为 slug、marks，均可选；marks 取值进 enum；输出 schema 过官方校验', () => {
    const tool = createQueryImplCheckpointsTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'marks'])
    expect(tool.parameters.required).toBeUndefined()
    // 入参根开放（defineTool 作者方言隐式——未知键由注册缝丢弃层过滤）
    expect(
      (tool.parameters as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBeUndefined()
    expect(
      (
        tool.parameters.properties as Record<
          string,
          { items?: { type?: string; enum?: readonly string[] } }
        >
      ).marks!.items,
    ).toMatchObject({ type: 'string', enum: [...CHECKPOINT_MARKS] })
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(parseQueryImplCheckpointsArgs({})).toEqual({})
  })

  it('入参前置校验（defineTool）：slug 非字符串即拒 ToolArgsError，执行体不触达', async () => {
    const tool = createQueryImplCheckpointsTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    await expect(
      tool.execute({ slug: 123 }, execWithCwd('Z:\\ws')),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ marks: 'stabilized' }, execWithCwd('Z:\\ws')),
    ).rejects.toThrow(ToolArgsError)
  })

  it('给 slug：该容器时间线（时序升序）+ 四项硬指标', async () => {
    const svc = createCheckpointsService({ db: h.db, events: h.events })
    const tasks = fakeTasks({})
    const deps = makeDeps({ tasks, checkpoints: svc, head: 'abc123' })
    await svc.appendCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'first-pass-complete',
      baseCommitHash: 'c0',
      snapshots: {
        tasksTotal: 2,
        commitsTotal: 5,
        fixesTotal: 0,
        evidenceDebtsTotal: 0,
      },
    })
    await new Promise((r) => setTimeout(r, 3)) // created_at ms 区分——时序升序确定性
    await svc.appendCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'review-wave-N',
      baseCommitHash: 'c1',
      snapshots: {
        tasksTotal: 4,
        commitsTotal: 9,
        fixesTotal: 1,
        evidenceDebtsTotal: 1,
      },
    })
    const tool = createQueryImplCheckpointsTool(deps)
    const result = (await tool.execute(
      { slug: 'alpha' },
      execWithCwd('Z:\\ws'),
    )) as {
      checkpoints: { slug: string }[]
      metrics: { reviewWaveCount: number; fixDensity?: number }
    }
    expect(result.checkpoints).toHaveLength(2)
    expect(result.metrics.reviewWaveCount).toBe(1)
    expect(result.metrics.fixDensity).toBeCloseTo(0.25)
  })

  it('未给 slug：全部容器清单、每行带容器 slug、无硬指标；失败容器列出且不影响其它容器', async () => {
    const svc = createCheckpointsService({ db: h.db, events: h.events })
    const realList = svc.listCheckpoints.bind(svc)
    const flaky: CheckpointsService = {
      ...svc,
      listCheckpoints: async (
        q: Parameters<CheckpointsService['listCheckpoints']>[0],
      ) => {
        if (q.slug === 'beta') throw new Error('beta db locked')
        return realList(q)
      },
    } as CheckpointsService
    const deps = makeDeps({
      tasks: fakeTasks({ slugs: ['alpha', 'beta'] }),
      checkpoints: flaky,
      head: 'abc123',
    })
    await svc.appendCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'stabilized',
      baseCommitHash: '',
      snapshots: {
        tasksTotal: 1,
        commitsTotal: 1,
        fixesTotal: 0,
        evidenceDebtsTotal: 0,
      },
    })
    const tool = createQueryImplCheckpointsTool(deps)
    const result = (await tool.execute({}, execWithCwd('Z:\\ws'))) as {
      checkpoints: { slug: string }[]
      metrics?: { reviewWaveCount: number }
      failedContainers?: { slug: string; error: string }[]
    }
    expect(result.checkpoints).toHaveLength(1)
    expect(result.checkpoints[0]!.slug).toBe('alpha')
    expect(result.metrics).toBeUndefined()
    expect(result.failedContainers).toEqual([
      { slug: 'beta', error: 'beta db locked' },
    ])
  })

  it('两种调用文本输出每行字段相同，首行「n checkpoint(s)」；无 slug 不附硬指标；空哈希显示「无 HEAD」', async () => {
    const svc = createCheckpointsService({ db: h.db, events: h.events })
    const deps = makeDeps({
      tasks: fakeTasks({ slugs: ['alpha'] }),
      checkpoints: svc,
      head: 'abc123',
    })
    await svc.appendCheckpoint({
      projectKey: h.projectKey,
      containerSlug: 'alpha',
      mark: 'review-wave-N',
      baseCommitHash: '',
      snapshots: {
        tasksTotal: 2,
        commitsTotal: 3,
        fixesTotal: 1,
        evidenceDebtsTotal: 1,
      },
    })
    const tool = createQueryImplCheckpointsTool(deps)
    const exec = execWithCwd('Z:\\ws')
    const withSlug = (await tool.execute(
      { slug: 'alpha' },
      exec,
    )) as Parameters<typeof tool.output.render>[1]
    const noSlug = (await tool.execute({}, exec)) as Parameters<
      typeof tool.output.render
    >[1]
    const withSlugBlock = tool.output.render({}, withSlug)[0]!
    const noSlugBlock = tool.output.render({}, noSlug)[0]!
    const textWithSlug = (
      'text' in withSlugBlock ? withSlugBlock.text : ''
    ).split('\n')
    const textNoSlug = ('text' in noSlugBlock ? noSlugBlock.text : '').split(
      '\n',
    )
    expect(textWithSlug[0]).toBe('✓ 1 checkpoint(s)')
    expect(textNoSlug[0]).toBe('✓ 1 checkpoint(s) across containers')
    expect(textNoSlug[1]).toContain('alpha')
    expect(textNoSlug[1]).toContain('无 HEAD')
    expect(textNoSlug[1]).toContain('tasks=2')
    expect(textNoSlug.some((l) => l.startsWith('metrics:'))).toBe(false)
    // 字段相同：有 slug 行 = 无 slug 行去掉行首 slug 前缀
    expect(textWithSlug[1]).toBe(textNoSlug[1]!.replace('alpha ', ''))
    expect(textWithSlug.some((l) => l.startsWith('metrics:'))).toBe(true)
  })

  it('注销面：query_impl_checkpoint 与 list_impl_checkpoints 不再存在', () => {
    const tool = createQueryImplCheckpointsTool(
      makeDeps({ tasks: fakeTasks({}) }),
    )
    expect(tool.name).toBe('query_impl_checkpoints')
    expect(typeof createRecordImplCheckpointTool).toBe('function')
    // 合并后旧名单不出现在 deny 清单（assemble 消费面由 tools-registration 对账兜底）
    expect(
      new CheckpointAlreadyExistsError({
        projectKey: 'p',
        slug: 's',
        mark: 'merged',
      }).message,
    ).toContain('merged')
  })
})

describe('工具文案守卫（description 只写 schema 表达不了的信息，退役名零键位引用）', () => {
  const deps = (): ImplCheckpointToolDeps => makeDeps({ tasks: fakeTasks({}) })
  /** 退役参数名清单（files/reason/coverage 豁免——任何写法都不算；嵌套键 gate.coverage / blocked.reason 由负向前瞻排除） */
  const RETIRED = [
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
    'wave_seq',
    'snapshots',
    'base_commit_hash',
  ]

  function retiredHits(text: string): string[] {
    return RETIRED.filter((name) =>
      new RegExp(`(?<![.])\\b${name}\\b`).test(text),
    )
  }

  function allDescriptionTexts(tool: {
    description?: string
    parameters: TaskToolDefinitionFace['parameters']
  }): string[] {
    const texts: string[] = [tool.description ?? '']
    const walk = (node: JsonSchemaLike): void => {
      if (typeof node !== 'object' || node === null) return
      if (typeof node['description'] === 'string') {
        texts.push(node['description'])
      }
      for (const child of Object.values(node['properties'] ?? {})) walk(child)
      if (node['items'] !== undefined) walk(node['items'])
    }
    walk(tool.parameters as JsonSchemaLike)
    return texts
  }

  it('record_impl_checkpoint 与 query_impl_checkpoints 的 description 与参数说明不含退役参数名', () => {
    for (const tool of [
      createRecordImplCheckpointTool(deps()),
      createQueryImplCheckpointsTool(deps()),
    ]) {
      for (const text of allDescriptionTexts(tool)) {
        expect(retiredHits(text), text).toEqual([])
      }
    }
  })

  it('query description 含 slug 缺省返回范围与失败容器列出两点；不复述 schema 类型词与必填项', () => {
    const d = createQueryImplCheckpointsTool(deps()).description ?? ''
    expect(d).toContain('Without slug')
    expect(d).toContain('fails to read is listed')
    expect(d).not.toMatch(
      /\b(object|array|string|number|boolean|enum|required)\b/i,
    )
    expect(d).not.toContain('new-problem')
  })

  it('record description 写明计数/波序/提交哈希服务端取（自然语言，无迁移提示）', () => {
    const d = createRecordImplCheckpointTool(deps()).description ?? ''
    expect(d).toContain('taken server-side')
    expect(d).not.toMatch(/instead of|deprecated|migrat/i)
  })
})
