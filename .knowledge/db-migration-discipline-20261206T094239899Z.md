---
title: 数据库迁移纪律与配方
summary: |-
  >-
    SQLite schema 迁移单一来源规范：已发布迁移禁改只能追加、改 schema 七项检查清单、迁移指纹守卫（MigrationTamperedError 拒开）、VACUUM INTO 先临时名后落位先落位者赢 + BEGIN IMMEDIATE 互斥两层零丢失保障、双版本线独立；机制落点 lib/db/src，工作区版本线落 plugins/project/host/db。
keywords:
  - sqlite
  - migration
  - schema
  - 指纹守卫
  - pin-test
id: db-migration-discipline
status: unconfirmed
version_ts: '2026-12-06T09:42:39.899Z'
updated: '2026-12-06T09:42:39.899Z'
type: facts
supersedes: '2026-11-05T14:39:58.476Z'
---
# DB 迁移纪律与配方

> SQLite schema 迁移的单一来源规范：已发布迁移禁改、改 schema 检查清单、开库守卫机制、数据迁移配方。机制实现 = `lib/db/src/open.ts`（openDatabase）+ 各版本线迁移序列。正本 = docs/conventions/db-migrations.md。

## 1. 核心纪律：已发布迁移禁改语句

已发布（可能已被任一活库应用）的 `Migration` **禁改语句，只能追加新版本**。同一版本号下存在多条库谱系时，后续迁移按单一谱系假设书写必然在旧谱系库上失败 → 整域隔离。

> **反例索引**：2026-10-14 cad-agent 工作区 forge.db 隔离事故——v1 直改造成谱系分叉（旧谱系无 `bugs` 表），v2 的 `ALTER TABLE bugs` 落在旧谱系库上报 `no such table`，开库即隔离，靠手工数据级原地迁移救回。该事故直接催生本文与迁移指纹守卫。

## 2. 改 schema 检查清单

1. **新 Migration 版本**：追加 `version = N+1` 条目；不触碰已发布版本的语句（含注释性重排——语句集指纹参与哈希）。
2. **守卫语句**：`ADD COLUMN` 类一律守卫形态 `{ sql, columnGuard: { table, column } }`——SQLite 无 `ADD COLUMN IF NOT EXISTS`，列已在场即跳过（多谱系收敛的前提）。
3. **指纹守卫语义知悉**：应用成功的版本随库记录语句集 sha-256（`migration_digests`）；改已发布语句 → 开库 `MigrationTamperedError` 明确拒开。
4. **数据零丢失两层保障**：迁移前自动备份（`VACUUM INTO`，fail-closed）+ 迁移单事务原子。
5. **EXPECTED_TABLES 同步**：表在场清单（含机制表 `migration_digests`）与新表集同步，否则结构健全性检查隔离工作区。
6. **pin 测试更新**：`migrations.test.ts`（语句集 pin）与谱系夹具回归随语句形态更新。
7. **独立版本线**：工作区库（`FORGE_DB_SCHEMA_VERSION`）与中央 state.db（`SCHEMA_VERSION`）版本号互不相干；中央 `MIGRATIONS` 硬编码 import 勿照抄到工作区（经 `openDatabase` options 参数化传入）。

## 3. 机制说明

- **指纹守卫**：`migration_digests(version PK, digest)` 为机制级基建表；处置 = 恢复该版本原语句（git 历史）或确认弃库后重建。
- **守卫语句（columnGuard）**：补列收敛式迁移；建表/建索引用 `IF NOT EXISTS`。
- **迁移前自动备份**：先 `VACUUM INTO` 到进程唯一临时名（`{备份名}.{pid}.tmp`），再以「目标已存在就不覆盖」方式落位 `{file}.bak-{日期}-pre-v{目标版本}`——先落位者赢（Windows rename 覆盖已有文件会失败，不依赖 unlink+rename）；并发首开安全。不用裸文件拷贝（WAL 尾事务丢失）；备份失败 fail-closed。
- **迁移事务互斥与并发上界**：`applyMigration` 事务以 `BEGIN IMMEDIATE` 开启并在事务内重读当前版本——后到者拿锁后读到新版本即跳过全部语句；已知上界：先到者事务超过 `busy_timeout`（5s）时后到者 `SQLITE_BUSY` 打开失败（fail-closed）。
- **defer_foreign_keys**：事务开头机制级开启——FK 校验延迟到 COMMIT，表重建期间允许暂态悬空。

## 4. 数据迁移配方（不兼容变更）

不兼容变更必须以同事务 DDL+DML 数据迁移脚本承载，禁止「废弃重建」丢历史。

- **加列回填**：守卫 `ADD COLUMN` → 撤 append-only 触发器 → `UPDATE` 回填 → 按原文复建触发器。
- **表重建**：`RENAME` → 新形 `CREATE` → `INSERT…SELECT` 搬数 → `DROP` → 重建索引/触发器，全程单事务。

## 5. 规范与代码的映射

| 本文条目 | 代码落点 |
|---|---|
| 指纹守卫 / 备份 / defer_foreign_keys / 守卫执行 | `lib/db/src/open.ts` |
| `Migration` 语句与守卫类型、中央序列 | `lib/db/src/schema.ts` |
| 工作区版本线序列（追加范式） | `plugins/project/host/db/migrations.ts` |
| 表在场清单 / 结构健全性检查 | `plugins/project/host/db/`（connection + migrations） |
| 语句 pin / 谱系收敛回归 | `plugins/project/host/db/migrations.test.ts`、`migrations.snapshot.test.ts` |

> 注：旧文 `packages/core/src/db|forge/workspace` 落点已随 packages/ 退役迁入上表现址；better-sqlite3 引擎已换 node:sqlite（见 rpc-and-contracts-conventions）。
