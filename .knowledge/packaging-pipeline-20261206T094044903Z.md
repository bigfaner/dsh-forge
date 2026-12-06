---
title: 打包流程：插件集合交付与官方宿主安装通道
summary: |-
  >-
    交付物 = 插件集合（forge 聚合 bundle + 成员插件）装进官方 dsh 宿主，零自建宿主（自建 Electron 安装包管线已退役）；命令链（package-release.mjs 聚合流水线 / plugin-bundle.mjs 单插件构建 / test-host.mjs 真机验证宿主）；bundle 交付目录结构（自包含 file: 相对依赖）；安装源 = 打包产物目录（tgz 仅归档）；manifest 版本双校验与 DSH_HOME 隔离；关键约束速查（WYSIWYG / CJS 自注册 / 字段自检 / node:sqlite）。
keywords:
  - packaging
  - bundle
  - plugin-manager
  - test-host
  - 发布
id: packaging-pipeline
status: unconfirmed
version_ts: '2026-12-06T09:40:44.903Z'
updated: '2026-12-06T09:40:44.903Z'
type: facts
supersedes: '2026-11-05T14:55:54.505Z'
---
# dsh-forge 打包与安装通道（插件交付全景）

> 位置：docs/architecture/packaging-pipeline.md · 正本同步基准：apps/ 与 packages/ 退役后 HEAD（host-and-packages-retirement）
> 维护约定：**改打包管线 / 安装通道 / 真机验证方式时同步本文档**；约定级 Requirement 见 docs/conventions/packaging.md。
> 本文回答三个问题：交付物是什么、怎么打出来、装到哪怎么跑起来。

## 0. 一句话心智模型

dsh-forge 的交付物是**插件集合**（`plugins/forge` 聚合包 + 成员插件），装进**官方 dsh 宿主**——本项目零自建宿主（自建 Electron 安装包管线已退役）。打包 = `scripts/package-release.mjs` 聚合流水线出 forge bundle 交付目录 + tgz；安装 = dsh plugin-manager；真机验证 = `scripts/test-host.mjs` 起的隔离 dsh web。

## 1. 命令链

```
node scripts/package-release.mjs          聚合发布流水线
 ├─ freshness 自动编译门                   逐件 run-once 编译五件 + forge + 代际双校验
 ├─ 组装发布树（六包共置）+ forge 依赖改写  相对 file: 归一 + manifest 版本清单
 ├─ 发布树字段自检                         逐包 patch 路径解析 + dsh.client 文件存在性
 └─ tgz 归档                              forge-bundle-<版本>.tgz

node scripts/plugin-bundle.mjs <cmd> plugins/<pkg>   单插件构建 / self-check（离手门）
node scripts/test-host.mjs up / down / status        真机验证宿主（隔离 DSH_HOME）
```

## 2. 交付物结构

```
release/forge-bundle/<版本>/
  bundle/                       自包含 bundle 交付目录（主通道安装物）
    package.json                forge 壳（六插行 patch + 五件 file: 依赖闭包）
    cordis.patch.yml            forge 正本逐字节原样（打包脚本零改写——WYSIWYG 铁律）
    members/<pkg>               五件成员全闭包内嵌
  forge-bundle-<版本>.tgz       归档形态（安装通道当前只认打包产物目录，tgz 仅归档）
```

- bundle 交付目录按 npm 包布局自包含：forge 依赖 = `file:./members/<pkg>` 相对路径，任意复制/搬移/install 均 self-contained。
- solo 变体（`solo/forge`）：剥离相对 file: 依赖的单件安装物（五件自带插行语义在五件侧）。

## 3. 真机验证通道

- **安装源 = 打包产物目录**（本工具出包目录），经 dsh plugin-manager 安装进官方宿主；tgz 仅归档（tgz 安装通道当前不可用）。
- 被测对象 = 最新打包版本：安装后 manifest 版本双校验（manifest + 服务面 bundle 特有标记）才采证据。
- 测试宿主隔离数据目录（DSH_HOME），每个 worktree 一个、保持运行、各任务复用；`.forge/tmp/test-host/` 子树豁免「用完即清」，清理前先 `down`。

## 4. 关键约束速查

| 约束 | 处置 |
|---|---|
| 打包脚本不得改写 cordis.patch.yml | 正本逐字节原样 + 只读恒等校验（WYSIWYG 铁律，用户裁定 2026-11-22） |
| 插件 client bundle 必须 CJS 自注册 | `scripts/plugin-bundle.mjs` 单源构建 + `prepack` self-check 离手门 |
| 出树前堵拷贝遗漏 | 发布树字段自检（patch 路径解析 + dsh.client 文件存在性） |
| 持久层零原生依赖 | node:sqlite（内置模块）——bundle 闭包无 node-gyp 传递 |
| 出包/取证前查同象坑 | 先检索知识库；失败保留完整错误输出再归因，不按偶发重跑 |

> 历史注：自建 Electron 安装包管线（staging 自足运行时容器 / assemble-installer-resources / NSIS / PRODUCT_PLUGINS 意图开关与闭包推导 / profile.dev–profile.install 双形态 / dist:check）已随 apps/ 退役——旧版本文档描述的该管线仅存历史档。
