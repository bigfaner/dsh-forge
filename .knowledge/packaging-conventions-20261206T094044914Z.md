---
title: 打包与安装资源约定
summary: |-
  >-
    插件交付三条约定：聚合 bundle 发布流水线（package-release.mjs——freshness 编译门、相对 file: 依赖闭包、发布树字段自检、WYSIWYG 铁律）；单插件构建离手门（plugin-bundle.mjs 单源 + prepack self-check，client bundle 必须 CJS 自注册）；安装通道（安装源 = 打包产物目录、dsh plugin-manager、test-host.mjs 隔离 DSH_HOME 真机验证、manifest 版本双校验）——零自建宿主，自建 Electron 安装包管线已退役。
keywords:
  - packaging
  - installer
  - plugin-bundle
  - release
  - wysiwyg
id: packaging-conventions
status: unconfirmed
version_ts: '2026-12-06T09:40:44.914Z'
updated: '2026-12-06T09:40:44.914Z'
type: facts
supersedes: '2026-11-05T14:45:04.584Z'
---
# 打包与安装资源

> 插件交付约定：聚合 bundle 打包管线、单插件构建离手门、真机安装通道。正本 = docs/conventions/packaging.md。

## 打包管线

### TECH-packaging-001: 聚合 bundle 发布流水线（scripts/package-release.mjs）

**Requirement**: 交付物 = forge 聚合 bundle（`plugins/forge` 壳 + 五件成员全闭包内嵌）。打包走 `node scripts/package-release.mjs`：freshness 自动编译门（逐件 run-once 编译 + 代际双校验）→ 组装发布树（六包共置，forge 依赖改写为相对 `file:./members/<pkg>`）→ manifest 版本清单 + 一致性机检 → 发布树字段自检（对发布树副本逐包 patch 路径解析 + `dsh.client` 文件存在性检查，出树前堵拷贝遗漏）→ tgz 归档。交付目录 `release/forge-bundle/<版本>/bundle/` 自包含（任意复制/搬移/install 均 self-contained）。**WYSIWYG 铁律**（用户裁定 2026-11-22）：交付 `cordis.patch.yml` = forge 正本逐字节原样，打包脚本零改写（只读恒等校验）。
**Scope**: [CROSS]

## 单插件构建离手门

### TECH-packaging-002: 插件构建与自检单源（scripts/plugin-bundle.mjs）

**Requirement**: 根级 `plugins/*` 各插件的构建与离手门收敛单源：共享脚本 + 每插件 `scripts/bundle.config.mjs` 配置。client bundle 必须 CJS 自注册（esm 产物 classic script 装载即语法错误 →「loaded without registering」）；`prepack` = self-check 离手门（自含性审计）。细节正本见 `docs/conventions/monorepo-structure.md` TECH-monorepo-006。
**Scope**: [CROSS]

## 安装通道

### TECH-packaging-003: 安装源 = 打包产物目录（dsh plugin-manager）

**Requirement**: 产品插件经 dsh plugin-manager 安装进官方宿主；**安装源 = 打包产物目录**（本工具出包目录），tgz 仅归档（tgz 安装通道当前不可用）。真机验证 = `node scripts/test-host.mjs up`（收尾 `down`/`status`）起的隔离 dsh web：DSH_HOME 隔离数据目录，每 worktree 一个、保持运行、各任务复用；被测对象 = 最新打包版本，安装后 manifest 版本双校验才采证据。零自建宿主——自建 Electron 安装包管线（staging 容器 / NSIS / profile 物化）已退役。
**Scope**: [CROSS]
