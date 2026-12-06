import { defineConfig } from 'oxlint'

/**
 * G0 静态门 —— 依赖铁律（三条，no-restricted-imports 编码）。
 * 权威来源：tech-design「Monorepo 工程规范与协作机制」（基础/业务二分三条依赖铁律）。
 *
 * 分工（均在根 `pnpm lint` 即 G0 内）：
 * - SC2 无投影禁令（禁 fs.watch/chokidar 类监听回流）在 lints/lint-imports.mjs——oxlint 1.86
 *   未实现 no-restricted-syntax，故以零依赖 import 扫描器机械执行；
 * - 规则自证：lints/lint-selftest.mjs（负样例种植 → 拦截断言 → 清理），每次 G0 重跑。
 */

const MSG_BASE =
  'dsh-forge 依赖铁律①基础↛业务：基础子模块禁 import 业务子模块（含类型 re-export 转发）——把该逻辑移入业务子模块'

export default defineConfig({
  ignorePatterns: [
    '**/node_modules/**',
    '**/dist/**',
    '**/dist-types/**',
    'spikes/**',
    'docs/**',
    '.forge/**',
    '.forge-tmp/**',
    '.claude/**',
    'coverage/**',
    'test-results/**',
    'playwright-report/**',
  ],
  categories: { correctness: 'error' },
  overrides: [
    // —— 铁律① 基础 ↛ 业务：lib/db/（基础；1.7 本体迁 lib/db/src）↛
    //    forge/（业务；knowledge 域已随 knowledge-stage1 1.8 退役移除）——
    //    （旧 core db 域随 packages/ 整体退役出文件域——host-and-packages-retirement 1.15；
    //     '^@dsh-forge/core' 规则只对已删 core 源码成立，随之移除）
    {
      files: ['lib/db/src/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [{ regex: '^\\.\\./forge/', message: MSG_BASE }],
          },
        ],
      },
    },
  ],
})
