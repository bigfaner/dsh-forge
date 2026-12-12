// knowledge 插件服务面（stage② 1.4 v4 形收口）：读面（rebuildIndex/search/
// readAbstract/listEntries/getEntryDetail/heatByEntry/sessionRecall/browse）按 v4 实体表
//（entries 全局 slug id + 版本行 + FTS 权威面）供数；写门三法（write/read/confirm）
// 经 write.ts 网关。两级解析（用户裁决 Q19）：projectId →（config 静态绑定表）→
// wsPath →（自持注册表 canonical 键）→ 注册行（knowledge_dir）。
// 项目域归属（v4 实体表全局无项目键——§2.9）：条目 id ∈ 其任一版本文件落在该项目
// knowledge_dir 下的 id 集（每调用期 SQL 子查询现算——判例 d24a4464：read/search 解析
// 须每调用期求值，禁装配期静态快照）。
// 召回准入（§2.4 裁决 #10）：同 id 有 confirmed 版时 unconfirmed 权威投影不进召回；
// 0.4/0.2 两档经回流（滞回限次+冷却，阈值归 config）保留轻量召回出口；readAbstract 对
// unconfirmed 拒且不露存在性；read 全文对 unconfirmed 放开（用户裁决改判，与 search 对齐）。
// 方法族分文件：装配上下文 service-context.ts / 解析 service-resolve.ts /
// 召回流 service-recall-log.ts / 检索 service-search.ts / 浏览 service-browse.ts /
// 详情 service-detail.ts / 写门与裁决 service-actions.ts——本文件持工厂与入参契约。
import type Database from '@dsh-forge/lib-db'
import { createServiceContext } from './service-context.js'
import { browseMethods } from './service-browse.js'
import { detailMethods } from './service-detail.js'
import { actionMethods } from './service-actions.js'
import { searchMethod } from './service-search.js'
import { requireProject, runRebuild } from './service-resolve.js'
import {
  truncateTriggerSnap,
  TRIGGER_SNAP_MAX_CHARS,
} from './service-recall-log.js'
import type { DiagEmitter } from '../storage/diag.js'
import type {
  BackflowConfig,
  BrowseKnowledgeService,
  SearchQuery,
} from './types.js'

/** 服务工厂入参 */
export interface KnowledgeServiceDeps {
  /** 自持库句柄（storage/open.ts 唯一产出；一切 SQL prepared） */
  readonly db: Database.Database
  /** 两级解析第一级：projectId → wsPath（config 静态绑定表反向——session.ts createWsPathResolver；未命中回查注册行 project_id 列） */
  readonly resolveWsPath: (projectId: string) => string | undefined
  /**
   * workspace 域 id → wsPath 归一步（fix-10——bug bb11c53e）：官方宿主 projects 行 id 属
   * 宿主 workspace 域（workspaceRegistry 投影 id = workspaceId），不在绑定表/注册行
   * project_id 域——host/index.ts 经 ctx.workspaceRegistry 逐调用现查注入（async 面，
   * AGENTS 1.6 检测永不缓存）；缺席 = 零参与（dsh-forge 集成宿主零变化）。
   */
  readonly resolveWorkspacePath?: (
    workspaceId: string,
  ) => string | undefined | Promise<string | undefined>
  /**
   * worktree cwd → 主检出 wsPath 归拢解析缝（knowledge-worktree-multi-checkout——host/index
   * 注入三级查询的路径形态；④ workspace 域 id 兜底先经归拢再查行，design §1.4）。
   * 缺席 = 零归拢（path 原样——行为同引入前）。
   */
  readonly resolveMainWsPath?: (path: string) => Promise<string | undefined>
  /** 装配期注入诊断发射面（rebuild 事件域——SC-10；缺席走 diag.ts 兜底） */
  readonly emit?: DiagEmitter
  /** 回流配置面（§2.4：阈值归插件 config，非代码常量——滞回限次/冷却窗/两档分阈） */
  readonly backflow?: BackflowConfig
  /**
   * 索引重建缝（缺省 = storage rebuildKnowledgeIndex；注入缝供测试替身）。
   */
  readonly rebuild?: (
    wsPath: string,
    opts: { emit?: DiagEmitter; silent?: boolean },
  ) => { indexed: number; skipped: number }
  /**
   * 项目知识目录缺省解析缝（1.5 提案项 4 config.knowledgeDir——host/index 装配注入，
   * 非法值已在注入侧回退缺省 + warn 埋点；缺席 = 恒缺省 {wsPath}/.knowledge——
   * config 引入前行为）。解析零 IO，物化在消费点（读时 mkdir recursive）。
   */
  readonly resolveDefaultKnowledgeDir?: (projectDir: string) => string
}

/**
 * 服务面工厂。projectId 未命中绑定表/注册行 fail-loud 裸错（非六码——core 先例
 * 同语义）。rebuildIndex 经 storage rebuild 单源（含埋点与事务纪律）。
 */
export function createKnowledgeService(
  deps: KnowledgeServiceDeps,
): BrowseKnowledgeService {
  const ctx = createServiceContext(deps)
  return {
    ...browseMethods(ctx),
    ...detailMethods(ctx),
    ...actionMethods(ctx),
    async rebuildIndex(projectId: string) {
      const { wsPath } = await requireProject(ctx, projectId)
      return runRebuild(ctx, ctx.deps.rebuild, wsPath, { emit: ctx.emit })
    },
    search: (q: SearchQuery) => searchMethod(ctx)(q),
  }
}

// 外部导出面零变化（recall-attribution.test.ts 自 service.js 取 truncateTriggerSnap——
// 实现随 recall 方法族迁 service-recall-log.ts，此处保留原入口转发）
export { truncateTriggerSnap, TRIGGER_SNAP_MAX_CHARS }
