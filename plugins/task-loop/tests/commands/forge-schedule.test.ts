// forge-schedule 指令测试：
// 指令定义文本 pin（描述 + input.hint 含建链与 stop 示例）、建链径（created 事件 +
// 回执顺序 + agent.steer 排消息）、stop 分支（读缝读编排态 → 未结束写 stopped 事件
// reason=schedule-stopped-by-command；已写过不重复写；无活跃编排回执说明；投影缝
// 缺席 error；零循环停止面触达）、空输入占位回执。
// 替身只落测试目录：session append spy + steer spy + 投影句柄桩（共享工厂见 ./support.js）。
import { describe, expect, it } from 'vitest'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { AskUserQuestionRequest } from '@deepseek-ai/dsh-user-questions'
import type {
  ForgeScheduleEventPayload,
  ForgeScheduleStoppedEventPayload,
} from '@dsh-forge/lib-api/dto/forge'
import {
  FORGE_SCHEDULE_COMMAND_NAME,
  FORGE_SCHEDULE_DESCRIPTION,
  FORGE_SCHEDULE_INPUT_HINT,
  FORGE_SCHEDULE_STOP_REASON_BY_COMMAND,
  EMPTY_INPUT_PLACEHOLDER_TEXT,
  EMPTY_SLUGS_REJECTION_TEXT,
  CHAIN_CREATION_SEAM_MISSING_TEXT,
  ASK_CHANNEL_MISSING_TEXT,
  chainOpenRejectionText,
  FORGE_SCHEDULE_STOP_REASON_CHAIN_COMPLETED,
  retroDoneRecordedRejectionText,
  retroDoneUnverifiableRejectionText,
  chainUnfinishedNotFullyDoneOf,
  explicitSlugsPlanOf,
  NONE_SELECTED_TEXT,
  runningNotFirstRejectionText,
  createForgeScheduleDefinition,
  createForgeScheduleHandler,
  type ForgeScheduleDeps,
} from '../../host/commands/forge-schedule.js'
import type { ForgeDiagBase } from '../../host/faces.js'
import {
  initForgeScheduleState,
  applyForgeScheduleEvent,
  type ForgeScheduleProjectionHandle,
  type ForgeScheduleState,
} from '../../host/schedule/projection.js'
import type {
  MultiSelectAskFace,
  ScheduleQuestionsDeps,
} from '../../host/schedule/questions.js'
import type { CheckpointRow } from '../../host/domain/checkpoints/service.js'
import {
  agentFace,
  ClassAgent,
  cwdSessionFace,
  diagOf,
  invocationOf,
  scriptedAskFace,
  sessionFace,
  textBlocksOf,
  type SessionAppendRecord,
} from './support.js'
import type { HandoffSessionFace } from '../../host/progress/index.js'

// ─────────────────────────── fake 面 ───────────────────────────

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function depsOf(diagWarns: ForgeDiagBase[] = []): ForgeScheduleDeps {
  return {
    diag: diagOf(diagWarns),
  }
}

/** 投影句柄桩：stateOf 返回受控编排状态 */
function handleOf(state: ForgeScheduleState): ForgeScheduleProjectionHandle {
  return { stateOf: () => state }
}

/** 带投影读缝的 deps（建链径在拒绝门后放行所需——编排状态受控） */
function chainDepsOf(
  state: ForgeScheduleState = initForgeScheduleState(),
  diagWarns: ForgeDiagBase[] = [],
  extra: Partial<ForgeScheduleDeps> = {},
): ForgeScheduleDeps {
  return {
    diag: diagOf(diagWarns),
    chainOf: () => handleOf(state),
    ...extra,
  }
}

describe('/forge-schedule 指令定义文本', () => {
  it('定义 pin：名称/描述/输入提示含建链与 stop 示例', () => {
    const definition = createForgeScheduleDefinition(depsOf())
    expect(definition.name).toBe(FORGE_SCHEDULE_COMMAND_NAME)
    expect(FORGE_SCHEDULE_COMMAND_NAME).toBe('forge-schedule')
    expect(FORGE_SCHEDULE_DESCRIPTION.length).toBeGreaterThan(0)
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain('/forge-schedule')
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain('stop')
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain('add')
    expect(FORGE_SCHEDULE_INPUT_HINT).toContain('remove')
    expect(definition.description).toBe(FORGE_SCHEDULE_DESCRIPTION)
    expect(definition.input?.hint).toBe(FORGE_SCHEDULE_INPUT_HINT)
    expect(typeof definition.handler).toBe('function')
  })
})

describe('/forge-schedule 建链主径', () => {
  it('给定 spec 顺序：写 created 事件（chainId UUID + slugs 存储序）、回执列出顺序、steer 排一条消息', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf(
        agentFace(sessionFace(appends), steered),
        'alpha beta gamma',
      ),
    )
    expect(result.kind).toBe('success')
    // created 事件恰好一条
    expect(appends).toHaveLength(1)
    const event = appends[0]!
    expect(event.type).toBe('forge/schedule')
    const payload = event.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(payload.action).toBe('created')
    expect(payload.chainId).toMatch(UUID_RE)
    expect(payload.slugs).toEqual(['alpha', 'beta', 'gamma'])
    // 回执列出编排顺序
    const text = result.text ?? ''
    expect(text).toContain('alpha')
    expect(text).toContain('beta')
    expect(text).toContain('gamma')
    expect(text.indexOf('alpha')).toBeLessThan(text.indexOf('beta'))
    expect(text.indexOf('beta')).toBeLessThan(text.indexOf('gamma'))
    // steer 排一条会话消息：首句 = 立即启动链头的直接指令，其后说明后续节点按通知推进
    expect(steered).toHaveLength(1)
    expect(steered[0]!.role).toBe('user')
    const textBlocks = textBlocksOf(steered[0]!).join('\n')
    expect(textBlocks).toContain('alpha')
    const firstSentence = textBlocks.split('\n')[0] ?? ''
    expect(firstSentence).toContain(
      '立即对链头 alpha 执行 dispatch_task 启动任务循环',
    )
    expect(textBlocks).toContain(
      '每个节点收口后会收到下一条节点通知，按通知逐节点推进',
    )
    expect(textBlocks).not.toContain('直接派发下一节点')
    expect(typeof payload.chainId).toBe('string')
  })

  it('bug 2584ba1d：steer 为类方法（内部经 this 取收件箱）时建链仍成功——方法不得脱离接收者裸调', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const agent = new ClassAgent(sessionFace(appends), steered)
    const result = await handler(invocationOf(agent, 'alpha'))
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect(steered).toHaveLength(1)
  })

  it('逗号分隔输入同样按序建链', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'alpha，beta'),
    )
    const payload = appends[0]?.data as { slugs: readonly string[] }
    expect(payload.slugs).toEqual(['alpha', 'beta'])
  })

  it('显式输入 split 后为空（`，`）：error 回执、零事件零 steer（B2——不建空链）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), '，'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(EMPTY_SLUGS_REJECTION_TEXT)
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('纯分隔符输入（空格+逗号混合）：error 回执、零事件零 steer（B2）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), ' , ， '),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('会话缺席 = error 回执、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf(agentFace(undefined, steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('steer 面缺席 = error 回执、事件不写（handler 不半途建链）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf({ session: sessionFace(appends) }, 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
  })
})

describe('/forge-schedule 建链拒绝门（forge-schedule-command/7——零副作用）', () => {
  it('投影注册缝缺席：error 回执 + warn 诊断、零事件零 steer（承重用例 8）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const diagWarns: ForgeDiagBase[] = []
    const handler = createForgeScheduleHandler(depsOf(diagWarns))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(CHAIN_CREATION_SEAM_MISSING_TEXT)
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    // 诊断随用例附带断言（AC——投影缝缺席的诊断）
    const warn = diagWarns.find((p) => p.event === 'forge-schedule')
    expect(warn).toBeInstanceOf(Object)
    expect(warn?.level).toBe('warn')
    expect(warn?.message ?? '').toContain('投影注册缝缺席')
  })

  function adoptionDepsOf(
    listCheckpoints: (q: {
      readonly projectKey: string
      readonly slug: string
      readonly marks?: readonly string[]
    }) => Promise<readonly CheckpointRow[]>,
    extra: Partial<ForgeScheduleDeps> = {},
  ): ForgeScheduleDeps {
    return chainDepsOf(initForgeScheduleState(), [], {
      activeLoopOf: (ownerSessionId: string) =>
        ownerSessionId === 'sess-1' ? { slug: 'looping-slug' } : undefined,
      specQuestions: {
        querySpecList: async () => [],
        querySpecAnchor: async () => undefined,
        checkpoints: { listCheckpoints },
        resolveProjectKey: () => 'proj-key',
      },
      ...extra,
    })
  }

  const retroDoneRow = (slug: string): CheckpointRow => ({
    id: 'row-1',
    projectKey: 'proj-key',
    slug,
    mark: 'retro-done',
    createdAt: '2026-01-01T00:00:00.000Z',
    baseCommitHash: 'base-1',
    tasksTotal: 0,
    commitsTotal: 0,
    fixesTotal: 0,
    evidenceDebtsTotal: 0,
  })

  it('AC 一.1：在跑容器无 retro-done 行时建链门放行——显式径照常建链、查询入参核对', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const queries: {
      projectKey: string
      slug: string
      marks?: readonly string[]
    }[] = []
    const handler = createForgeScheduleHandler(
      adoptionDepsOf(async (q) => {
        queries.push(q)
        return []
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect(steered).toHaveLength(0)
    expect(queries).toEqual([
      { projectKey: 'proj-key', slug: 'looping-slug', marks: ['retro-done'] },
    ])
  })

  it('AC 一.2：在跑容器已记 retro-done：建链被拒、回执逐字、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      adoptionDepsOf(async () => [retroDoneRow('looping-slug')]),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneRecordedRejectionText('looping-slug'))
    expect(result.text).toBe(
      '建链被拒：本会话在跑循环的容器（looping-slug）已记收口，不可收编',
    )
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('AC 一.3：检查点读缝未装配：建链被拒、回执说明无法确认收口状态、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const diagWarns: ForgeDiagBase[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(initForgeScheduleState(), diagWarns, {
        activeLoopOf: () => ({ slug: 'looping-slug' }),
        specQuestions: {
          querySpecList: async () => [],
          querySpecAnchor: async () => undefined,
          checkpoints: undefined,
          resolveProjectKey: () => 'proj-key',
        },
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneUnverifiableRejectionText('looping-slug'))
    expect(result.text).toContain('无法确认在跑容器的收口状态')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('AC 一.4：listCheckpoints 抛出异常：建链被拒、同文案、warn 诊断、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const diagWarns: ForgeDiagBase[] = []
    const handler = createForgeScheduleHandler(
      adoptionDepsOf(
        async () => {
          throw new Error('checkpoint db locked')
        },
        { diag: diagOf(diagWarns) },
      ),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneUnverifiableRejectionText('looping-slug'))
    expect(result.text).toContain('无法确认在跑容器的收口状态')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    const warn = diagWarns.find((p) => p.event === 'forge-schedule')
    expect(warn?.level).toBe('warn')
  })

  it('AC 一.5：会话检出根不可解析且本会话有循环在跑：建链被拒、同文案、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(adoptionDepsOf(async () => []))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneUnverifiableRejectionText('looping-slug'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('AC 一.6：门序——在跑容器已记 retro-done 且已有未结束编排：回执为收编拒绝文案（收编判定先于链状态判定）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(
        { chainId: 'chain-9', slugs: ['alpha'], done: [], open: true },
        [],
        {
          activeLoopOf: () => ({ slug: 'looping-slug' }),
          specQuestions: {
            querySpecList: async () => [],
            querySpecAnchor: async () => undefined,
            checkpoints: {
              listCheckpoints: async () => [retroDoneRow('looping-slug')],
            },
            resolveProjectKey: () => 'proj-key',
          },
        },
      ),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneRecordedRejectionText('looping-slug'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('bug 21ad0997（显式径）：收编复核放行 ∧ 已有未结束编排——建链被拒、回执逐字 chainOpenRejectionText、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(
        { chainId: 'chain-9', slugs: ['alpha'], done: [], open: true },
        [],
        {
          activeLoopOf: () => ({ slug: 'looping-slug' }),
          specQuestions: {
            querySpecList: async () => [],
            querySpecAnchor: async () => undefined,
            checkpoints: { listCheckpoints: async () => [] },
            resolveProjectKey: () => 'proj-key',
          },
        },
      ),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'gamma'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(chainOpenRejectionText('chain-9'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('bug 21ad0997（收编径）：收编复核放行 ∧ 残态链（open ∧ done 覆盖 slugs）——建链放行且先补写旧链 stopped 再写新链 created、收编径零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(
        {
          chainId: 'chain-old',
          slugs: ['alpha', 'beta'],
          done: ['alpha', 'beta'],
          open: true,
        },
        [],
        {
          activeLoopOf: () => ({ slug: 'looping-slug' }),
          specQuestions: {
            querySpecList: async () => [],
            querySpecAnchor: async () => undefined,
            checkpoints: { listCheckpoints: async () => [] },
            resolveProjectKey: () => 'proj-key',
          },
        },
      ),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'gamma'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(2)
    const stopped = appends[0]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
      reason: string
    }
    expect(stopped.action).toBe('stopped')
    expect(stopped.chainId).toBe('chain-old')
    expect(stopped.slugs).toEqual(['alpha', 'beta'])
    expect(stopped.reason).toBe(FORGE_SCHEDULE_STOP_REASON_CHAIN_COMPLETED)
    const created = appends[1]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(created.action).toBe('created')
    expect(created.chainId).toMatch(UUID_RE)
    expect(created.slugs).toEqual(['looping-slug', 'gamma'])
    expect(steered).toHaveLength(0)
  })

  it('AC 一.1（问询径）：在跑容器无 retro-done 时门放行——问询照常发起、未选不写事件', async () => {
    const appends: SessionAppendRecord[] = []
    const asks: AskUserQuestionRequest[] = []
    const handler = createForgeScheduleHandler(
      adoptionDepsOf(async () => [], {
        ask: {
          ask: async (request: AskUserQuestionRequest) =>
            void asks.push(request),
        },
        specQuestions: {
          querySpecList: async () => [{ slug: 'beta', status: 'approved' }],
          querySpecAnchor: async () => ({
            specStatus: 'approved' as const,
            milestone: null,
            enteredAt: '2026-01-01T00:00:00.000Z',
          }),
          checkpoints: { listCheckpoints: async () => [] },
          resolveProjectKey: () => 'proj-key',
          containerTasks: { hasResumable: async () => false },
        },
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), ''),
    )
    expect(result.kind).toBe('success')
    expect(asks).toHaveLength(1)
    expect(appends).toHaveLength(0)
  })

  it('谓词单测锚：chainUnfinishedNotFullyDoneOf——open 未收口为真、残态（done 覆盖）为假、已停止为假', () => {
    expect(
      chainUnfinishedNotFullyDoneOf({
        chainId: 'chain-9',
        slugs: ['alpha', 'beta'],
        done: [],
        open: true,
      }),
    ).toBe(true)
    expect(
      chainUnfinishedNotFullyDoneOf({
        chainId: 'chain-9',
        slugs: ['alpha', 'beta'],
        done: ['alpha', 'beta'],
        open: true,
      }),
    ).toBe(false)
    expect(
      chainUnfinishedNotFullyDoneOf({
        chainId: 'chain-9',
        slugs: ['alpha'],
        done: [],
        open: false,
      }),
    ).toBe(false)
  })

  it('已有未结束编排：建链被拒、回执说明先停止当前编排、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf({
        chainId: 'chain-9',
        slugs: ['alpha', 'beta'],
        done: [],
        open: true,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'alpha beta'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(chainOpenRejectionText('chain-9'))
    expect(result.text).toContain('停止当前编排')
    // AC 三.23：拒绝回执附 stop 指引（节点已全部收口则 stop 后重新建链）
    expect(result.text).toContain('节点实际已全部收口')
    expect(result.text).toContain('/forge-schedule stop')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('编排已停止（open=false）：拒绝门放行、建链照常', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf({
        chainId: 'chain-9',
        slugs: ['alpha'],
        done: [],
        open: false,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'alpha'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect(steered).toHaveLength(1)
  })

  it('残态链（open ∧ done 覆盖 slugs）建链放行：先补写旧链 stopped 再写新链 created（AC 三.14）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf({
        chainId: 'chain-old',
        slugs: ['alpha', 'beta'],
        done: ['alpha', 'beta'],
        open: true,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'gamma'),
    )
    expect(result.kind).toBe('success')
    // 两次写：第一条 = 旧链 stopped（reason=chain-completed），第二条 = 新链 created——写序约定
    expect(appends).toHaveLength(2)
    const stopped = appends[0]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
      reason: string
    }
    expect(stopped.action).toBe('stopped')
    expect(stopped.chainId).toBe('chain-old')
    expect(stopped.slugs).toEqual(['alpha', 'beta'])
    expect(stopped.reason).toBe(FORGE_SCHEDULE_STOP_REASON_CHAIN_COMPLETED)
    const created = appends[1]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(created.action).toBe('created')
    expect(created.chainId).not.toBe('chain-old')
    expect(created.chainId).toMatch(UUID_RE)
    expect(created.slugs).toEqual(['gamma'])
    expect(steered).toHaveLength(1)
  })

  it('空输入问询径建链：steer 消息首句为立即启动链头的直接指令、后续按节点通知推进', async () => {
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(initForgeScheduleState(), [], {
        ask: {
          ask: async () => ({
            answers: [
              { id: 'forge-schedule-spec-selection', selected: ['beta'] },
            ],
          }),
        },
        specQuestions: {
          querySpecList: async () => [{ slug: 'beta', status: 'approved' }],
          querySpecAnchor: async () => ({
            specStatus: 'approved' as const,
            milestone: null,
            enteredAt: '2026-01-01T00:00:00.000Z',
          }),
          checkpoints: { listCheckpoints: async () => [] },
          resolveProjectKey: () => 'proj-key',
        },
      } as Partial<ForgeScheduleDeps>),
    )
    const session = {
      id: 'sess-1',
      header: { origin: undefined, cwd: 'Z:/any' },
      append: () => undefined,
    }
    const result = await handler(invocationOf(agentFace(session, steered), ''))
    expect(result.kind).toBe('success')
    expect(steered).toHaveLength(1)
    const textBlocks = textBlocksOf(steered[0]!).join('\n')
    const firstSentence = textBlocks.split('\n')[0] ?? ''
    expect(firstSentence).toContain(
      '立即对链头 beta 执行 dispatch_task 启动任务循环',
    )
    expect(textBlocks).toContain(
      '每个节点收口后会收到下一条节点通知，按通知逐节点推进',
    )
  })

  it('残态链问询径建链同样放行并补写 stopped（空输入建链同口径）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(
        { chainId: 'chain-old', slugs: ['alpha'], done: ['alpha'], open: true },
        [],
        {
          ask: {
            ask: async () => ({
              answers: [
                { id: 'forge-schedule-spec-selection', selected: ['beta'] },
              ],
            }),
          },
          specQuestions: {
            querySpecList: async () => [{ slug: 'beta', status: 'approved' }],
            querySpecAnchor: async () => ({
              specStatus: 'approved' as const,
              milestone: null,
              enteredAt: '2026-01-01T00:00:00.000Z',
            }),
            checkpoints: { listCheckpoints: async () => [] },
            resolveProjectKey: () => 'proj-key',
          },
        } as Partial<ForgeScheduleDeps>,
      ),
    )
    const session = {
      id: 'sess-1',
      header: { origin: undefined, cwd: 'Z:/any' },
      append: (type: string, data: ForgeScheduleEventPayload) =>
        void appends.push({ type, data }),
    }
    const result = await handler(invocationOf(agentFace(session, []), ''))
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(2)
    expect((appends[0]!.data as { action: string }).action).toBe('stopped')
    expect((appends[0]!.data as { chainId: string }).chainId).toBe('chain-old')
    expect((appends[1]!.data as { action: string }).action).toBe('created')
  })

  it('残态补写 stopped 失败：新链 created 照常写入（AC 三.15——补写失败不阻断建链）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const session = {
      id: 'sess-1',
      header: {},
      append: (type: string, data: ForgeScheduleEventPayload) => {
        if ((data as { action: string }).action === 'stopped')
          throw new Error('append stopped failed')
        appends.push({ type, data })
      },
    }
    const handler = createForgeScheduleHandler(
      chainDepsOf({
        chainId: 'chain-old',
        slugs: ['alpha'],
        done: ['alpha'],
        open: true,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(session, steered), 'beta'),
    )
    expect(result.kind).toBe('success')
    // stopped 写失败被 fail-soft 吞掉——只剩新链 created
    expect(appends).toHaveLength(1)
    expect((appends[0]!.data as { action: string }).action).toBe('created')
    expect((appends[0]!.data as { slugs: readonly string[] }).slugs).toEqual([
      'beta',
    ])
    expect(steered).toHaveLength(1)
  })
})

describe('/forge-schedule stop 分支（forge-schedule-command/4）', () => {
  /** 带投影读缝的 deps（编排状态受控；withAnchor = 注入链 owner 会话锚读缝） */
  function stopDepsOf(
    state: ForgeScheduleState,
    diagWarns: ForgeDiagBase[] = [],
    opts: { readonly withAnchor?: boolean } = {},
  ): ForgeScheduleDeps {
    return {
      diag: diagOf(diagWarns),
      chainOf: () => handleOf(state),
      ...(opts.withAnchor === true
        ? { sessionAnchorOf: () => ({ id: 'owner-sess' }) }
        : {}),
    }
  }

  it('链未结束：写 action=stopped 事件（reason=schedule-stopped-by-command）、回执确认、零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      stopDepsOf({
        chainId: 'chain-1',
        slugs: ['alpha', 'beta'],
        done: [],
        open: true,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'stop'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    const event = appends[0]!
    expect(event.type).toBe('forge/schedule')
    const payload = event.data as ForgeScheduleStoppedEventPayload
    expect(payload.action).toBe('stopped')
    expect(payload.chainId).toBe('chain-1')
    expect(payload.slugs).toEqual(['alpha', 'beta'])
    expect(payload.reason).toBe(FORGE_SCHEDULE_STOP_REASON_BY_COMMAND)
    expect(payload.reason).toBe('schedule-stopped-by-command')
    // 只写事件与回执——不排任何会话消息
    expect(steered).toHaveLength(0)
    expect(result.text).toContain('chain-1')
    expect(result.text).toContain('已停止')
  })

  it('已写过 stopped（open=false）：不重复写入、回执说明没有可停止的编排', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(
      stopDepsOf({
        chainId: 'chain-1',
        slugs: ['alpha'],
        done: [],
        open: false,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), '  STOP  '),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(0)
    expect(result.text).toContain('没有可停止的编排')
    expect(steered).toHaveLength(0)
  })

  it('投影状态无活跃编排（open=false）：回执说明没有可停止的编排、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(
      stopDepsOf({ chainId: null, slugs: [], done: [], open: false }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'stop'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(0)
    expect(result.text).toContain('没有可停止的编排')
  })

  it('投影缝缺席（chainOf 未注入/句柄未就绪）：error 回执、零事件写入', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(depsOf())
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'stop'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
  })

  it('会话锚与调用会话双缺席：回执说明没有可停止的编排、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const deps = stopDepsOf({
      chainId: 'chain-1',
      slugs: ['alpha'],
      done: [],
      open: true,
    })
    const handler = createForgeScheduleHandler(deps)
    const result = await handler(invocationOf(agentFace(undefined, []), 'stop'))
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(0)
    expect(result.text).toContain('没有可停止的编排')
  })

  it('投影读取抛错：error 回执 + warn 诊断、零事件（fail-soft 不外溢）', async () => {
    const appends: SessionAppendRecord[] = []
    const diagWarns: ForgeDiagBase[] = []
    const handler = createForgeScheduleHandler({
      diag: diagOf(diagWarns),
      chainOf: () => ({
        stateOf: () => {
          throw new Error('boom')
        },
      }),
    } as ForgeScheduleDeps)
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'stop'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(diagWarns.some((p) => p.event === 'forge-schedule')).toBe(true)
  })

  it('stop 不触达任务循环停止面：deps 未给任何 driver/stop 面，写入路径只经 session.append（承重用例 11）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(
      stopDepsOf({
        chainId: 'chain-1',
        slugs: ['alpha'],
        done: [],
        open: true,
      }),
    )
    // ForgeScheduleDeps 不含任何循环停止依赖——类型面即边界；此处只断言写入行为
    await handler(invocationOf(agentFace(sessionFace(appends), []), 'stop'))
    expect(appends).toHaveLength(1)
    expect((appends[0]!.data as { action: string }).action).toBe('stopped')
  })

  it('调用会话缺席、兜底锚读出 open 链：经兜底锚写入 action=stopped 事件、回执与投影状态一致（承重——bug 2c86f531 兜底锚径）', async () => {
    const anchorAppends: SessionAppendRecord[] = []
    const anchor = {
      id: 'owner-sess',
      header: {},
      append: (type: string, data: ForgeScheduleEventPayload) => {
        anchorAppends.push({ type, data })
        return undefined
      },
    }
    const handler = createForgeScheduleHandler({
      diag: () => {},
      chainOf: () =>
        handleOf({
          chainId: 'chain-9',
          slugs: ['alpha', 'beta'],
          done: [],
          open: true,
        }),
      sessionAnchorOf: () => anchor,
    } as ForgeScheduleDeps)
    const result = await handler(invocationOf(agentFace(undefined, []), 'stop'))
    expect(result.kind).toBe('success')
    // 事件写入断言（非仅回执文本）：兜底锚的 append 恰命中一条 stopped
    expect(anchorAppends).toHaveLength(1)
    const event = anchorAppends[0]!
    expect(event.type).toBe('forge/schedule')
    const payload = event.data as ForgeScheduleStoppedEventPayload
    expect(payload.action).toBe('stopped')
    expect(payload.chainId).toBe('chain-9')
    expect(payload.slugs).toEqual(['alpha', 'beta'])
    expect(payload.reason).toBe(FORGE_SCHEDULE_STOP_REASON_BY_COMMAND)
    expect(result.text).toContain('chain-9')
    expect(result.text).toContain('已停止')
  })
})

describe('/forge-schedule 占位分支', () => {
  it('提问通道缺席 = error 回执、零事件零 steer（AC——报错不静默）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(chainDepsOf())
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), '  '),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(ASK_CHANNEL_MISSING_TEXT)
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })

  it('提问通道在场、取数缝缺席 = 占位回执（行为零变化降级）、零事件零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler({
      diag: () => {},
      ask: { ask: async () => undefined },
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
    } as ForgeScheduleDeps)
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), '  '),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain(EMPTY_INPUT_PLACEHOLDER_TEXT)
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
  })
})

// ─────────────────────────── remove 分支（AC 二） ───────────────────────────

describe('/forge-schedule remove 分支（多选问询移除）', () => {
  /** 链内待执行候选就绪态：done 空 → 链头 a，候选 [b, c]（编排顺序） */
  const openState: ForgeScheduleState = {
    chainId: 'chain-r',
    slugs: ['a', 'b', 'c'],
    done: [],
    open: true,
  }

  /** ask face 桩：记录请求、按脚本回传 selected label 数组 */
  const removeAskFace = scriptedAskFace

  /** 依序返回状态的投影句柄桩（复检径——第一次读问询前、第二次读问询后） */
  function sequenceHandleOf(
    states: ForgeScheduleState[],
  ): ForgeScheduleProjectionHandle {
    let index = 0
    return { stateOf: () => states[Math.min(index++, states.length - 1)]! }
  }

  function removeDepsOf(
    state: ForgeScheduleState,
    ask: MultiSelectAskFace | undefined,
    extra: Partial<ForgeScheduleDeps> = {},
  ): ForgeScheduleDeps {
    return chainDepsOf(state, [], { ask, ...extra })
  }

  it('多选移除：问询项只含链内待执行节点、按编排顺序；复检通过写 updated（剩余保持原序、chainId 不变）、回执列移除与顺序、零 steer', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const ask = removeAskFace({ selected: ['c', 'b'] })
    const handler = createForgeScheduleHandler(removeDepsOf(openState, ask))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), steered), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    const event = appends[0]!
    expect(event.type).toBe('forge/schedule')
    const payload = event.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(payload.action).toBe('updated')
    expect(payload.chainId).toBe('chain-r')
    expect(payload.slugs).toEqual(['a'])
    expect((payload as { done?: readonly string[] }).done).toBeUndefined()
    const text = result.text ?? ''
    expect(text).toContain('移除：b、c')
    expect(text).toContain('1. a')
    expect(steered).toHaveLength(0)
  })

  it('尾随文本忽略：`remove beta` 仍走问询；问询项 id/multiSelect/编排顺序选项逐项断言（AC 二.2/3/4）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: [] })
    const handler = createForgeScheduleHandler(removeDepsOf(openState, ask))
    await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove beta'),
    )
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: {
          id: string
          multiSelect?: boolean
          options: { label: string }[]
        }[]
      }
    ).questions[0]!
    expect(question.id).toBe('forge-schedule-remove-selection')
    expect(question.multiSelect).toBe(true)
    expect(question.options.map((o) => o.label)).toEqual(['b', 'c'])
    expect(appends).toHaveLength(0)
  })

  it('投影读缝缺席（chainOf 未注入）：error 回执、不问询、零事件（门序①——design host.md §7）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({})
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], { chainOf: undefined, ask }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('读缝缺席')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('没有未结束编排（open=false）：无可移除编排回执、不问询、零事件（AC 二.6）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({})
    const handler = createForgeScheduleHandler(
      removeDepsOf(
        { chainId: 'chain-r', slugs: ['a'], done: [], open: false },
        ask,
      ),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可移除的编排')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('节点已全部收口（残态 done 覆盖 slugs）：无可移除节点回执、不问询、零事件（门序——AC 二.5 前格）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({})
    const handler = createForgeScheduleHandler(
      removeDepsOf(
        { chainId: 'chain-r', slugs: ['a', 'b'], done: ['a', 'b'], open: true },
        ask,
      ),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可移除的节点')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('候选为空（仅剩链头）：无可移除节点回执、不问询、零事件（AC 二.5）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({})
    const handler = createForgeScheduleHandler(
      removeDepsOf(
        { chainId: 'chain-r', slugs: ['a'], done: [], open: true },
        ask,
      ),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可移除的节点')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('提问通道缺席：error 回执、零事件（AC 二.7）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(chainDepsOf(openState))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道缺席')
    expect(appends).toHaveLength(0)
  })

  it('未选（空应答）：未移除回执、零事件（AC 二.8）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: [] })
    const handler = createForgeScheduleHandler(removeDepsOf(openState, ask))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('未移除')
    expect(appends).toHaveLength(0)
  })

  it('取消：已取消回执、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ throwWith: new Error('ASK_ABORTED') })
    const handler = createForgeScheduleHandler(removeDepsOf(openState, ask))
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('已取消')
    expect(appends).toHaveLength(0)
  })

  it('复检 chainId 已变（问询期间换链）：整体拒绝、一个不移除、零事件（AC 二.9）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: ['b'] })
    const handler = createForgeScheduleHandler(
      removeDepsOf(openState, ask, {
        chainOf: () =>
          sequenceHandleOf([
            openState,
            { chainId: 'chain-new', slugs: ['x', 'y'], done: [], open: true },
          ]),
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已变化')
    expect(appends).toHaveLength(0)
  })

  it('复检所选节点已成链头：整体拒绝、零事件（AC 二.9）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: ['b'] })
    const handler = createForgeScheduleHandler(
      removeDepsOf(openState, ask, {
        chainOf: () =>
          sequenceHandleOf([
            openState,
            {
              chainId: 'chain-r',
              slugs: ['a', 'b', 'c'],
              done: ['a', 'b'],
              open: true,
            },
          ]),
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已变化')
    expect(appends).toHaveLength(0)
  })

  it('投影读取抛错：error 回执 + warn 诊断、零事件（fail-soft 不外溢）', async () => {
    const appends: SessionAppendRecord[] = []
    const diagWarns: ForgeDiagBase[] = []
    const handler = createForgeScheduleHandler({
      diag: diagOf(diagWarns),
      chainOf: () => ({
        stateOf: () => {
          throw new Error('boom')
        },
      }),
    } as ForgeScheduleDeps)
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(diagWarns.some((p) => p.event === 'forge-schedule')).toBe(true)
  })

  it('复检所选节点已不在链内（同链移除径）：整体拒绝、零事件（AC 二.9）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: ['b'] })
    const handler = createForgeScheduleHandler(
      removeDepsOf(openState, ask, {
        chainOf: () =>
          sequenceHandleOf([
            openState,
            { chainId: 'chain-r', slugs: ['a', 'c'], done: [], open: true },
          ]),
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已变化')
    expect(appends).toHaveLength(0)
  })

  it('复检编排已结束（问询期间链被 stop）：整体拒绝、零事件（AC 二.9）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: ['b'] })
    const handler = createForgeScheduleHandler(
      removeDepsOf(openState, ask, {
        chainOf: () =>
          sequenceHandleOf([
            openState,
            {
              chainId: 'chain-r',
              slugs: ['a', 'b', 'c'],
              done: [],
              open: false,
            },
          ]),
      }),
    )
    const result = await handler(
      invocationOf(agentFace(sessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已变化')
    expect(appends).toHaveLength(0)
  })

  it('链不结束时 remove 不触达任务循环任何停止面：写入路径只经 session.append（AC 二.13——deps 无停止依赖，类型面即边界）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = removeAskFace({ selected: ['b'] })
    const handler = createForgeScheduleHandler(removeDepsOf(openState, ask))
    await handler(invocationOf(agentFace(sessionFace(appends), []), 'remove'))
    expect(appends).toHaveLength(1)
    expect((appends[0]!.data as { action: string }).action).toBe('updated')
  })
})

// ─────────────────────────── add 的门（AC 一.6/7/8——命中任一不问询、零事件） ───────────────────────────

describe('/forge-schedule add 的链态门', () => {
  /** 链内清单就绪态：链 [a, b, c] 未收口 */
  const openState: ForgeScheduleState = {
    chainId: 'chain-r',
    slugs: ['a', 'b', 'c'],
    done: [],
    open: true,
  }

  /** ask face 桩（记录请求——门命中时 requests 必须为空） */
  function addAskFace() {
    const requests: AskUserQuestionRequest[] = []
    return {
      requests,
      ask: async (request: AskUserQuestionRequest) => {
        requests.push(request)
        return { answers: [] }
      },
    }
  }

  function addDepsOf(
    state: ForgeScheduleState,
    ask: MultiSelectAskFace | undefined,
  ): ForgeScheduleDeps {
    return chainDepsOf(state, [], { ask })
  }

  it('没有未结束的编排：回执说明没有可追加的编排，不问询、零事件（AC 一.6）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace()
    const stopped: ForgeScheduleState = { ...openState, open: false }
    const handler = createForgeScheduleHandler(addDepsOf(stopped, ask))
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可追加的编排')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('节点已全部收口（残态）：回执说明没有可追加的编排，不问询、零事件（AC 一.7）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace()
    const allDone: ForgeScheduleState = { ...openState, done: ['a', 'b', 'c'] }
    const handler = createForgeScheduleHandler(addDepsOf(allDone, ask))
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可追加的编排')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('提问通道缺席：error 回执，不问询、零事件（AC 一.8）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(addDepsOf(openState, undefined))
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道缺席')
    expect(appends).toHaveLength(0)
  })

  it('门序：链未 open 时提问通道缺席不抢判定——回执说明没有可追加的编排而非报错', async () => {
    const appends: SessionAppendRecord[] = []
    const stopped: ForgeScheduleState = { ...openState, open: false }
    const handler = createForgeScheduleHandler(addDepsOf(stopped, undefined))
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可追加的编排')
    expect(appends).toHaveLength(0)
  })
})

// ─────────────────────────── add 分支：问询与复检（AC 一.2/3/4/5/9/10/11/12/13/14/15） ───────────────────────────

describe('/forge-schedule add 分支（多选问询追加 + 写前复检）', () => {
  /** 链内清单就绪态：链 [a, b, c] 未收口 */
  const openState: ForgeScheduleState = {
    chainId: 'chain-r',
    slugs: ['a', 'b', 'c'],
    done: [],
    open: true,
  }

  /** ask face 桩（同 remove 形态——记录请求、按脚本回传 selected） */
  const addAskFace = scriptedAskFace

  /** specQuestions 取数缝桩（spec 查询事件闭包 + 检查点计数桩——retroDoneSlugs 内的 spec 视为已记行） */
  function addQuestionsOf(
    specs: readonly string[],
    retroDoneSlugs: readonly string[] = [],
  ): ScheduleQuestionsDeps {
    return {
      querySpecList: async () =>
        specs.map((slug) => ({ slug, status: 'approved' as const })),
      querySpecAnchor: async () => ({
        specStatus: 'approved',
        milestone: null,
        enteredAt: '2026-01-01T00:00:00.000Z',
      }),
      checkpoints: {
        listCheckpoints: async (q) =>
          retroDoneSlugs.includes(q.slug)
            ? ([{ mark: 'retro-done' }] as CheckpointRow[])
            : [],
      },
      resolveProjectKey: () => 'project-key',
    }
  }

  function addDepsOf(
    state: ForgeScheduleState,
    ask: MultiSelectAskFace | undefined,
    extra: Partial<ForgeScheduleDeps> = {},
  ): ForgeScheduleDeps {
    return chainDepsOf(state, [], {
      ask,
      specQuestions: addQuestionsOf(['x', 'y']),
      ...extra,
    })
  }

  it('一律多选问询、尾随文本忽略：`add` 与 `add 尾随` 都走同一次多选问询（AC 一.2）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: ['x'] })
    const handler = createForgeScheduleHandler(addDepsOf(openState, ask))
    await handler(invocationOf(agentFace(cwdSessionFace(appends), []), 'add'))
    await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add 尾随文本'),
    )
    expect(ask.requests).toHaveLength(2)
    const question = (
      ask.requests[0] as { questions: { id: string; multiSelect?: boolean }[] }
    ).questions[0]!
    expect(question.id).toBe('forge-schedule-append-selection')
    expect(question.multiSelect).toBe(true)
  })

  it('候选过滤：已批准 ∧ 未记 retro-done ∧ 不在链内；排列同建链（AC 一.3/4）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: [] })
    const deps = addDepsOf(openState, ask, {
      specQuestions: addQuestionsOf(['a', 'done-spec', 'fresh'], ['done-spec']),
    })
    const handler = createForgeScheduleHandler(deps)
    await handler(invocationOf(agentFace(cwdSessionFace(appends), []), 'add'))
    const question = (
      ask.requests[0] as { questions: { options: { label: string }[] }[] }
    ).questions[0]!
    expect(question.options.map((o) => o.label)).toEqual(['fresh'])
  })

  it('候选空（全部候选都在链内）= 回执提示、不发起问询、零事件（AC 一.5）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({})
    const deps = addDepsOf(openState, ask, {
      specQuestions: addQuestionsOf(['a', 'b']),
    })
    const handler = createForgeScheduleHandler(deps)
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可追加的 spec')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  /** 依序返回状态并记录调用次数的投影句柄桩（门读一次 + 复检读一次——test-strategy §4/§9） */
  function sequenceHandleOf(states: ForgeScheduleState[]): {
    handle: ForgeScheduleProjectionHandle
    stateOfCalls: () => number
  } {
    let index = 0
    let calls = 0
    const handle: ForgeScheduleProjectionHandle = {
      stateOf: () => {
        calls += 1
        return states[Math.min(index++, states.length - 1)]!
      },
    }
    return { handle, stateOfCalls: () => calls }
  }

  it('复检通过：写 updated 事件（chainId 不变、slugs=追加前⊕选中）、回执列追加项与完整顺序、零 steer（AC 一.11/12/13/15）', async () => {
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const ask = addAskFace({ selected: ['x'] })
    const { handle, stateOfCalls } = sequenceHandleOf([openState, openState])
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        chainOf: () => handle,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), steered), 'add'),
    )
    expect(result.kind).toBe('success')
    // 复检恰读一次：门一次 + 复检一次（test-strategy §9——防实现多读漏检）
    expect(stateOfCalls()).toBe(2)
    // updated 事件载荷：chainId 不变、追加前 slugs 依序接上选中项、无 done 字段
    expect(appends).toHaveLength(1)
    const event = appends[0]!
    expect(event.type).toBe('forge/schedule')
    const payload = event.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(payload.action).toBe('updated')
    expect(payload.chainId).toBe('chain-r')
    expect(payload.slugs).toEqual(['a', 'b', 'c', 'x'])
    expect((payload as { done?: readonly string[] }).done).toBeUndefined()
    // 回执列出追加项与追加后的完整编排顺序
    const text = result.text ?? ''
    expect(text).toContain('追加：x')
    expect(text).toContain('1. a')
    expect(text).toContain('4. x')
    // 不排任何会话消息（AC 一.15）
    expect(steered).toHaveLength(0)
  })

  it('未选择任何选项：未追加回执、不写事件（AC 一.9）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: [] })
    const { handle, stateOfCalls } = sequenceHandleOf([openState])
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        chainOf: () => handle,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('未追加')
    expect(appends).toHaveLength(0)
    // 未选中不进入复检——投影只被门读过一次
    expect(stateOfCalls()).toBe(1)
  })

  it('复检 chainId 已变（问询期间换链）：拒绝回执说明编排已变化、零事件（AC 一.10）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: ['x'] })
    const { handle } = sequenceHandleOf([
      openState,
      { chainId: 'chain-new', slugs: ['y'], done: [], open: true },
    ])
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        chainOf: () => handle,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已结束或已变化')
    expect(appends).toHaveLength(0)
  })

  it('复检编排已结束（问询期间链被 stop）：拒绝回执、零事件（AC 一.10）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: ['x'] })
    const { handle } = sequenceHandleOf([
      openState,
      { ...openState, open: false },
    ])
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        chainOf: () => handle,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已结束或已变化')
    expect(appends).toHaveLength(0)
  })

  it('复检节点已全部收口（问询期间残态闭合）：拒绝回执、零事件（AC 一.10）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: ['x'] })
    const { handle } = sequenceHandleOf([
      openState,
      { ...openState, done: ['a', 'b', 'c'] },
    ])
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        chainOf: () => handle,
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('编排已结束或已变化')
    expect(appends).toHaveLength(0)
  })

  it('复检投影读取抛错：error 回执 + warn 诊断、零事件（fail-soft 不外溢）', async () => {
    const appends: SessionAppendRecord[] = []
    const diagWarns: ForgeDiagBase[] = []
    let calls = 0
    const handler = createForgeScheduleHandler({
      diag: diagOf(diagWarns),
      ask: addAskFace({ selected: ['x'] }),
      specQuestions: addQuestionsOf(['x']),
      chainOf: () => ({
        stateOf: () => {
          calls += 1
          if (calls > 1) throw new Error('boom')
          return openState
        },
      }),
    } as ForgeScheduleDeps)
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(diagWarns.some((p) => p.event === 'forge-schedule')).toBe(true)
  })

  it('本会话有任务循环在跑：add 照常追加（AC 一.14——本分支无 activeLoopOf 门）', async () => {
    const appends: SessionAppendRecord[] = []
    const ask = addAskFace({ selected: ['x'] })
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], {
        ask,
        specQuestions: addQuestionsOf(['x']),
        activeLoopOf: () => ({ slug: 'busy-loop' }),
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect((appends[0]!.data as { action: string }).action).toBe('updated')
  })

  it('提问通道缺席 = error 回执、不发起问询、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(openState, [], { specQuestions: addQuestionsOf(['x']) }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道缺席')
    expect(appends).toHaveLength(0)
  })

  it('投影读缝缺席 = error 回执、零事件', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler({
      diag: () => undefined,
    } as ForgeScheduleDeps)
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('读缝缺席')
    expect(appends).toHaveLength(0)
  })
})

// ─────────────────────────── 残态三面收口（AC 三.13——add/remove 分句） ───────────────────────────

describe('/forge-schedule 残态（node-done 写成功、紧随的 stopped 写失败）', () => {
  /**
   * 残态构造（三面收口的同一残态口径——test-strategy §9）：created + 全节点 node-done
   * 逐一真实折叠；stopped 写失败未落事件日志，故缺席。折叠出的残态 = open ∧ done 覆盖
   * slugs；构造处断言形状，防折叠语义漂移。
   */
  function residualStateOf(
    slugs: readonly string[],
    chainId = 'chain-r',
  ): ForgeScheduleState {
    let state = initForgeScheduleState()
    state = applyForgeScheduleEvent(state, {
      type: 'forge/schedule',
      data: { action: 'created', chainId, slugs },
    })
    for (const slug of slugs) {
      state = applyForgeScheduleEvent(state, {
        type: 'forge/schedule',
        data: { action: 'node-done', chainId, slug },
      })
    }
    expect(state.open).toBe(true)
    expect([...state.done]).toEqual([...slugs])
    return state
  }

  it('add 被拒：无可追加编排回执、不问询、零事件（AC 一.7 残态径·三面收口）', async () => {
    const appends: SessionAppendRecord[] = []
    const asks: AskUserQuestionRequest[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(residualStateOf(['a', 'b', 'c']), [], {
        ask: {
          ask: async (request: AskUserQuestionRequest) =>
            void asks.push(request),
        },
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'add'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可追加的编排')
    expect(asks).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('remove 被拒：无可移除节点回执、不问询、零事件（AC 二.5 残态径·三面收口）', async () => {
    const appends: SessionAppendRecord[] = []
    const asks: AskUserQuestionRequest[] = []
    const handler = createForgeScheduleHandler(
      chainDepsOf(residualStateOf(['a', 'b']), [], {
        ask: {
          ask: async (request: AskUserQuestionRequest) =>
            void asks.push(request),
        },
      }),
    )
    const result = await handler(
      invocationOf(agentFace(cwdSessionFace(appends), []), 'remove'),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可移除的节点')
    expect(asks).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })
})

describe('/forge-schedule 显式输入去重、前置与在跑容器识别（纯函数 + handler）', () => {
  const RUNNING = 'X'

  function runningDepsOf(
    extra: Partial<ForgeScheduleDeps> = {},
  ): ForgeScheduleDeps {
    return chainDepsOf(initForgeScheduleState(), [], {
      activeLoopOf: (ownerSessionId: string) =>
        ownerSessionId === 'sess-1' ? { slug: RUNNING } : undefined,
      specQuestions: {
        querySpecList: async () => [],
        querySpecAnchor: async () => undefined,
        checkpoints: { listCheckpoints: async () => [] },
        resolveProjectKey: () => 'proj-key',
      },
      ...extra,
    })
  }

  describe('explicitSlugsPlanOf 穷举表（13 格纯函数用例）', () => {
    type Plan = ReturnType<typeof explicitSlugsPlanOf>
    const ok = (slugs: readonly string[]): Plan => ({
      kind: 'ok',
      slugs: [slugs[0]!, ...slugs.slice(1)],
    })
    const none: Plan = { kind: 'none-selected' }
    const reject: Plan = { kind: 'reject-running-not-first', runningSlug: 'X' }

    const cases: readonly {
      readonly name: string
      readonly slugs: readonly string[]
      readonly expected: Plan
    }[] = [
      { name: 'Y', slugs: ['Y'], expected: ok(['X', 'Y']) },
      { name: 'X Y', slugs: ['X', 'Y'], expected: ok(['X', 'Y']) },
      { name: 'Y X', slugs: ['Y', 'X'], expected: reject },
      { name: 'Y Y', slugs: ['Y', 'Y'], expected: ok(['X', 'Y']) },
      { name: 'X Y Y', slugs: ['X', 'Y', 'Y'], expected: ok(['X', 'Y']) },
      { name: 'X', slugs: ['X'], expected: none },
      { name: '， Y → [Y]', slugs: ['Y'], expected: ok(['X', 'Y']) },
      { name: 'Y x', slugs: ['Y', 'x'], expected: ok(['X', 'Y', 'x']) },
      { name: 'Y X Z', slugs: ['Y', 'X', 'Z'], expected: reject },
      { name: 'X Y X', slugs: ['X', 'Y', 'X'], expected: ok(['X', 'Y']) },
      { name: 'X X', slugs: ['X', 'X'], expected: none },
      { name: 'X ，X → [X, X]', slugs: ['X', 'X'], expected: none },
      { name: 'Y X Y', slugs: ['Y', 'X', 'Y'], expected: reject },
    ]

    it.each(cases)('输入 $name → $expected.kind', ({ slugs, expected }) => {
      const [head, ...tail] = slugs
      expect(explicitSlugsPlanOf([head!, ...tail], 'X')).toEqual(expected)
    })

    it('runningSlug 缺省：仍按 spec 先去重保序——输出等于输入去重后的原序', () => {
      const [head, ...tail] = ['alpha', 'beta']
      expect(explicitSlugsPlanOf([head!, ...tail])).toEqual(
        ok(['alpha', 'beta']),
      )
      const [dupHead, ...dupTail] = ['alpha', 'beta', 'alpha', 'beta']
      expect(explicitSlugsPlanOf([dupHead!, ...dupTail])).toEqual(
        ok(['alpha', 'beta']),
      )
    })
  })

  describe('AC 四（handler 径：写前判定、零事件、steer 跳过）', () => {
    it('AC 四.1：输入 Y → 写入 slugs [X, Y]、steer spy 在场零调用、onChainCreated 恰一次捕获会话锚', async () => {
      const appends: SessionAppendRecord[] = []
      const steered: UserMessage[] = []
      const session = cwdSessionFace(appends)
      const captured: HandoffSessionFace[] = []
      const handler = createForgeScheduleHandler(
        runningDepsOf({
          onChainCreated: (created: HandoffSessionFace) => {
            captured.push(created)
          },
        }),
      )
      const result = await handler(
        invocationOf(agentFace(session, steered), 'Y'),
      )
      expect(result.kind).toBe('success')
      expect(result.text).toContain('编排链已创建')
      expect(result.text).toContain('1. X')
      expect(result.text).toContain('2. Y')
      expect(steered).toHaveLength(0)
      expect(captured).toHaveLength(1)
      expect(captured[0]).toBe(session)
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y'])
    })

    it('AC 四.2：输入 X Y → 放行，写入 slugs [X, Y]、steer 零调用', async () => {
      const appends: SessionAppendRecord[] = []
      const steered: UserMessage[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      const result = await handler(
        invocationOf(agentFace(cwdSessionFace(appends), steered), 'X Y'),
      )
      expect(result.kind).toBe('success')
      expect(steered).toHaveLength(0)
      expect(appends).toHaveLength(1)
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y'])
    })

    it('AC 四.3：输入 Y X → 拒绝、零事件零 steer，回执说明在跑容器须排首位', async () => {
      const appends: SessionAppendRecord[] = []
      const steered: UserMessage[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      const result = await handler(
        invocationOf(agentFace(cwdSessionFace(appends), steered), 'Y X'),
      )
      expect(result.kind).toBe('error')
      expect(result.text).toBe(runningNotFirstRejectionText('X'))
      expect(result.text).toContain('须排在首位')
      expect(appends).toHaveLength(0)
      expect(steered).toHaveLength(0)
    })

    it('AC 四.4：输入 Y Y → 去重保首现，写入 slugs [X, Y]', async () => {
      const appends: SessionAppendRecord[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      await handler(invocationOf(agentFace(cwdSessionFace(appends), []), 'Y Y'))
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y'])
    })

    it('AC 四.5：输入 X Y Y → 去重保首现，写入 slugs [X, Y]', async () => {
      const appends: SessionAppendRecord[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      await handler(
        invocationOf(agentFace(cwdSessionFace(appends), []), 'X Y Y'),
      )
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y'])
    })

    it('AC 四.6：输入 X（只剩在跑容器）→ 不写事件，回执未编排文案', async () => {
      const appends: SessionAppendRecord[] = []
      const steered: UserMessage[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      const result = await handler(
        invocationOf(agentFace(cwdSessionFace(appends), steered), 'X'),
      )
      expect(result.kind).toBe('success')
      expect(result.text).toBe(NONE_SELECTED_TEXT)
      expect(appends).toHaveLength(0)
      expect(steered).toHaveLength(0)
    })

    it('AC 四.7：输入 ， Y → 解析后非空、不入空链拒绝，写入 slugs [X, Y]', async () => {
      const appends: SessionAppendRecord[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      const result = await handler(
        invocationOf(agentFace(cwdSessionFace(appends), []), '， Y'),
      )
      expect(result.kind).toBe('success')
      expect(result.text).not.toBe(EMPTY_SLUGS_REJECTION_TEXT)
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y'])
    })

    it('AC 四.8：输入 Y x（在跑容器小写变体）→ 精确匹配不折叠，写入 slugs [X, Y, x]', async () => {
      const appends: SessionAppendRecord[] = []
      const handler = createForgeScheduleHandler(runningDepsOf())
      await handler(invocationOf(agentFace(cwdSessionFace(appends), []), 'Y x'))
      const payload = appends[0]?.data as { slugs: readonly string[] }
      expect(payload.slugs).toEqual(['X', 'Y', 'x'])
    })
  })
})
