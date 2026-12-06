# 真实模型人工清单（去模型化边界）

自动化门（`tsc -b` / `node scripts/lint-all.mjs` / `vitest run` / `test:e2e:bundle`）零真实模型调用。
本清单原承载的壳池 dogfood 人工面（SC-M2 派发链重录、SC-M3 自举走查、session-workbench 冒烟、
flywheel/krf 召回语义抽验）随壳池退役（spec host-and-packages-retirement——`e2e/specs/`、
`e2e/mobile/` 与 `e2e/support/launch.ts` 已删），对应录制与回放夹具一并退役。

## 当前口径

- **真实模型入口**：仓内已无自动化真实模型套件；`DSH_FORGE_DOGFOOD_RECORD` 门控面随生产者
  spec 一并退役。
- **知识召回等语义类验证**：如需人工抽验，以官方 dsh web + 已安装插件为载体走查（AGENTS §1.8
  真机取证通道），不依赖本仓壳池。
- **提交门核对**：四道门（compile / lint / vitest / `test:e2e:bundle`——五个 dsh web 装包套件）
  均零真实模型依赖。
