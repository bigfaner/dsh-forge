---
title: "质量门约定"
domains: [quality-gate, lint, pin-test, e2e, coverage, dependency-pin, query-plan]
---

# 质量门约定

> G0–G2 三道门、上游依赖精确 pin、契约面 pin 池、e2e 断言台账纪律；全绿为里程碑门。

## 门定义

### TECH-quality-001: G0–G2 门定义

**Requirement**: G0 = 静态门（`pnpm lint` = `lints/lint-all.mjs` 单进程链，步骤序列：git-head（首位，HEAD 游离即红）→ oxlint → prettier 检查（ts/tsx/mjs/css 四类，范围由步骤内 glob + `.prettierignore` 共同确定）→ lint-imports → lint-shell-spawn → lint-weak-assertions → lint-tool-schema → lint-package-json → lint-comment-density → lint-type-escape → lint-long-function → 规则自证 lint-selftest（负样例种植→拦截断言→清理）→ lint-platform → lint-baseline（受保护文件哈希基线）→ `tsc -b` 全量类型 → lint:test-types（lib/util、lib/diag、lib/path、lib/git、lib/api、lib/session-log、knowledge、expert-squad、forge、task-loop、spec、project（三份 tsconfig）、tests 共 14 个测试类型工程逐个 `tsc -p`）。计数基线四份（只减不增）：`lint-comment-density.baseline.json`、`lint-type-escape.baseline.json`、`lint-long-function.baseline.json`、`lint-weak-assertions.baseline.json`；其余步骤（imports / shell-spawn / tool-schema / package-json / platform / git-head / baseline / selftest / fmt / types / test-types）全仓硬禁、无基线。运行机制：单进程串行拉起各步（node 直调、子进程 windowsHide）、全程持链锁（与 lint-selftest 互斥）、日志落盘 `.forge/tmp/lint-all/`（保留最近 20 份）、支持 `--test-types-only` 只跑测试类型步骤。G1 = 契约面 pin 回归（P1 八项：boot manifest 形状、slot 洞名、registry API 语义、`ctx.systemPrompt.section` 注册、`forgeKnowledge` 服务注入、官方 ui-* props、profile 目录形状 + M2 扩池 9–16：桥事件信封、四新服务白名单 AssertNever、tool 注册面在场/缺席 pin、每工作区 DB 布局（schema.sql ↔ MIGRATIONS 逐条）、RPC 通道族 allowlist 五族、XML 标签集七枚封闭、TaskType 20 值词汇 + 中英状态标签常量、sidebarRightTabs 两段注册 + conversation.session.header.actions 槽面 + M3 扩池 17–22：dispatchTask 在场 + claimTask/spawnWorker/transitionTask/transitionFeature/setProposalMode 缺席（tool 面代码审计）、两插件 tool 面分置（task-loop 六 + spec 三）、预设镜像行 ↔ 上游 standard.patch.yml 机械 diff + config 全集、收窄矩阵常量 + 工具名映射表、事件两层联合类型（ForgePluginEvent 判别联合完备性）、RPC 新通道 allowlist（settings / proposals.{transition,setMode,listDocs} / features.listDocs）——落位 `tests/contract/pin-10..14` 五文件）；G2 = e2e 池（`tests/forge/bundle-*` dsh web 套件，`pnpm test:e2e:bundle`）；全绿为里程碑门。
**Source**: feature/dsh-forge-p1-mvp TECH-013（tech-design §Testing Strategy / package.json scripts / oxlint.config.ts）+ feature/dsh-forge-m2-pipeline（tech-design §契约面 pin 扩池，drift 修订：G1 池 P1 八项 + M2 9–16）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §契约面 pin 扩池，drift 修订：G1 池 + M3 17–22）

## 依赖与契约 pin

### TECH-quality-002: 上游依赖精确 pin 与契约面 pin 池

**Requirement**: 上游 dsh npm 包全部精确 pin + lockfile 入库，锁定期不开升级窗口（升级走窗口纪律）；契约面清单逐项 pin 测试（G1 池，新契约面随任务入池）。
**Source**: feature/dsh-forge-p1-mvp TECH-014（tech-design §Dependencies / §契约面清单）

## 测试纪律

### TECH-quality-003: e2e 断言零删改台账与覆盖率目标

**Requirement**: e2e 断言零删改台账（断言只增不删不改，继承旧线纪律）；单测覆盖率口径 = 变更域 scoped（vitest coverage-v8，按任务 acceptance_criteria 要求采集——正本 `docs/conventions/testing/core.md`）；真机取证一律走 `tests/forge/bundle-*` dsh web 套件（AGENTS.md §1.8：外部依赖装配面 fake 全绿不算交付）。
**Source**: feature/dsh-forge-p1-mvp TECH-015（tech-design §Overall Coverage Target / §Per-Layer Test Plan；现役被测面重述 2026-12-07）

### TECH-quality-004: 真机取证现役形态（录制-回放退役注记）

**Requirement**: 录制-回放主径（dogfood 动词序列 JSONL 夹具 + RPC/桥重放）随 Electron e2e 基座退役，现役无录制-回放机械；真机取证 = `tests/forge/bundle-*` 五套件对真实宿主直接驱动（自带 harness、隔离 home、manifest 版本双校验），真实模型仅 dogfood 门。
**Source**: feature/dsh-forge-m2-pipeline tech-design §Testing Strategy（2026-10-06 用户裁决；现役形态重述 2026-12-07）

### TECH-quality-005: 查询计划断言纪律（EQP）

**Requirement**: 热查询（就绪集 / 前置守卫 / 恢复钩子反查）必须索引命中——查询计划由断言锁死（EXPLAIN QUERY PLAN，防全表扫描回归）；性能预算形态 = 概览任务列表首屏 ≤2s @500 任务（机械判据，压力上界；数据全部直读无文件扫描型加载）；tool 写入与 UI 读取无锁竞争（派发循环与页签浏览互不阻塞）。
**Source**: feature/dsh-forge-m2-pipeline TECH-012（prd-spec §Performance Requirements / tech-design §Testing Strategy）
