# 设计：左栏项目列表官方 WorkspaceBrowser 直渲

> Spec：[spec.md](../spec.md)（approved）· Roadmap `project-management-officialization` M1
> 本文档汇总三份专家产出，只引用不另设设计：
> 架构 [architect.md](architect.md) · UI [ui-usage.md](ui-usage.md) · 测试 [test-strategy.md](test-strategy.md)
> 实现参考：探针 `probes/sidebar-official-ui-feasibility`、`probes/workspace-registry-readiness`

## 0. 实施波次与依赖

```mermaid
flowchart LR
  A["A 迁移改址<br/>workspaces-snapshot 落位<br/>深路径 import 改址"] --> D["D 退役删除<br/>sidebar/ · sidebar-face<br/>翻 SIDEBAR_SHADOW_RETIRED"]
  B["B 缝组件 + 语言包<br/>additive"] --> E
  C["C host 半场<br/>事件订阅 · 对账反转"] --> E
  D --> E["E apply 装配行收口<br/>与 D 同提交"]
```

- A / B / C 可并行；D 必须在 A 之后；E 与 D 同提交收口。详见 architect.md「实施顺序」。
- 出口契约（本 spec ↔ 迁移 spec）：本 spec 删 `SIDEBAR_WORKSPACES_SLOT` 与 `./client-ui/sidebar` 出口、翻开关为 true；`sidebarOf` / `SIDEBAR_ANY` / `SIDEBAR_SKELETON` 与 23 个 skip 的撤除归迁移 spec 独占。

## 0.1 依赖边界（AGENTS §1.3）

`plugins/project` 对仓内件只经 `@dsh-forge/lib-*`（现状核销：全包零 `packages/*`、零 `apps/*` import）；core 的 `forgeProjects` 服务经 ctx 服务键现查消费（`host/index.ts:231` `face.reflect?.get?.("forgeProjects")`），不走 import。本设计不新增任何越界边：

| Goal | 落点 | 边界 |
|---|---|---|
| 1 | 插件内迁出 `workspaces-snapshot/`；品牌样式迁 `apps/web` | 方向 = apps 消费插件出口（宿主 wiring），插件不反向依赖 apps |
| 2 | `plugins/project/ui/directory-flow*`；注册经 RPC 通道 `createForgeRpcClient().projects.register` | 类型经 `lib-api/dto/project`（type-only） |
| 3 | `plugins/project/ui/locale/` | 仅官方 `@deepseek-ai/dsh-client-locale` |
| 4 | 事件订阅与删行/回写落 `plugins/project/host`；对账反转与 `requireRegistry` 改在 `packages/core` 自身 | 插件不 import core：共库形态下插件与 core 打开同一 `forge.db`（`host/index.ts:105-109, 185-193`），插件 repo 直写 SQL 落在真源表；两侧收敛靠 B12/B13 终态语义 |

## 1. Goal 1 卸影子与迁出

- 迁出落点 `plugins/project/ui/workspaces-snapshot/{types.ts,use-forge-projects.ts,index.ts}`，出口 `./client-ui/workspaces-snapshot`。
- 断环：`anchored-projects.tsx` 只深文件 import 两个具体文件（不经桶）；桶单向再导出 `anchored-projects` 的 `useWorkspaceProjectMap`/`resolveWorkspaceProjectMap` 与 `rpc.ts` 的 `createTypertRpcClient`——环化为 DAG。
- 壳侧只改 import 地址（`apps/web/src/workbench/anchored-projects.tsx:10-15`、`ShellHost.tsx:384`、`anchored-projects.test.tsx:17`），零逻辑改动；`package.json` 出口表删旧增新。
- 品牌件样式 `.dswf-sidebar-brand-mark/-name` 迁壳侧 `apps/web/src/views/sidebar/`，class 名保留（DOM 白名单与 e2e 锚不动）。
- pin-15 补偿 CSS：官方 `.regionArea` 已 flex column，预判删；以无插件官方宿主折叠/展开两态实机对照裁决。
- 使用面：左栏五功能全由官方承载；分组/改名/删除/入口类文案经 zh-CN 语言包覆盖，置顶/归档/搜索/会话行操作/状态徽章为官方原有保留（文案对照见 ui-usage.md「Goal 1」）。

## 2. Goal 2 添加入口缝组件

```mermaid
flowchart LR
  OF["官方 WorkspacePicker<br/>flowOwner props"] --> S["DirectoryFlowSeam<br/>headless · priority -100"]
  S -- "open 上升沿" --> M["官方 Modal<br/>title=workspace.adding? → workspace.add"]
  M --> F["AddProjectFlow<br/>表单零改动"]
  F -- onPicked --> CW["官方 createWorkspace"]
  S -- "observe ctx.workspaces.list" --> R["projects.register<br/>createForgeRpcClient"]
```

- 落位：`ui/directory-flow-face.ts`（注册面）+ `ui/directory-flow/{DirectoryFlowSeam.tsx,attach.ts}`；复用 `keyed-section.ts` 落座，本体零改。
- 两根注入缝：observable factory prop（`ctx.workspaces.list` 经插件闭包，`ui/index.ts:245` inject 已声明）+ RPC 工厂（复用 `flow-actions.ts:37` 通道）。
- 与 AddProjectFlow 的边界：经既有 `FlowActionsDeps.register` 注入缝后移注册时点，表单零改动。
- UI 组合（ui-usage.md）：Modal 用官方 `@deepseek-ai/dsh-client-ui-primitives` 非 headless 形态；title 复用覆盖键 `workspace.add`（「添加项目」），closeLabel 取官方 common `t('close')`；取消/关闭/Esc ≡ onCancel 零写入；busy=true → 提交禁用 + 关闭守卫。
- 失败叠加：官方 createWorkspace 抛错时官方先关 flow 再自弹错误 Modal——单层呈现、无双弹；我们的 `onError` 只接选取交互失败。
- 等待期：表单原位保留 + 提交禁用 + 等待指示（`workspace.adding`「正在添加项目…」）；**无超时**，用户关闭 Modal = onCancel 放弃本次挂接（官方已建实体留在列表，重新添加自愈）。

## 3. Goal 3 语言包

- 落位 `ui/locale/{zh-cn.ts,face}`；inject `'locale'` 已在场（`ui/index.ts:248`）；disposer 聚合后经 `ctx.effect` 登记。
- `addLanguage({ id:'zh-CN', label:'中文（中国）', fallback:'zh' })`；覆盖表 17 键 + 新增 `workspace.adding`；`picker.*` 不预加，由契约测试「官方 zh 含『工作区』键集合 == 覆盖表」实证。
- 自动生效依据与残余见 spec §2「文案改写」。

## 4. Goal 4 善后跟随

- 事件订阅落 `plugins/project/host/index.ts` 插件体；域本体 `host/projects/workspace-follow.ts`（载荷窄类型本地声明，升版漂移面已入台账）。
- 与 core 的关系：**终态单源而非代码单源**——AGENTS §1.3 lint 边界封死跨包 import，双实现靠 B12/B13 收敛语义对齐。
- 删行与改名回写：集成态经 ctx 服务键委托 core（lib-api 新增「按 workspaceId 解析项目」与 `deleteProject` 动词；改名走 `updateProject`），单装态走插件自有 repo。共库（同一 `forge.db`）≠ 同表——core 写 `projects`，插件 repo 读 `project_projects`/`project_workspaces`；直写插件表在集成态落空（bug 7b50891f，裁决 2026-12-03）。
- core deps：`registry: WorkspaceRegistryPort | undefined` + `requireRegistry` 抛错收窄（注册径 fail-loud）；对账径原生可空（B9a 门）。
- `reconcileProjectRef` 拆为 `repairProjectRef`（注册径归并不删行）与 `reconcileProjectRow`（对账径删行 + relink UPDATE 后 setTitle 对齐 forge 名）。
- 就绪门只留门不补跑（在场保证来自 inject 声明）；运行期重载的桥面死快照为既有缺陷 bug `7c8fa6f7`，不在本范围。

## 5. 测试策略（摘自 test-strategy.md）

- 结构纪律归 `tests/structure/d44-sidebar-official-retirement.test.ts`（目录缺席/出口缺席/零 registerSidebarFace/零 setLocale/路径 pin）；跨包契约归 `tests/contract/`（pin-03 改锚官方包、新 pin-16 覆盖表 == 官方 zh 键集合）。
- 夹具：缝组件 createRoot（照 `use-forge-projects-mount-race.test.tsx`）+ observable fake + RPC fake + register spy；语言包 fake ClientContext + 用例内 `vi.stubGlobal('window'|'navigator')`、`afterEach` 还原；core `setup()` 加 `{registry:false}` 可选参数；DomainChanged 载荷形状测试树内单源；改名三条集成测试落 `plugins/project/host/projects/*.integration.test.ts`。
- 官方 zh 字典读取：优先 import 官方包，不可导出才降级读文件 + `require.resolve` 路径 pin。
- B2 以官方结构锚断言（e2e 禁视觉坐标），截图为人工旁证；B3「入口激活」由 `web-shell` e2e 承载。
- 执行顺序：结构/契约 → 单元 → 集成 → e2e 定向 → 退役提交后全量基线 + e2e 门；真机取证按 AGENTS §1.8 先廉价后昂贵。

## 6. 未决事项（实现期定，不阻塞拆解）

| # | 事项 | 归属 |
|---|---|---|
| 1 | 邻接类型迁出集合（`LedgerWorkspaceRow` 等）按 tsc 收敛定 | architect G1 |
| 2 | `WorkspaceSnapshot` 窄类型落 directory-flow 本地还是 `workspaces-snapshot/types.ts` | architect G2 |
| 3 | 官方 createWorkspace 失败后 AddProjectFlow 的 `finish` 通知是否二次开 Modal | architect G2 / 实施确认 |
| 4 | 回写直写 SQL 触碰 `updated_at` 是否影响 hero picker 排序 | architect G4 |
| 5 | 官方 zh 字典读取产物路径；pin-03 官方槽声明可否 import | test-master ①②（探针） |
| 6 | `requireRegistry` 实现形态与「缺席即抛」用例 | test-master ⑥ |
| 7 | ui-workspace / ui-slots / ui-renderer rc.5 与官方 HEAD 版本差异 probe | test-master ⑦ |
| 8 | pin-15 补偿 CSS 删/留 | 两态实机对照裁决 |
