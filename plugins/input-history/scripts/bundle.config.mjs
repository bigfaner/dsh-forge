// @dsh-forge/input-history bundle 配置 —— 原 scripts/bundle-client.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// 纯 client 包（无 host 半、无离手审计——装载契约面即全部交付面）。平台基线外置表
// 收敛为本 client face 运行期经 factory require 实际可达的依赖（当前仅 react——
// react-dom/ui-* 只在宿主壳层消费、type-only import 构建期已擦除）。banner 无
// @dsh-forge-generation 注释行（input-history 双面包装载范式首建形态）。
import { resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PLATFORM_MODULES = ["react"];

export default {
  id: "@dsh-forge/input-history",
  client: {
    entries: [resolve(pkgDir, "dist/client/index.js")],
    external: PLATFORM_MODULES,
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify("@dsh-forge/input-history")}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;`,
  },
};
