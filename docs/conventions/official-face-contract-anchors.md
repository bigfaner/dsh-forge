# 契约锚台账（official-face contract anchors）

对官方 dsh 包机械面的结构镜像消费登记表：凡本仓以「结构同型窄接口」消费官方包字段/方法（无
类型化 import、镜像判据）者，在此登记判据源、消费点、退化行为与锚定测试——官方包升级漂移时
按本台账可检（判据源消失 = 消费点退化径触发，必须有诊断留痕，AGENTS §7 零静默）。

```mermaid
flowchart LR
  A[官方包升级漂移<br/>字段/形状变化] --> B{契约锚台账登记?}
  B -- 已登记 --> C[锚定测试红<br/>+ 退化径诊断留痕]
  B -- 未登记 --> D[静默退化<br/>违规——登记义务]
```

## 登记行

| 锚 id | 判据源（官方面） | 消费点 | 退化行为 | 诊断 | 锚定测试 |
|---|---|---|---|---|---|
| INV-B-session-cwd | `sessions.list.getSnapshot().byId[*].cwd`（主视图会话行 `retainedBy.mainView > 0` 行的 cwd 字段） | `apps/web/src/client-plugin/start-session-wrap.ts` `officialAnchor`（INV-B cwd 绑定——会话归属判据） | cwd 缺席 → 退成员位投影缓存径（`sessionIds` 包含 + INV-U 选主仲裁） | warn 一行（client 束 = diagnostic-emit-discipline 豁免面，`deps.warn`/console.warn） | `start-session-wrap.test.ts` INV-B 退化径诊断留痕用例 |
| INV-U-master-predicate | 官方 `workspaces.list` items `{workspaceId, path, sessionIds, createdAt}` 行集 + projects 表 ws_path 唯一性 | wrap 面 `selectMasterRow` ↔ host 面 `worktree-identity.ts` resolveProject 主树锚判（统一选主谓词，bug 0c677db2） | —（谓词本体；漂移面 = items 行形状，INV-L 活性过滤兜底） | — | `master-arbitration.test.ts`（同锚集合两半边裁决一致性；成立域限定 M1 见本文件「INV-U 统一选主谓词」节与该测试头注） |
| wrap-startSession-face | `uiWorkspace.startSession(workspaceId?)` 方法存在性 | 同文件 `installStartSessionWrap`（属性替换） | 面缺席 = 零安装零抛（no-op dispose） | fail-open warn（判定链异常时） | `start-session-wrap.test.ts` ⑨ |
| locale-translate-wrap | `@deepseek-ai/dsh-client-locale` 0.2.2-rc.5 `src/client/index.ts`：`translate` 为 TS `private` 原型方法、实例无冻结/属性锁（实例赋值即遮蔽）；`bind(ns)` 闭包调用期 `this.translate` 动态派发（`:463`，已绑定 `t` 同样生效）；插值规则 `replace(/\{(\w+)\}/g,…)`（`:476-477`）；`register(ns, locale)` 同 (ns,locale) throw `:420-422`（无法直接覆盖 zh——zh-CN addLanguage/register 注册退役的依据）；内建 `LOCALE_IDS=['zh','en']`（`locale-settings.ts:15`——zh 系激活走内建 zh） | `plugins/project/ui/locale/face.ts` `registerLocaleFace`（wrap-only：只装 translate 方法 wrap，结构同型窄接口 `LocaleRuntimeFace` 零类型化 import；装配点 `plugins/project/ui/index.ts` apply try 块，inject `'locale'` 声明边） | locale 缺席/劣形（getLocale/translate 缺席）→ 零 wrap（诚实降级 warn 留痕，官方文案保持）；`ctx.effect` 缺席 → 直装 + warn（disposer 不随 fiber 级联）；wrap 内部异常 → 透传原实现 + 诊断留痕 | `console.warn` 两处 + wrap 异常 `locale-translate-wrap` 事件（fail-soft 留痕） | `plugins/project/ui/locale/zh-cn.test.ts`（wrap 注册面 + catalog 不含 zh-CN + 覆盖表逐键 wrap 命中 + 插值/透传/已绑定 t + disposer 还原 + fail 语义） |
| locale-detectBrowserLocale | 同包 `detectBrowserLocale`（rc.5 `lib/client.js:1476-1488` / src `:539-555`）：按 `navigator.languages` 顺序逐标签「精确匹配区域码 → 主语言子串匹配」，先判 `typeof window`（node 恒落 en）；移除激活中语言只回落 fallback、不清存储偏好 | zh 系激活判定（退役注册后无 zh-CN 语言可精确命中——浏览器 zh-CN/zh-TW/zh-HK 与偏好 `zh` 均落内建 `zh` 激活，wrap 以 `active.startsWith('zh')` 判） | —（官方机械零消费面漂移即测试红：zh 系标签落内建 `zh`、wrap 命中覆盖值） | — | `zh-cn-behavior.test.ts`「偏好 zh / active zh → wrap 命中」两条 + `zh-cn.test.ts` active 断言 |
| locale-coverage-table | 官方 workspace NS zh 字典（`dsh-client-ui-workspace` `src/client/locales.ts` zh，0.2.2-rc.5）含「工作区」字样键集合 + common NS `workspace.defaultName`（`dsh-client-locale src/locales/zh.ts:35`） | `plugins/project/ui/locale/zh-cn.ts` 覆盖表字典（16 键 + 新增 `workspace.adding` + common 1 键；经 face.ts translate wrap 消费——非 register 注册；升版官方新增含「工作区」键 = 补盖义务） | —（覆盖值锚定于 `zh-cn.test.ts` 覆盖表逐键断言；键集合 == 官方对照归 pin-16 契约测试） | — | `zh-cn.test.ts` 覆盖表用例 + 契约测试（tests/contract/pin-16） |

## 升版漂移面（sidebar-official-workspace-browser）

左栏官方 WorkspaceBrowser 直渲（影子退役）与普后跟随链对官方包内部形态的消费登记。
锚定测试 = `tests/contract/pin-official-face-drift-anchors.test.ts`（pin `@deepseek-ai/*`
`0.2.2-rc.5`，profile 锚点工程实装版；语义以 pin 版本分发面为验收口径，行号以源码仓
`Z:\project\github\deepseek-harness` HEAD `7d8503904c` 为参照——升版时按行重核销）。

| 锚 id | 判据源（官方面） | 消费点 | 退化行为 | 锚定测试 |
|---|---|---|---|---|
| offi-browser-jsx | `ui-workspace` `src/client/rows/WorkspaceBrowser.tsx`：根容器 `clsx(css.root, !wide && css.rail)`、列表区 `data-sidebar-list-area`、`useSectionScroller` 绑定仅宽态生效（`ref={wide ? bindScrollerRef : undefined}`）；登记面 `src/client/index.ts`（`sidebar.workspaces` 官方占用者，priority 缺省 0） | e2e 官方结构锚（web-shell / sidebar-view-align）与壳侧 `wco.css` 补偿保留判据 | JSX 漂移 → e2e 结构锚红，按台账重核销 | 漂移面锚定测试 ① |
| offi-directoryflow-owner | `ui-workspace` `src/client/contract/slots.ts:80-91` `DirectoryFlowOwnerProps { open, busy, onPicked, onCancel, onError }` + `:143` 洞声明 `'sidebar.workspaces.directoryFlow': { kind: 'single'; scope: 'root'; owner }` | `plugins/project/ui` directoryFlow 缝组件（headless，`open` 上升沿触发一次，`onPicked`/`onCancel`/`onError` 恰一回报） | 形状漂移 → 缝组件契约面失锚（注册照抄形态失效） | 漂移面锚定测试 ② |
| offi-locale-chain | `dsh-client-locale`：`addLanguage(input): () => void`（id BCP 47 pattern `LOCALE_ID_PATTERN`、fallback 须已注册、沿链必须终止于 English——`assertFallbackChain`，环/断链/不到 en 均 fail-loud）；`register(ns, locale)` 二元组唯一（同 (ns,locale) 二次注册 throw——覆盖官方 zh 无法走注册径）；`detectBrowserLocale` 先精确匹配再主语言子标签匹配 | project ui locale face（translate 方法 wrap 覆盖 workspace/common NS 覆盖表键，零 setLocale；zh-CN addLanguage/register 注册已退役，zh 系激活走内建 zh） | 链语义漂移 → wrap 激活判定/回落假设失锚（键覆盖面与 wrap 命中失效） | 漂移面锚定测试 ③（键覆盖面另见 `pin-16-zh-cn-locale-coverage.test.ts`） |
| offi-domain-changed-payload | `dsh-storage-domain` `lib/types/events.d.ts`：`DomainChangedBase { domain, table, key }` + `operation: 'put'/'deleted'` 判别 + put `value`；`table: ''` = 全局单例写口径 | `plugins/project/host/projects/workspace-follow.ts` 载荷窄类型本地声明 + 过滤谓词（domain==='workspace' 且 table!==''） | 载荷形状漂移 → 窄类型失锚、过滤口径失效 | `pin-domain-changed-payload.test.ts`（形状 + 过滤行为面）＋ 漂移面锚定测试 ④ |
| offi-create-canonical | `dsh-workspace` `lib/types/index.d.ts` `create()`：路径经 `fs.realpath` canonical 化；同 canonical 重复调用返回既有实体且不改标题（幂等） | core 注册链 `projects.register` 落地确认（`phase==='ready'` + canonical path 判据；重复注册行风险的官方防线） | 幂等口径漂移 → 同目录多 workspace 行假设失锚 | 漂移面锚定测试 ⑤ |
| offi-delete-order-first | 同上 `delete()`：durable order 先于 table 删除写；table 写失败恢复既有 order 且实体保持发布；未知 id 幂等 no-op | Goal 4 删除级联（`workspace-follow` deleted 事件判据 + 对账「删除被尊重不回滚」） | 写序漂移 → 级联中断窗口与对账终态假设失锚 | 漂移面锚定测试 ⑥ |
| offi-createcanonical-three-phase | `dsh-workspace` `spec.d.ts` `pendingMutation` 判别联合（`create`/`delete`）+ `index.d.ts` 私有声明 `createCanonical` / `recoverPendingMutation`：三段写 = pending 标记入全局态 → table put → 终态 order 写，逐段失败回滚（标记是启动恢复的事实源） | 启动对账就绪门（探针 `workspace-registry-readiness`：inject 门 = init 串行完成 pending 恢复后在场） | 三段写/恢复面漂移 → 就绪门与对账反转的承重假设失锚 | 漂移面锚定测试 ⑦ |
| offi-locale-bind-dispatch | `dsh-client-locale` `src/client/index.ts:463`（rc.5）：`bind(ns)` 返回的闭包 `t = (key, params) => this.translate(ns, key, params)`——`this.translate` 在闭包**调用期**动态派发（`:470` private 原型方法，实例赋值遮蔽即生效） | `plugins/project/ui/locale/face.ts` translate wrap（先 `bind` 后 wrap 的已绑定 `t` 同样命中覆盖值——zh-cn.test.ts「已绑定 t」用例的承重机械） | 派发机械漂移（闭包捕获静态引用）→ wrap 对已绑定 `t` 失效，仅新取 `t` 生效；锚定测试红按台账重核销 | 漂移面锚定测试 ③（`bind` 动态派发 it） |
| offi-renderer-t-cache | `dsh-client-ui-renderer`（rc.5 `lib/client.js` localeSeat）：`const revision=face.getSnapshot().revision` 为缓存键、`cached.revision===revision` 命中即返回 `cached.t`——缓存的是**闭包引用**而非解析结果；未命中才 `face.bind(ns)` 重取 | 官方渲染层 locale 文案消费面（渲染器持有的 `t` 闭包每次调用重派发至 `translate`——wrap 替代官方中文包对官方自身 UI 生效的通道；渲染器不经过 `resolveText`） | 缓存键漂移（如缓存解析结果字符串）→ wrap 改写对官方 UI 失效；revision 失效面漂移 → 语言切换后缓存陈旧 | 漂移面锚定测试 ③（渲染器 `t` 缓存键 it） |
| offi-resolvetext-bypass | `dsh-client-locale` `src/client/index.ts:215-221`（rc.5）：`resolveText(LocalizedText)` 走 fallbackChain 直解——plain string 原样返回、map 不查注册字典，**绕过 `translate`**（wrap 覆盖面之外） | 仅登记：左栏官方直渲链路不经此通道，本仓当前零消费；后续若消费 `LocalizedText`/`resolveText` 面，须按本行重核销（wrap 不覆盖，需另立覆盖方案） | 语义漂移 → 本行锚失锚（当前零消费面，漂移不影响行为，仅台账重核销义务） | 漂移面锚定测试 ③（`resolveText` 绕过面 it） |
| offi-picker-snapback-retry | `ui-workspace` `src/client/WorkspacePicker.tsx:103-110`（occupant 卸载后空洞上的 open flow snap-back effect）+ `:173-178`（`openDirectoryFlow`：错误 Modal 上重触发 = 清错误态再抬 flow；重试钮 `disabled={!flowAvailable}`） | 产品 headless 缝组件交互形态（形态照抄官方 native picker）+ e2e Ctrl+O 缝 Modal 走查 | 语义漂移 → 缝组件交互语义失锚（卸载残留/无人应答的 flow） | 漂移面锚定测试 ⑧ |
| offi-workspace-menu-action | `dsh-client-ui-context-menu` 0.2.2-rc.5 `MenuContribution<'workspace'>`：`resolve(target, signal)` 允许返回 Promise（`context-menu src/client/types.ts:101`，target 行自带 `workspaceId/path/displayTitle`——workspace `src/client/contract/slots.ts:60-65`）；官方 workspace 行菜单占用 `src/client/index.ts:325-335`（重命名 order 100 / 删除 order 300） | `plugins/project/ui/workspace-menu-face.ts`（「打开项目概览」target workspace / order 200 / resolve 主项目行判别——resolve 直判不用 observe，官方核销结论末条） | 形状漂移 → 菜单注册面失锚（resolve 缝抛错 = 空数组降级 + 诊断留痕） | 漂移面锚定测试 ⑨ |
| offi-sidebar-right-nav | `dsh-client-ui-sidebar-right` 0.2.2-rc.5 `lib/types/client/service.d.ts` `ISidebarRight`：`openTab<K>(kind, options?: SidebarRightOpenTabOptions<K>)`（`:168`，二参 params 形态）、`isExpanded(): boolean`（`:183`）、`toggleExpanded(): void`（`:185`，无在场面抛错）、`mounted: ObservableSnapshot<SessionId \| undefined>`（`:148`，「The on-screen Session… moves only when the on-screen Session changes」） | `plugins/project/ui/workspace-menu-face.ts` 点击动作（openTab 概览 tab / isExpanded 休眠补判 toggleExpanded / mounted 订阅锚定交还）+ `overview-dock-face.ts`（`sidebarRight` 消费切片既有面） | 缺席/劣形 → 点击动作逐段 fail-soft（打开/展开/锚定三段独立降级，诊断经 emitDiag 留痕） | 漂移面锚定测试 ⑨ |

## INV-U 统一选主谓词（判据书面化）

两侧同锚集合选主契约（单一裁决口径，禁双轨分叉——ef8b3a45 家族成因形态教训）：

1. **主树行必胜**：候选集中唯一「归一 path 是其它候选行归一 path 的祖先前缀」的行胜出。
   host 正本 = 锚 `realpath(git-common-dir)` 恒坐落在主树内（`<主树>/.git`）⇒ 主树路径是同仓
   worktree 行的祖先前缀；wrap 镜像 = 祖先前缀判（零 git 探针）。语义上「主树行必胜」是产品
   裁决语义，`createdAt` 只是实现近似。
2. **主树判缺席退 createdAt 最新**（解析失败视为最早）：host 行集无同径重复行（projects 表
   `ws_path` 唯一）不触此层；wrap 面官方 W 清单可含同径残留重复行（8c7e847f 实证），以此兜底。
3. **平手保快照序首行**（确定性序——INV-R 幂等）。

仲裁优先级两侧一致（主树判 ≻ createdAt ≻ 快照序），同锚集合两半边裁决恒一致。

**成立域限定（M1）**：镜像同构成立的前提是「worktree 全在主树子树内」。host 判据
（锚 `realpath(git-common-dir)` 恒坐落在主树内）不依赖 worktree 位置，但 wrap 祖先
前缀判要求主树路径是 worktree 行 path 的前缀——`worktree_dir` 逐项目可配
（host `worktree-identity.ts` `getWorktreeDir`），外置 worktree 布局下主树路径未必
是前缀，两半边选主可分叉（wrap 面零 git 探针，不加锚匹配复核）。分叉面 =
worktree_dir 指向主树子树外的项目配置；默认布局（`<主树>/.forge/worktrees`）下
前提恒成立。

**分叉域二：祖先非 git 注册根行劫持**——注册行集含非 git 目录、且其 ws_path 位于某
祖先 git 仓库子树内时，cwd 落该目录所得锚为祖先仓锚，两侧可分叉：

- host 侧有守卫：`worktree-identity.ts` `isGenuineGitRoot` 域归属核验
  （bug bc81f4b8 收口）——非 git 注册根独占其子树，cwd 落其内（含精确命中）归属即
  null，祖先仓锚不越权判回 git 项目；同锚退路行亦过同门核验。
- wrap 前缀判无同锚过滤：`selectMasterRow` 只做祖先前缀/createdAt 仲裁，零 git 探针、
  不做域归属核验——此分叉域为 host 守卫单侧兜底面，wrap 面不加锚匹配复核。

**口径差边界注（host 精确命中短路 vs wrap 无 cwd 恒主树胜）**：host `resolveProject`
在行遍历中「cwd 精确命中注册根」即短路返回（`apps/host/src/ipc/worktree-identity.ts:119-122`），先于
主树锚判与同锚多行仲裁——host 面输入含 cwd 本身，命中行即归属；wrap 面无 cwd 输入
（官方 `startSession` 无参径），一律经 INV-U 主树判仲裁。两口径仅在「cwd 精确命中
非主树注册根」场景下可能各取命中行/主树行——输入集合不同所致，非谓词分叉，不违
镜像同构契约。
