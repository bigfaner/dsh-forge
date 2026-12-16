# UI 使用说明（M4 · 新建会话归属）

> 面向实现 M4 会话位界面的开发 agent。以 M1 会话位现状（`plugins/forge/ui/workbench/page/session.tsx`：lib-ui `EmptyState`「暂无会话」）为基准扩展；全局口径沿用 M2 ui-usage §0（`specs/forge-workbench-panorama/design/ui-usage.md`），不重复。本文按 M4 spec 的 4 个 Goal 逐节给出：组件组合、状态表、文案表、令牌表。不画线框、不写接口手册。
>
> 对账清单 = `specs/forge-workbench-session-binding/spec.md` 的 4 个 Goal。组件实现真身以 `plugins/forge/ui/workbench/atomic/`（M1 原子）与 `@deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5` 为准。

## 0. 全局口径（沿用 M2，先读）

- 官方已有件一律复用（`Toast`、`Tag`、官方图标库）；M1 原子（`SelectDropdown`、`StatusChip` 等）不重复实现；空态用 `@dsh-forge/lib-ui` 的 `EmptyState`。
- 禁用词：容器、建卡、任务卡、就绪；禁原生 `select`、原生 `title`、原生 dialog；单位口径同 M2（条/篇）。
- 服务缺席降级同 M2 §0.3：调用点现查不缓存、经 props 注入；诊断事件统一前缀 `forge-workbench.*`，禁 `console`。
- 树的显示名口径沿用 project 侧（`plugins/project/ui/worktree-picker/hero-worktree-picker.tsx` 的 `worktreeLabelSegments`）：分支名 + worktree 名（同名去重只显一个），格式 `<branch> · <worktreeName>`，主行不另加标记。M4 自建选项数据，不引用 project 界面代码。

## 1. 会话位四态总览

会话位的可见性由宿主决定（`hasCurrentSession = state.sessionBindings[currentSession] === entry.id`；归属→`display: contents`，不归属→`display: none`，非激活→`null`）。插件侧在 `conversation === null` 时渲染创建引导区；四态如下：

| 状态 | 触发条件 | 显示 | 响应 |
|---|---|---|---|
| ① 无会话引导 | `conversation === null` 且无创建在途、无失败残留 | `EmptyState`「暂无会话」+ 树选择下拉 + 「新建会话」按钮 | 点按钮走创建编排（Goal 1 / Goal 2 分派） |
| ② 创建中 | 创建请求在途 | 引导区保留，按钮进入在途态、下拉解锁为「待选」语义（见 Goal 3） | 同一时刻最多一个创建请求；切走不拉回 |
| ③ 有会话（宿主渲染） | 归属会话存在且本工作台可见 | 插件不渲染任何引导（宿主渲染 conversation），会话位不出现 M4 界面 | — |
| ④ 失败重试 | 创建请求失败返回 | 引导区 + 错误行「创建会话失败——可重试」+「重试」按钮；下拉与按钮恢复可用，选中所选树不变 | 点重试以当前显示树重新走创建编排；失败输出诊断 `forge-workbench.session-create-failed` |

四态互斥由创建编排状态机承载（`idle / creating / failed` × `conversation === null` 判定），不新增第四种状态源。

## 2. Goal 1 · 工作区已存在时新建会话

**组件组合**：`EmptyState`（现状保留）+ `SelectDropdown`（M1 原子，单选树）+ 官方 `Button`（创建触发）+ 官方 `Toast`（成功反馈）。树的默认选中由归属反推（spec 关键事实三）：有归属会话经快照反推到树；无归属会话取本项目第一棵树作待选默认值，创建前允许改选。

**状态表**：

| 状态 | 显示 | 响应 |
|---|---|---|
| 引导（默认） | 下拉显示待选树名（`<branch> · <worktreeName>`）+「新建会话」按钮 | 点按钮，编排以当前显示树解析工作区 |
| 工作区已存在 | 下拉显示不变 | 调 `service.newSession(workspaceId)`，进入 Goal 3 在途态 |
| 树清单为空 | 下拉显示占位「请选择」且不可打开（`SelectDropdown` 空 options 不展开）| 按钮可点但编排判空后落失败态：文案「暂无可选的工作树」 |
| 树/工作区清单取不到 | 错误行「会话创建暂不可用」+「重试」（按 M2 §0.3 块级降级口径） | 点重试重新拉清单，不猜测目标 |

**文案表**：`暂无会话`（现状不改）；`依赖会话的功能将在创建会话后可用`（现状不改）；`新建会话`；成功 `Toast`：「会话已创建，归属 <worktreeName>」。

**令牌表**：下拉触发钮沿用 `dswf-select-btn`（高 26px、全圆角、细边框 `border-l2`、右端官方箭头图标、`leading` 引导词 `树：`）；`EmptyState` 官方默认零覆盖；`Button` 官方默认（primary）；成功 `Toast` 官方默认。

## 3. Goal 2 · 工作区不存在时新建会话（含取消）

**组件组合**：与 Goal 1 同一引导面（同一编排，只分派不同）；目录选择器由宿主在 `service.newWorkspaceSession()` 内部弹出，插件不直接调 `ctx.uiWorkspace.pickDirectory`，也不自建目录选择界面——本 Goal 的 UI 增量只有**弹出前提示**与取消收尾。

**状态表**：

| 状态 | 显示 | 响应 |
|---|---|---|
| 所选树的工作区不存在 | 按钮旁提示行「所选工作树还没有工作区——确认后将弹出目录选择器，选定或新建目录」 | 点「新建会话」进入在途态；宿主弹选择器 |
| 选择器选定目录 | 引导区保持在途态 | 宿主完成建工作区、建归属会话；成功后 Toast 同 Goal 1 |
| 用户取消（选择器返回 `null`） | 回到状态①引导，**不留任何痕迹**：无错误行、无 Toast、无禁用残留，下拉显示树不变 | 编排按取消收尾，不发诊断错误级事件 |
| 宿主创建方法形状校验失败（窄接口校验不过） | 该操作降级为不可用：按钮禁用 + 错误行「会话创建暂不可用」 | 输出诊断日志，不抛错、不炸页面 |

**文案表**：`所选工作树还没有工作区——确认后将弹出目录选择器，选定或新建目录`（引导提示行，仅在当前所选树无对应工作区时显示，存在则隐藏）；取消无文案（静默收尾）。

**令牌表**：提示行 12px `label-secondary`，与按钮同行距 8px；其余同 Goal 1。

## 4. Goal 3 · 所见即所得与在途互斥

**组件组合**：`SelectDropdown`（复用，不改原子键盘与关闭语义）+ `StatusChip`（在途标记，琥珀 tone）+ 官方 `Toast`。状态只有一个源：显示的树 = 当前实际归属（无归属时 = 待选值），不靠同步两份状态。

**状态表**：

| 状态 | 显示 | 响应 |
|---|---|---|
| 在途（创建请求发出后） | 「新建会话」按钮进入在途态（禁用 + 官方加载指示，文案不变）；下拉触发钮旁出现琥珀 `StatusChip`「创建中」 | 同一时刻最多一个创建请求 |
| 在途期间改选 | 下拉保持可开可选，改选只更新**待选值**，不发第二个请求；触发钮显示树名仍为发起创建时的那棵 | 在途完成后，显示以实际归属为准；待选值保留供下一次创建 |
| 在途期间切走页面 / 关闭工作台 | 不把界面拉回；切回后显示由官方快照反推（归属会话 → 树） | 宿主已保证工作台被移除时不绑定 |
| 创建成功 | 状态③，宿主渲染会话，M4 引导面消失；Toast「会话已创建，归属 <worktreeName>」 | 控件显示树 = 会话实际归属 |
| 创建失败 | 状态④（见 §1） | 待选值不变，重试以当前显示树发起 |
| 显示与归属不一致（反推失败：路径规范化后匹配不到树） | 下拉显示占位「请选择」+ 错误行「无法确定当前会话归属的工作树」 | 不猜测目标；引导面照常可用，允许重新选择创建 |

**所见即所得判据**：控件显示的树、创建请求携带的树、会话归属的树三者一致——创建参数只由控件当前显示树推导（编排签名不含任何历史选中参数，防 M1 判例 §3.4 复发）。

**文案表**：`创建中`（`StatusChip` 琥珀）；`无法确定当前会话归属的工作树`。

**令牌表**：`创建中` = `StatusChip` 琥珀 tone（`state-warn-primary`，沿用 M1 status-tone 映射，不新增色）；在途按钮禁用态官方 `Button` disabled 默认；下拉锁定不靠禁用（保持可开可选），锁定语义由编排层承载。

## 5. Goal 4 · 版本递增

无 UI 面。`plugins/forge/package.json` minor 位 +1，与改动同一提交；界面不展示版本号。

## 6. 用户可见提示文案表（汇总）

| 场景 | 文案 | 形态 |
|---|---|---|
| 无会话引导 | `暂无会话` / `依赖会话的功能将在创建会话后可用` | `EmptyState`（现状不改） |
| 下拉引导词 | `树：`（仅触发钮上，选项不带） | `SelectDropdown` leading |
| 下拉占位 | `请选择` | 原子默认 |
| 创建触发 | `新建会话` | 官方 `Button` |
| 工作区不存在提示 | `所选工作树还没有工作区——确认后将弹出目录选择器，选定或新建目录` | 提示行 12px |
| 创建在途 | `创建中` | 琥珀 `StatusChip` |
| 创建成功 | `会话已创建，归属 <worktreeName>` | `Toast` |
| 创建失败 | `创建会话失败——可重试` + `重试` 按钮 | 错误行 + `Button` |
| 清单取不到 / 服务缺席 | `会话创建暂不可用` + `重试` | 按 M2 §0.3 块级降级 |
| 反推失败 | `无法确定当前会话归属的工作树` | 错误行 |
| 树清单为空 | `暂无可选的工作树` | 失败态文案 |

诊断事件：`forge-workbench.session-create-failed`（创建失败）、`forge-workbench.read-failed` / `forge-workbench.service-unavailable`（清单与读面，沿用 M2 前缀）。

## 7. 令牌表（汇总）

| 用途 | 取值 |
|---|---|
| 下拉触发钮 | `dswf-select-btn`：高 26px、全圆角、细边框 `border-l2`、右端官方箭头图标、引导词 `has-leading` |
| 下拉列表 | `MenuSurface role="listbox"`、行 34px、内距 4px、圆角 `--dsw-radius-md`、阴影 `elevation-prominent`、按钮下方 4px |
| 创建 / 重试按钮 | 官方 `Button` 默认（primary / 普通），不改刻度 |
| 空态 | `EmptyState` 官方默认，零覆盖 |
| 在途标记 | `StatusChip` 琥珀 `state-warn-primary` |
| 提示行 / 错误行 | 字 12px；提示 `label-secondary`、错误 `state-error-primary` |
| 成功 Toast | 官方默认 |

## 8. 与现状逐位一致的对照点（走查核对清单）

- 会话位现状：`conversation !== null` 直接透传宿主节点；`null` 时 `EmptyState`「暂无会话」——见 `plugins/forge/ui/workbench/page/session.tsx`，M4 只在其引导区内扩展，不改该分支语义。
- `SelectDropdown`：触发钮 / 列表 / 键盘 / Esc 回焦语义零改动——见 `plugins/forge/ui/workbench/atomic/select-dropdown.tsx`；空 options 时点触发不展开（现状即有）。
- `StatusChip`：官方 `Tag` tone 映射（`status-tone.ts`），不新增色。
- 树显示名：`<branch> · <worktreeName>`、同名去重——对照 `plugins/project/ui/worktree-picker/hero-worktree-picker.tsx` 的 `worktreeLabelSegments`。
- 目录选择器弹出时机在宿主 `service.newWorkspaceSession()` 内部，插件侧只有弹出前提示行，不出现自绘选择器、不调 `pickDirectory`。
