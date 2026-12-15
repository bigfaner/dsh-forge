// 独立壳 vite 配置：root 由 webServer 命令以位置参数传入（bundle 化的临时配置模块里
// import.meta.url 指向临时文件，不可作路径锚）；jsToTs 插件承担 TS 源的 './x.js' → './x.tsx' 解析
// （vite 8 resolve.extensionAlias 已移除）。react / react-dom 经根 devDependencies 与
// plugins/forge 同版本 pin（18.3.1，pnpm store 同一 realpath，vite 归一后单副本，
// 与 forge bundle 的 react 外置口径一致）。
import { defineConfig, type Plugin } from 'vite'

function jsToTs(): Plugin {
  return {
    name: 'fixture-js-to-ts',
    async resolveId(source, importer, options) {
      if (
        importer === undefined ||
        !source.startsWith('.') ||
        !source.endsWith('.js')
      ) {
        return null
      }
      const base = source.slice(0, -3)
      for (const ext of ['.ts', '.tsx'] as const) {
        const resolved = await this.resolve(`${base}${ext}`, importer, {
          ...options,
          skipSelf: true,
        })
        if (resolved !== null) return resolved
      }
      return null
    },
  }
}

export default defineConfig({
  plugins: [jsToTs()],
  server: { host: '127.0.0.1', port: 4199, strictPort: true },
})
