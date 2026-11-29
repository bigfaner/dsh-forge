// task-loop.db v3（task-loop-expert-carried-tasks Goal #1——专家指派字段）：
// task_tasks 新增可空列 expert（专家键——专家档案键 ^[a-z][a-z0-9-]*$ 同源形制）。
// NULL = 旧任务（无 expert）——迁移不回填，派发走通用 worker 档（spec「旧数据与契约变化」）。
// 加性单列：ALTER TABLE 直加，零重建零回填（v2 整表重建配方不适用——无列删除/约束收紧）。
import type { Migration } from "@dsh-forge/lib-db";

/** v3 迁移（version 3——TASK_LOOP_DB_SCHEMA_VERSION = 3 见 version-1 版本上限）。 */
export const TASK_LOOP_MIGRATIONS_V3: readonly Migration[] = [
  {
    version: 3,
    statements: [
      `ALTER TABLE task_tasks ADD COLUMN expert TEXT`,
    ],
  },
];
