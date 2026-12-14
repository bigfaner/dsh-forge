// phase-gate——容器实现链阶段门（core forge/tasks/phase-gate.ts 直迁——plugin-task-loop
// 1.7 内联 + 容器语义 slug 化改造）。
// 阶段门退役（task-loop-expert-carried-tasks Goal #3）：GATE_SQL 谓词、fresh-claim 守卫
// （assertContainerChainSettled）与 gate 弹性兜底领取全部退役——就绪选择只判依赖边，验证类
// 任务先后由拆解时生成的依赖边表达；运行期补建的实现类任务不约束已有验证类任务。
// 保留两读面（口径去类型维度）：
//   · readUnsettledChain——容器非 fix 链未终态卡清单（suspend 载荷读面）；
//   · countGatedPending——恒 0（门退役；TaskStats.gatedPending 字段为 UI/RPC 面兼容保留）。
import type { SQLInputValue } from 'node:sqlite'
import type Database from '@dsh-forge/lib-db'
import type { TaskStorageRow } from './query.js'

/**
 * 容器非 fix 链未终态卡清单（readUnsettledChain 服务动词执行体）。slug 化退役面：② proposal
 * 容器豁免支退役（容器无 kind 判别）；③ e2e_attribution 豁免支退役。类型维度退役
 * （task-loop-expert-carried-tasks Goal #3）：链集合 = 容器内 fix_of_task_id IS NULL 的非终态卡。
 */
export function readUnsettledChain(
  db: Database.Database,
  scope: { readonly projectKey: string; readonly slug: string },
): {
  slug: string
  localId: string
  taskStatus: TaskStorageRow['task_status']
}[] {
  return db
    .prepare<
      SQLInputValue | undefined,
      {
        slug: string
        localId: string
        taskStatus: TaskStorageRow['task_status']
      }
    >(
      `SELECT slug AS slug, local_id AS localId, task_status AS taskStatus
       FROM task_tasks
       WHERE project_key = ? AND slug = ?
         AND fix_of_task_id IS NULL
         AND task_status NOT IN ('completed', 'skipped')
       ORDER BY slug, local_id`,
    )
    .all(scope.projectKey, scope.slug)
}

/**
 * gatedPending 计数（阶段门退役——恒 0；TaskStats.gatedPending 字段为 UI/RPC 面兼容保留）。
 */
export function countGatedPending(
  _db: Database.Database,
  _projectKey: string,
  _scope: { readonly slug: string } | undefined,
): number {
  return 0
}
