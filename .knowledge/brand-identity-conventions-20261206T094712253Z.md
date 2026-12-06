---
title: 品牌标识规范：鲸游书海
summary: |-
  >-
    现行品牌「鲸游书海」全貌：鲸剪影 = 官方 FISH_LOGO_PATH 零拷贝；图标母版 whale-sea-mark.svg 三层结构；变体与禁用约定（currentColor、禁固定色值/深色方块底）；hero 空态插画消费位 = plugins/project/ui/hero（沉底 85% + 暗色 filter 口径）；应用图标 build/icon.*（80% 网格内缩 + bluish #4176e6、确定性栅格化管线）；品牌行/对话区背景/图标接线消费面随自建壳退役（资产存档不删）；历任标识与用户裁决日期锚。
keywords:
  - 品牌
  - 鲸游书海
  - fish-logo-path
  - 应用图标
  - 生成器
id: brand-identity-conventions
status: unconfirmed
version_ts: '2026-12-06T09:47:12.253Z'
updated: '2026-12-06T09:47:12.253Z'
type: decisions
supersedes: '2026-11-05T15:08:57.158Z'
---
# dsh-forge 品牌标识

> 正本 = docs/brand/README.md（历史类叙事完整档在正本，本条目为机制要点）。

## 前任：知识就是力量（fix-15，2026-10-03 – 2026-10-04——历史档）

翻开的书（知识）托举一道自书脊升起的闪电（力量）；母版 dsh-forge-mark.svg（24×24，历史档保留不删）；用色单一 `currentColor` 随官方令牌适配明暗，杜绝固定黑块；闪电为视觉主体（全不透明），书页为基底（降透明度）。

## 变体与使用约定

| 场景 | 用法 |
|---|---|
| 侧栏品牌行 / rail | 内联 SVG，`color: var(--dsw-alias-label-primary)`（或 bluish 强调色，执行裁决） |
| 需要强调色时 | 外层容器设 `color: var(--dsw-alias-brand-primary)`（仅描形，不做填充底） |
| 禁用 | 禁止固定色值 / 禁止深色填充方块底（黑色图片问题的根因） |

## 现行：鲸游书海（2026-10-04 v2 图标 / v3 背景，fix-38 接入）

**v2（现行）——鲸 = 原生 dsh 官方几何**：鲸剪影直接取 `@deepseek-ai/dsh-client-ui-primitives` 的 `FISH_LOGO_PATH`（官方 hero HeroFish 同源，viewBox 23.16×17.04，几何零改动仅缩放平移）——品牌血缘直承官方 dsh。

- 图标母版：whale-sea-mark.svg（24×24，currentColor 三层：官方鲸剪影 ×0.62 / 双层书页浪 .88+.6 / 闪电喷泉；16px 可辨锚 = 鲸尾卷 + 闪电）。
- 图标消费位：品牌行消费面随自建壳退役——母版与变体约定保留（现役消费见 hero 插画）；品牌名 `dsh-forge` 字标不变。
- 对话面板背景：whale-sea-conversation-bg.svg（v3——133 本四形混排书海 + 原生鲸 ×14 破浪）；**消费退役（2026-10-06 用户裁决改统，历史档）**——对话区统一背景层随自建壳退役，资产与生成器存档不删。
- hero 空态插画：whale-book-sea-bg.svg（960×540 完整叙事）；应用内消费 = `plugins/project/ui/hero/HeroEmpty.tsx` 件内 `<img src="/brand/whale-hero-bg.svg">`（母版零改拷贝），样式承载 `plugins/project/ui/hero/hero.css` `.dswf-hero-bg`（沉底 85% 高 + 顶部遮罩渐隐 26% + pointer-events:none）；暗色 = 单资产 CSS filter（`brightness(1.35) saturate(.85)`，`body[data-ds-dark-theme]`）。
- 应用图标（fix-45）：`build/icon.svg`（派生母本）+ icon.png（512）+ icon.ico（多尺寸 PNG 帧）——位图一次生成入仓，打包管线零在线栅格化。派生口径两自由度：构图 = mark 三层原样整体缩放，80% 网格内缩 + bbox 中心对齐；定色 = bluish 强调 **#4176e6**（`dsw-static-deepseek-500` = 官方 `--dsw-alias-link` 亮档实值）单色透明底（2026-10-13 自墨色 #22314a 提亮回退）。生成器经 tmp-ui-review（页面内 canvas 出帧——capturePage 透明窗截帧在 Windows 混入窗后内容 + 母本注释含 ASCII `--` 致 img 拒载，双坑实证；双渲染 byte 相等 + sha256 复跑一致自证确定性）。接线：窗口/exe 图标接线随自建安装包管线退役——母本与位图留仓作为品牌图标正本；不做面：macOS .icns / Linux / 多主题动态图标。
- v1（自绘鲸剪影）已被 v2 替换——官方几何优先，自绘形态退役不存档。

## 历史

- 2026-10-03：fix-15 设计替换（透明底 + currentColor）
- 2026-10-04：「鲸游书海」v1 自绘鲸 → v2 官方 FISH_LOGO_PATH 鲸 → v3 背景收紧——同日走查人裁决采纳；fix-38 接入升现行
- 2026-10-05：fix-45 应用图标
- 2026-10-06：hero 插画入产品 hero 面板；同日二次裁决对话区背景改统（该消费层后随自建壳退役）
- 2026-10-13：应用图标提亮 bluish #4176e6 三件重生成，结构 pin 同步

> 注：旧文 apps/web 消费路径（ForgeBrand.tsx、brand.css `[data-conversation-content]::after`、workbench.css、apps/host window/icon.ts、electron-builder win.icon/nsis 接线）已随自建壳与安装包管线退役——现行消费位见上文 hero 插画与存档注记（host-and-packages-retirement）。
