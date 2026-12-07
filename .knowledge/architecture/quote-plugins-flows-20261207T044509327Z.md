---
title: 划选引用与替身输入插件核心流程与验收
summary: >-
  划选引用全链时序（scope 过滤→Menu→tailSpan
  span-CAS→bail→surfaceOnReference）；替身四态状态机（S0/S1/S2/C，30s
  空闲收球、流式固定）；可见性门控与引用自动展开（合取判据、浮现态不豁免）；发送链序列化（快照优先/最小块回退永不抛错、分隔规范）；构建生效流程 = 仓级
  plugin-bundle.mjs 构建 + 官方宿主 plugin-manager 安装通道；验收分层矩阵 + 质量门（e2e = pnpm
  test:e2e:bundle）+ 新增功能四步清单。
keywords:
  - 划选引用
  - 状态机
  - 序列化
  - span-cas
  - e2e
id: quote-plugins-flows
status: unconfirmed
version_ts: '2026-12-07T04:45:09.327Z'
updated: '2026-12-07T04:45:09.327Z'
type: conventions
supersedes: '2026-12-06T09:46:20.632Z'
---
# quote-reference 与 super-composer 插件核心流程与验收

> 位置：docs/architecture/quote-plugins-flows.md · 对象：`plugins/quote-reference`、`plugins/super-composer`
> 维护约定：插件交互流程、序列化格式、构建装载链或验收分层变化时同步本文档。

两个插件构成「划选引用 → 替身呈现 → 发送」一条链：quote-reference（文档/会话消息划选文本 → 浮出菜单「添加到对话」→ 引用 chip 落 composer 草稿）；super-composer（composer 替身：悬浮球/卡片/全屏对话视图，与官方主 composer 同草稿机、同数据渠道）。

## 1. 划选引用：菜单浮现 → 添加到对话

选区来源两种（`source={filepath}` 文档 / `source=currentSessionMsg/{seq}` 会话消息），同一插入机制。时序：mouseup → extractSelection（scope 过滤）→ resolveSelectionSource → primitives Menu 弹层 → 点击后 activeSessionIdOf 活跃锚 → offerSelection（uuid + 摘要 + 全文 + source）→ tail span-CAS 构造 → `bail('slash/input-insert-reference', {reference, span})`（草稿唯一写者通道）→ applied 确认 → surfaceOnReference 反馈 → 聚焦对应面并清选区。

要点：监听域 = `resolveSelectionScope()` 声明清单（空清单零固定税）；弹层复用官方 primitives Menu（portal）；span-CAS 须用 occurrences 反推 detect 长度（否则草稿含 chip 后 bail 拒绝、静默 no-op）；跨包组合经 cordis 读 `superComposer` 服务，缺席 fail-soft 不影响组合树。

## 2. super-composer 替身状态机（S0/S1/S2/C）

四态由纯函数 `derivePhase` 派生：折叠 = C；展开 ∧ 有消息 = S2；active（有 chip ∨ 草稿非空 ∨ 有消息）= S1；否则 S0。转移：点球（无未读）→ S0 /（有未读）直达 S2；S0→S1 输入草稿/写入 chip/收到消息；S1⇄S2 标题栏热区展开/Esc 收起；「—」/Esc/空闲收球回 C。空闲收球 = 30s 四条件空闲（无流式 ∧ 无草稿 ∧ 无焦点 ∧ 无 hover）→ 3s 预告 → 收球；流式进行中一切自动收起禁用；球面信号复用官方组件词汇（StateDot / warning 圆点）；标题栏显示当前会话 title（官方 `sessions.list` 口径，订阅实时更新）。

### 2.1 可见性门控与引用自动展开

替身显示 = 合取门（缺一即隐藏）：全屏呈现（tracker 正门 = 官方 tabInfo hook `sidebar.fullscreen`；兜底 = DOM 标记 `[data-sidebar-right-panel="fullscreen"]`）∧ 文档活动（dockkit 布局面在场时可见 content 内有文档体锚——`[data-textpreview-url]` / `[data-document-preview]` / `[data-dswf-doc-panel]`；布局面缺席 = 判据未知，降级不收窄）。感知面缺席（undefined）一律不显示，不恒真放行；两 tracker 以 MutationObserver 驱动重算，仅值变化广播。插入 applied=true 后：合取不满足 → 静默不展开（chip 仍写入官方草稿）；已展开 → 不动作；收起 → surfaceState = card 展开。**关键裁决：浮现态不豁免任何门控**——退出全屏或离开文档页一律隐藏；chip 数据始终落官方 composer，门控只决定显不显示。

### 2.2 高度行为

卡片高度随内容逐块递进；上限 = `100dvh − 24px − 标题栏高 − 100px`（`GROW_RESERVE_PX`）。

## 3. 发送链：草稿 → chip 序列化 → 会话消息

草稿单一事实源 = 官方 `conversation.input.for(actx)` InputState 快照店；替身数据面 = 该 facade 镜像投影 + 同一 eventSource 订阅，单订阅后分发，无第二份数据面。发送期逐 chip 调 quote codec.serialize：快照优先（`<quote id source>全文</quote>` 结构化块），快照缺失（会话重启回放等）→ 最小块回退（摘要兜底）——永不抛错阻断发送。

要点：chip 在草稿明文投影为 `〔引用：摘要〕` token（与官方 file chip 形状集零交集）；`source` 属性单源（doc → 文件相对路径；sessionMsg → `currentSessionMsg/{seq}`；字段缺席回退 legacy，全缺不出属性）；分隔规范 = serialize 输出 `\n\n` 前后包裹 + quote-reference client 对 conversation 服务 `sendSession` 方法 wrap（AGENTS §1.1 合法缝）把连续 ≥3 换行收敛为恰一空行；quote source 经 `registerSource` 挂官方 `inputTriggers` 注册表（晚序 provide 有界重试直至生效，重复注册视同成功）。

## 4. 构建与生效流程

```
plugins/*/pnpm build（tsc -b + 仓级 scripts/plugin-bundle.mjs）→ dist/client.js 自注册 CJS bundle
→ plugin-manager 安装进官方宿主（安装源 = 打包产物目录）
→ 官方模块系统装载 classic script → cordis 组合调用 apply
→ quote-reference：挂选区菜单 + registerSource 入 trigger 注册表
→ super-composer：挂替身 + provide superComposer 服务 + 工厂桥
```

- **rev 缓存戳**：替身把构建版本戳渲染为 `data-dscf-rev` 属性，供真机核对当前 bundle。
- **inject 声明**：装载序声明在插件 `package.json` 的 `dsh.client` 清单；provide 仍可能晚于 apply，接线一律走 `ctx.inject(['sessions'])` 兜底 + 有界轮询补挂。
- **版本纪律**（AGENTS §5.2）：修 bug → patch +1；功能升级 → minor +1；bump 与对应改动同一提交落。

> 注：旧「apps/web vite 构建期原样发射 `*-client.js` + main.ts steering 行双真源断言 + 宿主资产白名单」装配链已随 apps/web 壳退役——装载改经官方宿主 plugin-manager 安装通道，构建收敛仓级 `scripts/plugin-bundle.mjs` 单源；quote-reference 已迁至根级 `plugins/quote-reference`。

## 5. 验收流程

分层矩阵（通用分层正本见 docs/conventions/testing/core.md，插件层不另设规矩）：

| 层 | 位置与工具 | 覆盖面 |
|---|---|---|
| 单测 | `plugins/*/src` 与 `tests/` 下 `*.test.ts`，vitest + happy-dom | 纯模型（scope / quote-source / 状态机派生 / 门控合取 / span-CAS / 序列化）+ 组件级 |
| 契约 | `tests/client-bundle.test.ts`（classic script 形态 pin）；e2e/support rpc 助手 | bundle 自含形状、跨包服务切片形状 |
| 真机 e2e | `tests/forge/bundle-*` 五套件，`pnpm test:e2e:bundle`（Playwright 基座，经自带 harness 起隔离宿主，`FORGE_COMBO_E2E=1` 门控——缺环境门整组 skip） | 状态机流转、聚焦互斥、草稿双向同步、渐进增长、引用浮现、球面信号 |
| 真机走查取证 | `.forge/docs/proposals/super-composer/walkthrough/` 归档（留盘不进 git） | 官方实机形态逐位对照截图 |

### 5.1 质量门（run-once）

compile = `pnpm lint:types`；lint = oxlint --fix 后 `pnpm lint:ox`；test = vitest run 受影响文件（不跑全局）；e2e = `pnpm test:e2e:bundle`（`tests/forge/bundle-*`，环境门 `FORGE_COMBO_E2E=1`）。e2e 纪律（AGENTS §1.8）：套件自带 harness 起隔离宿主（隔离 home + manifest 版本双校验内置）；缺环境门时套件是 skip 而非失败，简报须要求回报「实际执行数」，零执行不算通过；断言锚用稳定 data 属性（`data-dscf-*` 等），不断视觉坐标。

### 5.2 新增功能验收清单

1. 必跑门：compile + lint + 受影响单测，一次修全后复跑；bundle 形态或跨包服务切片改动补契约测试。
2. 真机取证时机：交互行为类改动单测/契约全绿后仍需真机 e2e 或走查取证——fake 全绿不算交付（AGENTS §1.4）。
3. 版本戳复验纪律：真机验证前核对替身 `data-dscf-rev` 与本次构建戳一致——rev 不对先修装载链再判行为。
4. 提交纪律：插件版本随改动 bump 且同一提交；走查截图不进 git，归档 walkthrough 目录并在提交说明引用相对路径。
