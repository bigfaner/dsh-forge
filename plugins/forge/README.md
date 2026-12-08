# @dsh-forge/forge——forge 组合器 bundle

单件 bundle 组合器：安装 forge 一件，五件插件（project / spec / task-loop / expert-squad / knowledge）经五条裸名插行激活，四件持库插件统一下发共库 config。**纯声明物化器**——零域逻辑、零 db 句柄、不持运行态；卸载 forge 后五件回落各自单装语义，用户数据零丢失。

## 包结构

```text
plugins/forge/
├─ package.json        # @dsh-forge/forge@0.1.0；dsh.bundle.patch 声明 + 五条相对 file: 依赖
├─ cordis.patch.yml    # 插五行 + 集成 config 下发（共库 dbFile）
└─ README.md
```

## 安装（两宿主）

安装源 = 打包产物目录 `release/forge-bundle/<版本>/bundle`，spec **必须带 `file:` 前缀**：

```bash
# dsh-desktop
dsh plugin --profile desktop add file:<bundle 目录>

# npm dsh / 任意 CLI 宿主
dsh plugin --profile forge add file:<bundle 目录>
```

插件管理器 UI 的安装输入框同理，填 `file:<bundle 目录的绝对路径>`。

一条命令装好（自动卸掉 `link:` 装法、清残留联接、按 `file:` 安装并校验五件成员可解析）：

```bash
node scripts/install-release.mjs                      # 最高版本的 bundle → desktop profile
node scripts/install-release.mjs --profile forge      # 指定 profile
node scripts/install-release.mjs --version 0.38.1     # 指定版本；--bundle 直接给目录；--dry-run 只打印
```

脚本用的是 PATH 上的 `dsh`；不在 PATH 时用 `--dsh <dsh 入口>` 指定。装完重启宿主。

- 五件是 forge 的 `file:./members/<pkg>` 依赖，只有 `file:` 装法会把它们物化进 profile `node_modules`，五条插行才解析得到。
- **裸目录路径会被 pnpm 记成 `link:`，link 目标的依赖不安装**，启动即报 `5 entries did not activate … Cannot find package '@dsh-forge/…'`（仅 forge 一件运行）。
- `forge-bundle-<版本>.tgz` 仅作归档，当前不可直接安装：tgz 内的 `file:./members/*` 被 pnpm 按安装方根目录解析，报 `ERR_PNPM_LINKED_PKG_DIR_NOT_FOUND`。
- 从 `link:` 形态改回 `file:` 时先 remove，确认 profile `node_modules/@dsh-forge/forge` 联接已消失再装，装后重启宿主。

## 集成 config 下发

- 四件持库插件（project / spec / task-loop / knowledge）统一下发 `dbFile` → `{DSH_HOME}/forge/db/forge/forge.db`（共库，各插件域前缀分表互不越界）；expert-squad 无库，裸行插装。
- `{DSH_HOME}` 占位符由 patch 文件内官方 `!!js` 表达式在 boot 期求值（官方 patch 正门核销：dsh-app-boot `parsePatchList` 的 userPatchesSchema 方言 + Loader 行激活期求值）；`DSH_HOME` 缺席时四件回落各自单装缺省装配（fail-soft）。
- patch config 为**完整对象**：官方 override 语义 = config 整体替换、不与单装缺省深合并。

## 卸载

```bash
dsh plugin --profile desktop remove @dsh-forge/forge
```

插行随 forge bundle 移除，五件不再经 forge 插行装载；存量共库 `forge/forge.db` 只读保留、零丢行；五件可独立单装（各自缺省 db 落点）。

## 开发态说明（workspace 内）

- 五条 `file:../<pkg>` 相对依赖**在发布树 / 安装位生效**；workspace 内开发态经仓库根 `pnpm install` 以本地目录链接形态解析（`plugins/*` 已入 pnpm-workspace），包名可解析性由此兜底。
- 开发期真机验证走目录直装：`dsh plugin --profile web add file:<repo>/plugins/forge`（同样须带 `file:`；隔离回路加 `--from-default-profile web`）；junction 直载形态不作取证依据（AGENTS 1.8）。
- 发布树（五件兄弟目录共置 + 相对 `file:` 重写）由聚合打包脚本（收口批 `scripts/package-release.mjs`）组装。
