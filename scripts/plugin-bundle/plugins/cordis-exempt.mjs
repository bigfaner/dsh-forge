// cordis 豁免内联 esbuild 插件位（inline-dsh-official + official-self-read-version）
// ——从 knowledge/project/task-loop 三份 bundle-host.mjs 内联实现收敛
// （三份 officialSelfReadVersion 逐字相同；inlineOfficial 差异仅豁免正则一处）。
//
// 内联例外（插件 onResolve 优先于 external 表；bug c48f2b6b）：@deepseek-ai/* 一律
// 内联，唯豁免面保持外置落回默认解析——内联第二副本分裂官方单例语义。
//   knowledge 型豁免 = cordis（Service/Context 值导入依赖宿主 peer providers 注入单例）
//   project/task-loop 型豁免 = cordis ∪ dsh-typert-protocol（bug d19122cc：npm 写法
//   ctx.root 在官方宿主 cordis 上被 inject 门控拦下，外置 = 运行期取宿主同源份）
//   ∪ dsh-session（bug 6772ae40：会话事件词汇表 KNOWN_SESSION_EVENT_TYPES 就地 add 须
//   落宿主日志观察者同一实例——内联第二副本使 forge/* 注册落插件私有 Set，宿主拒读整本日志）
// importer 侧解析：内联件的传递依赖（connection→schemastery/dsh-credentials 等）不在
// 本包声明链内，以 importer 所在包解析才命中。
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export const CORDIS_EXEMPT = /^@deepseek-ai\/cordis(?:\/|$)/
export const CORDIS_TYPERT_EXEMPT =
  /^@deepseek-ai\/(?:cordis|dsh-typert-protocol)(?:\/|$)/

export function cordisExempt({ pkgDir, exempt = CORDIS_EXEMPT }) {
  if (!pkgDir) {
    throw new Error(
      'cordis-exempt: 必须传入 pkgDir（importer 侧 createRequire 兜底解析位）',
    )
  }
  const inlineOfficial = {
    name: 'inline-dsh-official',
    setup(build) {
      build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
        if (exempt.test(args.path)) return undefined // 豁免面外置，落回默认解析
        return {
          path: createRequire(
            args.importer || join(pkgDir, 'package.json'),
          ).resolve(args.path),
        }
      })
    },
  }

  // 内联官方件的 package.json 版本自读改写（desktop enable "Cannot find module
  // '../package.json'" 实证：desktop 重定位钩子改写解析路径，运行期相对自读落空）——
  // 构建期读源包真实版本注入字面量（{ version: "x.y.z" }），运行时零路径解析。
  const officialSelfReadVersion = {
    name: 'official-self-read-version',
    setup(build) {
      build.onLoad({ filter: /node_modules[\\/].*\.js$/ }, (args) => {
        let s
        try {
          s = readFileSync(args.path, 'utf8')
        } catch {
          return undefined
        }
        if (!s.includes('package.json')) return undefined
        let dir = dirname(args.path)
        let version = ''
        for (;;) {
          const pj = join(dir, 'package.json')
          if (existsSync(pj)) {
            try {
              version = JSON.parse(readFileSync(pj, 'utf8')).version ?? ''
            } catch {}
            break
          }
          const parent = dirname(dir)
          if (parent === dir) break
          dir = parent
        }
        const next = s.replace(
          /createRequire\([^)]{0,80}\)\("\.{1,2}\/package\.json"\)/g,
          `{ version: ${JSON.stringify(version)} }`,
        )
        if (next === s) return undefined
        return { contents: next, loader: 'js' }
      })
    },
  }

  return [inlineOfficial, officialSelfReadVersion]
}
