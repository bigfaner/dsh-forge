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
| locale-zh-cn-addLanguage | `@deepseek-ai/dsh-client-locale` 0.2.2-rc.5 `src/client/index.ts`：`addLanguage({id,label,fallback})`（同 id throw `:279`、fallback 须先注册 `:280-283`、fallback 链须达 en `:335-354`）、`register(ns, locale, dict)` 单 locale 臂（`:403`，同 (ns,locale) throw `:420-422`）、返回 disposer（`:293-298`/`:426-441`）；内建 `LOCALE_IDS=['zh','en']`（`locale-settings.ts:15`——`zh-CN` fallback 依赖内建 zh 在场） | `plugins/project/ui/locale/face.ts` `registerLocaleFace`（结构同型窄接口 `LocaleRuntimeFace` 零类型化 import；装配点 `plugins/project/ui/index.ts` apply try 块，inject `'locale'` 声明边） | locale 缺席/劣形 → 不注册（诚实降级 warn 留痕，官方文案保持）；`ctx.effect` 缺席 → 直调注册 + warn（disposer 不随 fiber 级联） | `console.warn` 两处（fail-soft 留痕） | `plugins/project/ui/locale/zh-cn.test.ts`（18 键逐键注册值 + 未覆盖键 fallback 回落 + 同 id 双注册 throw + 自动生效 detectBrowserLocale 链 + 卸载安全 disposer） |
| locale-detectBrowserLocale | 同包 `detectBrowserLocale`（rc.5 `lib/client.js:1476-1488` / src `:539-555`）：按 `navigator.languages` 顺序逐标签「精确匹配区域码 → 主语言子串匹配」，先判 `typeof window`（node 恒落 en）；`addLanguage` 注册时重检浏览器语言表（`:1289-1291` 注记——插件晚装配同样生效）；移除激活中语言只回落 fallback、不清存储偏好 | 同上消费点 + `zh-cn.test.ts` 自动生效/卸载安全用例（`vi.stubGlobal('window'/'navigator')` node 构造） | —（官方机械零消费面漂移即测试红：zh-TW/zh-HK 落内建 `zh`、zh-CN 精确命中覆盖包） | — | `zh-cn.test.ts`「自动生效」三条 +「卸载安全」一条 |
| locale-coverage-table | 官方 workspace NS zh 字典（`dsh-client-ui-workspace` `src/client/locales.ts` zh，0.2.2-rc.5）含「工作区」字样键集合 + common NS `workspace.defaultName`（`dsh-client-locale src/locales/zh.ts:35`） | `plugins/project/ui/locale/zh-cn.ts` 覆盖表字典（16 键 + 新增 `workspace.adding` + common 1 键；升版官方新增含「工作区」键 = 补盖义务） | —（覆盖值锚定于 `zh-cn.test.ts` 覆盖表逐键断言；键集合 == 官方对照归 pin-16 契约测试） | — | `zh-cn.test.ts` 覆盖表用例 + 契约测试（tests/contract/pin-16，本 spec 联动任务承载） |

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
