---
title: flaky 史与假红：bump 后陈旧 dist 的版本 pin 首红、基线采集与后台构建并发偶发红
summary: >-
  测试判例两条：版本 bump 后未重建 dist，dist 版本 pin 类用例必首红（重建即绿，非回归）；基线采集与后台 pnpm build 并发时
  markdown-kit 1 例偶发红，复跑全绿、未定位——采集基线勿与构建并发。
keywords:
  - flaky
  - stale-dist
  - version-pin
  - baseline-capture
  - markdown-kit
id: flaky-bump-dist-pin
status: unconfirmed
version_ts: '2026-11-28T18:18:22.645Z'
updated: '2026-11-28T18:18:22.645Z'
type: pitfalls
procedure: true
candidate_of: packaging-pipeline
slug_hint: flaky-stale-dist-version-pin-and-concurrent-build
---
## 现象（两条，同一类：测试跑在过期的本地产物上）

1. **版本 bump 后未重建 dist**：markdown-kit 的 bump 提交之后直接跑 vitest，2 例「dist 内版本 pin」红——dist 里仍是旧版本号 0.10.1；重建后 190/0/0。
2. **与后台构建并发**：九插件基线采集时 vitest 与另一进程的 `pnpm build` 并发，markdown-kit 首轮 1 例偶发红，单独复跑全绿；未定位到具体用例。

## 规避

- 改了版本号、或任何进入 dist 的常量之后，先 `pnpm --filter <pkg> build` 再跑该插件的测试。
- 采集基线数字时不要与构建并发；并发下出现的红先单独复跑再定性，并在基线文件里记为「首轮偶发、复跑全绿、未定位」。

## 归类

- flaky 史：markdown-kit，环境 = vitest 与后台 pnpm build 并发，1 轮，未定位用例。
- 假红判例：dist 版本 pin 类用例在 bump 后必然首红，属时序而非回归。

- 来源容器：plugins-remediation-m2c-isomorphic-convergence（t8 收口基线核对、主会话基线采集）
