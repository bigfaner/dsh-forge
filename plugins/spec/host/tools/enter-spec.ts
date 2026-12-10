// enter_spec tool（spec-collab-and-design 工具表）——进入/切换协作状态锚的唯一入口：
// 只有可选入参 slug；不带 slug = 零校验直接进入无锚协作态（spec 成文前没有 slug 是
// 正常路径，不是错误）；带 slug = 调用时点做存在性校验（查不到拒绝 ERR_SPEC_NOT_FOUND），
// 校验只在调用时点做、写入路径不复检（写入前 spec 失效由映射表「查不到」行兜底）。
// 「是否重复」判定经 effectiveState 叠加读（与装配提示词段同一读法，不得自造第二份）；
// 目标状态与当前生效状态相同 = 不写事件（changed:false、applies:"now"）。写入一律经
// 2.x 的 recordSpecIntent（挂起/立即写入时点单源——回合进行中挂起，无回合立即落日志）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema 推导；成功支顶层 additionalProperties:false。
import { defineTool, type InferValue } from '@deepseek-ai/dsh-tools'
import {
  callToolFace,
  formatFailure,
  formatOk,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import {
  optionalString,
  requireArgsObject,
} from '@dsh-forge/lib-api/tools/args'
import { SpecError } from '../domain/specs/errors.js'
import { effectiveState } from '../collab/effective-state.js'
import {
  ERR_SPEC_SESSION_ABSENT,
  ERR_SPEC_STATE_UNAVAILABLE,
  recordSpecIntent,
  stageOfNow,
  type SpecIntentDeps,
  type SpecApplies,
} from '../collab/pending.js'
import type { ForgeSpecState } from '../collab/projection.js'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
  renderSpecCollabSection,
  renderSpecStageSection,
  type SpecAnchorQuery,
  type SpecStatusQuery,
} from '../collab/sections.js'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import {
  sessionContextOf,
  type SpecToolDefinition,
  type SpecToolExecFace,
} from './faces.js'

const TOOL = 'enter_spec'

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套开放） */
const ENTER_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: {
      type: 'boolean',
      required: true,
      description: 'Always true on the success branch.',
    },
    active: {
      type: 'boolean',
      required: true,
      description:
        'Collab state after the call: always true on the success branch.',
    },
    slug: {
      oneOf: [
        { type: 'string', description: 'Anchor slug after the call.' },
        {
          type: 'null',
          description: 'null = entered without an anchor (pre-spec path).',
        },
      ],
      required: true,
    },
    changed: {
      type: 'boolean',
      required: true,
      description:
        'false when the effective state already equals the target — no event is written.',
    },
    applies: {
      type: 'string',
      required: true,
      description:
        '"now" = state written immediately; "next-step" = intent pending until the next accepted pre-step.',
    },
    sections: {
      type: 'array',
      items: { type: 'string' },
      required: true,
      description:
        'Prompt section names currently non-empty under the target state.',
    },
  },
} as const)

type EnterSpecValue = InferValue<typeof ENTER_SPEC_OUTPUT_SPEC>

/** enter_spec 依赖切片（装配方注入——投影读缝 + 写入时点单源 + spec 现查缝） */
export interface EnterSpecDeps {
  /** 会话日志折叠态读缝（投影句柄 stateOf——与装配同一读法） */
  readonly loggedOf: (session: object) => ForgeSpecState
  /** 挂起/立即写入时点单源（sink + agents 回合边界 + 单槽 pending） */
  readonly intent: SpecIntentDeps
  /** spec 表现查缝（调用时点存在性校验；查不到返回 undefined） */
  readonly querySpec: SpecStatusQuery
  /** 状态段头现查缝（sections 求值——按目标锚取状态 / 挂链 / 进入时间） */
  readonly queryAnchor: SpecAnchorQuery
}

/** tool 定义工厂（enter_spec——进入/切换协作状态锚） */
export function createEnterSpecTool(deps: EnterSpecDeps): SpecToolDefinition {
  // 官方 ToolDefinition 的 parameters 字段类型为宽 Record（结构子面）——收窄投影回本插件的
  // SpecToolDefinition 消费面（编译产物运行期已过 assertObjectJsonSchema，见 schema 契约测试）。
  return defineTool({
    name: TOOL,
    description:
      'Enter (or re-anchor) the forge spec collaboration state. Omit slug to enter without an anchor — the normal path before a spec exists; pass slug to anchor on an existing spec (unknown slug is rejected). Switching anchors = call again with the other slug.',
    parameters: {
      slug: {
        type: 'string',
        description:
          'Spec slug to anchor the spec state on. Omit to enter the spec state without an anchor (the normal path before a spec exists).',
      },
    },
    output: {
      schema: ENTER_SPEC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          ok: boolean
          active: boolean
          slug: string | null
          changed: boolean
          applies: SpecApplies
          sections: readonly string[]
        }
        const anchor = v.slug === null ? '无锚' : `锚：${v.slug}`
        return [
          ...formatOk(
            `${v.changed ? '已进入' : '已处于'} Spec 状态（${anchor}）`,
            [
              `active: true`,
              `slug: ${v.slug === null ? 'null' : v.slug}`,
              `changed: ${v.changed}`,
              `applies: ${v.applies}`,
              `sections: ${v.sections.join(', ') || '(none)'}`,
            ],
          ),
        ]
      },
    },
    async execute(
      args: unknown,
      exec: SpecToolExecFace,
    ): Promise<EnterSpecValue> {
      return (await callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const slug = optionalString(a, 'slug', TOOL)
        const session = exec.agent?.session
        if (session === undefined) {
          throw new Error(
            `${ERR_SPEC_SESSION_ABSENT}: 会话上下文缺席——${TOOL} 仅在会话内可用（exec.agent.session 缺席）`,
          )
        }
        // 叠加读单源：挂起意图优先，否则投影折叠态（与装配提示词段同一读法）；
        // 投影服务未就绪 = ERR_SPEC_STATE_UNAVAILABLE fail-loud 拒绝。
        let logged: ForgeSpecState
        try {
          logged = deps.loggedOf(session)
        } catch (cause) {
          throw new Error(
            `${ERR_SPEC_STATE_UNAVAILABLE}: 投影服务未就绪——${cause instanceof Error ? cause.message : String(cause)}`,
          )
        }
        const current = effectiveState(
          deps.intent.pending.get(session) ?? null,
          logged,
        )
        const target: ForgeSpecState = {
          active: true,
          ...(slug === undefined ? { slug: null } : { slug }),
        }
        if (target.slug !== null) {
          // 存在性校验只在调用时点做；写入路径不复检（spec 表「查不到」行兜底失效锚）
          if (deps.querySpec(target.slug) === undefined) {
            throw new SpecError(
              'ERR_SPEC_NOT_FOUND',
              `spec 不存在：${target.slug}`,
              { slug: target.slug },
            )
          }
        }
        // 三项比对（spec-stage-in-collab-event）：active、slug、stage 皆同才算无变化。
        // stage 比对维度：挂起意图不带 stage（落盘时点现查），日志折叠态用其落盘快照
        // 与目标锚的现查值比——锚相同而阶段已流转 = changed:true，仍写意图让投影重算。
        const currentStage =
          deps.intent.pending.get(session) !== undefined
            ? stageOfNow(deps.intent, current.slug)
            : (logged.stage ?? null)
        const changed = !(
          current.active === target.active &&
          current.slug === target.slug &&
          currentStage === stageOfNow(deps.intent, target.slug)
        )
        let applies: SpecApplies = 'now'
        if (changed) {
          applies = recordSpecIntent(deps.intent, session, target).applies
        }
        // sections 求值同样不复检失效：有锚时状态段恒非空（锚查不到 = 仅「已失效」一行），只列非空段名
        const anchor =
          target.slug !== null
            ? deps.queryAnchor(target.slug, sessionContextOf(exec).cwd)
            : undefined
        const sections = [
          renderSpecCollabSection(target) === ''
            ? undefined
            : SPEC_SECTION_NAME,
          renderSpecStageSection(target, anchor) === ''
            ? undefined
            : SPEC_STATE_SECTION_NAME,
        ].filter((s): s is string => s !== undefined)
        return {
          ok: true as const,
          active: true as const,
          slug: target.slug,
          changed,
          applies,
          sections,
        }
      })) as EnterSpecValue
    },
  }) as unknown as SpecToolDefinition
}
