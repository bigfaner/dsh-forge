// exit_spec 取消判别契约测试（spec-review-and-design 5.3 收口——钉住官方取消错误形态）：
// 官方机械正源 = @deepseek-ai/dsh-plan-mode src/index.ts:339（exit_plan_mode execute 的
// 取消分支）与 @deepseek-ai/dsh-user-questions lib/index.js:430-437（UserQuestionError
// 类形状）。本测试把官方实际错误形态钉进断言面：
//   ① 官方取消错误 = Error 子类，name 固定 "UserQuestionError"、code 属性固定
//      "ASK_CANCELLED"（用户关闭确认面板；message 为官方原文首词级不锁）；
//   ② exit_spec 对该形态判别为取消：concludeTurn() 结束回合交还用户、零事件写入、
//      输出 { ok, active: true, exited: false }；
//   ③ abort 码（ASK_ABORTED——回合中止、provider teardown）不按取消吞：错误照常上抛；
//   ④ exec.concludeTurn 缺席时：判别仍命中（零事件写入、exited:false），但经诊断缝
//      warn 留痕（AGENTS §7——fail-soft 必留痕，不静默 duck-call）。
// 官方形状以结构替身复刻（字面量锚定官方源码行），不引官方运行时包——插件零官方
// 运行时依赖边界（AGENTS 1.3）不受测试影响。
import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  createExitSpecTool,
  type ExitSpecDeps,
} from '../../host/tools/exit-spec.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import {
  isAskCancelled,
  PendingSpecIntents,
  type AskFailureCause,
} from '../../host/collab/pending.js'
import type { SpecAskFace } from '../../host/faces.js'
import { sessionOf, toolExecFace } from '../support/index.js'

const ACTIVE: ForgeSpecState = { active: true, slug: 'demo-spec' }

interface ExitSpecOutcome {
  readonly ok: boolean
  readonly active: boolean
  readonly exited: boolean
  readonly notice?: string
}

/**
 * 官方 UserQuestionError 结构替身（锚定 @deepseek-ai/dsh-user-questions lib/index.js:430-437：
 * extends Error、name = "UserQuestionError"、code 属性承载官方码）。
 */
class UserQuestionErrorStub extends Error {
  readonly code: string
  constructor(message: string, code: string) {
    super(message)
    this.name = 'UserQuestionError'
    this.code = code
  }
}

/** 官方取消码字面量（锚定 @deepseek-ai/dsh-plan-mode src/index.ts:339 判别值） */
const OFFICIAL_CANCEL_CODE = 'ASK_CANCELLED'
/** 官方中止码字面量（锚定 @deepseek-ai/dsh-user-questions lib/index.js:437） */
const OFFICIAL_ABORT_CODE = 'ASK_ABORTED'

/** 组合根：协作态投影 + ask 按 opts.rejects 拒绝 + diag 收集缝 + 可去 concludeTurn 的 exec */
function assemble(
  opts: {
    rejects?: AskFailureCause
    withConcludeTurn?: boolean
  } = {},
) {
  const session = sessionOf()
  const appended: { type: string; data: ForgeSpecState }[] = []
  const concludeTurnCalls: number[] = []
  const diagCalls: { line: string; level?: string }[] = []
  const deps: ExitSpecDeps = {
    loggedOf: () => ACTIVE,
    intent: {
      sink: { append: (_session, type, data) => appended.push({ type, data }) },
      agentsOf: () => ({ turnBoundaryOf: () => ({ openTurnStartSeq: null }) }),
      pending: new PendingSpecIntents(),
    },
    askOf: () =>
      ({
        ask: () => Promise.reject(opts.rejects),
      }) satisfies SpecAskFace,
    diag: (line, level) => diagCalls.push({ line, level }),
  }
  const tool = createExitSpecTool(deps)
  const exec = toolExecFace({
    agent: { id: SessionId('exit-cancel-agent'), session },
  })
  if (opts.withConcludeTurn !== false)
    exec.concludeTurn = () => {
      concludeTurnCalls.push(1)
    }
  else delete (exec as { concludeTurn?: () => void }).concludeTurn
  return {
    tool,
    exec,
    appended,
    concludeTurnCalls,
    diagCalls,
    run: () => tool.execute({}, exec) as Promise<ExitSpecOutcome>,
  }
}

describe('官方取消错误形态契约（dsh-plan-mode exit_plan_mode 同径）', () => {
  it('单点判别 isAskCancelled（collab/pending 导出）对官方形态的判定：取消码 true、中止码 false', () => {
    expect(
      isAskCancelled(
        new UserQuestionErrorStub(
          'ask cancelled by user',
          OFFICIAL_CANCEL_CODE,
        ),
      ),
    ).toBe(true)
    expect(
      isAskCancelled(new UserQuestionErrorStub('aborted', OFFICIAL_ABORT_CODE)),
    ).toBe(false)
  })

  it('官方 UserQuestionError 形状（name + code=ASK_CANCELLED）判别为取消：concludeTurn 收束回合、零事件写入、exited:false', async () => {
    const t = assemble({
      rejects: new UserQuestionErrorStub(
        'ask cancelled by user',
        OFFICIAL_CANCEL_CODE,
      ),
    })
    const result = (await t.run()) as {
      ok: boolean
      active: boolean
      exited: boolean
    }
    expect(result).toEqual({ ok: true, active: true, exited: false })
    expect(t.concludeTurnCalls).toHaveLength(1)
    expect(t.appended).toEqual([])
    expect(t.diagCalls).toEqual([])
  })

  it('官方 abort 码（code=ASK_ABORTED，回合中止）不按取消吞：错误上抛（官方 keep its own failure 同径）', async () => {
    const t = assemble({
      rejects: new UserQuestionErrorStub(
        'ask_user_question was aborted before the user answered',
        OFFICIAL_ABORT_CODE,
      ),
    })
    await expect(t.run()).rejects.toThrow(
      /ERR_SPEC_CONFIRM_UNAVAILABLE|aborted/,
    )
    expect(t.concludeTurnCalls).toHaveLength(0)
    expect(t.appended).toEqual([])
  })

  it('普通消息文本命中 ASK_CANCELLED（既有容错面）仍判别为取消', async () => {
    const t = assemble({
      rejects: Object.assign(new Error('ASK_CANCELLED'), {
        name: 'AbortError',
      }),
    })
    const result = (await t.run()) as { exited: boolean }
    expect(result.exited).toBe(false)
    expect(t.concludeTurnCalls).toHaveLength(1)
    expect(t.appended).toEqual([])
  })

  it('concludeTurn 缺席：取消判别仍命中（零事件、exited:false），但经诊断缝 warn 留痕', async () => {
    const t = assemble({
      rejects: new UserQuestionErrorStub(
        'ask cancelled by user',
        OFFICIAL_CANCEL_CODE,
      ),
      withConcludeTurn: false,
    })
    const result = (await t.run()) as { ok: boolean; exited: boolean }
    expect(result).toEqual({ ok: true, active: true, exited: false })
    expect(t.appended).toEqual([])
    expect(t.diagCalls).toHaveLength(1)
    expect(t.diagCalls[0]?.level).toBe('warn')
    expect(t.diagCalls[0]?.line).toContain('concludeTurn')
  })
})
