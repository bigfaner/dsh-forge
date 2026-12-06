# e2e/fixtures/m3

本目录原承载 SC-M3 自举走查（真实模型 dogfood）的环境备忘与运行记录——生产者
`e2e/specs/m3/dogfood-sc-m3.spec.ts` 随壳池退役（spec host-and-packages-retirement），
本目录不再有活动夹具，仅保留目录位。

真实模型 / 真机取证现走官方 dsh web 通道（AGENTS §1.8：`node scripts/test-host.mjs up`）；
自动 e2e 面为 `tests/forge/bundle-*` 五个装包套件（`pnpm test:e2e:bundle`）。
