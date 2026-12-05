# 测试基线 — sidebar-official-followups

- 时点：2026-12-05 08:00（Asia/Shanghai）· commit：f3f66e8b（plugins worktree HEAD，forge bump 0.21.0 提交前）
- 命令：`node node_modules/vitest/vitest.mjs run`（全量，不含 e2e）
- 结果：**18 failed / 10715 passed / 22 skipped**（13 个失败文件 / 850）
- 定向受影响面（locale / directory-flow / healing / projects / pin-16 / face-drift-anchors / locale-zero-setlocale）与 e2e `web-shell.spec.ts` 全绿——Goal 5 门不受下表影响。

## 红灯清单（首次基线，均为改动面外存量红，未经归因修复）

| 测试文件 | 失败数 | 项目 |
|---|---|---|
| tests/contract/grilling-spec-skill-tokens.test.ts | 1 | contract |
| tests/contract/pin-17-cursor-visibility.test.ts | 1 | contract |
| tests/contract/pin-20-source-encoding.test.ts | 1 | contract |
| plugins/expert-squad/tests/declare-dirs-cordis.test.ts | 2 | expert-squad |
| tests/forge/forge-desktop-install-minchain/cli-channel.test.ts | 3 | forge-combo-journeys |
| plugins/knowledge/ui/mirrors-pin.test.ts | 1 | knowledge |
| tests/knowledge/knowledge-isolated-profile-assembly/knowledge-isolated-profile-assembly.test.ts | 1 | knowledge-journeys |
| plugins/markdown-kit/tests/client-bundle-dom.test.ts | 1 | markdown-kit |
| plugins/project/host/index.fix16b-assembly.test.ts | 1 | project-domain |
| plugins/project/host/index.fix8-assembly.test.ts | 1 | project-domain |
| tests/structure/dual-track-precedent-crossread-pin.test.ts | 1 | structure |
| tests/structure/no-bare-truthy-assertions.test.ts | 1 | structure |
| tests/structure/scaffold.test.ts | 2 | structure |

## 附注

- 本基线为该 spec 首次全量落档；此前无既有失败清单。
- 部分 pin/structure 类测试为全仓扫描型（源码编码、裸真值断言、tsconfig 拓扑），红灯可能与工作区未跟踪过程文件（.knowledge/.forge 过程产物）有关，归因待后续任务收敛。
