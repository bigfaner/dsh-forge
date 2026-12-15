import { defineConfig, type Plugin } from 'vitest/config'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// decorator（仓库根 pin）不再暴露全量 API 形状——装饰器降级改用 generator 自带的
// typescript 依赖（WorkspaceAnalyzer 编译面同源，降级语义与生成取材一致）。
const requireProject = createRequire(
  new URL('./plugins/project/package.json', import.meta.url),
)
const generatorEntry = requireProject.resolve('typescript')
const ts = createRequire(generatorEntry)('typescript')

// typert strict 迁移 1.4：vitest 5 转换管道（vite 8 oxc）不支持标准装饰器降级——
// plugins/project 源码改 @Remote 装饰器形态后，测试面经本预转换插件降级（generator
// ./tsdown decoratorPlugin 同径：ts.transpileModule，仅命中含装饰器语法的 TS 模块）。
const DSH_DECORATOR_TS = /^[^?]*\.[cm]?tsx?(?:\?|$)/
const DECORATOR_SYNTAX = /^\s*@[A-Za-z_$][\w$]*/m

const dshDecoratorsPlugin = (): Plugin => ({
  name: 'dsh-decorators',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]
    if (!DSH_DECORATOR_TS.test(file)) return
    // 装饰器源码域：project + task-loop（plugin-task-loop 1.13——forgeTasks @Remote 控制器
    // 落位 task-loop host 半，测试面降级同链同径）+ spec（plugin-spec 1.5——forgeSpecs
    // host 半 @Remote 控制器落位，同链同径）+ knowledge（knowledge-typert-data-path——
    // forgeKnowledge host 半 @Remote 控制器落位，同链同径）。
    if (
      !file.includes('plugins/project') &&
      !file.includes('plugins/task-loop') &&
      !file.includes('plugins/spec') &&
      !file.includes('plugins/knowledge')
    )
      return
    if (!DECORATOR_SYNTAX.test(code)) return
    const result = ts.transpileModule(code, {
      fileName: file,
      compilerOptions: {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
        ...(file.endsWith('x') ? { jsx: ts.JsxEmit.ReactJSX } : {}),
        sourceMap: true,
      },
    })
    return {
      code: result.outputText.replace(/\n?\/\/# sourceMappingURL=.*$/u, '\n'),
      map: result.sourceMapText ?? undefined,
    }
  },
})

const dshLocaleSrcAlias = (): Plugin => ({
  name: 'dsh-locale-src-alias',
  enforce: 'pre',
  resolveId(source) {
    if (source !== '@deepseek-ai/dsh-client-locale/client') return null
    return requireProject.resolve(
      '@deepseek-ai/dsh-client-locale/src/client/index.ts',
    )
  },
})

// md 内联（prompt-consolidation B2）：测试进程 import prompts/*.md 经同一 md-inline
// 核心读取（去 BOM + LF 归一）得与真实构建同构的字符串常量；vitest 5 / vite 8 oxc
// 转换管道不消费 esbuild 插件，故测试侧经 mdInlineVite（vite transform 形态）挂同一
// 核心读取。白名单 = 五个涉 md 插件的 prompts/ 目录，越界 fail-loud。
const { mdInlineVite } = (await import(
  './scripts/plugin-bundle/plugins/md-inline.mjs'
)) as {
  mdInlineVite: (o: { promptsDirs: string[] }) => Plugin
}
const MD_PROMPTS_DIRS = [
  'project',
  'spec',
  'task-loop',
  'expert-squad',
  'knowledge',
].map((pkg) =>
  fileURLToPath(new URL(`./plugins/${pkg}/prompts/`, import.meta.url)),
)

// G1 + 单测门基座（`pnpm test`）。
// 项目划分按 Testing Strategy Per-Layer Test Plan：core/knowledge 单测 + 集成（vitest）、
// 契约面 pin 回归（vitest）、结构化骨架 pin（1.2 起步）。web 的验证面是 e2e（G2），
// web 项目仅预留纯逻辑单测位（视图态机等）。
export default defineConfig({
  plugins: [
    dshDecoratorsPlugin(),
    dshLocaleSrcAlias(),
    mdInlineVite({ promptsDirs: MD_PROMPTS_DIRS }),
  ],
  test: {
    passWithNoTests: true,
    // 并发上限（16C/32GB 实测 OOM 收口）：默认按核数（15 worker）起 fork，每 worker 独立
    // Node + vite 转换管道（web 池还内联 dsh-client-* 五包），峰值内存远超物理内存——
    // Zone Allocation FATAL。压到 4 worker 后单 worker 内存余量充足，全量跑稳定。
    maxWorkers: 4,
    projects: [
      {
        test: { name: 'structure', include: ['tests/structure/**/*.test.ts'] },
      },
      // 跨插件贯通用例池（plugin-interaction-contract M4）：真实 cordis Context 上组合
      // 装配多插件的贯通用例（公共夹具 tests/cross-plugin/assemble.ts）——不补此池则该
      // 目录不被任何既有项目收录且 passWithNoTests，用例写了也不会运行。
      {
        test: {
          name: 'cross-plugin',
          include: ['tests/cross-plugin/**/*.test.ts'],
          server: {
            deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] },
          },
        },
      },
      // lib 公共包群单测池（plugin-project 1.2 起步：util/diag；1.6 增 path——path-key 归并 +
      // derive-dir 下沉 + normalize 单源；归并扩池随子包到达追加）
      {
        test: {
          name: 'lib-util',
          include: ['lib/util/src/**/*.test.ts', 'lib/util/tests/**/*.test.ts'],
        },
      },
      { test: { name: 'lib-diag', include: ['lib/diag/src/**/*.test.ts'] } },
      { test: { name: 'lib-path', include: ['lib/path/src/**/*.test.ts'] } },
      // plugins-remediation-m1 3.1：lib/git（identity-anchor 迁入单测——tests/ 域池）
      { test: { name: 'lib-git', include: ['lib/git/tests/**/*.test.ts'] } },
      // host-integration-fixes 1.2：lib/ui（slot 键 + priority 约定具名常量单源）；
      // code-clean-m2-lib UI0：tsx 组件测试起 .test.tsx 收录；UI2：池整体 happy-dom——
      // 组件渲染测试需 DOM 环境，且新文件注释零基线不可写文件级 @vitest-environment
      // 指令注释，文件级声明走不通；池内既有非 DOM 测试在 happy-dom 下实跑全绿。
      {
        test: {
          name: 'lib-ui',
          include: ['lib/ui/src/**/*.test.{ts,tsx}'],
          environment: 'happy-dom',
          server: {
            deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] },
          },
        },
      },
      // plugin-spec-roadmaps 1.1：lib/status-machine（泛型状态机 lib 本体单测）
      {
        test: {
          name: 'lib-status-machine',
          include: ['lib/status-machine/tests/**/*.spec.ts'],
        },
      },
      // 1.7 归并到位：api（contracts DTO/词汇/错误码/通道常量 + schema 单源）与 db
      //（openDatabase 整套 + 逐连接 foreign_keys 断言）随本体 git mv 迁入扩池
      { test: { name: 'lib-api', include: ['lib/api/src/**/*.test.ts'] } },
      { test: { name: 'lib-db', include: ['lib/db/src/**/*.test.ts'] } },
      // roadmap-prompt-and-review-hint 6.2：lib/session-log（会话日志解码基元——tests/ 域池）
      {
        test: {
          name: 'lib-session-log',
          include: ['lib/session-log/tests/**/*.test.ts'],
        },
      },
      // 契约面 pin 回归池（G1，2.13 起步）：pin 对象 = 上游 @deepseek-ai/* 精确 pin 版本
      // 0.2.0-rc.2 的公开面（npm 包导出与运行时契约），与 core/web 单测分池——
      // G1 单一入口 = pnpm test 固定子集（pnpm test:contract）。
      // 1.14 迁移面：部分 contract 套件消费 @dsh-forge/project client ui 组件面 →
      // 官方 primitives 追入转换管道——css 副产物走 vite 转换（同 web 池）。
      {
        test: {
          name: 'contract',
          include: ['tests/contract/**/*.test.ts'],
          server: {
            deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] },
          },
        },
      },
      // knowledge 表面 Journey 回归池（knowledge-stage1-foundation 1.10 脚本任务——
      // 断言-契约溯源：每条断言标注 testing/contracts/knowledge-* 契约条目 id；
      // 真机 Electron 面用例在 spec 内 skip 留痕，归 Playwright test-run 收口）
      {
        test: {
          name: 'knowledge-journeys',
          include: ['tests/knowledge/**/*.test.ts'],
        },
      },
      // forge 组合器旅程池（plugin-forge-combo fix-8——tests/forge 旅程支持层单测：
      // CT-NPM-03 零缺席判据正反自证；真机 spec 归 Playwright desktop-journeys 池）
      {
        test: {
          name: 'forge-combo-journeys',
          include: ['tests/forge/**/*.test.ts'],
        },
      },
      // knowledge 插件包（UI 三面归位 1.4：ui 面 .test 随迁本池——组件消费官方 primitives，
      // css 副产物走 vite 转换管道 inline，git-worktree 判例同构）
      {
        test: {
          name: 'knowledge',
          include: [
            'plugins/knowledge/tests/**/*.test.ts',
            'plugins/knowledge/ui/**/*.test.{ts,tsx}',
            'plugins/knowledge/host/**/*.test.ts',
          ],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // markdown-kit 插件包（校验面单测 + 真引擎 headless parse 集成；迁居批 1.2 新代形态
      // ——tests/ 域池 + ui/ 半随伴单测，knowledge 池同构）
      {
        test: {
          name: 'markdown-kit',
          include: [
            'plugins/markdown-kit/tests/**/*.test.{ts,tsx}',
            'plugins/markdown-kit/ui/**/*.test.{ts,tsx}',
          ],
        },
      },
      // input-history 插件包（纯 client 包——client bundle 装载契约四断言守卫）
      {
        test: {
          name: 'input-history',
          include: ['plugins/input-history/tests/**/*.test.ts'],
        },
      },
      // plugin-dep-watcher 插件包（plugin-required-dependency-failure 2-watch-core
      // ——插件依赖缺席观察面接线层单元测试：内存 cordis 根 + 假时钟 + onDiag 捕获替身）
      {
        test: {
          name: 'plugin-dep-watcher',
          include: ['plugins/plugin-dep-watcher/tests/**/*.test.ts'],
        },
      },
      // expert-squad 插件包（双面包装载范式——bundle 声明结构镜像守卫）；
      // panel 图标消费官方 primitives——css 副产物走 vite 转换管道（inline，
      // git-worktree/quote-reference 判例同构）
      {
        test: {
          name: 'expert-squad',
          include: ['plugins/expert-squad/tests/**/*.test.ts'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // project 插件包（plugin-project 1.3 包骨架——结构镜像 + bundle self-containment 守卫；
      // 1.8 起 skeleton 消费 ui/index → 官方 primitives css 走 inline，git-worktree 判例同构）
      {
        test: {
          name: 'project',
          include: ['plugins/project/tests/**/*.test.ts'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // task-loop 插件包（plugin-task-loop 1.5 包骨架——结构镜像 + 门禁序铁律脚本面 pin +
      // bundle self-containment 守卫；域单测池随迁移批扩。1.13 六组件迁批：skeleton 消费
      // ui/index → 官方 primitives css 走 vite inline 管道——project 池同构）
      {
        test: {
          name: 'task-loop',
          // 组件测试起 .test.tsx 收录（199056b4 spec 池同构——React 渲染消费官方
          // primitives，css 副产物走上方 inline 管道）。
          include: ['plugins/task-loop/tests/**/*.test.{ts,tsx}'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // project 域代码池（plugin-project 1.8：git-worktree 域平移——host/worktrees + ui 随迁单测；
      // ui 消费官方 primitives——css 副产物走 vite 转换管道（inline，git-worktree 判例同构））。
      // ui 面测试凡 SSR 渲染官方 Menu 者（rc.5 装载期即触 DOM——useMenuSubmenu）以文件级
      // @vitest-environment happy-dom 声明（池整体保持 node——非 DOM 测试的 import.meta.url/
      // 模块单例语义依赖 node 形态，池级 happy-dom 实测破坏面更大）
      {
        test: {
          name: 'project-domain',
          include: [
            'plugins/project/host/**/*.test.{ts,tsx}',
            'plugins/project/ui/**/*.test.{ts,tsx}',
          ],
          server: {
            deps: {
              // dsh-client-locale：语言包单测消费官方 LocaleRuntime 源（src 子路径 TS——
              // node 直载 .ts/.css 不行，内联走 vite 转换管道，primitives css 桩化同构）
              inline: [
                '@deepseek-ai/dsh-client-ui-primitives',
                '@deepseek-ai/dsh-client-locale',
              ],
            },
          },
        },
      },
      // quote-reference 插件包（纯 client 包——client bundle 装载契约守卫 + face 单测 +
      // selection-menu 缝合：primitives Menu 消费——css 副产物走 vite 转换管道（inline，
      // git-worktree 判例同构）；真实 DOM 链路测试以文件级 @vitest-environment 声明）
      {
        test: {
          name: 'quote-reference',
          include: ['plugins/quote-reference/tests/**/*.test.{ts,tsx}'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // super-composer 插件包（纯 client 包——client bundle 装载契约守卫 + 全屏感知纯逻辑单测；
      // fix-12 复制件消费官方 primitives——css 副产物走 vite 转换管道（inline，
      // git-worktree 判例同构））
      {
        test: {
          name: 'super-composer',
          include: ['plugins/super-composer/tests/**/*.test.{ts,tsx}'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // spec 插件包（plugin-spec 提案——host/prompt 提示段迁入 + 后续 Spec/Goal/AC 域面）
      // forge 组合器 bundle（plugin-forge-combo 1.4——patch/config 契约测试 + 边界门机检；
      // 纯声明物化器零源码，契约面 = 包内声明物文本机检）
      {
        test: {
          name: 'forge-combo',
          include: ['plugins/forge/tests/**/*.test.ts'],
        },
      },
      // spec 插件包（plugin-spec 提案——host/prompt 提示段迁入 + 后续 Spec/Goal/AC 域面；
      // SpecChip 组件测试起 .test.tsx 收录——React 渲染消费官方 primitives，css 副产物
      // 走 vite inline 管道，project/task-loop 池同构）
      {
        test: {
          name: 'spec',
          include: ['plugins/spec/tests/**/*.test.{ts,tsx}'],
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // forge 自有视图面（forge-workbench-business-page：atomic/ 等层的组件单测——
      // 消费官方 primitives，css 副产物走 vite inline 管道，knowledge 池同构）
      {
        test: {
          name: 'forge-ui',
          include: ['plugins/forge/ui/**/*.test.{ts,tsx}'],
          environment: 'happy-dom',
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // workbench-harness 独立壳夹具契约单测（forge-workbench-business-page：fixture 替身
      // 形状 + 会话位三态渲染语义——布局几何/断点归 Playwright harness 批次；消费
      // plugins/forge 页面装配 → primitives css 走 vite inline 管道，forge-ui 池同构）
      {
        test: {
          name: 'workbench-harness',
          include: ['tests/workbench-harness/**/*.test.ts'],
          environment: 'happy-dom',
          server: {
            deps: {
              inline: ['@deepseek-ai/dsh-client-ui-primitives'],
            },
          },
        },
      },
      // e2e 支撑层纯逻辑单测（5.1 replay 层起步——format/fixtures/executor/db-insert；
      // 走查面归 Playwright（e2e/specs），此处只收不启 Electron 的纯函数/纯 Node 面）
      { test: { name: 'e2e-support', include: ['e2e/support/**/*.test.ts'] } },
    ],
  },
})
