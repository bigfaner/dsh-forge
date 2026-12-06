---
title: "预设装配约定"
domains: [preset, profile, boot-overlay, bindings, hero]
---

# 预设装配约定

> 宿主 profile 预设装配形态：双预设底稿、boot overlay 物化纪律、行所有权分叉、镜像行契约 pin。

## 装配与物化

### TECH-preset-001: 预设装配形态（boot overlay 物化 + 行所有权分叉）

**Requirement**: 预设装配正本 = `plugins/forge/cordis.patch.yml`（聚合六插行 + preset-forge / preset-headhunter 双 preset 子树技能实例）；预设行 = 上游 standard 全量镜像（**config 全集**——缺必填 config → schema 拒 → 整预设 broken 不上菜单，spike 教训）+ persona（只谈作风不谈角色与工具禁令）；契约 pin = 预设 standard 基础行 ↔ 上游 standard.patch.yml 机械 diff 一致（G1-19）；交付纪律 = 交付 `cordis.patch.yml` 与正本逐字节原样，打包脚本零改写（WYSIWYG 铁律——见 [packaging.md](packaging.md) TECH-packaging-001）。
**历史注**: M3–M5 期预设曾携带 plugin-forge / plugin-forge-spec 增量行与 `{{plugin-forge-bindings}}` 占位符（行内行须携带与全局行同值 config 的单源纪律——fix-1/drift #9）；旧包退役后该两行与占位符已随预设底稿一并退场。
**Source**: feature/dsh-forge-m3-bootstrap-presets TECH-004（tech-design §Interface 5·图 1·§边界与依赖变化 3）+ plugins-remediation-m1-legacy-retirement 阶段 B（预设组合 = `plugins/forge` 聚合包及成员；旧双包行与技能目录占位符退场）
