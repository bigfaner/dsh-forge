// forge:knowledge-domains 段的每步求值函数（定位：业务——stage③ C2 / 提案 §2.2 裁决 #9；
// 提前计算口径——knowledge-worktree-multi-checkout design §1.5）。
// 规则段 forge:knowledge 为静态全局注册（插件工厂），不经本文件。
// 机制：动态段同样全局注册一处，text(context) 同步读按 cwd 的解析结果表（cwd → 主检出
// wsPath——host 侧挂 agent/created 预热 + agent/pre-step 每步重算写入；缓存的是路径解析
// 结果，端口在场性仍每步现查，AGENTS 1.6 边界）。官方时序：每步先 systemPrompt.assemble
// （text() 在此同步求值）后派 agent/pre-step——钩子里算的结果供下一步读；agent/created
// 是 serial 事件且先于首步装配，预热保证首步。段随插件 fiber 注销，结果表随插件生命周期
// 存在，卸载即回收；会话 scope 上不留任何闭包（插件卸载后旧会话不再持有已关库的求值函数）。
// fail-soft：agent 缺席 / cwd 为空 / 结果表与回落双 miss / 注册库缺席 → 空串（空段在官方
// 装配渲染期自然退场）；求值抛错 → 诊断留痕后空串，不炸整轮装配。
import { renderKnowledgeDomainsSection } from '../prompt/index.js'
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import type { DomainIndexRow } from './internal.js'

/** 供数面（结果表 + 同步两级回落——表由 agent/created 预热与 pre-step 重算写入，text() 零异步） */
export interface KnowledgePromptBindDeps {
  /** 按 cwd 的解析结果表（cwd → 主检出 wsPath；键 = 会话 cwd 原串——host 结果表现读） */
  resolvePrecomputedWsPath(cwd: string): string | undefined
  /** 同步两级回落解析器（结果表 miss 时：config 静态绑定表 + 注册表行） */
  resolveWsPathSync(cwd: string): string | undefined
  /** 注册库在场判定（turn 期门控） */
  isRegistered(wsPath: string): boolean
  /** 域树实时聚合（domainTreeIndexOf——计数/简介每步现算，非注册时点冻结） */
  topDomains(wsPath: string): readonly DomainIndexRow[]
}

/** 官方 AssembleContext 运行期子面（dsh-agent assembleContextFor 携带 agent；agent.session.header.cwd
 * = 会话工作区根）。兼作 agent/created 与 agent/pre-step 事件载荷子面——agent 位收窄到 cwd 消费字段。 */
export type KnowledgeAssembleContext = Omit<AssembleContext, 'agent'> & {
  readonly agent?: {
    readonly session?: {
      readonly id?: string
      readonly header?: { readonly cwd?: string }
      readonly cwd?: string
    }
  }
}

/** 事件载荷 / 装配上下文 → 会话 cwd（官方 session.header.cwd 主读位 + 顶层 cwd 兼容位双读） */
export function cwdOfAgentPayload(
  payload: KnowledgeAssembleContext | undefined,
): string | undefined {
  const session = payload?.agent?.session
  const cwd = session?.header?.cwd ?? session?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
}

/** 构造动态段 text 求值函数（onError = 求值抛错的诊断留痕缝，缺席 = 静默空返） */
export function createKnowledgeDomainsText(
  deps: KnowledgePromptBindDeps,
  onError?: (cause: Error) => void,
): (context: KnowledgeAssembleContext) => string {
  return (context) => {
    try {
      const cwd = cwdOfAgentPayload(context)
      if (cwd === undefined) return ''
      const wsPath =
        deps.resolvePrecomputedWsPath(cwd) ?? deps.resolveWsPathSync(cwd)
      if (wsPath === undefined || !deps.isRegistered(wsPath)) return ''
      return renderKnowledgeDomainsSection(deps.topDomains(wsPath))
    } catch (cause) {
      onError?.(cause instanceof Error ? cause : new Error(String(cause)))
      return ''
    }
  }
}
