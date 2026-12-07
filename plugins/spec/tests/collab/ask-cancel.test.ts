// 取消判别单点与提问通道缺席拒绝（roadmap-prompt-and-review-hint §二 收口卡）：
//   ① 取消判别 isAskCancelled 由协作状态模块（collab/pending）单点导出，exit_spec 与
//      transition_spec 共用同一份——源码级守卫：两工具文件不得再各自定义本地副本；
//   ② transition_spec 在协作状态、未声明 user_granted 且提问通道不可用（askOf 缺席 /
//      现查抛错）时拒绝，码为 ERR_SPEC_CONFIRM_UNAVAILABLE，回执提示请用户明确下令，
//      零流转零提问副作用。
// 单元级：specs 服务与协作缝全部以进程内替身注入，替身仅在测试侧组合根装配。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isAskCancelled,
  PendingSpecIntents,
} from '../../host/collab/pending.js'
import { createTransitionSpecTool } from '../../host/tools/transition-spec.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import type { SpecAskFace } from '../../host/faces.js'
import type { SpecToolExecFace } from '../../host/tools/faces.js'

const CWD = 'Z:\\probe\\project'

/** 官方 UserQuestionError 结构替身（同 exit-cancel-contract——name + code 承载官方码） */
class UserQuestionErrorStub extends Error {
  readonly code: string
  constructor(message: string, code: string) {
    super(message)
    this.name = 'UserQuestionError'
    this.code = code
  }
}

// ── ① 单点判别（官方取消错误形态契约，dsh-plan-mode exit_plan_mode:339 同径）──

describe('isAskCancelled 单点判别（collab/pending 导出）', () => {
  it('官方取消形态（code=ASK_CANCELLED）判别为取消', () => {
    expect(
      isAskCancelled(
        new UserQuestionErrorStub('ask cancelled by user', 'ASK_CANCELLED'),
      ),
    ).toBe(true)
  })

  it('官方中止码（code=ASK_ABORTED，回合中止）不判别为取消——不吞、上抛', () => {
    expect(
      isAskCancelled(new UserQuestionErrorStub('aborted', 'ASK_ABORTED')),
    ).toBe(false)
  })

  it('无 code 属性的 Error：错误文本命中取消码仍判别为取消（旧径兜底）', () => {
    expect(
      isAskCancelled(
        Object.assign(new Error('ASK_CANCELLED'), { name: 'AbortError' }),
      ),
    ).toBe(true)
    expect(isAskCancelled(new Error('其他错误'))).toBe(false)
  })

  it('两工具文件不得各写一份：源码级单点守卫', () => {
    const pkgDir = join(import.meta.dirname, '..', '..')
    for (const file of ['tools/exit-spec.ts', 'tools/transition-spec.ts']) {
      const src = readFileSync(join(pkgDir, 'host', file), 'utf8')
      expect(src, `${file} 不得本地定义 isAskCancelled`).not.toMatch(
        /function isAskCancelled/,
      )
      // 引号无关匹配（prettier 重排不敏感——只钉单点 import 面，不钉引号排版）
      expect(src, `${file} 须从协作状态模块共用单点`).toMatch(
        /from\s*['"]\.\.\/collab\/pending\.js['"]/,
      )
    }
  })
})

// ── ② transition_spec 提问通道缺席拒绝 ──

/** 目标行替身（draft 端一行） */
function rowOf(status: SpecStatus): SpecRow {
  return {
    id: 'row-1',
    slug: 'probe',
    title: '探针',
    specStatus: status,
    tiers: [],
    projectKey: 'pk',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }
}

/** 组合根：协作态投影（pending 空 + loggedOf active）+ askOf 按 opts 装配 + specs 替身 */
function assemble(opts: { askOf?: () => SpecAskFace | undefined } = {}) {
  const calls: { slug: string; to: SpecStatus }[] = []
  const specs = {
    getSpec: () => ({ spec: rowOf('draft') }),
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to })
      return rowOf(i.to)
    },
  }
  const tool = createTransitionSpecTool({
    specs: specs as never,
    collab: {
      pending: new PendingSpecIntents(),
      loggedOf: () => ({ active: true, slug: 'demo' }),
      askOf: opts.askOf ?? (() => undefined),
    },
  })
  const exec = {
    agent: { session: { header: { cwd: CWD } } },
  } as unknown as SpecToolExecFace // 会话对象身份仅作 pending WeakMap 键
  return {
    run: () =>
      tool.execute(
        { slug: 'probe', to: 'awaiting_approval' },
        exec,
      ) as Promise<unknown>,
    calls,
  }
}

describe('transition_spec 协作态 + 未声明 + 提问通道不可用', () => {
  it('askOf 缺席（返回 undefined）：拒绝且码为 ERR_SPEC_CONFIRM_UNAVAILABLE，回执提示请用户明确下令，零流转', async () => {
    const t = assemble()
    const cause = await t.run().catch((e: unknown) => e)
    expect(cause).toBeInstanceOf(Error)
    expect((cause as Error).message).toContain('ERR_SPEC_CONFIRM_UNAVAILABLE')
    expect((cause as Error).message).toContain('明确下令')
    expect(t.calls).toEqual([])
  })

  it('askOf 现查抛错：视同缺席，同码拒绝', async () => {
    const t = assemble({
      askOf: () => {
        throw new Error('service gone')
      },
    })
    await expect(t.run()).rejects.toThrow(/ERR_SPEC_CONFIRM_UNAVAILABLE/)
    expect(t.calls).toEqual([])
  })
})
