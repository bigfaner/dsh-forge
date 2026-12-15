// slash/input-insert-reference + slash/input-insert-text 贯通（plugin-interaction-contract
// M4 盘点补齐——基线 cordis-event 两条 bail 契约）。形态 = 官方对端行：bail 应答方
// （官方编辑器包）在本仓检出外，用真实 cordis Context 上的记录型监听器承担官方缝替身；
// 发射方 = 本仓真实插件代码做真实动作：
//   · slash/input-insert-reference：project（open-session.ts insertReferenceAtTail——基线
//     consumer 侧登记的真实调用点）与 super-composer（data-face.ts insertReference）各自
//     经真实 ctx.bail 发射；
//   · slash/input-insert-text：super-composer（data-face.ts insertText——chip 保持文本
//     插入单写者正门）经真实 ctx.bail 发射。
// 断言：记录型监听器收到的载荷与 lib 单源契约形状逐字一致（reference/span 三元组、
// text/span）——双层核对（M4 载荷类型审计任务 4）：
//   编译期：监听到的载荷赋给 lib 导出的载荷类型变量（SlashInputInsertReferencePayload /
//     SlashInputInsertTextPayload），且期望字面量 satisfies 同一契约类型——契约字段
//     增删或形态漂移即 tsc 红；
//   运行期：toEqual 逐字断言键集合与必填字段形态。
// 事件名常量与基线登记字面量同值（identity 锚）；无监听方时发射不报错
// （bail 未登记自愈路径的显式例外——发射方 fail-soft 返 false）。
// 注入缝说明：会话 binding / 输入 face 为官方面结构同型镜像替身（宿主注入缝，非契约
// 对端）——契约对端（官方编辑器）以记录型监听器承担，跨插件事件通道 = cordis 本体。
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
// lib-ui 单源事件名（lib-ui 未链入根 node_modules——测试经源码相对路径直引）
import {
  SLASH_INPUT_INSERT_REFERENCE_EVENT,
  SLASH_INPUT_INSERT_TEXT_EVENT,
  type SlashInputInsertReferencePayload,
  type SlashInputInsertTextPayload,
} from '../../lib/ui/src/plugin-events.js'
import type { WireValue } from '@dsh-forge/lib-api/plugin-events'
import {
  insertReferenceAtTail as projectInsertReferenceAtTail,
  type ReferenceInsertServices as ProjectInsertServices,
} from '../../plugins/project/ui/open-session.js'
import {
  createSuperComposerDataFace,
  type DataFaceServices,
} from '../../plugins/super-composer/ui/data-face.js'

// cordis 取自 plugins/spec 自带依赖（assemble.ts 同径——仓根无 @deepseek-ai/cordis）
const cordisUrl = pathToFileURL(
  resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
).href

type Ctx = {
  on(name: string, listener: (payload: WireValue) => WireValue): WireValue
  bail(name: string, payload: WireValue): true | undefined
  dispose?(): Promise<void>
}

async function newCtx(): Promise<Ctx> {
  const { Context } = (await import(cordisUrl)) as {
    Context: new () => Ctx
  }
  return new Context()
}

const REFERENCE = {
  source: 'dswf-bug',
  ref: 'bug:b-1',
  label: '摘要',
  clipboardText: '@[摘要](bug:b-1)',
}

/** project open-session 发射面组装：会话 binding / 输入 face 为官方类型替身（消费切片
 *  铸造），bail 走真实 cordis ctx.bail（跨插件事件通道真身）。 */
type ProjectSessionInput = ReturnType<
  ProjectInsertServices['conversation']['input']['for']
>
type ProjectSessionBinding = NonNullable<
  ReturnType<ProjectInsertServices['sessions']['binding']>
>

function projectServices(ctx: Ctx): ProjectInsertServices {
  const face: ProjectSessionInput = {
    setDraft: () => {},
    submit: () => {},
    focus: () => {},
    insertQuote: () => false,
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => {},
    notify: () => {},
    beginCommand: () => true,
    insertReference: () => false,
    state: {
      getSnapshot: () => ({
        draft: '/fix-bug ',
        draftRev: 3,
        phase: 'plain',
        attachmentIds: [],
        occurrences: [],
        queue: [],
      }),
      subscribe: () => () => {},
      update: () => undefined,
      set: () => undefined,
    },
  }
  return {
    sessions: {
      binding: (sessionId) => {
        if (sessionId !== 's-1') return undefined
        // 消费切片替身（消费点只读 binding.ctx）：交集断言经由 { ctx } 成员可比
        return { ctx: ctx } as ProjectSessionBinding & { ctx: Ctx }
      },
    },
    conversation: {
      input: {
        for: () => face,
      },
    },
    bail: (_actx, name, payload) => ctx.bail(name, payload),
  }
}

/** super-composer data-face 服务组装：sessions/binding/list 快照 + 输入 face 官方面
 *  镜像替身，bail 走真实 cordis ctx.bail。 */
function superComposerServices(ctx: Ctx): DataFaceServices {
  // 宿主注入缝替身（非契约对端）：官方面替身按消费切片铸造，官方全量契约类型
  // （SessionBinding/SessionInput/ObservableSnapshot 品牌面与全量成员）在仓外——
  // 桩面窄化经官方 DataFaceServices 真型承载（发射面行为断言在监听器侧，与本替身形状解耦）。
  const actx = { tag: 'actx' }
  const services = {
    sessions: {
      binding: (id: string) =>
        id === 's-1'
          ? {
              sessionId: 's-1',
              ctx: actx,
              session: { loadOlder: () => Promise.resolve() },
              eventSource: {
                getSnapshot: () => ({ entries: [] }),
                subscribe: () => () => {},
              },
            }
          : undefined,
      list: {
        getSnapshot: () => ({
          ids: ['s-1'],
          byId: {
            's-1': {
              id: 's-1',
              displayTitle: 's-1',
              running: false,
              blank: false,
              updatedAt: 0,
              retainedBy: { mainView: 1 },
            },
          },
          phase: 'ready',
          projectionsBySession: {},
        }),
        subscribe: () => () => {},
      },
    },
    conversation: {
      input: {
        for: () => ({
          setDraft: () => {},
          submit: () => {},
          focus: () => {},
          state: {
            getSnapshot: () => ({
              draft: '',
              draftRev: 0,
              phase: 'plain',
              attachmentIds: [],
              occurrences: [],
              queue: [],
            }),
            subscribe: () => () => {},
            update: () => undefined,
            set: () => undefined,
          },
        }),
      },
    },
    bail: (_subject: never, name: string, payload: never) =>
      ctx.bail(name, payload),
  }
  // 桩面窄化经官方 DataFaceServices 真型承载（发射面行为断言在监听器侧，与本替身形状解耦）。
  return Object.assign({} as DataFaceServices, services)
}

describe('slash/input-insert-reference 贯通（真实 cordis bail 通道——官方对端行）', () => {
  it('事件名常量与基线登记字面量同值（identity 单源锚）', () => {
    expect(SLASH_INPUT_INSERT_REFERENCE_EVENT).toBe(
      'slash/input-insert-reference',
    )
    expect(SLASH_INPUT_INSERT_TEXT_EVENT).toBe('slash/input-insert-text')
  })

  it('project 真实发射（consumer 侧调用点 insertReferenceAtTail）→ 记录型监听器收到契约载荷', async () => {
    const ctx = await newCtx()
    try {
      const bails: Array<{
        name: string
        payload: SlashInputInsertReferencePayload
      }> = []
      ctx.on(SLASH_INPUT_INSERT_REFERENCE_EVENT, (payload) => {
        // 编译期核对：监听到的载荷赋给 lib 导出的载荷类型变量
        const received: SlashInputInsertReferencePayload =
          payload as SlashInputInsertReferencePayload
        bails.push({
          name: SLASH_INPUT_INSERT_REFERENCE_EVENT,
          payload: received,
        })
        return true
      })
      const applied = projectInsertReferenceAtTail(
        projectServices(ctx),
        's-1',
        REFERENCE,
      )
      // 发射方真实动作完成：bail 返回 true（监听方应答）= 插入路径成功
      expect(applied).toBe(true)
      expect(bails).toEqual([
        {
          name: 'slash/input-insert-reference',
          payload: {
            reference: REFERENCE,
            span: { start: 9, end: 9, draftRev: 3 },
          } satisfies SlashInputInsertReferencePayload,
        },
      ])
    } finally {
      await ctx.dispose?.()
    }
  })

  it('super-composer 真实发射（data-face insertReference）→ 记录型监听器收到契约载荷', async () => {
    const ctx = await newCtx()
    try {
      const payloads: SlashInputInsertReferencePayload[] = []
      ctx.on(SLASH_INPUT_INSERT_REFERENCE_EVENT, (payload) => {
        // 编译期核对：监听到的载荷赋给 lib 导出的载荷类型变量
        const received: SlashInputInsertReferencePayload =
          payload as SlashInputInsertReferencePayload
        payloads.push(received)
        return true
      })
      const face = createSuperComposerDataFace(superComposerServices(ctx))
      const applied = face.insertReference(REFERENCE)
      expect(applied).toBe(true)
      // 尾插 span-CAS（draft 空、零 chip → tail = {0,0,rev 0}）
      expect(payloads).toEqual([
        {
          reference: REFERENCE,
          span: { start: 0, end: 0, draftRev: 0 },
        } satisfies SlashInputInsertReferencePayload,
      ])
    } finally {
      await ctx.dispose?.()
    }
  })
})

describe('slash/input-insert-text 贯通（真实 cordis bail 通道——官方对端行）', () => {
  it('super-composer 真实发射（data-face insertText——chip 保持文本插入单写者正门）→ 记录型监听器收到契约载荷', async () => {
    const ctx = await newCtx()
    try {
      const payloads: SlashInputInsertTextPayload[] = []
      ctx.on(SLASH_INPUT_INSERT_TEXT_EVENT, (payload) => {
        // 编译期核对：监听到的载荷赋给 lib 导出的载荷类型变量
        const received: SlashInputInsertTextPayload =
          payload as SlashInputInsertTextPayload
        payloads.push(received)
        return true
      })
      const face = createSuperComposerDataFace(superComposerServices(ctx))
      const applied = face.insertText('hello', {
        start: 0,
        end: 0,
        draftRev: 0,
      })
      expect(applied).toBe(true)
      expect(payloads).toEqual([
        {
          text: 'hello',
          span: { start: 0, end: 0, draftRev: 0 },
        } satisfies SlashInputInsertTextPayload,
      ])
    } finally {
      await ctx.dispose?.()
    }
  })
})

describe('无监听方发射不报错（bail 显式例外——丢失语义）', () => {
  it('官方对端缺席：两发射方 fail-soft 返 false、零抛错', async () => {
    const ctx = await newCtx()
    try {
      const appliedRef = projectInsertReferenceAtTail(
        projectServices(ctx),
        's-1',
        REFERENCE,
      )
      expect(appliedRef).toBe(false)
      const face = createSuperComposerDataFace(superComposerServices(ctx))
      expect(face.insertText('x', { start: 0, end: 0, draftRev: 0 })).toBe(
        false,
      )
      expect(face.insertReference(REFERENCE)).toBe(false)
    } finally {
      await ctx.dispose?.()
    }
  })
})
