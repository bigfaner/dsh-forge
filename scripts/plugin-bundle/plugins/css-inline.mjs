// css 内联注入 esbuild 插件位（css-inline-inject）——从 knowledge/spec/task-loop/project
// 四份 bundle-client.mjs 内联实现收敛（四份逐字同构，差异仅 PLUGIN_ID）。
//
// bug a3a9c2f1 / project disc-1 判例：*.css import → JS 模块，模块体内注入
// <style data-plugin="<pluginId>" data-plugin-css="<path>">（官方 claimStyles
// 预打标归属面——materialization 时官方机械清点、卸载时 removeOwnedStyles 回收）。
// esbuild 默认把 css 解析为独立副产物 dist/client.css，而运行期装载面只有
// dist/client.js 单一入口 → desktop 通道 UI 全裸样式。
import { readFileSync } from 'node:fs'

export function cssInline({ pluginId }) {
  if (typeof pluginId !== 'string' || pluginId.length === 0) {
    throw new Error(
      'css-inline: 必须传入 pluginId（style 标签 data-plugin 归属标记）',
    )
  }
  return {
    name: 'css-inline-inject',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, (args) => {
        const css = readFileSync(args.path, 'utf8')
        const key = args.path.replaceAll('\\', '/')
        return {
          contents: [
            `const __cssKey__ = ${JSON.stringify(key)};`,
            `if (typeof document !== "undefined" && !document.querySelector('style[data-plugin-css="' + __cssKey__ + '"]')) {`,
            `  const __el__ = document.createElement("style");`,
            `  __el__.setAttribute("data-plugin", ${JSON.stringify(pluginId)});`,
            `  __el__.setAttribute("data-plugin-css", __cssKey__);`,
            `  __el__.textContent = ${JSON.stringify(css)};`,
            `  document.head.appendChild(__el__);`,
            `}`,
            'module.exports = {};',
          ].join('\n'),
          loader: 'js',
        }
      })
    },
  }
}
