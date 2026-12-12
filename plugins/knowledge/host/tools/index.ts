// tools/ barrel（定位：业务）。两 tool 的定义工厂与执行期依赖形状。
// 调用链（交互二）：agent → tool.execute → 会话上下文解析（projectId/sessionId）
// → knowledge 服务 search / readAbstract / write / read / supersedeEntry / reinstateEntry
// → 各回执面（执行点落 recall_logs——服务面行为，插件不另记账）。
// 七 tool 面：search/readAbstract/write/read + supersede/reinstate
//（merge/revert 开为 agent tool，自动执行保真）
// + browse（只读导航动词，零 recall_logs 写入）。
import type { KnowledgeService } from '../service/types.js'
import type { ProjectIdResolverAsync } from './session.js'
import type { DiagEmitter } from '../storage/diag.js'
import { createSearchTool } from './search.js'
import { createBrowseTool } from './browse.js'
import { createReadAbstractTool } from './read-abstract.js'
import { createWriteTool } from './write.js'
import { createReadTool } from './read.js'
import { createSupersedeTool } from './supersede.js'
import { createReinstateTool } from './reinstate.js'

/** 六 tool 共享的执行期依赖（index.ts 装配注入） */
export interface KnowledgeToolDeps {
  /** knowledge 服务面（插件自有 'knowledge' 服务——自持库供数） */
  knowledge: KnowledgeService
  /**
   * 会话 cwd → projectId 解析器（异步——装配端 resolveProjectKeyAsync 三级查询：
   * project 端口 → 自有注册表回落 → lib-path 兜底）
   */
  resolveProjectId: ProjectIdResolverAsync
  /**
   * 诊断发射面（会话归因派生 fail-soft warn 经此发射；缺席 =
   * emitStorageDiag console 兜底，禁静默）
   */
  emit?: DiagEmitter
}

/** 六 tool 定义组（prompt 段渲染同源消费——单一内容源，AC5） */
export interface KnowledgeTools {
  readonly search: ReturnType<typeof createSearchTool>
  readonly browse: ReturnType<typeof createBrowseTool>
  readonly readAbstract: ReturnType<typeof createReadAbstractTool>
  readonly write: ReturnType<typeof createWriteTool>
  readonly read: ReturnType<typeof createReadTool>
  readonly supersede: ReturnType<typeof createSupersedeTool>
  readonly reinstate: ReturnType<typeof createReinstateTool>
}

export function createKnowledgeTools(deps: KnowledgeToolDeps): KnowledgeTools {
  return {
    search: createSearchTool(deps),
    browse: createBrowseTool(deps),
    readAbstract: createReadAbstractTool(deps),
    write: createWriteTool(deps),
    read: createReadTool(deps),
    supersede: createSupersedeTool(deps),
    reinstate: createReinstateTool(deps),
  }
}

export {
  createProjectResolver,
  createWsPathResolver,
  sessionContextOf,
  unboundSessionError,
} from './session.js'
export type {
  ProjectBinding,
  ProjectIdResolver,
  ProjectIdResolverAsync,
  ToolSessionContext,
  WsPathResolver,
} from './session.js'
export type {
  KnowledgeContextFace,
  KnowledgePromptSection,
  SessionContentBlockFace,
  SessionEventFace,
  ToolAgentFace,
  ToolExecFace,
  ToolSessionEventsFace,
  ToolSessionFace,
  ToolSessionHeaderFace,
} from './faces.js'
export type { SearchToolArgs } from './search.js'
export { deriveTurnContext } from './session.js'
export type { WriteToolArgs } from './write.js'
