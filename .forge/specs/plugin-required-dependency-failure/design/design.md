# 设计：插件依赖缺席观察面（plugin-required-dependency-failure）

- Spec：`.forge/specs/plugin-required-dependency-failure/spec.md`（已批准，3 个 Goal，28 条 AC）
- 档位：function，全部测试在进程内完成，不要求真机取证
- 设计输入：[architecture.md](architecture.md)（架构与测试策略，architect 产出；签名、数据结构与构造手法的完整版以它为准。v2 按 plugins 分支现状重定落点：`apps/`、`packages/` 已退役，详见其「v2 变更」一节）
- 探针：`.forge/probes/plugin-required-dependency-failure/RESULT.md`（cordis 4.1.0 / loader 1.1.0 与宿主 4.0.4 / 1.0.5 各跑一遍，结论逐项一致）

## 1. 总体形态

```mermaid
flowchart LR
  H["plugins/plugin-dep-watcher<br/>插件 apply（零 inject）"] -->|装配期挂接| W
  subgraph W["接线层（同插件 src/）"]
    S[订阅 internal/service / status / plugin] --> D[去抖：窗口与时钟可注入]
    D --> E[求值：registry 快照 + 就绪键集]
    E --> J
    E <--> K[去重状态]
    E --> O[plugin-dep-absence / plugin-dep-recovery]
    E -.catch.-> X[plugin-dep-watcher-error]
  end
  subgraph P["判定纯函数 lib/diag/src/plugin-dep-judge.ts"]
    J[judgePluginDepAbsence：无记忆、不 emit]
  end
  O --> F[emitDiag]
  X --> F
```

判定纯函数落 `lib/diag/src/plugin-dep-judge.ts`，接线层落新独立插件 `plugins/plugin-dep-watcher/src/`：

| 模块 | 文件 | 职责 | 依赖 |
|---|---|---|---|
| 判定纯函数 | `lib/diag/src/plugin-dep-judge.ts` | 由 fiber 快照与就绪键集算出应发的缺席诊断 | 零 import，不 emit，不 import cordis |
| 接线层 | `plugins/plugin-dep-watcher/src/index.ts` | 订阅事件、去抖、去重、派生恢复诊断、故障自报、发诊断 | `@dsh-forge/lib-diag`（devDependencies，构建期内联）+ peer `@deepseek-ai/cordis` |

## 2. 判定纯函数

```ts
export interface FiberDepSnapshot {
  uid: number            // 卸载后为 null 的 fiber 不进快照
  name: string           // fiber.name，只进 message，不唯一
  state: number          // 只判 0；1 为过渡态，不报
  injectKeys: readonly string[]
  topLevel: boolean      // 接线层算好传入
}
export interface AbsenceDiagnosis {
  uid: number
  name: string
  level: 'error' | 'warn'
  missingKeys: readonly string[]   // 全部未就绪键，保持 injectKeys 原序
}
export function judgePluginDepAbsence(
  fibers: readonly FiberDepSnapshot[],
  readyKeys: ReadonlySet<string>,
): readonly AbsenceDiagnosis[]
```

规则：

- `state !== 0` 不报。
- `injectKeys` 里没有未就绪键的不报。
- 有未就绪键：`topLevel` 为 true 报 error，否则报 warn。
- 无记忆，同入参同出参。

快照与就绪键集由接线层取（[architecture.md §1.3–1.5](architecture.md)）：

- 枚举：`ctx.registry.values()` 下每个 runtime 的 `fibers`；跳过 `uid === null`。
- 就绪：对全部 inject 键的并集逐键 `ctx.reflect.get(key) !== undefined`，strict 下提供者未激活即未就绪；每次求值现算，不跨窗口缓存。
- 顶层：`fiber.parent?.fiber?.uid === 0` 或 `fiber.entry !== undefined && fiber.parent?.fiber?.entry !== fiber.entry`。

## 3. 接线层

```ts
export interface PluginDepWatcherOptions {
  onDiag(payload: Omit<DiagEventPayload, 'process'>): void
  windowMs?: number                                   // 默认 100
  clock?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(t: unknown): void }
  judge?: typeof judgePluginDepAbsence
  snapshot?: () => { fibers: readonly FiberDepSnapshot[]; readyKeys: ReadonlySet<string> }
}
export function attachPluginDepWatcher(ctx: { on(event: string, cb: (...args: unknown[]) => void): unknown }, options: PluginDepWatcherOptions): {
  dispose(): void
  dedupedKeysOf(fiber: object): readonly string[] | undefined   // 白盒观测面
}
```

| 关注点 | 设计 |
|---|---|
| 订阅 | `internal/service`、`internal/status`：重置去抖窗口。`internal/plugin`：`fiber.uid === null` 是卸载事件，按 fiber 对象身份静默删去重条目；否则重置窗口 |
| 初始求值 | `attachPluginDepWatcher` 调用即调度一次求值，覆盖观察面晚于被观察插件装载的情况 |
| 去抖 | 每次触发清旧定时器、起新定时器；窗口静默期满求值一次，以当时的快照为准 |
| 去重状态 | 进程级去实例化（disc-2）：外域按挂载 context 分域（`WeakMap<ctx, Map>`），内域键 = `fiber.uid` + 服务键（条目内层 `Map<服务键, 缺失集>`）。uid 由 cordis counter 单调递增、单树内不复用；去重状态不随观察面实例销毁清零——fiber 被重执行（同 uid 无卸载事件）或同 ctx 重挂载后同一 (uid, 服务键) 仍命中条目不重发（bug 44549c64）。建档时缓存 fiber→uid（WeakMap，卸载事件 uid 已 null 按缓存删条目）与条目 fiber 弱引用（dedupedKeysOf 身份校验、陈旧条目回收） |
| 挂载自报 | 每次 attach 发 `plugin-dep-watcher-attached`（info，message 含进程级实例标记）——装配次数在诊断面直接可数 |
| 恢复 | 求值时某条目的键全部就绪：发 `plugin-dep-recovery`（info）并删键；条目空则删条目 |
| 缺失集变化 | 仍缺席但缺失集变了：不发新诊断也不发恢复，只更新条目的缺失集 |
| 卸载 | 删条目，不发恢复诊断 |
| 故障自报 | 订阅回调体与求值体整体包 try/catch，catch 内发 `plugin-dep-watcher-error`（warn）；onDiag 自身抛错则吞掉并以行尾注豁免，不递归 |
| 生命周期 | 与插件 fiber 同寿，卸载即清定时器并退订 |

### 装配位置

新独立插件 `plugins/plugin-dep-watcher`（`@dsh-forge/plugin-dep-watcher`，纯 host 包，无 client 面），入口 `src/index.ts` 以 cordis `Plugin.Function` 形态导出，**零 inject 声明**：

```ts
export default function apply(ctx: Context) {
  attachPluginDepWatcher(ctx, { onDiag: (payload) => emitDiag(ctx, payload) })
}
```

激活行进本包 `cordis.patch.yml`（单条 insert），与 `quote-reference`、`input-history` 同构；同时由 forge 聚合 patch 承载同一插行——`plugins/forge/cordis.patch.yml` insert 块末一行 `id: plugin-dep-watcher` / `name: '@dsh-forge/plugin-dep-watcher'`，无 config、无 comboMark（观察面不参加安装互斥），装 forge 即有观察面，也可单独安装（用户裁决 2026-12-09）。

不落别处的理由（[architecture.md §3.7](architecture.md)）：

- 宿主 `apps/host` 已退役，没有 `main()` 可挂；插件 apply 是唯一的装配缝。
- 观察面零 inject，cordis 的依赖缺席只发生在有 inject 声明的 fiber 上，「自己缺依赖时无人报」这个自举问题对它不存在。
- 装载次序不构成风险：晚装靠挂载时的初始求值，早装靠事件，两种次序都收敛；forge 聚合 patch 内该行放块末，装载次序不作依赖。

## 4. 诊断契约

`lib/api/src/diag.ts` 的 `DiagEventPayload` 追加三个可选字段，平铺：

```ts
pluginName?: string
pluginFiberUid?: number
serviceKeys?: string[]
```

| event | level | 字段 | message |
|---|---|---|---|
| `plugin-dep-absence` | error（顶层）/ warn（其余） | `process:'main'`、`event`、`message`、`pluginName`、`pluginFiberUid`、`serviceKeys` | `插件依赖未就绪（必要）：插件「{name}」(uid {uid}) 等待服务 [{keys}] 未就绪，插件停摆`；warn 支去掉「（必要）」换成「（可降级）」且不写「插件停摆」 |
| `plugin-dep-recovery` | info | 同上，`serviceKeys` 为恢复的键 | `插件依赖恢复：插件「{name}」(uid {uid}) 服务 [{keys}] 已就绪，插件激活` |
| `plugin-dep-watcher-error` | warn | `process:'main'`、`event`、`message` | `[plugin-dep/{phase}] {原始错误 message}`，phase ∈ schedule / snapshot / judge / emit / attach |
| `plugin-dep-watcher-attached` | info | `process:'main'`、`event`、`message` | `插件依赖观察面已挂载（实例 #N）`，N 为进程级挂载序号 |

发射统一走 `emitDiag`，不直落 console。`process` 取 `'main'`：插件装进官方 dsh 主进程，仓内 host 侧诊断取 `'main'` 是通行做法（task-loop 的 `'child'` 是子代理 worker 面）。

## 5. 测试策略

全部为单元测试，替身（假时钟、抛错版判定函数、诊断出口捕获）都在测试进程内注入。

| 文件 | 被测 | 依赖 |
|---|---|---|
| `lib/diag/src/plugin-dep-judge.test.ts` | 判定纯函数 | 无 cordis，直构快照；vitest 已有 `lib-diag` project 覆盖此路径 |
| `plugins/plugin-dep-watcher/tests/watcher.test.ts` | 接线层 | 内存 `new Context()` + `ctx.plugin` |
| `plugins/plugin-dep-watcher/tests/loader.test.ts` | 接线层在官方 loader 装载形态下 | 内存根 + 官方 loader 装载一个临时 entry 目录 |

测试依赖精确 pin `@deepseek-ai/cordis@4.1.0`、`@deepseek-ai/cordis-plugin-loader@1.1.0`，作为 `plugins/plugin-dep-watcher` 的 devDependencies。宿主运行时锁定的是 4.0.4 / 1.0.5，两版探针结论逐项一致；宿主升级任一包之前先对目标版本重跑探针。

### Goal 1：顶层插件行的必要依赖缺席报 error（12 条）

| AC | 设计落点 | 测试 |
|---|---|---|
| 顶层插件缺服务报一条 error | 判定 `topLevel → error` | 内存根上装一个 `inject: ['s']` 的插件，不提供 s，推满窗口 |
| 官方 loader 装载的插件缺依赖报 error 而非 warn | entry 判别式使 `topLevel` 为 true | loader 测试：entry 插件 `inject: ['absent']`，断言 level 为 error |
| message 含插件标识与 uid | message 模板 | 断言 message 含 name 与 uid |
| message 含服务键 | message 模板 | 断言 message 含 s |
| 服务提供后插件激活 | cordis 行为前置 | 提供后断言 `state === 2` |
| 提供后同一缺席不再报 | 去重 + 就绪判定 | 提供后推窗口，无新 error |
| 撤走后再报一条 | 提供者卸载后依赖方回 state 0 | 卸载提供者，推窗口，再有一条 |
| 依赖齐全零诊断 | 判定无未就绪键不报 | 纯函数直构 |
| 已卸载零诊断 | 快照跳过 `uid === null` | 卸载后推窗口，零输出 |
| 两个顶层插件缺同一服务各报一条 | 去重键含 uid | 两个具名插件，断言两条且 `pluginName` 各异 |
| 两个匿名顶层插件各报一条且 uid 不同 | name 不参与去重 | 两个匿名插件，断言 `pluginFiberUid` 不同 |
| 自始缺席且观察面晚装载仍报 | 挂载即初始求值 | 先装缺席插件再挂接，推一次窗口即报 |

### Goal 2：运行期子 fiber 的可降级依赖缺席报 warn（4 条）

| AC | 设计落点 | 测试 |
|---|---|---|
| `ctx.inject` 等待的服务未就绪报 warn | `topLevel` 为 false → warn | 激活的插件 apply 内 `ctx.inject(['absent'], …)`，推窗口 |
| message 含所属插件名与服务键 | `fiber.name` 取最近具名祖先 | 同上断言 |
| 同一子 fiber 同一缺席只一条 | 去重 | 多次触发事件，仍一条 |
| 就绪后激活、不再报 warn | 恢复删键 | 提供后推窗口：一条 info，零 warn |

loader 测试另核两条：entry 插件体内 `ctx.plugin` 的子插件缺服务报 warn；Loader 自身与无 entry 的 fiber 不报。

### Goal 3：求值时机与去重（12 条）

| AC | 设计落点 | 测试 |
|---|---|---|
| 窗口内到场输出 0 条 error | 去抖重置、窗口末快照 | 缺席后窗口内提供，推满窗口零 error |
| 窗口后仍缺输出 1 条 error | 同上 | 不提供，推满，恰一条 |
| 报过的插件事后激活输出 info | 恢复派生 | 报缺席、提供、推窗口，收一条 info |
| 恢复前卸载不输出 info | 卸载静默删条目 | 报缺席、卸载、推窗口，零 info |
| 卸载后去重状态不含它的键 | `dedupedKeysOf` | 卸载后 `dedupedKeysOf(fiber)` 为 undefined |
| 过渡态零诊断 | 只判 state 0 | 纯函数直构 state 1 的快照 |
| 抛错的判定函数导致 watcher-error | 注入缝 + catch | 注入抛 `Error('boom')` 的 judge，断言 event、level、message |
| 缺席诊断 event 与 payload | 契约 | 断言 `plugin-dep-absence` 及全部字段 |
| 恢复诊断 event 与 payload | 契约 | 断言 `plugin-dep-recovery` 及全部字段 |
| 提供者已加载未激活判未就绪 | `reflect.get` strict | 提供者 apply 未决停在 state 1，依赖方仍被报 |
| 连续两次相同入参输出相同 | 无记忆 | 纯函数两次结果 deep-equal |
| 诊断带 event 名、不落 console | 统一 emit | 出口替身捕获，console spy 零调用 |

## 6. 已知边界

| 项 | 处理 |
|---|---|
| 提供方 `impl.check` 不通过导致依赖方停摆 | 范围外，本面不报（spec 既定） |
| 提供者启动抛错 | 诊断指向依赖方、写「未就绪」；cordis 另有 logger error（spec 既定取舍） |
| 判定分不开运行期 `ctx.inject` 子 fiber 与插件体内装载的插件 | 后者报 warn（spec 既定取舍） |
| 嵌套 group / 子树 entry 下的 entry 判别式未取证 | 顶层布尔量在接线层单点计算，判错只影响级别、不会静默；扩探针 p3 补证。**真机实测（2026-12-09 走查 002-absence-diag）：真宿主 cordis:group 嵌套子 entry 根 fiber 被判顶层，报 error（uid 119/120，必要措辞），非 warn——判别式真机成立** |
| 真宿主在 Loader 之外是否另有包裹层未取证 | 判别式只依赖 fiber 字段关系，不依赖「父是 Loader」；按 AGENTS §1.8 用测试宿主装载一个硬缺席插件走查后回填。**真机实测（002-absence-diag）：判别式真机成立、无额外包裹层（loader entry fiber 直接报出）；但 bundle 通道 forge 聚合 patch 缺观察面激活行（bug 2367b075），出厂装配观察面零挂载、零诊断——取证须补挂行；官方 web 宿主无 diag/log JSONL appender（诊断落盘为宿主进程域面），取证用 diag/log 订阅夹具落盘**；**003 轮复验（2026-12-09，包 5e2b06198312）：出厂装配即报出全部缺席诊断——forge 聚合 patch 插行在位、user 层零补挂，bug 2367b075 修复实证** |
| 测试依赖与宿主运行时的版本差 | 宿主升级 cordis 或 loader 前先对目标版本重跑探针 |
| 观察面插件在官方宿主的装载次序 | 设计零次序依赖：晚装靠挂载时的初始求值，早装靠事件；次序只影响首报时点 |
| 真机同键重复输出（002-absence-diag 实测） | 同一 fiber.uid + 服务键重复报缺席（嵌套行单轮双发 + 680ms 后整组再报；bug f18b17be，open）——去重口径真机不成立，归因待 fix 链 ；**003 轮复验：新包仍复现——07:19:36.898 与 07:19:37.571 两组同键输出相隔 673ms（uid 51/120/374 各两发），f18b17be 在新包上未修**；**disc-2 归因与修复（2026-12-09，bug 44549c64）：E1 判别面排除观察面 fiber 卸载重建（全窗零卸载/零重建事件、零 commit）与静态双行（E5 出包插行恰 1），命中 cordis fiber 重执行/重挂载径（同 uid、无卸载事件、apply 重跑 → 全新去重 Map 整组重发）；修复 = 去重状态去实例化（进程级 uid+服务键）+ 挂载自报 attached 诊断；真机复验（出包 14cffc487f7e，0.1.10）：每个 (uid, 服务键) 恰一组（3 键各 1），延长窗无迟到组——真机去重口径成立** |
| 观察面两通道真机收敛（002-absence-diag 实测） | boot 期 user 层补挂与 dsh-hmr 运行期补挂两径均「挂载即初始求值」报出全部已停摆 fiber；cordis uid 单调递增可作装载序旁证 |
| process 字段、装载序与嵌套 entry 判定（003-process-calib 实测） | process=`main` 真机成立（plugin-dep-absence 全部行带 process:main）；观察面为 forge 聚合 patch 块末插行，Loader 先于一切 entry fiber，fixture bundle 层先于观察面（组合树序 + uid 单调 51<120<374），晚装靠挂载即初始求值一轮全量报出；嵌套 cordis:group 子 entry 缺席报 error（uid 120）非 warn——与 002 结论一致 |

## 7. 版本与交付

- 新包 `@dsh-forge/plugin-dep-watcher` 初始版本 `0.1.0`。包结构对照 `plugins/input-history`、`plugins/quote-reference`：`package.json`（`dsh.bundle.patch` 指向本包 `cordis.patch.yml`，`files` 含 `dist` 与 patch）、`cordis.patch.yml`、`src/index.ts`、`tsconfig.json`、`tests/`；build 为 `tsc -b` 加 `scripts/plugin-bundle.mjs host`。
- devDependencies：`@deepseek-ai/cordis@4.1.0`、`@deepseek-ai/cordis-plugin-loader@1.1.0`、`@dsh-forge/lib-diag: workspace:*`。
- 连带版本位：`lib/api`（`DiagEventPayload` 加字段）与 `lib/diag`（新增模块导出）各 minor +1；全家桶 `@dsh-forge/forge` 按成员最高变化位 minor +1 并打 `forge-v` 标签（时点按用户裁决：整条链跑完再升）。
- 根编排：根 `package.json` 的 build script 追加本包构建；`vitest.config.ts` 加本包 project 行；`lint-all.mjs` 的测试类型工程清单加本包 `tsconfig.test.json`（若建）。
- 版本号只经 `node scripts/bump-version.mjs` 改。

## 8. 已定事项

- 顶层判据：根直挂，或 loader entry 根 fiber。
- 测试依赖精确 pin cordis 4.1.0、loader 1.1.0。
- 去抖窗口默认 100ms。
- `DiagEventPayload` 插件域字段平铺：`pluginName`、`pluginFiberUid`、`serviceKeys`。
- 判定纯函数落 `lib/diag`，接线落新独立插件 `plugins/plugin-dep-watcher`（按 plugins 分支现状重定，v2）。
- `process` 取 `'main'`；实现完成后按 AGENTS §1.8 起测试宿主走查一次，读诊断 JSONL 确认该字段，并与「真宿主包裹层」的未取证项合并核对。
- 装配方式：插件有自己的 `cordis.patch.yml` 激活行，同时列为 `@dsh-forge/forge` 的成员依赖；forge 聚合 patch（`plugins/forge/cordis.patch.yml`）insert 块末承载观察面插行（无 config、无 comboMark——不参加安装互斥），装 forge 即获得观察面，也可单独安装。forge 全家桶的升版与标签按用户裁决在整条链跑完后进行。
