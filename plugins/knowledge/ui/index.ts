// @dsh-forge/knowledge client bundle 入口（
// UI 三面归位落座：本入口 = faces 组合插件对象正门，scripts/plugin-bundle.mjs 按
// exports["./client"].types 镜像推导取本件为 esbuild 入口，产出 dist/client.js classic
// 自注册形状；掌舵行 = faces 注册面 + vite emit 断言同源）。
export * from './faces.js'
export { default } from './faces.js'
