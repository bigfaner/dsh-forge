# 体检报告：退役后正本文档与约束基线

> Spec：engineering-discipline-refresh §2.2 / Goal 5 · 骨架：design/architect.md §D.1 · 委派：architecture-reviewer（只读体检）

## 1. 体检基线

- **受控树 HEAD**：`a0b2f930d79f1ff973680a4ba952cf6f6343f961`（`git rev-parse HEAD` @ worktree `plugins`，2026-12-07T11:43+08:00）
  - 提交主题：`docs(AGENTS): §1.11 扩写为约束落地优先级正本，§1.10/§2/§4 机械句删成指针……`
- **开工核对 query_spec（slug: host-and-packages-retirement）结果原文**：

```text
✓ 已查询 Spec：host-and-packages-retirement［已完成（completed）］
- goals: 4
- doc: .forge/specs/host-and-packages-retirement/spec.md
```

- 证据基线声明：所有文件:行号均取自该 HEAD 下的受控树（worktree `Z:\project\dsh\dsh-forge\.forge\worktrees\plugins`）；主检出树停在旧提交 `0cd80203`，不作为证据来源。

## 2. 检索口径

- **受检范围生成规则**（spec §2.2「正本文档」口径）：`docs/` 下除 `decisions/`、`lessons/`、`proposals/`（历史类）与 `mobile/`（已随退役删除）外的全部文档，加 `AGENTS.md`、`DESIGN.md`、`README.md`、`scripts/README.md`；`docs/brand/README.md` 不在受检范围。枚举方式 = `git ls-files docs AGENTS.md DESIGN.md README.md scripts/README.md` @ HEAD。
- **枚举结果与清单对应**：architecture 4 份、business-rules 5 份、conventions 26 份 + testing/core.md 1 份、reference 2 份、`docs/.vocabulary.md` 1 份，加 4 份点名 = **43 份**。逐目录枚举清单见下表「受检文档」列，与 `git ls-files` 输出一一对应，无遗漏、无多列。
- 检索方式：全量通读 + `git grep` 定位失效符号（`apps/`、`packages/`、`lint-tokens`、`test:e2e`、`readinessGate`、`readDoc`、`start-session-wrap`、`worktree-identity` 等）后精读复核。

## 3. 文档逐份判定

结论三态：仍适用 / 需改写 / 该退役。需改写、该退役附 HEAD 下文件:行号依据。

### 3.1 docs/architecture/

| 受检文档 | 结论 | 依据摘要 |
|---|---|---|
| packaging-pipeline.md | **仍适用** | 全文已按退役后形态改写：交付物 = 插件集合 + 官方宿主（:9），命令链 = package-release/plugin-bundle/test-host（:13-22），与 `scripts/` 现值一致 |
| quote-plugins-architecture.md | **需改写** | :30 引 `super-composer/scripts/bundle-client.mjs:22-23`——该文件已不存在（git ls-files 该插件仅剩 `scripts/bundle.config.mjs`，构建已收敛 `scripts/plugin-bundle.mjs` 单源）；:153 §5 结论 1 仍述「main.ts steering 行 + vite 构建期断言 + `*-client.js` 资产白名单」——三面均随 apps/web 退役（:33-48 装配链已改 plugin-manager 通道，结论段未同步） |
| quote-plugins-flows.md | **需改写** | :160 真机 e2e 行、:172 质量门 e2e 行仍指 `e2e/specs/blitz/` 与 `pnpm test:e2e`——壳池执行树与 `test:e2e` 入口均已随退役删除（根 package.json 现仅 `test:e2e:bundle`）；:174 readinessGate 硬门描述随 `e2e/support/readiness.ts` 删除失效。§1-§4 流程正文仍适用 |
| web-ui-composition.md | **需改写（轻）** | :12、:178 仍声明「lint-tokens 机械拦截裸值」——`lints/lint-tokens.mjs` 已整件删除（`lints/lint-selftest.mjs:9`「令牌 lint 已随 apps/web 退役」），机械面声明失准；:182 官方件清单将 AppWebEntry / applyIndexInjections 列为「import/登记实证」——产品插件已不 import 壳入口（:17 自述零自建宿主）。分层图与缝名册（:14-62）已改写，仍适用 |

### 3.2 docs/business-rules/

| 受检文档 | 结论 | 依据摘要 |
|---|---|---|
| knowledge-flywheel.md | **仍适用** | 契约唯一源已改指 `@dsh-forge/lib-api/frontmatter`（:22）与 `lib/api/src/frontmatter.ts`（:24）；三条域规则与现役 knowledge 插件一致 |
| mode-containers.md | **仍适用** | :48 已改「提案人工裁决经 transitionProposal agent tool（UI RPC 双面随 M2-α proposals 通道退役）」；六条规则与现役 spec/task-loop 域一致 |
| product-discipline.md | **需改写** | BIZ-product-011（:52-56）整条以「远程受限面」为被测对象——自建工作台 UI 与 host IPC allowlist 已随 apps/ 退役，`REMOTE_CHANNELS` 现仅剩契约测试引用（`lib/api/src/channels.test.ts:14,103`），无现役消费面；该条建议按「该退役（条目级）」呈裁。其余十条（直读/只读/离线/遥测/自举等）仍适用 |
| task-pipeline.md | **仍适用** | 已改写至 task-loop 终态（:12-38 新增拆解复核/循环协作/收尾编排三条；:44 状态机三面边表；:143 派发协议正本归属表）。遗留待确认一项见 §5：:8 「每工作区任务库 forge.db」与 task-domain.md:8 「task-loop 自持 task-loop.db」口径并存 |
| workspace-consistency.md | **仍适用** | :48 已改指 `{DSH_HOME}/forge/projects/{projectKey}` 与 `lib/path` 的 `deriveDirName` 单源；六条规则仍适用 |

### 3.3 docs/conventions/

| 受检文档 | 结论 | 依据摘要 |
|---|---|---|
| README.md（索引） | **需改写** | :8-22 索引仅列 13 项，目录实际 27 份——缺 diagnostic-emit-discipline、doc-surface、equivalent-evidence、error-handling、external-dependency-verification、monorepo-structure 之外 14 份（official-mechanics-interception、plugin-portability、plugin-service-presence-detection、prompt-layer-division、reuse-official-mechanisms、review-note-deferred-fact-backfill-gate、session-permission-presets、styling、wakeup-notification-minimal-info-set、windows-commit-exhaustion、db-migrations 已列）等，索引完整性缺口与 spec「现状事实」一致 |
| db-migrations.md | **仍适用** | 全文无 `packages/*` 残留路径；迁移纪律与指纹守卫机制描述与 `lib/db`/`lib/api` 现值一致 |
| diagnostic-emit-discipline.md | **需改写（轻）** | :14 「`DIAG_EVENT` / `DiagEventPayload` 自 `packages/core` 类型单源 import」——packages/core 已退役，类型单源现为 `lib/diag`（AGENTS.md:141）；:24 豁免行「apps/host main 早窗」已无对应进程位 |
| doc-surface.md | **需改写** | :21 TECH-doc-002 readDoc 路径守卫/openExternal 桥校验的现役消费面零命中（仓内 `readDoc` 仅剩 `lib/api/src/errors.ts:37` 注释）；:14 TECH-doc-001 mermaid 渲染纪律的现役承接面（plugins/markdown-kit `validate-mermaid`）未核销归属——两条各需改写或呈裁退役 |
| equivalent-evidence-over-visual-artifact.md | **仍适用** | 通用取证纪律，无退役耦合 |
| error-handling.md | **需改写（轻）** | :14 正文仍写「错误码定义于 `contracts/errors.ts`」——包名已退役，现为 `lib/api/src/errors.ts`（:15 Source 已改指，正文未同步）；:36 TECH-error-004 Source 仍指 `packages/plugin-forge/src/tools/format.ts`（现居 plugins/task-loop） |
| event-logging.md | **需改写（轻）** | :15 Source 指针 `packages/plugin-forge/src/events/{bus,log-listener,sink}.ts`——现居 plugins/task-loop；规则本体已含状态日志事件段，仍适用 |
| external-dependency-verification.md | **仍适用** | 通用取证规范，无退役耦合 |
| monorepo-structure.md | **仍适用** | 重点核查对象，已按退役后形态整篇改写：:14 两类工件布局（lib/* + plugins/*）+「零自建宿主」声明；:44 修改落点速查全表改指 `plugins/*` 与 `lib/*`；:36 web 双入口条款已改写为各插件 client bundle 自含 + plugin-bundle self-check 机械面 |
| ntfs-acl-grant-timing.md | **仍适用** | :34 实现参考已改指 `plugins/project/host/worktrees/` |
| official-face-contract-anchors.md | **需改写** | :18-20 三行登记行（INV-B-session-cwd / INV-U-master-predicate / wrap-startSession-face）消费点 = start-session-wrap 面与 `master-arbitration.test.ts` / `start-session-wrap.test.ts`——受控树零命中（已随 apps/web 删除）；:52-84 INV-U 统一选主谓词的「wrap 镜像」半边失锚，host 半边现居 `plugins/project/host/assembly/worktree-identity.ts` 未回写；:21-46 locale/漂移面各行消费点（plugins/project）仍在，仍适用 |
| official-mechanics-interception.md | **仍适用** | :48 探针基线落点已改 `.forge/probes/`；六条硬约束与合法缝清单仍适用 |
| packaging.md | **仍适用** | 三条已全部改写为现役形态（:12-14 bundle 流水线 WYSIWYG、:20-22 plugin-bundle 离手门、:28-30 安装源 = 打包产物目录 + 零自建宿主声明） |
| plugin-portability.md | **仍适用** | :5 例举已改 `plugins/*`；:35-36 现状段已更新（worktree 域自含于 plugins/project，漂移面已收敛） |
| plugin-service-presence-detection.md | **仍适用** | 通用纪律，无退役耦合 |
| preset-assembly.md | **仍适用** | :14 已改写：预设装配正本 = `plugins/forge/cordis.patch.yml`；:15 历史注记录旧占位符退役事实，不误导现码 |
| prompt-layer-division.md | **仍适用** | 新立约定，正本归属表（:31-37）与现役插件路径一致 |
| quality-gates.md | **需改写** | :14 G0 仍含「令牌 lint」（已删，见 lint-selftest:9）、G2 = 「e2e 池（Playwright `_electron`）」（壳池已删，现役 e2e = `tests/forge/bundle-*` dsh web 套件）；:21 「Electron 精确 44.0.0 pin」无被 pin 对象；:28-33 覆盖率/录制回放条款的被测面（core 双域 UI、RPC/桥重放）随退役需重述 |
| reuse-official-mechanisms.md | **仍适用** | 裁决与判据通用；:19 先例行仍成立 |
| review-note-deferred-fact-backfill-gate.md | **仍适用** | 流程纪律，无退役耦合 |
| rpc-and-contracts.md | **需改写** | :36-38 TECH-rpc-004「宿主 boot 为 child 形态：ELECTRON_RUN_AS_NODE=1 子进程 + main 侧 manifest 消费」——自建宿主已退役，进程形态整段失准；:43 TECH-rpc-005「View = apps/web」；:50 TECH-rpc-007 写推送链 `process.send → webContents.send('forge:events/tasks-changed')` 为退役 IPC 面；:31 八族 IPC 通道描述与现役「插件 client 经 typert-transport 单通路访问 host 服务」（web-ui-composition.md:176）形态需对齐。TECH-rpc-010/011（:67-74）schema 机械纪律仍适用 |
| session-permission-presets.md | **仍适用** | 装配正本已改指 `plugins/forge/cordis.patch.yml`（:32）、补钉实现改指 `plugins/project/host/worktrees/`（:42） |
| styling.md | **需改写** | :14-15 令牌 lint 机械面 `lints/lint-tokens.mjs`「G0 组成部分」——该 lint 已整件删除且无替代机械（受控树 `lints/` 现值无此文件；lint-selftest:9 明示退役）；「零裸值」规则本体仍成立，机械面陈述需改写（或补新机械，属后续裁决） |
| task-domain.md | **仍适用** | 已改写至 task-loop 终态（:14 身份双轨容器 slug 化、:22-28 三面边表、:59-66 六表 v2 与 tiers 词表）。:50、:62 Source 注记旧路径 `packages/plugin-forge/...` 为历史 Source 行（同条已并列现役路径），轻改即可 |
| testing/core.md | **需改写** | :14 vitest 项目清单仍列 `host` / `mobile` / `web`（已删）；:18 Journey 回归池仍列 `mobile-journeys` 与 `tests/mobile/`（已删）；:19 e2e 行「`e2e/specs/`（唯一执行树）+ Playwright `_electron` 基座」——壳池执行树已删，现役 e2e = bundle 套件；:89-92 生命周期映射（`build:vite`、readinessGate）、:96-99 e2e 纪律（单实例锁/并发封顶）均针对壳池；:143-160 目录速览含 `tests/mobile`、`e2e/specs` 里程碑子目录。分层模型与契约先行流程本体仍适用 |
| wakeup-notification-minimal-info-set.md | **仍适用** | :25 审查职责归属已改 task-loop 内置 spec-reviewer |
| windows-commit-exhaustion.md | **需改写（轻）** | :38 防复发表「根治（工程改进）……已入 dispatch-loop-hardening 提案改进 4」——Job Object 整树回收已落地（`plugins/task-loop/host/spawn/job-tree.ts`，AGENTS.md:70），状态列过时 |

### 3.4 docs/reference/

| 受检文档 | 结论 | 依据摘要 |
|---|---|---|
| dsh-features.md | **仍适用** | 上游功能地图；:6 自带时效声明（快照 + 使用前核对上游版本），:145/:155 的 `packages/*` 指官方上游仓结构，非本仓退役对象 |
| dsh-plugin-cli.md | **仍适用** | :19-20 已改写：桌面版 profile 口径中性化、shim 改指官方 dsh 安装树；护栏语义与现役安装通道一致（:4 对 packaging-pipeline 的指针有效） |

### 3.5 点名文档

| 受检文档 | 结论 | 依据摘要 |
|---|---|---|
| docs/.vocabulary.md | **需改写（重新生成）** | :17-20 计数过时：`convention 36（10 文件）` vs 实际 27 份、未含 `docs/architecture/` 与 `docs/reference/` 类型行；frontmatter :2 `generated: 2026-10-08`——派生物需按生成器重跑，不入手工修订 |
| AGENTS.md | **需改写（轻）** | 见 §4 约束逐条判定：§1.3（:13 例举 git-worktree 插件已不存在）、§1.5（:22 「host 依赖三十余个 @deepseek-ai/* 包为证」证据锚随 apps/host 退役）、§4（:107 e2e 行 `pnpm test:e2e` 入口已删，根 package.json:24 现仅 `test:e2e:bundle`）。其余小节仍适用 |
| DESIGN.md | **需改写（轻）** | 重点核查项出处声明已改指 `plugins/*/ui/**`（:3）、自建组件清单落位已更新（:69）；遗留：:11、:184 仍声明「lint-tokens 机械执行/拦截」——该 lint 已删，机械面陈述失准 |
| README.md | **需改写（规划内）** | :1-3 仅 3 行（标题 + 测试规范指针）——无项目简介与架构总览链接；本 spec §3.1 已列 `docs/architecture/overview.md` 与 README 简介为后续落地任务，此处判定确认缺口仍在，非新增发现 |
| scripts/README.md | **需改写** | :67 `check-package-json.mjs` 条目失效——scripts/ 受控树现值无此文件（已迁 `lints/lint-package-json.mjs`）；:62-67 「其它脚本」索引缺 `plugin-bundle.mjs`、`test-host.mjs`、`build-forge-copy-variant.mjs`、`lib/*` 三件与 `migrate-forge-db-ac-columns.mjs` 之外的实存件，索引完整性无约束；:65 「并出可直装 tgz」与 packaging.md:30 TECH-packaging-003「tgz 仅归档（安装通道当前不可用）」口径冲突 |

## 4. 约束逐条判定（AGENTS.md 小节级）

| 约束 | 结论 | 依据 |
|---|---|---|
| §1.1 只插孔不改制 | 仍适用 | :5-7 与 official-mechanics-interception.md 一致 |
| §1.2 复用优先 | 仍适用 | :9-10 |
| §1.3 插件可移植性 | **需改写（轻）** | :13 例举「如 git-worktree、task-loop」——git-worktree 插件不在受控树（`plugins/` 现值无此包）；:14 「不碰 `packages/*`」——packages/ 已整体退役，铁律现形即「只依赖 lib」，表述需去退役对象 |
| §1.4 外部依赖取证 | 仍适用 | :18-19 |
| §1.5 依赖与上游 | **需改写（轻）** | :22 「host 依赖三十余个 `@deepseek-ai/*` 包为证」——apps/host 已退役，证据锚需改指现役（forge bundle 依赖清单） |
| §1.6 服务在场性检测 | 仍适用 | :25-28（:28 mobile-remote-approval 为历史先例注记，可保留） |
| §1.7 产品能力与规则分层 | 仍适用 | :30-32 |
| §1.8 插件真机验证方式 | 仍适用 | :34-44（本 HEAD 前刚按官方宿主通道改写） |
| §1.9 知识条目同步 | 仍适用 | :46-47 |
| §1.10 schema 库分工 | 仍适用 | :49-55（机械句已删成指针） |
| §1.11 约束落地优先级 | 仍适用 | :57-65（本 HEAD 刚扩写为系统化正本） |
| §2 工程环境（Windows） | 仍适用 | :67-74（机械句已收成 lint 指针） |
| §3.1 官方对齐 | 仍适用 | :78-80 |
| §3.2 DESIGN.md 使用与更新 | 仍适用 | :82-85（DESIGN 本体的遗留失准在文档表，不在本节约束） |
| §3.3 quote 插件文档指针 | 仍适用 | :87-91（指针有效；被指文档的改写义务见 §3.1 判定） |
| §3.4 WYSIWYG | 仍适用 | :93-96 |
| §4 质量门 | **需改写** | :107 test 行「e2e 用 `pnpm test:e2e`」——该入口已随退役删除（根 package.json 现值仅 `test:e2e:bundle`）；:104-106 compile/fmt/lint 三行与本 HEAD 改写后现值一致 |
| §5 Git 与提交 | 仍适用 | :122-137 |
| §7 可观测性 | 仍适用 | :139-143（类型单源 lib/diag 现值一致） |

## 5. 交叉发现

1. **机械面声明失准是最大残留族**（退役删除了 lint/入口，但多处文档仍声明其存在）：`lint-tokens` 三处（styling.md:14-15、DESIGN.md:11/:184、web-ui-composition.md:12/:178，quality-gates.md:14 属同一族）、`pnpm test:e2e` 两处（AGENTS.md:107、quote-plugins-flows.md:172）。建议归入同一改写批处理，逐处二选一：删声明或补新机械（后者属约束落地裁决，不在体检代决）。
2. **e2e 基准未收敛到 bundle 套件**：testing/core.md 与 quote-plugins-flows.md §5 仍以壳池（`_electron` + `e2e/specs/` + readinessGate）为 e2e 正本；现役唯一 e2e 通道 = `tests/forge/bundle-*` 五套件（`pnpm test:e2e:bundle`）+ AGENTS §1.8 真机通道。testing/core.md 是测试链装载正本，失准影响面最大，建议排首位。
3. **契约锚台账半失锚**：official-face-contract-anchors.md 三行消费点已删但台账未清，INV-U 谓词的 wrap 半边描述悬空——台账的登记义务条款本身仍有效，需一次「清行 + host 半边改指 plugins/project 现址」的修订。
4. **Source 注记旧路径（低风险族）**：error-handling.md:36、event-logging.md:15、task-domain.md:50/:62 等历史 Source 行仍指 `packages/plugin-forge/...`——Source 是历史出处注记，非现役指针，可随下次触碰顺手改，不构成独立裁决项。
5. **待确认（依赖项目约定未明，不预设结论）**：task-pipeline.md:8 「每工作区任务库 forge.db」与 task-domain.md:8 「task-loop 自持 task-loop.db」并存——两文均已按各自终态改写，库名口径是否双库并存（project 域 forge.db + task-loop.db）需实现核对后统一表述。
6. **重点核查五份的独立结论汇总**：monorepo-structure.md = 仍适用（整篇已改写，无残留）；web-ui-composition.md = 需改写（轻，lint-tokens 与官方件清单两处）；DESIGN.md = 需改写（轻，出处声明已更新，仅剩 lint-tokens 声明两处）；packaging-pipeline.md = 仍适用（整篇已改写）；packaging.md（约定层）= 仍适用。

## 6. 处置优先级建议（供裁决清单引用，不代决）

| 优先级 | 对象 | 处置建议 | 理由 |
|---|---|---|---|
| 1 | testing/core.md | 需改写 | 测试链装载正本，e2e 基准整体失准，影响后续所有测试类任务的环境声明 |
| 2 | quality-gates.md / styling.md / DESIGN.md / web-ui-composition.md | 需改写（lint-tokens 族合并一批） | 同族机械面声明失准，一次改全 |
| 3 | official-face-contract-anchors.md / rpc-and-contracts.md | 需改写 | 台账失锚行清整 + 进程形态章节重述 |
| 4 | quote-plugins-architecture.md / quote-plugins-flows.md / AGENTS §1.3/§1.5/§4 / scripts/README.md / conventions README | 需改写（轻） | 指针/索引/例举级修订 |
| 5 | doc-surface.md / product-discipline.md（BIZ-product-011） / windows-commit-exhaustion.md / .vocabulary.md | 需改写或条目级退役呈裁 | 消费面需核销或重生成 |
| — | 其余 24 份 | 仍适用 | 见 §3 判定表 |

——体检范围仅代表本 HEAD（`a0b2f930`）受控树；「无发现」不构成架构正确证明。本报告为只读体检产物，改写与退役决策权在用户裁决。
