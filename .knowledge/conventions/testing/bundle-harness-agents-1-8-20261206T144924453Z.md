---
title: bundle 套件自带 harness：AGENTS §1.8 宿主规矩的例外族
summary: >-
  tests/forge/bundle-* 套件经 e2e/support.ts 自起宿主、不读外部入口、对 FORGE_COMBO_DSH_HOME
  写真实数据，AGENTS §1.8 三条通用宿主规矩对其不适用（已裁决入 §1.8 例外条）；把通用规矩硬套到自带 harness
  的套件上会由简报制造阻塞。判例 host-and-packages-retirement 1.14 第一次阻塞（锚 bug 7a8e2eab）。
keywords:
  - bundle
  - harness
  - e2e
  - support.ts
  - agents-1.8
  - 例外
  - 简报
  - test-host
id: bundle-harness-agents-1-8
status: unconfirmed
version_ts: '2026-12-06T14:49:24.453Z'
updated: '2026-12-06T14:49:24.453Z'
type: conventions
procedure: true
candidate_of: quote-plugins-architecture
---
## 结论

`tests/forge/bundle-*` 套件族经 `e2e/support.ts`（forge-combo）**自起宿主**：不读外部入口、自己拉起 dsh web、对 `FORGE_COMBO_DSH_HOME` 写真实数据。AGENTS §1.8 的三条通用宿主规矩（按外部宿主/共享入口假设写的）对它不适用——用户已裁决作为例外条写进 AGENTS §1.8，本条记录的是「为什么」与判例。

机制：套件的支撑链路决定它的宿主接法。`support.ts` 自起宿主、自管 home，外部再按通用规矩注入/接管入口会与之冲突，简报若预先禁止 worker 绕行，阻塞由简报制造。

## 适用条件

- bundle 套件族（tests/forge/bundle-*、bundle-solo-install、bundle-install-fullchain 等）；
- 未来同构的「自带 harness 自起宿主」套件。
- 拆解/写简报前应实读目标套件的支撑链路（support.ts 起宿主、写哪个 home），按套件实情写例外，而非套用 §1.8 通用条。

## 反例边界

- 不自带 harness、依赖外部宿主/入口的套件仍受 §1.8 全部约束，本条不构成豁免。
- 自带 harness ≠ 免除代际核对与新鲜度门（见 dsh 代际条与 dist 新鲜度门条）。

## 来源锚点

- 容器 host-and-packages-retirement 任务 1.14 第一次阻塞：简报要求接入 test-host，与套件自起 harness 冲突（triage L78）；主会话失误清单第 1 条自认「通用规矩硬套」。
- 锚 bug `7a8e2eab`；深挖卷宗 `.forge/probes/7a8e2eab-e77b-4e95-98dd-3c89fed05c56/modeling-report.md`（被测提交 `3ecf528c`）。
- 规则正本：AGENTS §1.8 例外条（本条只写为什么，不复述规则本体）。
