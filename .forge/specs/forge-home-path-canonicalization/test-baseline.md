# 测试基线：forge-home-path-canonicalization

- 时点：2026-11-30 13:56（Asia/Shanghai），HEAD `886db5ba`，工作树 `.forge/worktrees/plugins`
- 命令：`node node_modules/vitest/vitest.mjs run packages/lib/path plugins/task-loop plugins/spec plugins/project plugins/expert-squad plugins/knowledge`；`node node_modules/typescript/bin/tsc -b` → exit 0
- 规模：408 个测试文件，405 过、3 失败；5378 条用例，5374 过、4 失败（定向重跑后 bugs/service 转绿，余 3 失败见下）

## 存量红灯清零说明

第一轮基线（2026-11-30 10:53，HEAD `2fa0b040`，15 个文件红灯）中的存量红灯已由任务 7、8、9 修复清零；本轮重跑 lib/path 与五插件范围内无该批红灯复发。

## 现存红灯（环境类，非回归）

`D:\dev-temp\.git` 存在零提交孤仓（master 无提交），污染以 `D:\dev-temp` 为临时目录根的测试沙箱——「无 .git 祖先 → null」与「非 git 目录 → GitCommandError」的前提被反引：

| 文件 | 失败用例数 | 现象 |
|---|---|---|
| `plugins/expert-squad/tests/scan.test.ts` | 2 | findProjectRoot / resolveCwdProjectExpertsRoot 返回 `D:\dev-temp...` 而非 null |
| `plugins/project/host/worktrees/worktree-ops.test.ts` | 1 | commonDirAnchor 非 git 目录取到 `D:\dev-temp\.git` |

环境类判定：`Test-Path D:\dev-temp\.git` = True；按规格在目录空闲时重跑一次仍红，如实上报，不擅改。

## 用法

- worker 遇上表之外的失败，按新回归上报。
- 上表 3 条失败先做 `Test-Path D:\dev-temp\.git` 判定，确认孤仓在场则不计入回归。
