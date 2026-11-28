---
title: 共享构建脚本同批补最小契约测试——真实构建全绿不等于分支有断言
summary: >-
  数百行共享脚本落地同批补最小契约测试：配置/CLI 失败形态（exit 非 0 + stderr 含定位字段）与审计分支（tmp
  人造违规逐类命中、每开关一正一反）；「每件迁移时真实构建全绿」不等于分支有断言。判例 m2c plugin-bundle.mjs 745
  行零直接测试，两路评审同时指出（bug c146dec8）。
keywords:
  - shared-script
  - contract-test
  - fail-loud
  - config-validation
  - coverage-gap
id: shared-script-minimal-contract-test-same-batch
status: unconfirmed
version_ts: '2026-11-28T18:18:22.496Z'
updated: '2026-11-28T18:18:22.496Z'
type: lessons
procedure: true
slug_hint: shared-script-minimal-contract-test-same-batch
---
## 规则

大体量共享脚本（数百行、承载多插件同一职责）落地时，**同一批**补最小契约测试，不等评审指出：

- 失败形态：配置缺席 / default export 缺 / 字段错型 / id 与 package.json 不一致 / CLI flag 缺值——经子进程跑 CLI，断 exit 非 0 且 stderr 含定位字段（configPath、字段名）。
- 审计分支：对 tmp 目录人造违规逐类断言命中，每个开关至少一正一反。
- 断言不得被夹具目录名平凡满足：子串断言取区分度高的片段（m2c 契约测试两处只断 `'id'`、`'entries'`，夹具目录名本身含该子串）。

## 为什么会缺

收敛类工作的自然分段是「骨架 → 逐件迁移 → 引用点改锚」，测试没有独立环节；每件迁移时全量真实构建全绿，给人「已被覆盖」的错觉，实际审计函数的选项分支一条断言都没有，坏一个分支不红。

## 判例

`scripts/plugin-bundle.mjs`（745 行）由 m2c 新增，配置校验只验 id、`--tarball` 缺值抛 TypeError；三路评审两路同时指出后才补（bug c146dec8，`tests/structure/plugin-bundle-contract.test.ts` 23 例）。

- 来源容器：plugins-remediation-m2c-isomorphic-convergence
- 来源任务：fix-2；bug c146dec8-c8fa-41fb-9c46-44f05a8209c4
- 交叉核验：architecture-reviewer（校验薄）+ code-reviewer（测试缺席）独立命中，主会话合并处置
