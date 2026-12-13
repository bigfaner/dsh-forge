// spec 删除域（service 拆分——显式 deps 参模块函数）：删除状态守卫单点 + 任务卡守卫 fail-closed 三分支 + 提交后盘上文档移除。
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import { emitDiagOrFallback, type DiagEventPayload } from '@dsh-forge/lib-diag'
import type { SpecRow, SpecStatus } from '../../db/row-types.js'
import type { ForgeTasksContainerCardsFace } from '../../assembly/task-cards-face.js'
import { SpecError } from './errors.js'
import type { SpecVerbDeps } from './service.js'

/** 删除域依赖切片（SpecVerbDeps 的删除触达面） */
export interface SpecDeleteDeps {
  repos: SpecVerbDeps['repos']
  removeSpecDoc?: (relPath: string, projectKey: string, cwd: string) => void
  diag?: (line: string) => void
  onDiag?: (payload: Omit<DiagEventPayload, 'process'>) => void
  taskCardsOf?: () => ForgeTasksContainerCardsFace | undefined
}

const SPEC_DELETABLE_STATUSES: readonly SpecStatus[] = ['draft', 'discarded']

export function assertSpecDeletable(spec: SpecRow): void {
  if (!SPEC_DELETABLE_STATUSES.includes(spec.specStatus)) {
    throw new SpecError(
      'ERR_SPEC_DELETE_NOT_ALLOWED',
      `状态 ${spec.specStatus} 不允许删除：${spec.slug}（仅 draft 与 discarded 可删）`,
      { slug: spec.slug, status: spec.specStatus },
    )
  }
}

// 任务卡守卫拒绝值（三分支同码 ERR_SPEC_TASK_CARDS_PRESENT，data.reason 区分——架构 §7.3）。
type TaskCardsRejectReason = 'service-absent' | 'query-failed' | 'cards-present'

function rejectTaskCards(
  deps: SpecDeleteDeps,
  projectKey: string,
  slug: string,
  reason: TaskCardsRejectReason,
  cardCount?: number,
): never {
  emitDiagOrFallback(deps.onDiag, {
    event: 'spec-delete-rejected',
    level: 'warn',
    message: `删除拒绝（任务卡守卫 fail-closed）：slug=${slug} reason=${reason}${
      cardCount !== undefined ? ` cardCount=${String(cardCount)}` : ''
    }`,
    projectId: projectKey,
  })
  throw new SpecError(
    'ERR_SPEC_TASK_CARDS_PRESENT',
    `容器下存在任务卡或守卫不可判定，拒绝删除：${slug}（reason=${reason}）`,
    {
      slug,
      reason,
      ...(cardCount !== undefined ? { cardCount } : {}),
    },
  )
}

// 任务卡守卫（spec-discard-and-delete §7.3——三分支 fail-closed）：① face undefined → service-absent；② 抛错 → query-failed；③ 非空 → cards-present。
export async function assertNoContainerTaskCards(
  deps: SpecDeleteDeps,
  projectKey: string,
  slug: string,
): Promise<void> {
  const face = deps.taskCardsOf?.()
  if (face === undefined) {
    rejectTaskCards(deps, projectKey, slug, 'service-absent')
  }
  let cards: readonly TaskCard[] | undefined
  try {
    cards = await face.listTasks({ projectKey, slug })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    deps.diag?.(
      `[spec] 任务卡查询抛错（fail-closed 拒绝删除）：slug=${slug} ${message}`,
    )
    rejectTaskCards(deps, projectKey, slug, 'query-failed')
  }
  if (cards === undefined) {
    rejectTaskCards(deps, projectKey, slug, 'service-absent')
  }
  if (cards.length > 0) {
    rejectTaskCards(deps, projectKey, slug, 'cards-present', cards.length)
  }
}

// 提交后盘上文档移除（spec-discard-and-delete §6.4 / INV-12 / INV-22b）：事务提交后、spec 行已删——
// 只做文件移除与诊断留痕，零 DB 写、不抛错、不回滚。① 缝缺席 error 跳过；② 路径被新 spec 占用 warn 跳过；③ 抛错 error 留痕不中断。
export function removeDocsAfterCommit(
  deps: SpecDeleteDeps,
  projectKey: string,
  slug: string,
  cwd: string,
  docRelPaths: readonly string[],
): void {
  const { repos, removeSpecDoc, onDiag } = deps
  for (const relPath of docRelPaths) {
    if (removeSpecDoc === undefined) {
      emitDiagOrFallback(onDiag, {
        event: 'spec-doc-remove-failed',
        level: 'error',
        message: `盘上文档移除缝缺席（removeSpecDoc）——跳过移除：slug=${slug} relPath=${relPath}`,
        projectId: projectKey,
      })
      continue
    }
    if (repos.docs.relPathTaken(relPath, projectKey)) {
      emitDiagOrFallback(onDiag, {
        event: 'spec-doc-remove-skipped',
        level: 'warn',
        message: `盘上文档登记路径已被新 spec 占用——跳过移除：slug=${slug} relPath=${relPath}`,
        projectId: projectKey,
      })
      continue
    }
    try {
      removeSpecDoc(relPath, projectKey, cwd)
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause)
      emitDiagOrFallback(onDiag, {
        event: 'spec-doc-remove-failed',
        level: 'error',
        message: `盘上文档移除失败（spec 行已删不回滚）：slug=${slug} relPath=${relPath} ${reason}`,
        projectId: projectKey,
      })
    }
  }
  emitDiagOrFallback(onDiag, {
    event: 'spec-deleted',
    level: 'info',
    message: `spec 已删除：slug=${slug} docRelPaths=${
      docRelPaths.length > 0 ? docRelPaths.join(', ') : '(无登记文档)'
    }`,
    projectId: projectKey,
  })
}
