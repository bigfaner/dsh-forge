// S4 · 叙述面单测（loop-message-consolidation 注入面裁剪后规格）：notice 铸造径已退出——
// 本面只剩两径（结算单点 settle 唤醒 / 异常径 followup 唤醒）+ 事件子文件夹落盘委派。
// 断言收敛到 channel.send 单出口（唤醒径 wakeup=true）、通道 fail-soft（注入失败静默降级
// ——异常不外抛不影响调用方，SC7「注入失败循环照常结束」）、blocked 发射的 reason 机械
// 防线（全文只落盘，叙述仅摘要+子文件夹路径）。
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { failSoftNarrationChannel } from '../../host/notify/channel.js'
import type {
  NarrationChannel,
  NarrationSendOptions,
} from '../../host/notify/channel.js'
import { createNarrator } from '../../host/notify/narrator.js'
import type { NarratorDeps } from '../../host/notify/narrator.js'
import { createIncidentStore } from '../../host/notify/incident-log.js'
import type { IncidentStore } from '../../host/notify/incident-log.js'
import {
  GUIDANCE_BLOCK_HEADER,
  renderNarrative,
} from '../../host/notify/templates.js'
import { localDateTimeLine } from '../../host/notify/skeleton.js'
import type { ForgeDiagBase } from '../../host/faces.js'
import type { ForgeLoopNarrationMeta } from '../../host/forge-loop-source.js'
import type { IncidentInput } from '../../host/notify/incident-log.js'

let home: string | undefined

afterEach(() => {
  if (home !== undefined) {
    rmSync(home, { recursive: true, force: true })
    home = undefined
  }
})

type RecordedCall = {
  method: 'notice' | 'followup' | 'settle'
  sessionId: string
  text: string
  wakeup?: boolean
  loop?: ForgeLoopNarrationMeta
  headline?: string
}

/** send 录制通道（form settle → settle / wakeup → followup / 其余 notice） */
function methodOf(options?: NarrationSendOptions): RecordedCall['method'] {
  if (options?.form === 'settle') return 'settle'
  return options?.wakeup === true ? 'followup' : 'notice'
}

function recordingChannel(): NarrationChannel & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  return {
    calls,
    send: vi.fn(
      async (
        sessionId: string,
        text: string,
        options?: NarrationSendOptions,
      ) => {
        calls.push({
          method: methodOf(options),
          sessionId,
          text,
          ...(options?.wakeup === true ? { wakeup: true } : {}),
          ...(options?.loop !== undefined ? { loop: options.loop } : {}),
          ...(options?.headline !== undefined
            ? { headline: options.headline }
            : {}),
        })
      },
    ),
  }
}

function brokenChannel(mode: 'throw' | 'reject'): NarrationChannel {
  return {
    send: () =>
      mode === 'throw'
        ? (() => {
            throw new Error('session gone')
          })()
        : Promise.reject(new Error('session gone')),
  }
}

describe('S4 · send 单出口委派（两径唤醒）', () => {
  it('异常径 followup → send(wakeup=true)（sessionId + 全文 + 时间行收尾）', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel })
    await narrator.followup(
      'session-1',
      '[forge·结束] 任务源: m2-pipeline\n下一步动作: 无',
    )
    expect(channel.calls).toHaveLength(1)
    // 2026-10-12「时间使用 LocalDateTime」——统一时间行收尾（本地时区完整日期时间）
    expect(channel.calls[0]?.method).toBe('followup')
    expect(channel.calls[0]?.wakeup).toBe(true) // 唤醒径（send(nextStep, true)）;
    expect(channel.calls[0]?.sessionId).toBe('session-1')
    expect(channel.calls[0]?.text).toMatch(
      /^\[forge·结束\] 任务源: m2-pipeline\n下一步动作: 无\n时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    )
  })

  it('bug a058eaee：followup 透传预构建折叠摘要 headline（缺席 = 不传，折叠位回退整段截断不变）', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel })
    // 缺席：send options 无 headline（现状兼容）
    await narrator.followup('session-1', 'text-a')
    expect(channel.calls[0]?.headline).toBeUndefined()
    // 在场：headline 原样透传（faces.ts source.summary = headline——组卡条目按摘要渲染）
    await narrator.followup(
      'session-1',
      'text-b',
      undefined,
      '循环已挂起待处置；处置入口: 认领',
    )
    expect(channel.calls[1]?.headline).toBe('循环已挂起待处置；处置入口: 认领')
  })

  it('结算单点 settle → send(form settle, wakeup=true)——真终局一次唤醒', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel })
    await narrator.settle(
      'session-1',
      '[forge·结束] 任务源: m2-pipeline — 全部任务已完成',
    )
    expect(channel.calls).toEqual([
      {
        method: 'settle',
        sessionId: 'session-1',
        text: expect.stringMatching(
          /\n时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        ),
        wakeup: true,
      },
    ])
    expect(channel.calls[0]?.wakeup).toBe(true)
  })
})

describe('S4 · 通道 fail-soft（AC3——SC7 注入失败循环照常结束）', () => {
  it('通道同步抛出 = 静默降级不外抛', async () => {
    const narrator = createNarrator({ channel: brokenChannel('throw') })
    await expect(narrator.followup('s', '文本')).resolves.toBeUndefined()
  })

  it('通道拒绝（rejected promise）= 静默降级不外抛', async () => {
    const narrator = createNarrator({ channel: brokenChannel('reject') })
    await expect(narrator.followup('s', '文本')).resolves.toBeUndefined()
  })

  it('failSoftNarrationChannel 包装面同样不外抛（空 sessionId 零调用）', async () => {
    const channel = recordingChannel()
    const safe = failSoftNarrationChannel(channel)
    await expect(
      safe.send('s', '文本', { form: 'followup', wakeup: true }),
    ).resolves.toBeUndefined()
    await expect(safe.send('', '文本')).resolves.toBeUndefined()
    expect(channel.calls).toEqual([
      { method: 'followup', sessionId: 's', text: '文本', wakeup: true },
    ])
  })
})

describe('S4 · 异常径发射机械防线（reason 全文只落盘）', () => {
  const REASON =
    'pnpm 安装失败——完整原因全文\n依赖树冲突明细第二行\n处置历史重试两次'

  function incidentSpy(path: string | undefined): IncidentStore & {
    inputs: Array<{
      readonly projectId?: string
      readonly sourceSlug: string
      readonly taskKey: string
      readonly eventType: string
      readonly error?: string
    }>
  } {
    const inputs: Array<{
      readonly projectId?: string
      readonly sourceSlug: string
      readonly taskKey: string
      readonly eventType: string
      readonly error?: string
    }> = []
    return {
      inputs,
      record: <P>(input: IncidentInput<P>) => {
        inputs.push(input)
        return path
      },
    }
  }

  it('⑩ blocked-ask-user：全文落盘、叙述仅摘要+子文件夹路径、恒唤醒（wakeup=true）', async () => {
    const channel = recordingChannel()
    const incidents = incidentSpy(
      'D:\\forge-tasks\\m2-pipeline\\4.2\\001-blocked',
    )
    const narrator = createNarrator({ channel, incidents })
    await narrator.blocked(
      'session-1',
      'blocked-ask-user',
      { sourceSlug: 'm2-pipeline', taskLabel: '4.2 导出功能' },
      { projectId: 'p-1', taskKey: '4.2', reason: REASON },
    )
    expect(incidents.inputs[0]).toMatchObject({
      projectId: 'p-1',
      sourceSlug: 'm2-pipeline',
      taskKey: '4.2',
      eventType: 'blocked',
      error: REASON,
    })
    const call = channel.calls[0]
    expect(call?.method).toBe('followup')
    expect(call?.wakeup).toBe(true)
    expect(call?.sessionId).toBe('session-1')
    expect(call?.text).toContain('系统: 循环挂起，指引见本消息下方')
    // 挂起族骨架：详情/处置入口行退役——消息不含行动指引正文
    expect(call?.text).not.toContain('处置入口')
    expect(call?.text).not.toContain(
      '详情: D:\\forge-tasks\\m2-pipeline\\4.2\\001-blocked',
    )
    expect(call?.text).not.toContain(REASON)
    expect(call?.text).not.toContain('依赖树冲突明细第二行')
    expect(call?.text).toMatch(/\n时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    // 1.18 AD-4 循环哨兵：⑩ 唤醒径携带循环叙述上下文（task=任务键、state=场景 id）
    expect(call?.loop).toEqual({ task: '4.2', state: 'blocked-ask-user' })
  })

  it('落盘失败 = 详情行省略，叙述照发（fail-soft 全链）', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({
      channel,
      incidents: incidentSpy(undefined),
    })
    await narrator.blocked(
      'session-1',
      'blocked-ask-user',
      { sourceSlug: 'm2-pipeline', taskLabel: '4.2 导出功能' },
      { taskKey: '4.2', reason: REASON },
    )
    expect(channel.calls[0]?.text).not.toContain('详情:')
    expect(channel.calls[0]?.text).toContain('系统: 循环挂起，指引见本消息下方')
  })

  it('事件仓缺席 = 详情行省略（narrator.recordIncident 返回 undefined）', async () => {
    const narrator = createNarrator({ channel: recordingChannel() })
    expect(
      narrator.recordIncident({
        sourceSlug: 's',
        taskKey: '1',
        eventType: 'blocked',
        error: 'x',
      }),
    ).toBeUndefined()
  })
})

describe('S4 · 解析缝端到端（1.11 装配接线收口——真实事件仓 + projectId 解析器）', () => {
  it('projectId→容器目录解析命中：事件子文件夹真实生成（叙述为挂起族骨架——详情行已退役）', async () => {
    home = mkdtempSync(join(tmpdir(), 'forge-notify-narrator-'))
    const channel = recordingChannel()
    // 装配缝同形：projectId → 容器目录（incident store resolveContainerDir 注入缝——生产由容器目录派生面供服）
    const narrator = createNarrator({
      channel,
      incidents: createIncidentStore({
        resolveContainerDir: (projectId) =>
          projectId === 'p-1' ? home : undefined,
      }),
    })
    await narrator.blocked(
      'session-1',
      'blocked-ask-user',
      { sourceSlug: 'feat-x', taskLabel: '2.5 Implement the thing' },
      {
        projectId: 'p-1',
        taskKey: '2.5',
        reason: 'tests hang on flaky selector',
        settlement: { outcome: 'blocked' },
      },
    )
    const text = channel.calls[0]?.text ?? ''
    expect(text).toContain('系统: 循环挂起，指引见本消息下方')
    const dir = join(home!, 'feat-x', '2.5', '001-blocked')
    expect(existsSync(dir)).toBe(true)
    // 解析未命中 = 落盘降级（fail-soft 保持——叙述照发）
    await narrator.blocked(
      'session-2',
      'blocked-ask-user',
      { sourceSlug: 'feat-x', taskLabel: '2.6 next' },
      { projectId: 'p-unknown', taskKey: '2.6', reason: 'another reason' },
    )
    expect(channel.calls[1]?.text).toContain('[forge·已阻塞] 任务源: feat-x')
  })
})

describe('S4 · 依赖类型形状（装配面冒烟）', () => {
  it('NarratorDeps 结构兼容最小通道桩', () => {
    const deps: NarratorDeps = { channel: recordingChannel() }
    expect(deps.incidents).toBeUndefined()
  })
})

// ─────────────────────────── 指引块随消息送达（task-loop-status-off-system-prompt 2.5） ───────────────────────────

describe('S4 · 指引块（2.5——发送序：摘要正文 → 时间行 → 指引块；时间行不再是末行）', () => {
  const GUIDANCE = '【任务循环·挂起】feat-x\n- 状态: 挂起'
  const guidanceOf = (): string => GUIDANCE
  /** 指引读缝引用桩（notify 域内最小结构窄面——record 形状由装配侧收窄，本面只透传） */
  const ref = {
    record: { source: { slug: 'feat-x' } },
    phase: 'suspended' as const,
  }

  it('followup 带 guidance：时间行之后为标题行 + 空行 + guidanceOf 逐字产物', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel, guidanceOf })
    await narrator.followup(
      's',
      '[forge·挂起] 任务源: feat-x\n下一步动作: 无',
      undefined,
      undefined,
      ref,
    )
    const text = channel.calls[0]?.text ?? ''
    const timeLine = text.split('\n')[2] ?? ''
    expect(timeLine).toMatch(/^时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(text).toBe(
      `[forge·挂起] 任务源: feat-x\n下一步动作: 无\n${timeLine}\n\n${GUIDANCE_BLOCK_HEADER}\n\n${GUIDANCE}`,
    )
    expect(text.endsWith(GUIDANCE)).toBe(true) // 时间行不再是末行
  })

  it('settle 带 guidance：同发送序（结算径等待处理相位）', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel, guidanceOf })
    await narrator.settle('s', '[forge·循环结束] 任务源: feat-x — 全部完成', {
      ...ref,
      phase: 'awaiting',
    })
    const text = channel.calls[0]?.text ?? ''
    expect(text).toMatch(
      /\n时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\n\n──── 状态指引 ────\n\n/,
    )
    expect(text.endsWith(GUIDANCE)).toBe(true)
  })

  it('blocked 带 guidance：模板尾部标题行占位被摘除后重排——时间行在摘要正文与指引块之间', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel, guidanceOf })
    await narrator.blocked(
      's',
      'blocked-ask-user',
      { sourceSlug: 'feat-x', taskLabel: '2.5 t' },
      { taskKey: '2.5', reason: 'r' },
      ref,
    )
    const text = channel.calls[0]?.text ?? ''
    const summary =
      renderNarrative('blocked-ask-user', {
        sourceSlug: 'feat-x',
        taskLabel: '2.5 t',
        reasonSummary: 'r',
      }).split(`\n${GUIDANCE_BLOCK_HEADER}`)[0] ?? ''
    const timeLine =
      text.split('\n').find((raw) => raw.startsWith('时间: ')) ?? ''
    expect(text).toBe(
      `${summary}\n${timeLine}\n\n${GUIDANCE_BLOCK_HEADER}\n\n${GUIDANCE}`,
    )
  })

  it('guidanceOf 缺席 = 现状行为：消息不带指引块（模板尾部占位随发送拼装摘除，时间行收尾）', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({ channel })
    await narrator.blocked(
      's',
      'blocked-ask-user',
      { sourceSlug: 'feat-x', taskLabel: '2.5 t' },
      { taskKey: '2.5', reason: 'r' },
      ref,
    )
    const text = channel.calls[0]?.text ?? ''
    expect(text).not.toContain(GUIDANCE_BLOCK_HEADER)
    // 摘要正文（占位摘除）+ 时间行收尾——现状逐字节不变
    const summary =
      renderNarrative('blocked-ask-user', {
        sourceSlug: 'feat-x',
        taskLabel: '2.5 t',
        reasonSummary: 'r',
      }).split(`\n${GUIDANCE_BLOCK_HEADER}`)[0] ?? ''
    expect(text.startsWith(summary)).toBe(true)
    expect(text.endsWith(`\n${localDateTimeLine()}`)).toBe(true)
  })
})

// ─────────────────────────── 指引渲染抛错兜底（task-loop-status-off-system-prompt 2.7） ───────────────────────────

describe('S4 · 指引渲染抛错 → 兜底段 + warn 告警（2.7——通知照发，失败不静默）', () => {
  const ref = {
    record: { source: { slug: 'feat-x' } },
    phase: 'suspended' as const,
  }

  function throwingDiag(): {
    records: ForgeDiagBase[]
    face: (payload: ForgeDiagBase) => void
  } {
    const records: ForgeDiagBase[] = []
    return { records, face: (payload) => records.push(payload) }
  }

  it('guidanceOf 抛错：通知照常发出、指引块位置为兜底段（标题行 + 不可用提示）、warn 告警一次', async () => {
    const channel = recordingChannel()
    const { face, records } = throwingDiag()
    const narrator = createNarrator({
      channel,
      diag: face,
      guidanceOf: () => {
        throw new Error('guidance seam exploded')
      },
    })
    await narrator.followup(
      's',
      '[forge·挂起] 任务源: feat-x\n下一步动作: 无',
      undefined,
      undefined,
      ref,
    )
    // 通知照发（恰一次）且含指引块标题行
    expect(channel.calls).toHaveLength(1)
    const text = channel.calls[0]?.text ?? ''
    expect(text).toContain(GUIDANCE_BLOCK_HEADER)
    // 兜底段：标题行（容器名）+ 不可用提示
    expect(text).toContain(
      '【任务循环·挂起】feat-x\n状态详情不可用，用 query_task 查询',
    )
    // warn 告警恰一次：loop-injection-fallback 同族、payload 带容器名与相位
    expect(records).toHaveLength(1)
    expect(records[0]?.level).toBe('warn')
    expect(records[0]?.event).toBe('loop-injection-fallback')
    expect(
      (records[0] as ForgeDiagBase & { slug?: string; phase?: string }).slug,
    ).toBe('feat-x')
    expect(
      (records[0] as ForgeDiagBase & { slug?: string; phase?: string }).phase,
    ).toBe('suspended')
  })

  it('awaiting 相位抛错：兜底段标题词「待你裁决」，settle 径同样照发', async () => {
    const channel = recordingChannel()
    const { face, records } = throwingDiag()
    const narrator = createNarrator({
      channel,
      diag: face,
      guidanceOf: () => {
        throw new Error('boom')
      },
    })
    await narrator.settle('s', '[forge·循环结束] 任务源: feat-x — 全部完成', {
      ...ref,
      phase: 'awaiting',
    })
    expect(channel.calls).toHaveLength(1)
    expect(channel.calls[0]?.text).toContain(
      '【任务循环·待你裁决】feat-x\n状态详情不可用，用 query_task 查询',
    )
    expect(records).toHaveLength(1)
    expect((records[0] as ForgeDiagBase & { phase?: string }).phase).toBe(
      'awaiting',
    )
  })

  it('diag 缺席 = 静默兜底：通知照发带兜底段、零外抛', async () => {
    const channel = recordingChannel()
    const narrator = createNarrator({
      channel,
      guidanceOf: () => {
        throw new Error('boom')
      },
    })
    await expect(
      narrator.followup('s', '文本', undefined, undefined, ref),
    ).resolves.toBeUndefined()
    expect(channel.calls[0]?.text).toContain(
      '状态详情不可用，用 query_task 查询',
    )
  })
})
