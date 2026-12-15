// task-loop host tools 结构化最小面（定位：业务——对 dsh tools 注册面与 tool 定义形状的
// 锚定；真实现（ToolRuntime / defineTool 产物）结构兼容——knowledge/host/tools/faces.ts
// 同构先例）。类型面（AGENTS §1.10 迁 defineTool 路线）：入参/返回类型由 defineTool 的
// schema 推导，本地 parameters/definition 手写类型退役——本面只留执行上下文子面与
// 注册面定义子面（官方 ToolDefinition 消费字段子集）。
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ToolArgValue } from './args.js'

/** transition_task to_status 封闭词表 enum 单源（schema 层校验面——completed 与 in_progress
 *  不在词表：完成只走 submit_task、进行中只经派发循环认领）。interrupted 仅对 in_progress
 *  任务合法（经循环面执行——task-tools-transition Goal #2；其余状态转 interrupted 被拒） */
export const TASK_TRANSITION_TARGET_ENUM = [
  'pending',
  'suspended',
  'blocked',
  'skipped',
  'rejected',
  'interrupted',
] as const

/** tool 执行上下文（官方 ToolRunContext 子面——结构兼容；sessionId = 会话身份子面，
 *  官方 ToolRunContext 自带，循环工具（dispatch_task/stop_task_loop）以它做 owner 归属） */
export interface TaskToolExecFace {
  readonly agent?: Agent
  /** 官方 ToolRunContext 子面——敲工具会话 id（循环 owner 锚；缺席 = 自解释拒绝） */
  readonly sessionId?: string
}

/**
 * 注册面 tool 定义（官方 ToolDefinition 类型子面——defineTool 产物直接赋值、零强转；
 * output.render 取官方签名 + 模型 JSON 值域双重载，方法双变两签名皆可赋）。
 */
type OfficialToolRender = ToolDefinition['output']['render']

export type TaskToolDefinitionFace = Pick<
  ToolDefinition,
  'name' | 'description' | 'parameters'
> & {
  output: Omit<ToolDefinition['output'], 'render'> & {
    render: OfficialToolRender &
      ((
        args: ToolArgValue,
        value: ToolArgValue,
      ) => ReturnType<OfficialToolRender>)
  }
  execute(args: ToolArgValue, exec: TaskToolExecFace): Promise<ToolArgValue>
}

/**
 * 会话身份注入（bug e7e6a3bc——a033636f 家族共性：官方 ToolRunContext 面字段映射不完整）：
 * 官方 ToolRunContext 会话身份只落在 agent.session.id，顶层无 sessionId 子面——循环工具
 * （dispatch_task/stop_task_loop）以 exec.sessionId 做 owner 归属即恒缺席。注册缝包装：
 * agent.session.id 在场且显式 sessionId 缺席时注入顶层子面；显式身份原值优先，无会话身份
 * 零注入（缺席自解释拒绝语义不回归）。定义其余字段原样透传（name/render 契约不漂移）。
 */
export function withSessionIdentity(
  definition: TaskToolDefinitionFace,
): TaskToolDefinitionFace {
  return {
    ...definition,
    execute: async (
      args: ToolArgValue,
      exec: TaskToolExecFace,
    ): Promise<ToolArgValue> => {
      const sessionId = exec.agent?.session?.id
      const face =
        typeof sessionId === 'string' &&
        sessionId !== '' &&
        (exec.sessionId === undefined || exec.sessionId === '')
          ? { ...exec, sessionId }
          : exec
      return definition.execute(args, face)
    },
  }
}
