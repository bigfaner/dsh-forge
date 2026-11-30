# 测试基线：forge-home-path-canonicalization

- 时点：2026-11-30 14:00（Asia/Shanghai），HEAD `24b87822`，工作树 `.forge/worktrees/plugins`
- 命令：`node node_modules/vitest/vitest.mjs run packages/lib/path plugins/task-loop plugins/spec plugins/project plugins/expert-squad plugins/knowledge` → exit 0；`node node_modules/typescript/bin/tsc -b` → exit 0
- 规模：408 个测试文件全过；5378 条用例全过
- 证据：全量绿日志归档任务目录 `6/002-regression-rerun/probes/vitest-full-green.log`

## 存量红灯清零说明

第一轮基线（2026-11-30 10:53，HEAD `2fa0b040`，15 个文件红灯）与第一轮收口基线（2026-11-30 13:56，HEAD `886db5ba`，3 条环境类失败）中的存量红灯已由任务 7、8、9 修复清零；本轮（HEAD `24b87822`）重跑 lib/path 与五插件范围全绿，无该批红灯复发。

## 已知 flaky 点（非回归，全量连跑中偶发）

- `plugins/project/host/bugs/service.test.ts`「closed 行读面」用例：closed 与 fixed/unresolved 同终态排序在终态项之间偶发次序抖动，全量连跑中出现 1 次，定向复跑即绿（64/64）。同一现象第一轮基线已记载（定向重跑转绿）；不改断言，留观。

## 用法

- worker 遇上条之外的失败，按新回归上报。
