---
title: 预设装配约定
summary: |-
  >-
    预设装配正本 = plugins/forge/cordis.patch.yml（聚合六插行 + preset-forge/preset-headhunter 双 preset 子树）；预设行 = 上游 standard 全量镜像（config 全集缺即 broken）；镜像行契约 pin（G1-19）与 WYSIWYG 交付铁律；历史注：旧包 plugin-forge/spec 增量行与占位符已退场，apps/host profile 物化形态随自建宿主退役。
keywords:
  - preset
  - profile
  - forge
  - 聚合包
  - wysiwyg
id: preset-assembly-conventions
status: unconfirmed
version_ts: '2026-12-06T09:41:50.512Z'
updated: '2026-12-06T09:41:50.512Z'
type: conventions
supersedes: '2026-11-05T14:41:09.713Z'
---
# 预设装配约定

> 宿主 profile 预设装配形态：聚合包 preset 子树、镜像行契约 pin、WYSIWYG 交付纪律。正本 = docs/conventions/preset-assembly.md。

## 装配与物化

### TECH-preset-001: 预设装配形态（聚合包正本 + 行所有权分叉）

**Requirement**: 预设装配正本 = `plugins/forge/cordis.patch.yml`（聚合六插行 + preset-forge / preset-headhunter 双 preset 子树技能实例）；预设行 = 上游 standard 全量镜像（**config 全集**——缺必填 config → schema 拒 → 整预设 broken 不上菜单，spike 教训）+ persona（只谈作风不谈角色与工具禁令）；契约 pin = 预设 standard 基础行 ↔ 上游 standard.patch.yml 机械 diff 一致（G1-19）；交付纪律 = 交付 `cordis.patch.yml` 与正本逐字节原样，打包脚本零改写（WYSIWYG 铁律——见 packaging.md TECH-packaging-001）。
**历史注**: M3–M5 期预设曾携带 plugin-forge / plugin-forge-spec 增量行与 `{{plugin-forge-bindings}}` 占位符（行内行须携带与全局行同值 config 的单源纪律——fix-1/drift #9）；旧包退役后该两行与占位符已随预设底稿一并退场。旧 apps/host profile 物化形态（renderBootOverlay 每启注行 / customSkillDirs 绝对路径物化 / packaged-dev 双形态路径）随自建宿主退役——预设行现经官方宿主 profile 装载。
