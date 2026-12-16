# M4 新建会话归属 · 设计

规格：[../spec.md](../spec.md)（4 Goal）。汇总三份专家产出，按 Goal 对齐 AC；细节以引用子文档为准。建于 M2 设计之上（`page/data/`、`WorkbenchDiagFace`、props 句柄注入）——本设计以 M2 合入为前置，不复制其结构。

- 结构与装配：[architecture.md](architecture.md)
- 界面组合、状态、文案与令牌：[ui-usage.md](ui-usage.md)
- 测试分层与取证：[test-strategy.md](test-strategy.md)

## 1. 落点与装配

```mermaid
flowchart LR
  PAGE[page/session.tsx<br/>纯装配] --> SB[blocks/session/<br/>session-block · create-model · resolve-tree · mirrors]
  SB -->|props.service| EXEC[CreateSessionExecutorFace]
  SB -->|SessionTreeFace| TREES[既有 forgeWorktree 树清单]
  SB -->|窄读 state.sessionBindings| OWN[归属判定]
  INJ[ctx.inject 子 fiber<br/>组件外取服务副径] --> EXEC
```

- 主径 `props.service`（宿主渲染组件时传入，`ForgeWorkbenchProps` 已含，`page/index` 零改动）；组件外取服务走 `ctx.inject(['desktopWorkbenches'])` 子 fiber具名直读。
- props = `{ conversation, owned, trees, create, diag }`；树清单走既有 forgeWorktree，创建走句柄。
- 窄接口镜像落 forge 侧 `blocks/session/mirrors.ts`（open-session.ts 先例：私有依赖镜像跟唯一消费方，不进 lib）；形状校验用手写谓词，不引 schema 库；升级锚点 = 探针 §2/§6 与 client.js:3220/3253 记入文件头（Goal 1、2）。

## 2. 归属判定（用户裁决 2026-12-16）

`owned` 由工作台服务 `state.sessionBindings` 结构同型窄读判定——宿主渲染组件判定归属用的同一真源；树显示仍由官方快照反推。显示树 / 请求树 / 归属树三者一致是所见即所得判据，编排签名不含历史选中参数（Goal 3）。

## 3. 在途互斥

`create-model` 状态机 idle → creating → idle：单请求在途，切树只改待选值，响应过期仅触发归属重判定；归属正确性与移除安全由宿主单点保证，客户端只防双发与过期显示（Goal 3）。

## 4. 失败收尾与诊断

| 路径 | 收尾 | 诊断 |
|---|---|---|
| 目录选择器取消 | 回 idle，零痕迹 | 不发 |
| 创建失败 | 错误行「创建会话失败——可重试」+ 重试，选中树不变 | `forge-workbench.create-failed`（error） |
| 形状校验不过 | 操作降级 | `forge-workbench.create-unavailable`（warn） |
| 树清单取不到 | 沿用 M2 块级降级 | `read-failed` / `service-unavailable` |

## 5. 界面要点

会话位四态：无会话引导（现状 EmptyState「暂无会话」+ 树下拉 + 「新建会话」）/ 创建中（按钮禁用 + 琥珀 StatusChip「创建中」）/ 有会话由宿主渲染 / 失败重试。树控件复用 M1 `SelectDropdown`，显示名沿用 project 侧 `<branch> · <worktreeName>`；默认选中由归属反推。目录选择器由宿主在 `newWorkspaceSession()` 内弹出，插件只加弹出前提示行。文案表 11 条、零新增色，见 [ui-usage.md](ui-usage.md)。

## 6. 改动范围核对

lib/api DTO 与 remote 变更零必要；chore = forge 版本 minor +1 与改动同提交（Goal 4）。spec 的 `ui/workbench/session/**` 按 M2 目录制落 `blocks/session/`。

## 7. 测试策略（摘要）

F 主 10 / I 主 8 / 独立壳 9 / Desktop 人工 5（H1 可见性、H2 选择器与取消残留、H3 重启一致、H4 在途真机、H5 不重复建工作区）。所见即所得防复发：结构 pin 四条（创建参数只从显示树推导、零「上次选中」锚点、禁 ownership 直读、单一状态源）+ 两种错位形态反例。形状校验六态矩阵。详见 [test-strategy.md](test-strategy.md)。
