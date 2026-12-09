# 技术设计：插件依赖缺席观察面（plugin-required-dependency-failure）

- Spec：`.forge/specs/plugin-required-dependency-failure/spec.md`（已批准，28 条 AC）
- 探针：`.forge/probes/plugin-required-dependency-failure/RESULT.md`（P1–P4 + 宿主版本复跑 4.0.4/1.0.5）
- cordis 正本：`node_modules/.pnpm/@deepseek-ai+cordis@4.1.0_@_21d63b4d8d451ad2a3b177004fe67960/node_modules/@deepseek-ai/cordis/lib/index.js`（下称 cordis，行号即该文件）
- 交付分支：plugins 分支（worktree `Z:\project\dsh\dsh-forge\.forge\worktrees\plugins`）；行号引用均以该 worktree 为准
- 档位：function；纯逻辑 tier（内存 cordis 根，不要求真机取证）

## v2 变更（相对 v1）

v1 的落点 `packages/core/src/diag/` 与 `apps/host/src/boot/child.ts` 已随 `host-and-packages-retirement` 整体退役（交付分支上 `apps/`、`packages/` 均不存在，host-and-packages-retirement 后 forge 是一组装进官方 dsh 的插件，无自属宿主进程 `main()` 可挂接线）。本版按 plugins 分支结构重做落点，保留 v1 中仍成立的判定规则、去抖、去重、info 派生、故障自报与测试策略逐 AC 对账：

| 项 | v1 | v2 | 理由 |
|---|---|---|---|
| 判定纯函数落点 | `packages/core/src/diag/plugin-dep-judge.ts` | `lib/diag/src/plugin-dep-judge.ts`（lib-diag 新模块） | core 退役；diag 域单源在 lib-diag，判定纯函数是诊断域能力，落 lib 基座供插件消费 |
| 接线落点 | `apps/host/src/boot/child.ts` `main()` 装配段 | 新独立插件 `plugins/plugin-dep-watcher`（零 inject） | 宿主退役后唯一装配缝是插件 apply；v1 否决插件形态的两条理由已被「零 inject + 挂载即初始全量求值」消解（§3.6 重论证） |
| 诊断契约落点 | `packages/contracts/src/diag.ts` | `lib/api/src/diag.ts`（contracts 已归并 lib-api） | 退役迁移；DiagEventPayload 单源现居 lib/api/src/diag.ts:22 |
| `process` 取值 | `'child'`（观察宿主 boot child） | `'main'` | 无自属宿主；插件经官方 loader 装进 dsh 主进程，仓内全部插件 host 面 emit 点先例均为 `'main'`（§4.2） |
| 测试落点 | `packages/core/src/diag/*.test.ts` + `apps/host/.../loader.test.ts` | `lib/diag/src/plugin-dep-judge.test.ts` + `plugins/plugin-dep-watcher/tests/`（含 loader 形态测试） | 退役迁移；vitest projects 需各加一行（vitest.config.ts:109 lib-diag 已在；新插件项目行新增） |
| cordis/loader 测试依赖 pin | `apps/host` devDependency | `plugins/plugin-dep-watcher/package.json` devDependency | 宿主退役；两包已在 pnpm-lock 可解析（1.1.0/4.1.0） |
| 订阅面结构化最小面理由 | 「core 免 cordis 编译期依赖」 | 不再需要——插件本就 peer cordis（AGENTS §1.3 新增插件姿态），类型化直接用 cordis 类型 | 依赖约束随宿主退役失效 |

未变：判定规则四条（§2.3）、去抖窗口语义、info 派生规则、watcher-error 故障自报、三 event 名与 payload 字段、三事件/去抖/去重的全部 AC 对账结论。改版（disc-2，bug 44549c64）：去重状态键由 fiber 对象身份改为进程级去实例化的 uid+服务键（§3.5），并新增挂载自报 `plugin-dep-watcher-attached`。

## 1. 总体形态

```mermaid
flowchart LR
  subgraph judge["纯逻辑 lib/diag/src/plugin-dep-judge.ts"]
    JF[judgePluginDepAbsence：无记忆、不 emit、零依赖]
  end
  subgraph wiring["接线 plugins/plugin-dep-watcher/src/index.ts（插件 apply 内）"]
    S[ctx.on internal/service / status / plugin] --> DEB[去抖：可注入时钟]
    DEB --> EVAL[求值：registry 快照 + ready 键集]
    EVAL --> J[调 judgePluginDepAbsence]
    DEDUP[去重状态 WeakMap&lt;ctx, Map&lt;uid, 条目&gt;&gt;（进程级去实例化）] <--> EVAL
    EVAL --> E1["emitDiag(ctx) plugin-dep-absence error/warn"]
    EVAL --> E2[plugin-dep-recovery info]
    EVAL -.catch.-> E3[plugin-dep-watcher-error warn]
  end
  J --> JF
  PATCH["cordis.patch.yml insert 行 → 官方 loader 装载 → apply(ctx)"] --> wiring
  wiring --> CTX["官方 dsh 宿主 cordis 根 ctx"]
```

- 判定纯函数：无记忆、无 emit、无 cordis import——入参全是快照与键集；落 lib-diag，不依赖任何运行时。
- 接线：订阅、去抖、去重、info 派生，全部落在新插件 apply 体内；诊断经 `emitDiag(ctx, …)`（lib-diag）发射。
- 装配：插件自带 `cordis.patch.yml` insert 行，由官方 loader 激活（仓内每个插件一份 patch 的既有形态，plugins/quote-reference/cordis.patch.yml 同构）。

## 2. 判定纯函数（lib/diag/src/plugin-dep-judge.ts）

### 2.1 落点与依赖

- 文件：`lib/diag/src/plugin-dep-judge.ts`（新增），经 `lib/diag/src/index.ts` re-export（lib-diag 现有 `diag.test.ts` 同目录测试先例）。
- **不新建 lib 包**：判定纯函数零运行时依赖（不 import 任何东西，含 cordis 与 emitDiag），单文件单函数 + 类型即可承载；新建包违反最小必要（无独立边界可划），lib-diag 的 diag 域归属天然。
- lib-diag 对 lib-api 的包级依赖（lib/diag/package.json dependencies）不影响本模块零依赖——模块自身不 import，纯函数可脱离包依赖独立单测。

### 2.2 签名（与 v1 逐字一致）

```ts
/** 单个 fiber 的只读快照（接线层从 ctx.registry 抽取；字段语义见 cordis Fiber） */
export interface FiberDepSnapshot {
  /** cordis fiber.uid（cordis:300-301）：根 fiber 为 0，卸载后为 null——卸载 fiber 不进快照 */
  uid: number
  /** cordis fiber.name（cordis:411-418）：最近具名祖先名，匿名顶层回落 'root'；仅进 message，不唯一 */
  name: string
  /** cordis fiber.state（cordis:307）：只判 0（停摆）与排除 1（过渡态） */
  state: number
  /** Object.keys(fiber.inject)——该 fiber 声明等待的服务键全集 */
  injectKeys: readonly string[]
  /**
   * 「顶层插件行」布尔量：接线层算好传入，纯函数不读 fiber.entry/parent。
   * 判据（用户已裁决）：根直挂（parent.fiber.uid === 0）或 loader entry 根 fiber
   *   （fiber.entry && fiber.parent.fiber?.entry !== fiber.entry）。
   */
  topLevel: boolean
}

/** 纯函数输出：应发的一条缺席诊断（event/level 之外的 payload 壳由接线层补） */
export interface AbsenceDiagnosis {
  uid: number
  name: string
  level: 'error' | 'warn'
  /** 全部未就绪的服务键（多键缺席一次报全，键序 = injectKeys 原序） */
  missingKeys: readonly string[]
}

/**
 * 判定：state === 0 且存在未就绪 inject 键的 fiber → 一条诊断；
 * topLevel 决定 error（顶层插件行）/ warn（运行期子 fiber 及其余）。
 * 无记忆：同入参必同出参（AC「连续两次相同入参求值输出相同」）。
 */
export function judgePluginDepAbsence(
  fibers: readonly FiberDepSnapshot[],
  readyKeys: ReadonlySet<string>,
): readonly AbsenceDiagnosis[]
```

### 2.3 判定规则（v1 保留，逐条对应 spec 方案）

1. `fiber.state !== 0` → 不报（过渡态 state 1、已激活 state 2、卸载 4/5 全不报；探针 P4 证 apply 未决停 1）。
2. `missing = injectKeys.filter(k => !readyKeys.has(k))`；`missing.length === 0` → 不报。
3. `level = topLevel ? 'error' : 'warn'`。
4. 不区分「未提供 / 提供者未激活 / 提供者抛错」——统一「未就绪」措辞（spec 既定）；`impl.check` 范围外不在此判（`reflect.get` strict 取得到即视为 ready，见 §2.5）。

### 2.4 fiber 快照取法（接线层职责，此处给取法）

- 枚举：`for (const runtime of ctx.registry.values()) for (const fiber of runtime.fibers)`（cordis:1423 同形；RegistryService 即 `ctx.registry`，cordis:1575、:1758）。
- 每根 fiber 取：`uid`、`name`（getter，cordis:411）、`state`、`Object.keys(fiber.inject ?? {})`；`fiber.uid === null` 的（卸载）跳过。
- 只读公开属性，不触 `_getState()`/私有域（spec 公开面表既定）。

### 2.5 就绪服务键集怎么算（v1 保留）

- 待测键集 = 全部 fiber 的 `injectKeys` 并集（不做全服务扫描）。
- 每键：`try { ready = ctx.reflect.get(key) !== undefined } catch { ready = false }`——
  - `reflect.get(name)` 默认 strict（cordis:1347）；strict 下提供者 `state !== 2` 同样取不到（cordis:1354 区）→「提供者已加载但未激活」被判未就绪（AC 直接命中）。
  - strict 抛错按未就绪以外的路径处理：catch 兜 false 只作 defensive，不承担范围外语义。
- 键集缓存不得 memoize 跨窗口——每次求值窗口现算。

### 2.6 顶层布尔量怎么算（接线层，v1 保留）

```ts
function isTopLevelPluginRow(fiber: Fiber): boolean {
  // 顶层 = 根直挂 或 loader entry 根 fiber（用户已裁决）
  return fiber.parent?.fiber?.uid === 0 ||
    (fiber.entry !== undefined && fiber.parent?.fiber?.entry !== fiber.entry)
}
```

- 判别式出处：loader 在其 `internal/plugin` 监听器给 fiber 写 `fiber.entry`（探针 P3 §(c)，loader `src/index.ts` 监听器 case 3；1.0.5 同逻辑 lib/index.js:626-629）；`fiber.parent.fiber?.entry !== fiber.entry` 区分「entry 根 fiber」与「插件体内继承 entry 的子 fiber」（P3 实测：三个 entry 插件 true、child-plugin false；4.0.4 复跑一致）。

## 3. 接线层（plugins/plugin-dep-watcher）

### 3.1 插件形态

- 新独立插件包 `plugins/plugin-dep-watcher`（`@dsh-forge/plugin-dep-watcher`），纯 host 包（无 client/ui 面）。
- 入口 `src/index.ts`：cordis Plugin.Function 形态（`export default` 函数 + 可空 config），apply 第一参即官方宿主根下的本插件 ctx（plugins/markdown-kit/host/index.ts:37-41 先例）。
- **inject 声明为空**（不写 `inject`，或 `inject: []`）——观察面不消费任何服务，其装载不依赖任何服务在场。
- apply 体内完成订阅、去抖、去重、求值、emit；返回合并 disposer（fiber 卸载即随级联摘除，cordis ctx.on 登记面）。
- 依赖：`@dsh-forge/lib-diag`（emitDiag / judgePluginDepAbsence / DiagEventPayload re-export，lib/diag/src/diag.ts:15-20，构建期内联归 **devDependencies**，dependencies 只承安装期成员——`scripts/package-release.mjs` 守门口径）+ peer `@deepseek-ai/cordis`（类型面，peerDependencies）——符合 AGENTS §1.3「plugins 只依赖 `@dsh-forge/lib-*` + 官方 `@deepseek-ai/*` + peer cordis」，lint-imports.mjs 规则 1/2（白名单 `lib-*` 子路径）零触碰。

### 3.2 订阅面（v1 保留）

| 事件 | 触发动作 | 出处 |
|---|---|---|
| `internal/service` | scheduleEvaluate()（服务 provide/revoke 都发，cordis:1437） |
| `internal/status` | scheduleEvaluate()（状态转换，cordis:592） |
| `internal/plugin` | `fiber.uid === null` → 立即按建档时缓存的 fiber→uid 映射删进程级去重条目（卸载事件，cordis:372-373 发事件前已置 null，探针 P2）；否则 scheduleEvaluate()（构造事件，cordis:387，且自始缺席不发 status——cordis:611-625，全靠此事件兜住） |

订阅用结构最小面 `{ on(event, cb): () => void }`；插件本就 peer cordis，可直接以 cordis 类型收窄，无需 v1 的「declare module 留 host 侧」——宿主已退役，不再有 augmentation 点。

### 3.3 挂载入口与初始全量求值（v1 保留，自举论证见 §3.6）

```ts
export interface PluginDepWatcherOptions {
  /** 诊断出口（默认 = emitDiag(ctx)；测试注入捕获替身） */
  onDiag(payload: Omit<DiagEventPayload, 'process'>): void
  /** 静默窗口 ms（默认 100；触发事件重置窗口，窗口静默期满求值一次） */
  windowMs?: number
  /** 时钟注入缝（测试假时钟）：缺省 = 全局 setTimeout/clearTimeout/Date.now */
  clock?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(t: unknown): void }
  /** 判定纯函数注入缝（测试抛错替身）：缺省 = judgePluginDepAbsence */
  judge?: typeof judgePluginDepAbsence
  /** 快照抽取缝（测试注入固定快照，真用法 = 从 ctx.registry 抽） */
  snapshot?: () => { fibers: readonly FiberDepSnapshot[]; readyKeys: ReadonlySet<string> }
}
```

- `attachPluginDepWatcher(ctx, options)` 调用即同步 schedule 一次求值（走同一去抖窗口）——覆盖「观察面晚于被观察插件装载」（自始缺席不发 status，AC G1-11）：官方 loader 对全部插件的 `internal/plugin` 构造事件在 watcher 订阅之前发生的部分，唯一能报出「启动即缺」的通道就是 attach 时初始求值。该机制与装载次序无关（watcher 无论先装后装都收敛），是 §3.6 论证「装载次序不再是否决理由」的核心。

### 3.4 去抖（v1 保留）

- 每次 scheduleEvaluate 重置定时器（clearTimeout + setTimeout(windowMs)），窗口内无新事件才求值一次。
- 时钟经 `options.clock` 注入；测试传手动推进的假时钟。
- 窗口结束时的快照求值：窗口内服务已到场的键进 ready 集 → 不报（AC G3-1）；窗口结束仍缺席 → 报一条（AC G3-2）；窗口内被卸载的 fiber `uid === null`，抽快照时跳过。
- disposer：清定时器 + 退订三个事件（watcher 生命周期 = 本插件 fiber 生命周期）。

### 3.5 去重状态与删键定位（disc-2 去实例化改版）

```ts
/** 去重状态：进程级去实例化——外域按挂载 context 分域（fiber 重执行传同一 ctx，
 * 去重跨实例保留），内域键 = fiber.uid（cordis counter 单调递增，单树内不复用）。
 * bug 44549c64 实证：fiber 重执行/重挂载（同 uid、无卸载事件、apply 重跑）会以
 * 对象身份键创建全新去重状态整组重发；去实例化后同一 (uid, 服务键) 仍命中条目。 */
const dedupStores = new WeakMap<object, Map<number, DedupEntry>>()
// DedupEntry = { name, keys: Map<服务键 → 报缺席时的缺失集>, fiberRef: WeakRef<fiber 对象> }
const fiberUidCache = new WeakMap<object, number>() // 建档时缓存 fiber 对象 → uid
```

- 建档：求值输出一条缺席诊断 → 按 uid 建/并条目（fiberRef 弱引用 + name 缓存），键 = 服务键，值 = 本次缺失集快照（供 recovery 对比）；同时写入 fiber→uid 缓存。
- 卸载删键：`internal/plugin` 且 `fiber.uid === null` 时按 fiber→uid 缓存定位（卸载事件到达时 uid 已 null，探针 P2）并校验条目 fiberRef 身份后删条目。静默删，不发 info（AC G3-4）。
- 恢复删键：求值时条目中的键已全部进入 ready 集 → 发 `plugin-dep-recovery` info 并删该键；条目空则删条目（AC G3-3）。
- 陈旧条目回收：求值时 fiberRef 已失效（fiber 对象已回收，uid 腾空）的条目就地删除。
- 白盒观测：`dedupedKeysOf(fiber)` 按 uid 查内域并以 fiberRef 身份校验（跨树同号 uid 不误报）；卸载后返回 undefined（AC G3-5 语义保持）。
- 挂载自报：每次 attach 发 `plugin-dep-watcher-attached`（info，实例标记 = 进程级挂载序号）。

### 3.6 info 派生规则（v1 保留）

纯函数不输出 info（spec 既定）。接线层在每次求值时对比去重状态：

- 曾报缺席的键 → 本次 ready → info recovery + 删键。
- 曾报缺席的键 → 本次仍缺席但缺失集变化 → 不发新诊断也不发 recovery，条目缺失集更新为当前集。
- 从未报过的键直接 ready → 无任何输出。

### 3.7 装配位置：新独立插件（v2 重论证）

**结论：落 `plugins/plugin-dep-watcher`（零 inject 新插件），激活行进本包 `cordis.patch.yml`；同时由 forge 聚合 patch 承载同一插行（用户裁决 2026-12-09：观察面独立激活 + 列为 forge 成员——装 forge 即有观察面，也可单独安装）。forge 聚合 patch（`plugins/forge/cordis.patch.yml`）insert 块末一行 `id: plugin-dep-watcher` / `name: '@dsh-forge/plugin-dep-watcher'`，无 config、无 comboMark（观察面不参加安装互斥），装载次序不作依赖。**

被否决候选与理由：

1. **forge 全家桶插件（plugins/forge/host/index.ts）**——否决：
   - forge 是聚合 Bundle（六插行 + 安装互斥 INV-3 + patch 直写正本），职责是交付流水线装配；把横切可观测性塞进 forge 使观察面生命周期被 forge 安装/卸载绑死——用户卸载 forge 即失去观察，观察面应独立存在。
   - forge apply 薄形态是既定裁决（forge-aggregate-bundle 1.6 注释），塞入大段接线逻辑破坏薄形态。
   - 观察面不需要 forge 的任何成员能力，进 forge 只增加耦合无收益。
   - （该否决针对把观察面接线实现塞进 forge 插件本体；用户裁决 2026-12-09 后，forge 聚合 patch 仍增补承载激活行——观察面本体与生命周期保持独立，卸载 forge 仍卸载观察面成员包。）
2. **复用既有插件（knowledge / project / expert-squad 等）**——否决：观察对象是整个 cordis 根（官方 loader 装载的全部 entry，含非 forge 插件），不是任何既有插件的域内能力；挂在产品插件上，插件被禁用/卸载即观察面静默消失——可观测性依赖一个无关爱心的产品开关，边界错位。
3. **v1 的宿主装配（child.ts）**——已退役（§0 v2 变更）。

插件形态自举问题的重新论证（v1 两条否决理由逐条消解）：

- **「观察面自己缺依赖时无人报它」**：watcher **零 inject 声明**——cordis 的 required-dependency 缺席只发生在 `inject` 声明的服务键未就绪（cordis:1691-1707 建 fiber 时 `Inject.resolve(plugin.inject)`），零声明 ⇒ 不存在「自己缺依赖」的状态，自举悖论的定义域为空。残余风险只剩「watcher 自身代码抛错/entry 导入失败」：代码抛错由 apply 内 fail-soft（§3.8）+ cordis fiber error 状态兜住；entry 导入失败是 loader 装载失败，属 spec 范围外（spec 观察的是 required-dependency 缺席，非装载失败）。
- **「装载次序晚于被观察插件」**：被「挂载即初始全量求值」（§3.3）覆盖——晚装时先装插件的缺席由初始求值报出（AC G1-11 明确要求该路径）；早装时后续插件由事件驱动。两序均收敛，次序不再是风险。patch 行间序不作依赖（跨包 patch 合并序不保证，设计不依赖之）。
- **AGENTS §1.3 约束核对**：宿主退役后「装配缝归属插件域」恰恰**支持**插件落点——无宿主 `main()` 可挂，插件 apply 是唯一装配缝；「plugins 只依赖 lib」由 §3.1 依赖清单满足（lib-diag + peer cordis，无任何插件间 import；跨插件协作不走服务键，watcher 只读 registry 只发 `diag/log`，不提供不消费服务）。

### 3.8 catch 内发 plugin-dep-watcher-error（v1 保留）

- 三个订阅回调体与求值体（快照抽取、ready 集计算、judge 调用、dedupe 维护）整体包 try/catch；catch 内：

```ts
onDiag({
  level: 'warn',
  event: 'plugin-dep-watcher-error',
  message: `[plugin-dep/${phase}] ${err instanceof Error ? err.message : String(err)}`, // phase ∈ schedule|snapshot|judge|emit
})
```

- catch 自身再失败（onDiag 抛）→ 吞掉并经 `consoleDiagFallback` 按级分流（lib/diag/src/diag.ts:62-67，禁静默）；不递归发 watcher-error。
- judge 注入缝抛错即由此通道出（AC G3-7，phase = `judge`）。

## 4. 诊断契约（lib-api 扩展 + 三 event）

### 4.1 DiagEventPayload 扩展

`lib/api/src/diag.ts` 末尾追加可选字段（与既有 `channel`/`durationMs` 平铺风格一致，lib/api/src/diag.ts:39-44）：

```ts
/** 插件域可选字段（plugin-dep-absence / plugin-dep-recovery——插件标识、fiber uid、服务键集） */
pluginName?: string
pluginFiberUid?: number
serviceKeys?: string[]
```

契约注释补一句：插件域字段仅由 plugin-dep-* 事件携带，其余 emit 点不填。接线侧只从 `@dsh-forge/lib-diag` 消费 re-export（lib-api 裸根禁令 lint-imports.mjs 规则 2 下不可 `import '@dsh-forge/lib-api'` 裸根——经 lib-diag 转发即合规）。

### 4.2 `process` 取值与 ctx 获得

- **ctx 获得**：插件 apply 第一参即 cordis ctx（markdown-kit 先例，markdown-kit/host/index.ts:37-41），`emitDiag(ctx, …)` 直发（forge/host/index.ts:65 先例；emitDiag 签名 lib/diag/src/diag.ts:31-33）。发射失败/emit 面缺席 → `emitDiagOrFallback` 按级分流 console 兜底（lib/diag/src/diag.ts:74-87）——不直落 console（AC G3-12）。
- **`process` 恒为 `'main'`**（v1 为 `'child'`，v2 改）：lib/api/src/diag.ts:16 定义 `DiagProcess = 'main' | 'child' | 'renderer'`。宿主退役后插件经官方 loader 装进 dsh 主进程，仓内全部插件 host 面 emit 点先例均为 `'main'`（forge/host/index.ts:68、knowledge/host/storage/diag.ts:81、markdown-kit/host/tools/convert-document.ts:197、expert-squad/host/index.ts:390）；`'child'` 仅 task-loop 子代理 worker 面使用（task-loop/host/faces.ts，非 host 主面）。watcher 观察的是主进程 cordis 根 → `'main'`。

### 4.3 三 event payload（v1 保留，process 改 'main'）

| event | level | 必备字段 | message 模板（中文，仓内诊断文案先例） |
|---|---|---|---|
| `plugin-dep-absence` | error（顶层）/ warn（其余） | `process:'main'`、`event`、`message`、`pluginName`、`pluginFiberUid`、`serviceKeys` | error：`` `插件依赖未就绪（必要）：插件「${name}」(uid ${uid}) 等待服务 [${keys.join(', ')}] 未就绪，插件停摆` ``<br>warn：`` `插件依赖未就绪（可降级）：插件「${name}」(uid ${uid}) 等待服务 [${keys.join(', ')}] 未就绪` `` |
| `plugin-dep-recovery` | info | 同上（serviceKeys = 恢复的键） | `` `插件依赖恢复：插件「${name}」(uid ${uid}) 服务 [${keys.join(', ')}] 已就绪，插件激活` `` |
| `plugin-dep-watcher-error` | warn | `process:'main'`、`event`、`message` | `` `[plugin-dep/${phase}] ${原始错误 message}` `` |

- message 同时含插件标识与 uid、服务键（AC G1-2/G1-3/G2-2 直接命中）；`pluginName` 用 fiber.name（同名/匿名不唯一，仅进 message——spec 既定）。
- event 名三件（plugin-dep-absence / plugin-dep-recovery / plugin-dep-watcher-error）与 payload 字段平铺形态沿用 v1，无变更。

## 5. 测试策略（本 spec 一并承担）

全部为**单元/进程内**测试：内存 `new Context()` + `ctx.plugin`（探针 common.mjs 手法），无 e2e、无集成；三层替身（假时钟 / 抛错 judge / onDiag 捕获替身）全在测试进程内注入。

### 5.1 文件落点与依赖 pin

| 文件 | 层 | 覆盖 |
|---|---|---|
| `lib/diag/src/plugin-dep-judge.test.ts` | 纯函数单元 | 快照入参直构，零 cordis 依赖 |
| `plugins/plugin-dep-watcher/tests/plugin-dep-watcher.test.ts` | 接线单元（内存 cordis 根） | 订阅/去抖/去重/恢复/卸载/白盒 |
| `plugins/plugin-dep-watcher/tests/plugin-dep-watcher.loader.test.ts` | 接线单元（官方 loader 装载形态） | entry 判据 error 路径 |

- vitest projects：`lib-diag` 项目已含 `lib/diag/src/**/*.test.ts`（vitest.config.ts:109）；新插件需在 vitest.config.ts 加一行 project（include `plugins/plugin-dep-watcher/tests/**/*.test.ts`，形态同 plugins/input-history 行 :196）。
- **依赖 pin（用户已裁决）**：`@deepseek-ai/cordis@4.1.0` 与 `@deepseek-ai/cordis-plugin-loader@1.1.0` 精确 pin 于 **`plugins/plugin-dep-watcher/package.json` devDependencies**（形态同 plugins/input-history/package.json:38 对 cordis 的 pin）。两包在 pnpm-lock.yaml 已可解析（`'@deepseek-ai/cordis-plugin-loader': 1.1.0` 在案），无需探针的 asar 拷贝手法——探针拷贝只因裸 node 环境无包；仓内 devDep 直接 `import Loader from '@deepseek-ai/cordis-plugin-loader'`。
- **临时 entry 目录（loader 测试）**：沿用探针 p3.mjs 手法，进程内完成——`fs.mkdtempSync` 建临时目录 → 写 `package.json` + 若干 `.mjs` entry（`export const name = …` / `export const inject = ['absent-service']` / `apply`）→ `new Context()` + `ctx.plugin(Loader, { baseUrl: pathToFileURL(dir + path.sep).href })` → `ctx.loader.create({ id, name })` + `ctx.loader.await()`。普通 node/vitest 进程下 `ctx.loader.internal` 为 undefined、loader 走 `import(new URL(name, baseUrl))` 分支，与探针 P3/真宿主 fiber 构造路径相同（RESULT.md P3 取证环境限定）。临时目录放 OS tmp（mkdtemp 自清理，测试 afterEach 删）。

### 5.2 逐 Goal AC 对账表（v1 保留，落点列更新）

构造手法缩写：M = 内存根 `ctx.plugin`；T = 假时钟推进；D = onDiag 捕获替身；J = 抛错 judge 替身；L = 官方 loader 装载；S = snapshot 注入缝直构。

**Goal 1 顶层插件行的必要依赖缺席 → error（12 条，AC 28 总数）**

| AC | 设计落点 | 层/手法 | 构造 |
|---|---|---|---|
| 1 顶层插件缺服务报一条 error | judge L3（topLevel → error）+ watcher emit | watcher.test M+T+D | `ctx.plugin({inject:['s']})` 不 provide；推满窗口 |
| 2 message 含插件标识+uid | §4.3 message 模板 | watcher.test M+D | 同上，断言 message 含 name 与 uid |
| 3 message 含服务键 | §4.3 message 模板 | watcher.test M+D | 同上，断言含 `'s'` |
| 4 服务提供后激活 | cordis 行为前置 | watcher.test M | `ctx.provide('s')` 后断言 fiber.state===2（前置断言） |
| 5 提供后同缺席不再报 | 去重建档 + ready 判定 | watcher.test M+T+D | provide 后推窗口，D 中无新 error |
| 6 撤走后再报一条 | reflect.get 取不到 + 去重重新建档 | watcher.test M+T+D | dispose 提供者（探针 P1 手法）→ 推窗口再报 |
| 7 依赖齐全零诊断 | judge L1/L2 | judge.test S | state 2、键全 ready → 输出空 |
| 8 已卸载零诊断 | 快照跳 uid===null | watcher.test M+T+D | dispose 插件后推窗口，D 零输出 |
| 9 两顶层插件缺同服务 → 两条各含标识 | 去重键含 uid | watcher.test M+T+D | 两个具名插件同 inject；断言两条 error、pluginName 各异 |
| 10 两匿名顶层插件 → 两条异 uid | name 'root' 仅进 message | watcher.test M+T+D | 两个无 name 插件；断言 pluginFiberUid 不同 |
| 11 自始缺席+晚装配仍报 | attach 即初始求值（§3.3） | watcher.test M+T+D | 先装缺席插件后 attach，推一次窗口即报 |
| 12 loader 装载的插件缺依赖输出 error 而非 warn | entry 判据（§2.6）→ topLevel=true | loader.test L+T+D | loader `register({inject:['absent']})` 不提供；推窗口断 level===error |

**Goal 2 运行期子 fiber 可降级缺席 → warn（4 条）**

| AC | 设计落点 | 层/手法 | 构造 |
|---|---|---|---|
| 1 子 fiber 缺服务报 warn | topLevel=false → warn | watcher.test M+T+D | 激活插件 apply 内 `ctx.inject(['absent'])`；推窗口 |
| 2 message 含所属插件名+键 | fiber.name 取最近具名祖先（cordis:411） | watcher.test M+D | 同上断言 |
| 3 同一子 fiber 同缺席只一条 | 去重键 uid+键 | watcher.test M+T+D | 多次触发事件（再 inject 第二个键制造新事件）仍一条 |
| 4 就绪后激活不再 warn | recovery 删键 + ready 判定 | watcher.test M+T+D | provide 后推窗口：一条 info、零 warn |

**Goal 3 求值时机与去重（12 条）**

| AC | 设计落点 | 层/手法 | 构造 |
|---|---|---|---|
| 1 窗口内到场 → 0 error | 去抖重置 + 窗口末快照 | watcher.test M+T+D | 缺席后窗口内 provide，推满窗口零 error |
| 2 窗口后仍缺 → 1 error | 同上 | watcher.test M+T+D | 不 provide 推满 → 恰一条 |
| 3 报过的事后激活 → info | info 派生（§3.6） | watcher.test M+T+D | 报缺席 → provide → 推窗口收 info |
| 4 恢复前卸载 → 无 info | 卸载静默删键 | watcher.test M+T+D | 报缺席 → dispose 插件 → 推窗口零 info |
| 5 去重状态不含卸载键 | `dedupedKeysOf` 白盒 | watcher.test M（白盒断言） | dispose 后 `dedupedKeysOf(fiber) === undefined` |
| 6 state 1 过渡态零诊断 | judge L1 | judge.test S | state 1 快照 + 键全 ready → 空 |
| 7 抛错 judge → watcher-error | 注入缝 + catch（§3.8） | watcher.test M+T+J+D | judge 抛 `Error('boom')`；断言 event/level/message 含 phase 与 'boom' |
| 8 absence payload 全字段 | §4.3 | watcher.test M+T+D | 断言 level/process/event/message/pluginFiberUid/serviceKeys |
| 9 recovery payload 全字段 | §4.3 | watcher.test M+T+D | 同上对 info 事件 |
| 10 提供者未激活判未就绪 | reflect.get strict（cordis:1354 区） | watcher.test M+T+D | provide 后提供者 fiber 停过渡态（探针 P4 手法）→ 仍报 |
| 11 纯函数幂等 | 无记忆 | judge.test S | 同快照连续两次 deep-equal |
| 12 诊断带 event 不落 console | DIAG_EVENT 单源 emit | watcher.test M+T+D | onDiag 替身捕获 + spy console.warn/error 零调用 |

**loader 路径补充用例（watcher.loader.test）**

| 用例 | 手法 | 断言 |
|---|---|---|
| loader 装载缺席 entry 插件报 error | L+T+D（探针 P3 手法） | event=plugin-dep-absence、level=error（AC G1-12） |
| 插件体内 `ctx.plugin` 子插件缺服务报 warn | L+T+D | parent entry 下子 fiber 仍 warn |
| Loader 自身与无 entry fiber 不报 | L | Loader fiber（state 2）零诊断 |

### 5.3 替身与注入缝汇总（v1 保留）

- 假时钟：`options.clock` 手动 `{ setTimeout, clearTimeout }` 队列实现，测试显式 `advance(ms)`。
- 抛错 judge：`options.judge = () => { throw new Error('boom') }`。
- 诊断出口替身：`onDiag` 捕获数组 + console spy（AC G3-12）。
- 快照缝：judge.test 不经 cordis，直构 `FiberDepSnapshot[]`；watcher.test 真走 registry 抽取。

## 6. 版本与交付（AGENTS §5.2）

- **新包 `@dsh-forge/plugin-dep-watcher`，版本 `0.1.0`**（新包初始版本；对照仓内既有小插件初始位）。最小包结构（对照 plugins/quote-reference / plugins/input-history 形态）：
  - `package.json`：`name` / `version` / `private` / `type: module` / `main`+`types`+`exports` 指 `./dist/index.js`；`files: ["dist", "cordis.patch.yml"]`；`dsh.bundle.patch` 指 `./cordis.patch.yml`；devDependencies：`@deepseek-ai/cordis@4.1.0`、`@deepseek-ai/cordis-plugin-loader@1.1.0`（测试用）、`@dsh-forge/lib-diag: workspace:*`、`@types/node`、`typescript`、`esbuild`（host bundle）。
  - `cordis.patch.yml`：单 insert 行（`- insert: - id: plugin-dep-watcher` / `name: '@dsh-forge/plugin-dep-watcher'`），与 quote-reference/input-history 的 insert 行同构；无 comboMark（不参加 forge 安装互斥，观察面独立存在）。同一插行由 forge 聚合 patch（`plugins/forge/cordis.patch.yml`）insert 块末同构承载（用户裁决 2026-12-09：装 forge 即有观察面；无 config、无 comboMark）。
  - `src/index.ts`：插件入口（Plugin.Function 形态，无 client/ui 子路径）。
  - `tsconfig.json`：extends `../../tsconfig.base.json`，composite、outDir dist（quote-reference 同构）。
  - `tests/`：§5.1 两测试文件。
  - build script：`tsc -b && node ../../scripts/plugin-bundle.mjs host`（纯 host 包无 client 步）。
- **连带版本位**：`lib/api`（DiagEventPayload 加可选字段 = 功能升级）minor +1；`lib-diag`（新增 judge 模块导出）minor +1。依 AGENTS §5.2 全家桶 `@dsh-forge/forge` 升级位取成员最高变化位 → forge minor +1（lib-api minor 即触发），`forge-v*` tag 随版本提交。bump 一律 `node scripts/bump-version.mjs`，禁手工改 package.json。
- **根编排**：根 `package.json` build script 需追加 `pnpm -C plugins/plugin-dep-watcher build`（build 逐插件枚举的既有形态）；vitest.config.ts 加 project 行（§5.1）。`pnpm-workspace.yaml` 的 plugins/* 通配按现状覆盖（如有显式枚举需同步）。
- 交付 = 代码 + 测试分批提交：lib-api/lib-diag 扩展一批、新插件包一批、版本 bump 一批（AGENTS §5.2 分批纪律）。

## 7. 未取证项的处理（v1 保留）

| 未取证项 | 假定 | 防线 | 后续取证 |
|---|---|---|---|
| 嵌套 group / 子树 entry 下 `fiber.entry && parent.fiber?.entry !== fiber.entry` 是否仍成立 | 成立（loader case 3 按 entry 对象身份比对，与嵌套深度无关；P3 仅证了根组一层） | 布尔量在接线层单点计算（§2.6），判错仅致 error↔warn 误级、诊断不静默；不阻塞 AC | 扩探针 p3：嵌套 group entry + 子树（`entry.subtree`）装载缺席插件，核 entry 链与判别式真值 |
| 真宿主（官方 dsh）下 Loader 之外另有包裹层 | 可能存在 | 布尔量不依赖「父是 Loader」字面判定，只依赖 fiber 字段关系——多一层包裹时插件仍被判出（若包裹层不注入 entry，则退化到 parent.uid===0 枝） | 真机走查：装载一个硬缺席插件，读诊断 JSONL 核 level 与 pluginName；取证归 `.forge/docs/proposals/<slug>/walkthrough/` |
| watcher 插件在官方宿主的装载次序（跨包 patch 合并序） | 不保证任何序 | 设计零次序依赖：晚装靠 attach 初始求值、早装靠事件（§3.3/§3.7）；次序仅影响首报时点不影响收敛 | 真机走查顺带记录 watcher fiber 相对 Loader 的装载序，回填本节 |

## 8. 风险清单与取舍点

1. **watcher 自身故障的可见性**：零 inject 消解了「缺依赖自举悖论」，但 watcher 代码抛错只剩 fail-soft + watcher-error 面（§3.8）自报；若发射面本身坏则静默（console 兜底仍出）。与 v1「watcher 永不阻 boot」同构：watcher 失能 = 零诊断但不影响宿主与其它插件。
2. **去抖窗口默认时长**（建议 100ms）：窗口过长恢复/报错延迟，过短装载期异步迟到服务易误报。100ms + 注入缝，默认值可后调。
3. **DiagEventPayload 字段形态**：平铺可选字段与既有 `channel`/`durationMs` 一致——推荐平铺。
4. **范围外归因不精确**（提供者抛错时诊断指向依赖方）：spec 已记为已知取舍，本设计不加重试/归因机制。
5. **cordis 4.0.4（宿主运行时）/4.1.0（本仓 devDep 与探针）版本 skew**：探针已逐项复跑 4.0.4/1.0.5 行为一致（RESULT.md 宿主版本复跑节，无差异项）；观察面只依赖两版均同的公开面（registry 枚举、uid/name/state/inject/entry），skew 风险已被取证覆盖。

## 9. 待用户裁决的取舍

已裁决项（不再待定）：顶层判据 = 根直挂 ∪ loader entry 根 fiber；loader 测试依赖精确 pin 4.1.0/1.1.0、进程内装载；v2 落点按 plugins 分支重做（本设计执行）。

1. **`process: 'main'` 取值确认**：v2 依仓内插件 host 面先例（forge/knowledge/markdown-kit/expert-squad 全 'main'）取 'main'；若官方宿主实际把 forge 插件行装进 worker/child 进程（现有仓库无真机取证），该值需随真机走查校准——建议实现后经真机 JSONL 核对一次。
2. **新插件激活行是否进 forge 全家桶 patch**：已裁决（用户裁决 2026-12-09）——观察面独立激活 + 列为 forge 成员：本包 patch 行与 forge 聚合 patch 承载行并存，装 forge 即有观察面，也可单独安装。
3. **去抖窗口默认 100ms** 是否可接受（可注入，仅默认值）。
4. **DiagEventPayload 插件域字段命名** `pluginName` / `pluginFiberUid` / `serviceKeys`（平铺）是否认可。
