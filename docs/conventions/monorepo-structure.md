---
title: "Monorepo 结构与边界约定"
domains: [monorepo, pnpm, project-references, module-boundary, base-business, layering, plugin]
---

# Monorepo 结构与边界约定

> 工件布局、基础/业务二分依赖铁律、运行期边界、修改落点——全部机械执行（lint/扫描器），越界即 G0 红。

## 布局

### TECH-monorepo-001: 工件布局与构建

**Requirement**: pnpm workspace 承载两类工件——`lib/*` 公共包群（api/db/diag/util/path/git/ui/status-machine/session-log——契约与基元归 lib）与根级 `plugins/*` 插件群（forge 聚合包[六插行 cordis.patch.yml 正本] + project / task-loop / spec / knowledge / expert-squad / markdown-kit / input-history / quote-reference / super-composer）。包名 `@dsh-forge/*`；TS project references；构建 = `tsc -b` 拓扑序 + 单插件 bundle（`scripts/plugin-bundle.mjs` 单源，见 TECH-monorepo-006）；交付 = `scripts/package-release.mjs` 聚合 bundle（见 conventions/packaging.md）。零自建宿主——自建 Electron 宿主 / web 壳 / `packages/*` 已退役，产品插件装进官方 dsh 宿主。
**Source**: feature/dsh-forge-p1-mvp TECH-001（tech-design §Architecture §Layer Placement / §Monorepo 工程规范）+ feature/dsh-forge-m2-pipeline（tech-design §Layer Placement，drift 修订：五工件 → 七工件 +path-key +plugin-forge）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Overview·§Layer Placement，drift 修订：七工件 → 八工件 拆双包）+ plugins-remediation-m1-legacy-retirement 阶段 B（旧双包退役，管线能力归位 `plugins/task-loop` / `plugins/spec` 聚合）+ plugins-remediation-m2b（path-key 退役归 `lib/path`；contracts 并入 `lib/api` 按域子路径）

### TECH-monorepo-006: 插件构建链单源（plugin-bundle）

**Requirement**: 根级 `plugins/*` 九插件的构建与离手门收敛为单源：根 `scripts/plugin-bundle.mjs` 一份共享脚本 + 每插件 `scripts/bundle.config.mjs` 配置（default export `{ id, host?, client?, selfCheck? }`，JS 可写逻辑）。共享脚本四个子命令，各插件入口命令保留（插件可移植性：收敛实现不收敛入口）：`build` = `node ../../scripts/plugin-bundle.mjs clean && tsc -b && … host && … client`；`prepack` = `node ../../scripts/plugin-bundle.mjs self-check`（均以插件目录为 cwd，相对路径 `../../scripts/plugin-bundle.mjs` 成立——九插件均在 `plugins/` 同一深度；或 `node scripts/plugin-bundle.mjs <cmd> plugins/<pkg>` 显式传相对路径）。可配置插件位（`plugins?:` 按名引用内置件 `decorators` / `inline-official` / `css-inline` / `cordis-exempt`，或配置自带 esbuild 插件对象）落 `scripts/plugin-bundle/plugins/*.mjs`。`selfCheck` 配置项承载原七份 self-containment 脚本的族差异：`audit`（auditDist 分支/allowMissing 等逐项显式表达）、`tarball`（--tarball 一站式审计）、`tarballCountAdditive`（违规计数含 dist 审计数）、`bundledClosure`（auditBundledClosure）——族差异经配置表达，共享脚本零按插件名分支。`clean` = clean-dist 收敛形。**TypeScript 取材口径**：装饰器降级（`decorators` 位）用 TypeScript 必须经*被构建插件* package.json 位 `createRequire` 解析（现 6.0.3，`@deepseek-ai/dsh-typert-generator` 依赖链；根 typescript 7.0.2 无全量 API 形状，从脚本自身位置解析会落到根版、降级即坏）；esbuild 同理按插件位解析。产物判据：dist 逐字节等价（脚本位置不进产物，探针已证）。
**Source**: plugins-remediation-m2c-isomorphic-convergence（spec §3.2 构建脚本收敛；探针 `.forge/probes/m2c-bundle-probe/`）

## 模块边界

### TECH-monorepo-002: 基础/业务二分与依赖铁律

**Requirement**: 子模块标注定位（基础 = 无 forge/知识业务语义的可复用机制；业务 = 领域语义载体；装配 = 无逻辑组装点）。三条铁律机械执行（oxlint no-restricted-imports + 零依赖扫描器，越界即 G0 红）：① 基础 ↛ 业务（含类型 re-export 转发）；② 业务 → 基础单向允许；③ 同级业务互禁（core 内 forge ↔ knowledge——oxlint no-restricted-imports 机械执行；web 内 views/ 间跨视图互禁——经 `zones/` 槽位与 `rpc/` 解耦）。改动判据：实现功能若「必须改基础子模块才能完成」→ 几乎必然是业务代码放错层；基础子模块只接受缺陷修复 / 性能 / 有 ≥2 消费方证据的新基础能力，此类改动在执行记录显式标注「基础变更」。
**Source**: feature/dsh-forge-p1-mvp TECH-002（tech-design §依赖铁律 / oxlint.config.ts）

### TECH-monorepo-003: 运行期边界

**Requirement**: ① 插件（client/ui 与 host 面）禁 import 包实现与官方包内部——仓内件只经 `lib/*` 基座（`@dsh-forge/lib-*`），官方机械只经公开 API（`lints/lint-imports.mjs` 机械执行，行尾 `// raw-import` 豁免须在执行记录说明理由）；② 插件对数据内核只依赖服务接口类型（faces.ts 结构化最小面，运行期 Cordis `inject` 解析，无实现级 import，插件可独立发版）；③ 插件域互斥——knowledge 插件 ↛ project/task-loop 插件实现（目录边界 + lint，跨插件协作走 ctx 服务键）；④ 插件之间互不 import 实现——协作一律走 ctx 服务键或 lib 契约。
**Source**: feature/dsh-forge-p1-mvp TECH-003（tech-design §包间协作规则 / lints/lint-imports.mjs）+ feature/dsh-forge-m2-pipeline（tech-design §提示词与技能资产，drift 修订：单插件 → 插件族）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §边界与依赖变化 1-2，drift 修订：+spec 包 + driver 白名单）+ plugins-remediation-m1-legacy-retirement 阶段 B（边界清单去旧双包，机械禁令以 lints/lint-imports.mjs 现值为准）

### TECH-monorepo-005: web 双入口零运行时共享（client bundle 自含）

**Requirement**: 各插件 `dist/client.js` 为自含 classic script bundle——插件树内任何方向 runtime import 共享模块都会破坏 classic script 形状（模块系统以 `<script>` 装载，语法错误 load 照常触发 → 「loaded without registering」装载报障）。跨插件值需求 = 字面量/纯函数镜像复制（各插件 `ui/components-mirror.tsx` 先例）+ pin 测试字面量同源对账；共享基元下沉 `lib/*`；type-only import 豁免（编译期擦除零图影响）；测试文件豁免（不入构建图）。机械面 = `scripts/plugin-bundle.mjs` self-check 自含性审计（构建/离手门）。
**Scope**: [CROSS]
**Source**: /learn entry 2026-10-11

## 修改落点

### TECH-monorepo-004: 修改落点速查（唯一落点）

**Requirement**: 每类改动有唯一落点——项目域（注册/发现面/工作区库句柄/迁移序列/派生目录）→ `plugins/project/host`；项目 UI（hero 面板/工作区拾取/目录流/概览 dock tabs/添加项目流程）→ `plugins/project/ui`；任务域动词/状态机/派发核心与循环驱动器/spawn 进程树守卫/事件日志 sink 与监听器/执行链 skills/任务循环工具族（含 dispatch_task）→ `plugins/task-loop`；规格域 tool（spec/goal/milestone/roadmap 族）/系统提示段/规格技能 → `plugins/spec`；知识解析/索引/召回/热度与知识 UI → `plugins/knowledge`；专家档案 → `plugins/expert-squad`；聚合装配正本（六插行 cordis.patch.yml + preset 子树技能实例）→ `plugins/forge`；契约与基元 → `lib/*` 按域子包（新通道/DTO → `lib/api`，schema 迁移 → `lib/db`）；插件 client 数据通道 → 各插件 client + `lib/api` 通道常量（三处一体：通道常量 + host 服务 + ui client，禁单侧私改）；新视图/新流程 → 对应插件 `ui/`；跨插件共享小件 → 本插件 `ui/components.tsx` + 其它插件 `ui/components-mirror.tsx` 副本同步。
**Source**: feature/dsh-forge-p1-mvp TECH-004（tech-design §修改落点速查）+ feature/dsh-forge-m2-pipeline（tech-design §Layer Placement，drift 修订：任务域/插件落点入表）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Layer Placement·§Integration Specs，drift 修订：M3 落点入表）+ plugins-remediation-m1-legacy-retirement 阶段 B（落点改指 `plugins/task-loop` / `plugins/spec`）+ plugins-remediation-m2b（contracts 落点改指 `lib/api` 按域子路径）
