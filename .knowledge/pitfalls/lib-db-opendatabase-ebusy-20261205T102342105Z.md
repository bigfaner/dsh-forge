---
title: lib/db openDatabase 并发首开待迁移库：后到者 EBUSY 打开失败
summary: >-
  openDatabase 并发首开待迁移库：版本事务外读 + 备份先 unlink + DEFERRED
  不重读版本三者叠加，库大到备份耗时可见时后到者在备份窗口内 EBUSY 打开失败（Windows 实测）。修法：BEGIN IMMEDIATE +
  事务内重读版本、备份先写进程唯一临时名再 COPYFILE_EXCL 落位（bug 3392c74f，提交 47bee970）。残余上界：先到者事务超
  busy_timeout(5s) 时后到者 SQLITE_BUSY。
keywords:
  - lib-db
  - openDatabase
  - migration
  - concurrency
  - sqlite
  - busy
  - backup
  - single-writer
id: lib-db-opendatabase-ebusy
status: unconfirmed
version_ts: '2026-12-05T10:23:42.105Z'
updated: '2026-12-05T10:23:42.105Z'
type: pitfalls
procedure: true
candidate_of: db-2
---
## 机制

`lib/db` `openDatabase` 自动迁移路径（`open.ts`）的顺序叠加出并发窗口：

1. `adoptLegacyRows` 含一条 `UPDATE … WHERE domain = ''`（即使零行也先拿写锁）
2. 版本在**事务外**读取
3. 待迁移且库文件已存在 → `backupBeforeMigrations` **先 unlink 同名备份**再 `VACUUM INTO`（备份期间不持写锁）
4. `applyMigration` 用 `BEGIN DEFERRED`，事务内不重读版本

两进程并发首开同一待迁移库时：小库上被第 1 步的 UPDATE 碰巧挡住（后到者等锁后读到新版本，侥幸正确）；库大到备份耗时可见（探针实测 400MB 约 2~3 秒）时，后到者在窗口内读到旧版本、去 unlink 先到者正在写的备份文件——Windows 抛 `EBUSY` 打开失败（fail-closed，该进程域服务缺席直到重启）；POSIX 推断为备份静默丢失 + 后到者在已迁移 schema 上重跑语句报 `no such column`。

判例 bug 3392c74f-631e-4d5c-84e8-2425f996a3b2，修复提交 47bee970（lib/db 0.2.2）。

## 修法

- 迁移事务改 `BEGIN IMMEDIATE`，并在**事务内重读版本**，已应用即跳过。
- 备份先写**进程唯一临时名**，再以 `COPYFILE_EXCL`（目标存在即不覆盖）落位；先落位者赢，赢下的必是迁移前状态。

修复后同一探针 4/4 双方成功、恰一次迁移、恰一份 PRE-v4 备份。探针可复跑：`.forge/probes/task-loop-db-migration-single-writer/README.md`。

## 适用条件 / 边界

- 成立：任何域经 `openDatabase` 自动迁移 + 多进程共用同一库文件（如共用 DSH_HOME 的 Desktop 与 web 宿主同时启动）；已迁移库不受影响。
- 边界：Windows 实测，POSIX 为推断。
- 残余上界：先到者迁移事务超过 `busy_timeout`（5s）时，后到者仍 `SQLITE_BUSY` 打开失败（fail-closed，探针未覆盖）。

## 相关条目

- 迁移版本线机制：schema-meta（分域版本线）。
- 迁移指纹升级面：lib-db-re-anchor。
