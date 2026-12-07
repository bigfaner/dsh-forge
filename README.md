# dsh-forge

dsh-forge 是官方 dsh 宿主上的插件集合：`lib/` 是公共基座（契约与基元，`@dsh-forge/lib-*`），`plugins/` 是产品插件（forge 聚合包 + 各域插件）。项目零自建宿主——所有插件一律装进官方 dsh。

- 架构总览见 [docs/architecture/overview.md](docs/architecture/overview.md)。
- 测试文件规范（分层、执行树、环境约束）正本见 `docs/conventions/testing/core.md`。
