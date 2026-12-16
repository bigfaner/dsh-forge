# Forge 工作台 M4：新建会话归属

## 用例

```mermaid
flowchart LR
  U[开发者] --> A["在工作台里选中一棵 worktree"]
  U --> B["在该树上新建会话"]
  U --> C["为新目录创建工作区后再建会话"]
  U --> D["重启后核对归属"]
```

## 用户旅程

**一句话**：在「Forge」工作台里选中哪棵 worktree，新建的会话一出生就归属于这个工作台和这棵树；显示与行为不分叉。

**怎样算做完**：目标工作区已存在时，经工作台服务的会话创建径创建，请求显式携带所选树；工作区不存在时经宿主目录选择器选定或新建后再创建；取消选择不留任何痕迹；控件显示的树与会话实际归属始终一致，重启后仍然一致，且会话带本工作台的归属标记。

**意图推断**：new-feature。

**所处位置**：Roadmap `forge-workbench` 的 M4，前置为 M1，可与 M2 并行。

## 能力现状

本节依据 2026-12-13 从本机 Desktop 安装包提取的 `dsh-desktop-workbenches@0.1.0` 源码核实，证据见 `.forge/probes/desktop-workbench-mechanics/README.md`。

### 已具备

| 能力 | 出处 |
|---|---|
| 工作台组件拿到宿主工作台服务 | 宿主渲染插件组件时传入 `{ service, entry, active, conversation }` |
| 新建归属于本工作台的会话 | `service.newSession(workspaceId)` |
| 新建工作区并开会话 | `service.newWorkspaceSession()`：调宿主目录选择器，再建工作区、设为可见、建归属会话 |
| 按文件夹恢复或创建归属会话 | `service.ensureSession({ folder, sessionId })`：宿主内部实现，本 Spec 不使用（恢复径属后续里程碑）；它是第三条登记归属的创建径，不得以原生会话径替代 |
| 目录选择器 | `ctx.uiWorkspace.pickDirectory()`，返回路径或 `null` |
| 会话归属读取 | 工作台服务实例上的 `state.sessionBindings`（宿主渲染工作台组件时判定归属用的同一真源，client.js:3220）；本 Spec 以结构同型窄读 + 运行期形状校验消费（用户裁决 2026-12-16），镜像落 forge 侧；host 侧只读服务 `desktopWorkbenchOwnership.read()` 禁直读 |
| 归属的持久化与校验 | 宿主单点保证：会话已有不同归属时拒绝改绑；创建期间工作台被移除则不绑定 |
| worktree 清单 | `forgeWorktree` 命名空间（Typert） |

### 需要开发

| 编号 | 能力 | 说明 |
|---|---|---|
| D1 | 会话位里的 worktree 选择控件 | 工作台自带，不引用 project 的界面代码 |
| D2 | 创建流程编排 | 所选树 → 工作区的解析，分派到工作台服务的创建方法，含取消、失败收尾与在途互斥 |
| D3 | 无会话时的就地引导 | 依赖会话的操作在无会话处引导创建，不阻断其余业务功能 |
| D4 | 归属 → 树 的反推 | 由当前会话的归属推出它所在的树，用于恢复显示 |

### 关键事实一：不能复用现有的会话创建径

project 现有的 `openSessionWithPreset`（`plugins/project/ui/open-session.ts`）走官方 `uiWorkspace.openWorkspace`。上游 `packages/client/ui-workspace/src/client/navigation.ts` 的这条链只调 `sessions.create({ workspaceId })`，全链没有任何工作台归属参数。在工作台里直接用它，新会话会成为未绑定会话，只在原生会话模式下可见。

因此 M4 的创建一律经工作台服务。预设切换、草稿预填、自动发送如需要，在拿到归属会话的 `sessionId` 后另行编排，不复用它的创建步。

### 关键事实二：工作台服务是 Desktop 私有面

`dsh-desktop-workbenches` 整包不在开源树内，只随 Desktop 分发。`newSession`、`newWorkspaceSession`、`ensureSession` 不在官方工作台开发规范里，是宿主内部实现。本 Spec 依赖它们，因为不存在任何文档化的替代路径能登记归属。

应对方式（沿用 `open-session.ts` 对官方私有面的既有做法）：

- 以**结构同型的窄接口**声明所用方法（闭源私包无 `.d.ts`，不做 `any`/`unknown` 逃逸类型断言）。
- 每次调用前以属性与可调用性做**运行期形状校验**（不额外引入第三方 schema 依赖；若触及工作区 `lint-type-escape`，按 `AGENTS.md` §1.12 走 schema 收窄或由主会话逐条确认）：方法不存在或不可调用时，该操作降级为不可用并输出诊断日志，不抛错、不炸页面。
- 记录依赖时的 Desktop 版本；Desktop 升级后复跑探针 `.forge/probes/desktop-workbench-mechanics/`，确认方法形状未变。

### 关键事实三：选中记忆不存在，显示从归属反推

工作台服务上没有任何读写「上次选中」的接口。本 Spec 不引入这个概念。

控件显示的树由**官方 `sessions` / `workspaces` 快照**反推（与 `plugins/task-loop/ui/self-anchor.ts` 同源口径）：当当前会话归属本工作台时，取主视图当前会话对应的工作区路径，经路径规范化匹配到本项目的一棵树；无归属会话时显示本项目的第一棵树作为待选默认值，并在创建前允许改选。不依赖插件客户端直读 host 侧 `desktopWorkbenchOwnership`。

这样「显示等于实际归属」不靠同步两个状态来保证，而是只有一个状态源。这也从结构上排除了 [AGENTS.md](<AGENTS.md>) §3.4 记录的判例（创建时去读「上次选中记忆」来猜用户意图）。

## 方案

### 三条路径

- **所选树的工作区已存在**：调 `service.newSession(workspaceId)`。
- **所选树的工作区不存在**：调 `service.newWorkspaceSession()`，宿主弹目录选择器，用户选定后由宿主完成建工作区、建归属会话。
- **用户取消**：目录选择器返回 `null`，宿主直接返回，不留下目录、空项目、工作区、会话或绑定。

### 树到工作区的解析

- 按路径在工作区清单里查找。
- **路径比对先规范化**：统一大小写、分隔符、去掉尾部分隔符，再比较。Windows 下大小写与斜杠方向不一致会让逐字比对假判未命中，误入「工作区不存在」路径，可能重复建出同一个目录的第二个工作区。
- 树清单或工作区清单任一取不到时，控件显示错误态与重试入口，不猜测目标。

### 在途互斥

创建请求在途期间，控件锁定当前选中。用户此时的操作：

- 切换选中：只更新「待选值」，不发第二个创建请求；在途请求完成后，显示以**实际归属**为准，待选值保留供下一次创建使用。
- 切走页面或关闭工作台：不把界面拉回。宿主已保证工作台被移除时不绑定。

同一时刻最多只有一个创建请求。这条是为了避免并发建出两个会话。

### 归属呈现

- 当前会话是否归属本工作台，已核实宿主源码口径（`dsh-desktop-workbenches/client.js:3220,3227`：`hasCurrentSession = state.sessionBindings[currentSession] === entry.id`，归属时传入 `display: contents` 可见节点，不归属时传入 `display: none` 隐藏节点，非激活时传入 `null`）；不可见时会话位显示创建引导。
- 会话列表里的归属标记由宿主绘制，本 Spec 不自行绘制，也不对其形态做承诺。

### 组件组织

选择控件、创建流程、无会话引导、归属反推是业务组件（project 域），只由原子组件与官方组件拼装，挂到 M1 定义的会话位。工作台服务的主径是宿主渲染组件时以属性传入 `{ service, … }`，业务组件只消费属性、不读模块级宿主对象；装配层若需在工作台组件之外取该服务（如页面装配根、无会话引导的宿主侧判定），按 2026-12-16 用户裁决优先走 `ctx.inject(['desktopWorkbenches'], scoped => …)` 子 fiber 内具名直读 `scoped.desktopWorkbenches`，不用装载期 `ctx.get` 严格模式（同批启动取不到，M1 判例 bug 29a7ab8e）。两条径取的是同一服务实例。

## 关键术语

- **所选树**：worktree 选择控件当前显示的树。
- **工作台服务**：宿主传给工作台组件的 `service`。
- **归属反推**：由会话归属推出所在工作区与树的推导。

## 可测性与取证口径

UI 口径与禁用词清单沿用 M1（容器/建卡/任务卡/就绪 等不出现在界面文案；单位 N 条 / N 篇；自绘下拉、禁原生 select 与原生 title；DESIGN.md 令牌）。

- **注入缝**：创建流程编排为纯逻辑，依赖两个注入面——工作台服务的窄接口与工作区、树清单读面。替身只在测试进程进入。
- **不替身的部分**：归属持久化、目录选择器、会话创建是宿主行为，本 Spec 只消费。
- **四层验证分工**：
  - `function`（vitest 单测）：路径规范化与树到工作区的解析、三条路径的分派、在途互斥的状态机、由官方快照反推到树的纯函数。
    - **防判例复发的断言**：编排函数签名不含任何记忆或历史选中参数，创建请求参数仅由控件当前显示树推导；并配结构断言确认编排模块不读取历史选中。
  - `internal-api`（vitest 集成测试）：用可控的工作台服务替身（可延迟成功或失败）组装，覆盖成功、取消、创建失败、在途切换选中、在途切走五种时序。断言在途期间不发出第二个创建请求，失败后状态正确收尾。
  - 独立壳 Playwright 真浏览器测试（沿用 M1 底座）：注入服务替身，在真实浏览器里验证点击新建 → 替身收到的 `workspaceId` 与当时显示的树一致、取消分支与失败分支的界面收尾；另验选择控件的键盘可达、窄屏折叠、长分支名省略。
  - `ui`（Desktop 人工走查欠账共五项）：
    1. 真实创建的会话在本工作台模式下可见、在原生会话模式下不可见
    2. 目录选择器真实弹出；取消后盘上无新目录、工作区清单无新增
    3. 重启 Desktop 后会话归属与控件显示一致
    4. 创建期间切换选中或切走页面，界面不被拉回，最终显示与归属一致（自动化层已覆盖编排侧，此项为真机抽验）
    5. 所选树的工作区已存在时不重复创建工作区（验证路径规范化在真机生效）

## tiers 交付档位

`ui`、`internal-api`、`function`、`chore`。

- `ui`：独立壳 Playwright 真浏览器测试 + 五项 Desktop 人工走查欠账。
- `internal-api`：五种时序的集成测试。
- `function`：解析、分派、互斥、反推的单测。
- `chore`：`plugins/forge` 版本递增（功能新增，minor 位 +1），与改动同一提交。

## 改动范围

代码落位：`plugins/forge`（会话工作树 `.forge/worktrees/plugins`）。

| 路径 | 动作 | 说明 |
|---|---|---|
| `plugins/forge/ui/workbench/session/**` | 新增 | worktree 选择控件、创建流程编排、无会话引导、归属反推 |
| `plugins/forge/ui/workbench/page/**` | 修改 | 会话位装配：把宿主传入的工作台服务以属性递达 |
| `plugins/forge/ui/workbench/atomic/**` | 修改 | 选择控件所需的官方缺件小件 |
| `plugins/forge/package.json` | 改 | 版本递增 |

**复用核销**

- 会话创建与归属登记：宿主工作台服务（`service.newSession`、`service.newWorkspaceSession`；`ensureSession` 本期不用），不自建；目录选择由 `service.newWorkspaceSession()` 内部承担，插件不直接调用 `ctx.uiWorkspace.pickDirectory`。
- 归属反推数据源：官方 `sessions` / `workspaces` 快照（与 `plugins/task-loop/ui/self-anchor.ts` 同源）。
- 树清单：`forgeWorktree` 命名空间；服务不在场时控件显示错误态。
- 预设切换与草稿：`OpenSessionPlatform` 的后四法可按需复用，创建步不复用。

**不引入**：不新建目录选择器，不绕过宿主归属登记，不建平行会话表，不保存「上次选中」。

## 不在本 Spec 范围

- 会话的预设模式选择与开场草稿内容。
- 工作区的创建、删除、可见性管理界面。
- 会话列表里的归属标记样式。
