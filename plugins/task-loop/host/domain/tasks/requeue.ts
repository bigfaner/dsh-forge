// reviseAndRequeue——任务域「一步原子修订并重新排队」动词（bug f7843d54 候选 b——
// 建模报告 .forge/probes/f7843d54-…/modeling-report.md §3）。定位：主会话处置阻塞时对
// 无在飞 worker 的 in_progress / interrupted 任务，单事务内 直转 pending + 写入新简报 +
// transition 审计行（note = reason），替代「启停整条循环」的绕路。
// 转移通道：写入前经双键校验（动作 reviseAndRequeue 登记于 agent 面边表），不扩工具转移矩阵
// （TOOL_TRANSITION_MATRIX 零漂移）。
// 守卫：调用方经 registry.bySlug 查循环登记预检「record.inFlight 未挂该卡」（无活循环
// 登记同样算无在飞）；守卫闭包 assertNotInFlight 在转移事务内复验在飞位——与 claim 的
// 认领事务串行化，在飞竞态窗口收敛到事务内判定。
import { withTransaction } from "@dsh-forge/lib-db";
import { TaskLockedError } from "./errors.js";
import { resolveTaskRef, toTaskSnapshot } from "./query.js";
import { assertActionAllowed } from "./state-machine.js";
import type { TaskRef, TaskSnapshot, TasksVerbDeps } from "./types.js";

/** 可修订重排的状态集（in_progress 孤儿 + interrupted——其余状态不在本动词语义内） */
const REQUEUEABLE_TASK_STATUSES: readonly string[] = ["in_progress", "interrupted"];

export interface ReviseAndRequeueInput {
  readonly projectKey: string;
  readonly taskRef: TaskRef;
  /** 新简报全文（同事务覆写 brief 列——重派后重新领取读到的即是修订后简报） */
  readonly brief: string;
  /** 修订重排缘由（必带，落 transition 审计行 note 列） */
  readonly reason: string;
  /**
   * 无在飞守卫闭包（调用方构造——registry.bySlug(slug) 现查，record.inFlight 挂该卡即抛）。
   * 在转移事务内复验：与 claimTask 认领事务串行化，转移前最后判定在飞位。
   */
  readonly assertNotInFlight?: () => void;
}

/**
 * Interface 1 reviseAndRequeue：单事务全成全败——行解析 → 状态门（仅 in_progress /
 * interrupted）→ 守卫事务内复验 → 直转 pending + 覆写 brief → transition 审计行 →
 * 快照；闭包尾部 emitTasksChanged。
 */
export async function reviseAndRequeue(deps: TasksVerbDeps, input: ReviseAndRequeueInput): Promise<TaskSnapshot> {
  const db = deps.db;
  const now = new Date().toISOString();

  const snapshot = withTransaction(db, (): TaskSnapshot => {
    // ① 行解析（未命中 ERR_TASK_NOT_FOUND）
    const row = resolveTaskRef(db, input.projectKey, input.taskRef);

    // ② 状态门：本动词只服务 in_progress（孤儿）/ interrupted（被打断）两态——其余状态
    //    修订走 updateTask（ERR_TASK_LOCKED 同门语义）
    if (!REQUEUEABLE_TASK_STATUSES.includes(row.task_status)) {
      throw new TaskLockedError({
        projectKey: input.projectKey,
        taskRef: input.taskRef,
        taskStatus: row.task_status,
      });
    }

    // ②' 双键校验（动作 reviseAndRequeue 登记在 in_progress / interrupted → pending）
    assertActionAllowed(row.task_status, "pending", "reviseAndRequeue");

    // ③ 守卫事务内复验（预检后的在飞竞态在此收口——与 claim 认领事务串行化）
    input.assertNotInFlight?.();

    // ④ 直转 pending + 覆写 brief（核心面直转——releaseClaimedTask 同款条件 UPDATE，
    //    条件带状态再次核对，并发窗口下零误写）
    db
      .prepare(
        `UPDATE task_tasks SET task_status = 'pending', brief = ?, updated_at = ?
         WHERE id = ? AND task_status IN ('in_progress', 'interrupted')`,
      )
      .run(input.brief, now, row.id);
    // changes === 0 分支删除（bug 4e90284f）：零写入静默返回旧快照是死防御——本事务内
    // 同步无 await 交错点，②状态门刚对同一行读过 task_status，其它写者无法在本事务
    // 提交前插入改写（better-sqlite3 同步事务内单写者），故条件 UPDATE 恒命中 ≥1 行。
    // 保留该分支会制造「零写入却返回成功形快照」的假语义；若未来引入异步点，须在
    // UPDATE 后显式复核并在零行时抛类型化错误，而非静默放行。

    // ⑤ transition 审计行（note = reason，actor = plugin-tool——主会话工具面发起）
    db.prepare(
      `INSERT INTO task_records (task_id, verb, from_status, to_status, note, actor, created_at, updated_at)
       VALUES (?, 'transition', ?, 'pending', ?, 'plugin-tool', ?, ?)`,
    ).run(row.id, row.task_status, input.reason, now, now);

    // ⑥ 快照（写后重读）
    return toTaskSnapshot(resolveTaskRef(db, input.projectKey, input.taskRef));
  });

  deps.events.emitTasksChanged(input.projectKey);
  return snapshot;
}
