# Forge 工作台 M4 · 结构与边界设计（architecture）

> 读者：M4 实现者。基准 = AGENTS.md §1（§1.10 schema 分工、§1.12 显式类型化与可降级服务取法）与 §3.4 WYSIWYG、spec `../spec.md`（4 Goal，方案节已定三条创建径、归属反推、在途互斥）、探针 `probes/desktop-workbench-mechanics/README.md` §2–§6、M2/M3 设计正本 `specs/forge-workbench-panorama/design/architecture.md` 与 `specs/forge-workbench-milestone-ops/design/architecture.md`。
>
> 现状事实（已核实）：本工作树 `plugins/forge/ui/workbench` 目前只到 M1——`page/` 尚无 `data/` 子目录、`page/session.tsx` 是纯占位引导（conversation 非 null 直接透传，null 出 EmptyState）、`skeleton/slots.ts` 的 `ForgeWorkbenchProps` 已含 `{ service, entry, active, conversation }`（宿主四元组，探针 §2 核实）。M4 依赖 M2 先行落地（`page/data/`、`WorkbenchDiagFace`、blocks 禁令），落地顺序 = M2 → M4；若 M2 尚未合入本分支，M4 任务前置为 M2 合入，不复制 data/ 结构。

## 1. 模块清单与落点

```
plugins/forge/ui/workbench/
  blocks/session/                    新增（业务组件域目录，唯一 M4 新目录）
    session-block.tsx                会话位业务组件：worktree 选择 + 新建入口 + 无会话引导
    create-model.ts                  纯逻辑：三径分派状态机（idle/creating/cancelled/failed）、
                                     在途互斥、创建请求组装（function 档单测对象）
    resolve-tree.ts                  纯逻辑：路径规范化 + 工作区清单→树匹配 + 归属→树反推投影
    mirrors.ts                       工作台服务窄接口镜像 + 运行期形状校验（见 §3）
  page/
    session.tsx                      修改——从占位改装配：owned 判定、句柄组装、下传 SessionBlock
    index.tsx                        零改动（props.service 已在 ForgeWorkbenchProps 内可达）
    data/
      worktree.ts                    新增——forgeWorktree 清单 typed 包装（缺席 = 降级信号，沿用 M2 remote 纪律）
      sessions-source.ts             新增——官方 sessions/workspaces 快照读缝（self-anchor 同源口径，
                                     inject 子 fiber 具名直读 + reflect 回退，逐调用现查）
  atomic/                            按需补官方缺件（select-dropdown / scrollable-list M2 已有，
                                     预计仅长分支名省略所需小件；登记 ownership.md）
```

依赖方向沿用 M2 全部规则：blocks/session 禁 rpc\*、禁引 page；镜像与快照读缝全在 page/data；blocks 只收 props 句柄。

### 1.1 为什么落 blocks/session/ 而不是 page 层

- spec 方案节明文「选择控件、创建流程、无会话引导、归属反推是业务组件（project 域）」——M2 已把业务组件的归属目录定为 `blocks/<数据来源域>/`，session 的数据来源（worktree 清单 + 官方会话/工作区快照）自成一域，独立成目录使单块降级与测试隔离成立。
- `page/session.tsx` 只做装配（M2「page 唯一装配面，不做视觉」），现状占位逻辑整体迁入业务组件。

## 2. props 形状与数据来源

```ts
// blocks/session/session-block.tsx
export interface SessionBlockProps {
  /** 宿主会话节点（page 原样透传，业务组件不解析其形状） */
  readonly conversation: ReactNode
  /** 当前会话是否归属本工作台（装配层判定，见 §4——显示=实际归属的唯一状态源） */
  readonly owned: boolean
  /** 树清单句柄（page/data/worktree.ts 包装；缺席/取不到 = ready:false → 错误态+重试） */
  readonly trees: SessionTreeFace
  /** 创建执行器：三径编排的唯一出口（page/data 装配，内部过镜像校验） */
  readonly create: CreateSessionExecutorFace
  /** 诊断发射（M2 WorkbenchDiagFace，blocks 不直接发射、失败经回调上抛由 page 记） */
  readonly diag: WorkbenchDiagFace
}
```

- `SessionTreeFace { ready: boolean; trees: readonly WorktreeRow[]; reload(): void }`——M2 faces.ts 同款形状（ready 为当次现查结果，非缓存状态位）。
- **归属反推数据源**：官方 `sessions` / `workspaces` 快照（`task-loop/ui/self-anchor.ts` 同源口径）——活跃会话 → workspaces 快照行 path → 路径规范化 → 匹配本项目树。反推纯函数落 `resolve-tree.ts`，快照读缝落 `page/data/sessions-source.ts`。
- 树清单与工作区清单任一取不到：控件错误态 + 重试（spec 明文），不猜测目标。
- 无归属会话（owned=false）：显示本项目第一棵树为待选默认值，创建前可改选。

## 3. 三条创建径的装配与窄接口镜像

### 3.1 服务取法：props 主径 + inject 子 fiber 副径

- **主径**：宿主渲染工作台组件时传入的 `props.service`——`page/index.tsx` 已在 `ForgeWorkbenchProps` 内拿到，装配时直接递达 `CreateSessionExecutorFace` 实现。业务组件只消费属性、不读模块级宿主对象（spec 组件组织节明文）。
- **副径**：装配层若需在工作台组件之外取服务（无会话引导的宿主侧判定、非激活期预备），按 2026-12-16 用户裁决走 `ctx.inject(['desktopWorkbenches'], scoped => scoped.desktopWorkbenches)` 子 fiber 具名直读（M1 判例 bug 29a7ab8e：同批启动 `ctx.get` 严格模式取不到）。M1 的 `register.ts` 已是该取法先例。两条径同一服务实例。

### 3.2 窄接口镜像：forge 侧，不进 lib

```ts
// blocks/session/mirrors.ts —— 结构同型，不做 any/unknown 逃逸（AGENTS §1.12）
export interface WorkbenchSessionServiceFace {
  newSession(workspaceId: string): Promise<SessionCreateResult>
  newWorkspaceSession(): Promise<SessionCreateResult | undefined>  // undefined = 用户取消
}
```

- **落点 = forge 侧**（`blocks/session/mirrors.ts`，被 page/data 的执行器装配引用）：这是 forge 插件对 Desktop 私有面的专属依赖，与 project `open-session.ts` 的 `OpenSessionPlatform` 先例同构——镜像跟着唯一消费方走，不进 lib（lib 是跨插件共用面，放私有依赖镜像会把闭包包的形状扩散成公共契约）。
- **运行期形状校验**：调用前逐方法做属性存在 + 可调用性检查（`typeof === 'function'`），手写谓词、**不引第三方 schema 库**——spec 关键事实二明文，且 AGENTS §1.10 的 zod 限「包内部数据」，宿主对象不属此类。校验不过 = 该操作降级不可用 + warn 诊断，不抛错、不炸页面。返回形状由窄接口声明（探针 §2 已核实的 promise 形态），实现期按探针复核返回值字段后定稿 `SessionCreateResult`（最少含 sessionId；不可得则 `void` + 以快照反推收尾）。
- **Desktop 升级锚点**：`mirrors.ts` 文件头注释记录依赖时的 Desktop 版本与探针锚点（`client.js:3220,3227` 四元组 / `client.js:3253` 服务登记 / 探针 README §2/§6）；Desktop 升级后复跑 `probes/desktop-workbench-mechanics/`（第二轮只需 `extract-wb-client.mjs` 按 file 读 `client.js`，不解整包）。
- `ensureSession` 本期不镜像、不调用（恢复径属后续里程碑）。

### 3.3 目录选择器归属

插件不直接调 `ctx.uiWorkspace.pickDirectory`——它由 `newWorkspaceSession()` 内部承担（spec 复用核销明文）。`newWorkspaceSession()` 返回 undefined 即用户取消。project `directory-flow-face.ts` 的 pickDirectory 取法仅作形状参考，不复制通道组合逻辑。

## 4. 归属判定与显示：单一状态源

**决策：`owned` 由装配层经工作台服务 state 窄读判定，树显示由官方快照反推——两者共用同一判定缝。**

- 缝的形状：`desktopWorkbenches` 服务实例上的 `state.sessionBindings`（宿主判定式 `state.sessionBindings[currentSession] === entry.id` 的同源数据，探针 §2/§5）以结构同型窄读 `state?: { sessionBindings?: Record<string, string> }` 进镜像，运行期形状校验、缺席/漂移 fail-soft 为「无归属」。
- 理由：官方 sessions/workspaces 快照**无法区分**归属会话与原生会话——同一工作区可被两种径共用，仅凭快照路径反推会把原生会话误判为归属、引导条件不可判定。读的是 `desktopWorkbenches` 服务（M1 已在消费的 cordis 服务，inject 子 fiber 正门），不是 spec 禁止直读的 host 侧 `desktopWorkbenchOwnership` 只读服务——遵守 spec 禁令的字面与意图（不经 reflect 读 ownership 服务）。**此为对 spec 关键事实三的解释性决策，实现前经主会话确认。**
- 由此「显示 = 实际归属」只有一个状态源：`owned = bindings[currentSession] === entry.id`；owned 时树 = 反推（workspace path → 规范化匹配树），反推不出（路径未注册）按无归属呈现默认树；不 owned 时引导创建。不保存「上次选中」，编排函数签名不含任何记忆/历史参数（spec function 档防判例复发断言，AGENTS §3.4 判例 2026-10-24）。

## 5. 在途互斥与作废

`create-model.ts` 状态机（function 档单测对象）：

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> creating: create(tree)（仅 idle 可发起）
  creating --> idle: 成功 → 以实际归属刷新显示
  creating --> idle: 取消（undefined）→ 无痕返回
  creating --> idle: 失败 → 错误提示 + 诊断
```

- 同一时刻最多一个创建请求：`creating` 期间再点新建 = 忽略（不发第二请求）。
- 在途切树：只更新待选值，不发起请求；请求完成后显示以**实际归属**（重新判定 owned + 反推）为准，待选值保留供下次创建。
- 在途切走页面/关闭工作台：不把界面拉回；宿主已保证工作台被移除时不绑定（探针 §2），客户端不做复活逻辑。
- **宿主单点 vs 客户端竞速的边界**：归属正确性、重复归属拒绝、移除安全由宿主单点保证；客户端只负责「不发第二个请求」与「过期结果显示作废」——响应返回时若代次已变（用户已切树），结果不驱动显示，仅触发归属重判定。客户端不试图修正或撤销宿主侧已落绑定。

## 6. 失败收尾与诊断

| 情形 | 收尾 | 诊断事件 |
|---|---|---|
| pickDirectory 取消（newWorkspaceSession → undefined） | 回 idle，零痕迹（无目录/工作区/会话/绑定——宿主行为保证） | 不发（info 以下，不污染诊断面） |
| 工作区创建失败 / 会话创建失败（promise reject） | 回 idle，控件就地提示失败，选中与待选值保留 | `forge-workbench.create-failed`（error）——执行器包装 catch 处发射，payload `treePath, action, message` |
| 服务形状校验不过 / 服务缺席 | 该操作降级不可用（按钮禁用态 + 说明），页面不炸 | `forge-workbench.create-unavailable`（warn），发现即发一次 |
| 树/工作区清单取不到 | 控件错误态 + 重试（spec 明文） | 沿用 M2 `forge-workbench.read-failed` / `service-unavailable` |

- 发射全部经 M2 `page/data/diag.ts` 的 `WorkbenchDiagFace`，前缀 `forge-workbench.*`（M2 §6 约定）；blocks 不直接发射——失败经回调上抛由 page 记，与 M2/M3 同纪律。两个新事件名在 diag.ts 注释登记位补记。

## 7. 改动范围核对

| spec 列项 | 核对结论 |
|---|---|
| `plugins/forge/ui/workbench/session/**` 新增 | 按 M2 目录约定落 `blocks/session/`（业务组件域），spec 路径写法 `ui/workbench/session/` 理解为 session 域业务件，实现落 blocks/session/——spec 文字与 M2 目录制有出入，以本文为准，不新开 `workbench/session/` 平级目录 |
| `page/**` 修改 | 仅 `page/session.tsx`（装配改写）；`page/index.tsx` 零改动（service 已在 props）；`page/data/` 增两读缝 |
| `atomic/**` 修改 | 仅当选择控件缺官方小件时补（select-dropdown / scrollable-list 已在），登记 ownership.md |
| `package.json` 版本递增 | chore 档独占：minor +1，与功能改动同一提交 |
| **lib/api DTO / remote 变更** | **零必要**——forge 零自有域数据成立：树清单走既有 `forgeWorktree` 命名空间 typed 包装（page/data/remote 模式，无新端点），归属反推走官方快照 + 既有 `worktree.resolve`，归属登记全在宿主。spec 改动范围表未列 lib/api/remote，与本文结论一致，实现时不得新增 |

跨 Spec 冲突核对（候选 = panorama 已完成、milestone-ops 已批准）：M4 新增的 diag 事件名、`page/data` 读缝模式、props 句柄注入均沿用 M2/M3 已定规则，无相交冲突；唯一文档同步点 = 本文件 §4 的归属判定缝解释需主会话确认后视情回写 spec 关键事实三。

## 8. 决策理由汇总

| 决策 | 理由 |
|---|---|
| 业务件落 blocks/session/，page/session.tsx 只装配 | spec 明文业务组件 + M2 blocks/<域> 目录制；单块降级与测试隔离 |
| 镜像落 forge 侧 blocks/session/mirrors.ts | 私有依赖镜像跟唯一消费方（open-session.ts 先例）；进 lib 会把闭包包形状扩散成公共契约 |
| 形状校验手写谓词，不引 schema 库 | spec 关键事实二明文 + AGENTS §1.10 zod 限包内部数据 |
| owned 判定走 desktopWorkbenches state 窄读 | 官方快照分不出归属会话与原生会话，引导条件不可判定；读的是已消费服务非 ownership 只读服务 |
| 创建一律经 props 递达的执行器，编排纯逻辑收 create-model.ts | spec 注入缝要求；签名无记忆参数防 §3.4 判例复发 |
| 过期结果显示作废 + 宿主单点保归属 | 客户端不修正宿主侧绑定，双保险不重复兜底 |
| lib/api DTO / remote 零变更 | forge 零自有域数据；全部数据源既有（forgeWorktree、官方快照、宿主服务） |
