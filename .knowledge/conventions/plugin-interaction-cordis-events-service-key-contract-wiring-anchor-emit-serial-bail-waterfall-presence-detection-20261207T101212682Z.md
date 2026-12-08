---
title: 插件间交互契约——分工线、分发模式、契约单源与类型化、丢失语义、在场性、接线锚、盘点基线
summary: >-
  插件间全部跨插件交互契约的统一纪律（用户裁决 2026-12）：①三条硬规则——inject 名单只含官方服务；插件之间只经
  emit/bail/serial（要数据同步用 bail、异步用 serial，同步执行段如互斥守卫 apply 必用 bail）；契约在 lib
  单源、提供方缺席查询返回空；不动的三类 = 浏览器侧 ui 半（归
  M3）、官方 profileContext、forgeWorkbench 工作台桥服务键（M3 用户裁决——同步取值 +
  共享可变快照语义，事件模型不适配；单源 lib/ui/src/workbench-service.ts）；②分工线——服务键限官方服务与包内，点名取数走 serial，不点名取首个有效答复走
  bail/serial、层层包裹走 waterfall、只告知走 emit；③分发模式以官方 cordis EventsService
  为准，不自造事件总线，监听方缺席即丢弃、serial 抛错按提供方缺席降级；④契约单源在
  lib（host→lib-api、UI→lib-ui、目录键→lib-path），插件间零
  import、类型化强制、不写键名/事件名字面量；⑤丢失语义——事件只保发出不保送到，每个事件必配事后自愈路径，例外须显式登记，emit
  不得改阻塞；⑥在场性——调用期现查禁止 memoize，缺席 fail-soft 留诊断；⑦接线锚——每契约双方生产接线由结构测试锚定，拆任一侧即失败（判例
  bug ec682458）；⑧盘点基线随 tests/contract/cross-plugin-wiring.baseline.json 落盘 +
  事件监听纪律（ctx 登记、serial 查询单监听方、监听体不向发射方抛错）。
keywords:
  - plugin-interaction
  - cordis-events
  - service-key
  - contract
  - wiring-anchor
  - emit
  - serial
  - bail
  - waterfall
  - presence-detection
id: >-
  plugin-interaction-cordis-events-service-key-contract-wiring-anchor-emit-serial-bail-waterfall-presence-detection
status: unconfirmed
version_ts: '2026-12-08T16:20:00.000Z'
updated: '2026-12-08T16:20:00.000Z'
type: conventions
candidate_of: plugin-service-presence-detection-conventions
---
# 插件间交互契约（用户裁决 2026-12）

> 正本 = docs/conventions/plugin-interaction-contract.md（提交 9a8f575a）。本条目为正本的自含全文形态，正本改版时同步。

## 范围

- 适用：插件之间的全部跨插件交互契约——ctx 服务键、cordis 事件（含 `bail` / `serial` / `waterfall` 分发）、会话事件（`session.append` 写入的类型键）、Typert 命名空间、UI 槽位、window 全局。
- 不适用：同一包内主插件与子插件的交互、bundle patch 的配置行。非 ctx 形态（会话事件、Typert、槽位、window 全局）不要求改成服务键，但契约单源、类型化、接线锚要求同样适用。

```mermaid
flowchart LR
  A[调用方点名某个插件要结果] -->|ctx 服务键 默认| B[提供方]
  A -->|serial 事件<br/>两插件整体事件化时| B
  E[调用方不点名，问有谁处理] -->|bail 或 serial| D[零到多个监听方]
  C[只告知，不关心谁听] -->|emit| D
  B -.契约单源.-> L[lib]
  D -.契约单源.-> L
  L --> T[编译期类型]
  L --> W[接线锚测试]
```

## 分工线

- 调用方点名某个插件要结果 → 默认走 **ctx 服务键**（服务键限官方服务与包内交互；插件之间的点名取数改走 `serial` 查询事件，见下节三条硬规则）。
- 两个插件经裁决整体事件化时，点名取数 → 走 **`serial`**，前提是该事件名只有一个提供方。
- 调用方不点名、只问「有谁处理吗」并以首个有效答复为准 → 走 **`bail`**（同步）或 **`serial`**（异步）。
- 需要层层包裹官方行为 → 走 **`waterfall`**。
- 发射方不关心谁听（只告知）→ 走 **`emit`**。

## 三条硬规则（插件之间，全仓适用）

1. **inject 名单只含官方服务**：插件的 `inject` 名单只出现官方提供的服务，不出现其它插件提供的服务。
2. **插件之间只经 `emit`、`bail` 与 `serial`**：只告知用 `emit`；要数据取首个应答，同步用 `bail`、异步用 `serial`——选用口径：消费点所在执行段必须保持同步（如安装互斥守卫的 apply 是不可分割同步段）时用 `bail`，可接受 `await` 时用 `serial`。
3. **契约在 lib 单源，缺席返回空**：事件名、载荷、返回值类型在 lib 单源；提供方缺席时查询返回空，消费方按缺席口径降级并留诊断。

不动的三类（不在上述规则范围）：

- 浏览器侧 ui 半的跨插件交互——归 M3。
- dsh launcher 提供的 `profileContext`——官方服务，安装互斥守卫 Path B 判据读它的 `startedBundles`。
- `forgeWorkbench` 工作台桥服务键（M3 用户裁决）——桥消费面需要同步取值与共享可变快照语义，事件模型的异步分发与不可变应答不适配，不改走 `serial` 查询；键名与桥接口单源 `lib/ui/src/workbench-service.ts`（`FORGE_WORKBENCH_SERVICE`），提供方为 project ui、消费方经该单源的类型化取面/登记/订阅助手访问。

## 事件分发模式

以官方 cordis `EventsService` 为准（装载版本的 `lib/types/events.d.ts`）。全部经 `ctx.on` / 五种 `ctx.<mode>` 原生方法收发，不自造事件总线。

| 模式        | 分发行为                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `emit`      | 逐个调用；返回值与返回的 promise 一律不等不收                                                        |
| `parallel`  | 全部并发，等所有监听方结束；任一失败以 `AggregateError` 抛出                                         |
| `bail`      | 按注册顺序同步调用；首个非 `null`、非 `false`、非 `undefined` 的返回值即停止分发并返回（`isBailed`） |
| `serial`    | 与 `bail` 相同，但逐个 await                                                                         |
| `waterfall` | 末位参数为 `next`；监听方由外到内包裹，不调 `next` 即否决后续与内建行为                              |

共性：

- 按事件名广播，无寻址。
- 监听方未装载即丢弃（零监听器时直接丢弃，不报错）。
- 作用域隔离下的监听收不到其它作用域的分发（`global: true` 除外）。
- `serial` 查询的监听方在场但抛错时，错误抛给发射方——发射方必须按提供方缺席口径捕获降级并留诊断。

## 契约归属与类型化

- **单源在 lib**：键名、事件名、载荷类型在 lib 单源定义；插件之间零 import，对方不存在也能编译。
  - host 侧契约 → `lib-api`（如 `plugin-events.ts` 的事件名常量、`Events` 接口扩展、`plugin-contracts.ts` 的服务键）。
  - UI 侧契约 → `lib-ui`；目录键 → `lib-path`。
- **类型化强制**：
  - 服务键必须携带接口类型（`inject` 拿到的服务是编译期类型）。
  - 事件名经官方 `Events` 接口扩展声明（`declare module` 合并），载荷与返回值类型随之声明——`ctx.emit` / `ctx.serial` / `ctx.on` 对键名与参数做编译期检查。
  - 插件源码只准经 lib 导出的常量或类型化收发函数收发契约，不写事件名/键名字面量（结构测试据此识别调用点）。

## 丢失语义

- **事件只保证发出，不保证送到**：零监听器时直接丢弃，无任何回执。
- 每个跨插件事件必须配一条**事后自愈路径**（查询时或下一次相关操作时对账，使状态收敛到与事实一致）。
- 经用户裁决接受停滞范围的事件，必须在契约登记处写明触发收敛的条件，作为**显式例外**。
- 典型形态（判例：spec 与 task-loop 事件化，spec `plugin-interaction-contract-m1-foundation`）：
  - 告知事件丢失 → 消费方的下一次写动词或同容器的下一个事件时收敛。
  - `serial` 查询无应答 → 按提供方缺席口径返回空并降级，下一次调用现查重试。
- `emit` 发射侧不得为防丢失改用阻塞等待——确需回执就改用 `serial`，不改 `emit` 语义。

## 在场性

- 插件可中途装卸，一切跨插件消费点**调用期现查，检测永不缓存、禁止 memoize**。正本细则见 `plugin-service-presence-detection.md`。
- 缺席时 **fail-soft 并留诊断**（`emitDiag`，见 `diagnostic-emit-discipline.md`）；不得以异常被吞掉为由静默失败。
- 已发出的消息文本允许携带求值时快照（消息即事实），快照不构成缓存。

## 接线锚

- 每个契约必须**同时有**生产提供方（或发射方）与生产消费方（或监听方），由结构测试扫描源码判定（`tests/contract/cross-plugin-wiring-anchor.test.ts`）；`apps/*` 里的字面量消费点按源码扫描计入。
- 拆除任一契约任一方的接线，结构测试必须失败并点名该契约。
- `bail` / `serial` / `waterfall` 型契约的监听方在官方包内时，只锚本仓发射方与分发模式。
- 判例：bug ec682458——函数写好但生产无调用点，单侧替身测试全绿仍属死接线；接线锚测试门即为该缺陷面立。

## 盘点基线

- 跨插件交互按分发渠道逐条登记为盘点清单，作为接线锚结构测试的输入。
- 清单正本随基线文件落盘（`tests/contract/cross-plugin-wiring.baseline.json`），不写进规范正文或 spec；未通过的存量条目逐条列在基线文件里，由后续里程碑清零。

## 事件监听纪律

- 所有监听经插件自己的 ctx 登记，随插件卸载自动撤销，不手工反注册。
- 取首个应答的 `serial` 查询事件（带 `forge/` 前缀）全仓只允许一个监听方：`[]` 等空值也终止分发，多一个同名监听会遮蔽真提供方。
- 告知事件的监听体一律不向发射方抛错：非本容器的事件静默跳过，其它异常留警告诊断。
- 监听方用活动句柄写会话日志（如 `forge/spec-handoff` 经 agents 注册表取 `Agent.session`）不触单写者铁律，前提与词汇表登记要求见 `official-mechanics-interception.md` 与 spec 卷宗的源码核销记录。
