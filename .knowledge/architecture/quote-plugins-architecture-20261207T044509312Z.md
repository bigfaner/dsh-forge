---
title: 划选引用与替身输入插件架构
summary: >-
  双面包装载范式（空载 host + 自注册 CJS client bundle + dsh.client.inject 清单）；装配链 =
  plugin-manager 安装通道进官方宿主 + 官方模块系统 classic script 装载；client bundle 构建单源 = 仓级
  scripts/plugin-bundle.mjs；quote-reference 迁至 plugins/，单 react
  实例红线（PLATFORM_MODULES 外部化/Lexical 内联）；引用插入正门链路（span-CAS + bail）；super-composer
  数据架构（官方草稿单一事实源 + 可见性门控）；跨包协作 = cordis 具名服务 superComposer。
keywords:
  - quote-reference
  - super-composer
  - client-bundle
  - 草稿单一事实源
id: quote-plugins-architecture
status: unconfirmed
version_ts: '2026-12-07T04:45:09.312Z'
updated: '2026-12-07T04:45:09.312Z'
type: conventions
supersedes: '2026-12-06T09:46:20.622Z'
---
# quote-reference 与 super-composer 插件架构

> 位置：docs/architecture/quote-plugins-architecture.md · 对象：`plugins/quote-reference`、`plugins/super-composer`
> 本文回答三个问题：两个插件包怎么构建与装载？各自内部模块怎么组织？与宿主（官方 cordis 组合树 + 官方 web 壳）通过哪些接口点交互？文内相对路径除标注外均相对 `plugins/`。

## 0. 一句话心智模型

两个插件都是**纯 client 插件**：node 半（`src/index.ts`）为空载 host 入口（loader 只认 default 导出的最小 Plugin），功能全部落在浏览器半（`src/client/`），以自注册 CJS bundle 经官方 `__ModuleLoader__` classic script 装载进 cordis 组合树。两者对官方机械**只插孔、不改制**：引用插入走官方 scoped bail 事件正门、草稿单一事实源 = 官方 `conversation.input.for` 数据面、替身可见性只是数据层之上的投影门控——数据与呈现严格分层。

## 1. 插件包结构与构建

### 1.1 双面包装载范式（两包同构）

| 面 | 产物 | 装载方式 |
|---|---|---|
| host（node 半） | `dist/index.js`（空载） | cordis.patch.yml 组合行单行插入本包，零 host 行为（空载合法） |
| client（浏览器半） | `dist/client.js`（自注册 CJS bundle） | `dsh.client.platform=web` 由 modules 行扫描进注册清单，classic `<script>` 装载 |

- `cordis.patch.yml`：insert 单行 `{id, name}`（两包各一份，同构）。
- `package.json` 的 `dsh.client.inject` 清单声明装配期注入边：quote-reference = session-controller + ui-conversation + ui-input-trigger 三项；super-composer 额外 + ui-sidebar-right 四项。装载序落在所列官方插件之后。
- 版本锚（`PROVENANCE.md`）：quote-reference 0.1.1、super-composer 0.2.6；super-composer 的 `ui/official-input/PROVENANCE.md` 记录复制件版本锚——官方 ui-conversation client @ 0.2.0-rc.2 @ f059f01ce3（漂移责任自担、升级人工 re-copy）。

### 1.2 client bundle 构建（super-composer = 仓级 `scripts/plugin-bundle.mjs` 单源）

super-composer 的 client bundle 经仓级共享脚本 `scripts/plugin-bundle.mjs client` 构建（esbuild 一次构建：tsc -b 产物 dist/client/index.js → dist/client.js，format:"cjs"，banner/footer 包一层 `window.__ModuleLoader__.load({ id, factory })` 注册头；配置源 = `scripts/bundle.config.mjs`）。铁律：

- **必须 CJS 自注册**：esm 产物 classic script 语法错误 →「loaded without registering」→ boot 失败。
- **PLATFORM_MODULES 外部化**：react 族 + `@deepseek-ai/dsh-client-ui-primitives` 全部 external（bundle.config external 清单），require 落壳层冻结种子表单例——内联第二份 react 即 Invalid hook call 红线。
- **Lexical 差异**：super-composer 的 Lexical 家族不外置（官方种子表无 lexical，外置即真机 require 缺席）；复制件 editor 全链自洽同一内联副本。
- super-composer 专属 css-modules 插件：官方复制件 `.module.css` 转译为类名恒等映射 + 选择器作用域化 `[data-dscf-official-input]` + 原文推入收集器（plugin-bundle 内置 css-inline 插件位承载）。

## 2. 装配链路（包 → 官方宿主 → 官方模块系统）

```
构建：plugins/*/pnpm build（tsc -b + plugin-bundle.mjs）→ dist/client.js 自注册 CJS bundle
安装与装载：plugin-manager 安装进官方宿主（安装源 = 打包产物目录）
  → 官方模块系统装载 classic script（按 package.json dsh.client 清单）
  → __ModuleLoader__.load(id, factory) 物化 module.exports
  → cordis 组合调用 apply（function 或 {apply} 对象）
```

- **装载正门契约**：materialize 后的 `module.exports` 本身必须是 cordis 插件面；apply 必须返回 `undefined`（返回非空对象被当 effect 消费 →「Invalid effect」→ entry failed → 整页 boot 失败）。

> 注：旧装配链（apps/web vite 构建期原样发射 `*-client.js`、main.ts steering 行与包清单双真源 vite 断言、宿主资产白名单、各包自持 `scripts/bundle-client.mjs`）已随 apps/web 壳退役——装载改经官方宿主 plugin-manager 安装通道，构建收敛仓级 `scripts/plugin-bundle.mjs` 单源，quote-reference 已迁至根级 `plugins/quote-reference`。

## 3. quote-reference：选区 → 引用 chip

- **装配兜底**：真机 sessions provide 晚于本包 apply——走官方 `ctx.inject(['sessions'])` 注入回调；服务读取 scope 优先、ctx 兜底、每操作时点惰性解析。
- **选区合法性**（`scope.ts`）：监听域 = `[data-dockkit-pane]` / `[data-dockkit-float]` / `[data-chat-flow]`；排除集 = 折叠选区、编辑域、浮层自身；空清单 = 静默不挂监听（零固定税）。
- **来源语义**：文档预览域选区 → `{sourceType:'doc', sourcePath}`；chat flow 选区 → `{sourceType:'sessionMsg', sourceSeq}`；序列化落 `<quote id source>` 属性。
- **插入正门**：`sessions.binding(id)` → `conversation.input.for(actx)` 快照 → `tailSpanOf`（occurrences 反推 detect 坐标，防 span 越界被 bail 拒绝）→ `ctx.bail('slash/input-insert-reference', {reference, span})`；bail 返回值漂移做快照级复核——单写者，不直改 editor 内部 API。
- **序列化永不抛错**：快照优先（结构化块），缺失回落最小 quote 块（uuid 锚 + 摘要兜底）。
- **全屏聚焦/浮现反馈**：点击时点惰性读 cordis 具名服务 `superComposer`（focusFullscreenInput / surfaceOnReference，best effort）。
- **样式生命周期**：bundle 顶层同步注入——官方 modules claimStyles 打 `data-plugin` 标，停用随卸载移除。

## 4. super-composer：替身 composer（悬浮球 / 卡片 / 全屏对话三态）

- **cordis 具名服务 `superComposer`**：focusFullscreenInput（复制件输入锚在场则聚焦返 true）+ surfaceOnReference（插入成功浮现反馈）——跨包消费全走服务读取。
- **slots 工厂桥**（`factory-bridge.tsx`）：官方 slots 工厂注册表 `conversation.content`；S2 是独立 React root，直渲工厂断官方 React context——唯一合法通道 = 官方树内 `shell.overlay` 槽注册桥入口组件，持 renderer 交付的 `renderFactorySlot` 经 `createPortal` 把工厂 occurrence 渲进替身宿主锚 `[data-dscf-factory-host]`。
- **SessionInput 数据面**（`data-face.ts`）：同一 facade——替身与主 composer 共草稿机；回写全走官方动词（引用 = bail insert-reference + span-CAS；chip 保持文本 = bail insert-text；整稿 = setDraft；发送 = submit）；mention 菜单全在官方 InputTriggerService controller；历史分页经 `binding.session.loadOlder`（防重入锁 + 20 页上界）。
- **ISidebarRight 全屏切换**：`sidebarRight.commandTarget() + toggleFullscreen(target)`——与 chrome 按钮同径。
- **S2 卸载 root 修复**：官方 InputBar 副本卸载把 shell editor root 置 null——FactoryChatView unmount 信号有界重试（0/100/300ms）以官方 `SessionInputShell.editor.setRootElement` 正门重绑。
- **数据架构（草稿单一事实源）**：官方 `conversation.input.for` InputState 快照店为唯一权威；替身 chip 行、复制件 editor 文本都是投影；本地编辑回写走官方动词正门；`surfaceGateOk`（全屏呈现 ∧ 文档活动，感知面缺席 = 不显示，不降级恒真）只控制替身渲染与否，永不承载数据职责；`tailSpanOf` 保证 span-CAS 落在官方 span-map 契约平面。

## 5. 关键结论

1. 双面包装载范式是两插件的公共骨架：空载 host + 自注册 CJS client bundle + `dsh.client.inject` 清单 + cordis.patch.yml 单行插入；装配走 plugin-manager 安装通道（安装源 = 打包产物目录）进官方宿主，client bundle 经官方 `__ModuleLoader__` classic script 装载。
2. 单 react 实例红线由 PLATFORM_MODULES 外部化承担；Lexical 因官方种子表缺席而内联；官方复制件以 PROVENANCE.md 版本锚承担漂移责任。
3. 引用插入是单写者正门链路：选区过滤 → primitives Menu → bail insert-reference + tailSpanOf span-CAS；序列化永不抛错。
4. super-composer 数据与呈现严格分层：草稿单一事实源 = 官方 `conversation.input.for`；`surfaceGateOk` 永不承载数据职责。
5. 跨插件协作走 cordis 具名服务 `superComposer`，S2 态走官方 slots 工厂桥，退全屏走官方 ISidebarRight 同径——零平行注入机制。
