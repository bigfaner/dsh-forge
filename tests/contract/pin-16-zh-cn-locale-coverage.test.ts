// pin-16 覆盖表契约测试：官方 zh 字典「工作区」键集合 == spec §5 覆盖表 workspace NS 16 键
// （sidebar-official-workspace-browser Goal 3；test-strategy.md §3「覆盖表契约测试」）。
//
// 权威语义（spec.md:161）：「覆盖表与官方同步；证据：契约测试断言官方 zh 字典中
// 「工作区」键集合 == 覆盖表 workspace NS 16 键（升版新增键即红）」——即双向集合相等：
//   ① 官方升版新增任一含「工作区」键 → 补盖决策未做 → 红；
//   ② 覆盖表错删/错改键 → 覆盖面缺口 → 红。
// 另断言 common NS `workspace.defaultName` 在场（覆盖表第 17 键，`@deepseek-ai/dsh-client-locale`）。
//
// 读取形态降级注记（test-strategy.md §3 判据 + 开放问题 1 的 probe 结论）：
//   import 优先级核销——
//   · `@deepseek-ai/dsh-client-ui-workspace` 主/`./client` 出口均**不导出** zh 字典
//     （lib/client.js bundle 内 zh 为闭包局部，仅 export apply/inject）；
//   · 字典源文件 `src/client/locales.ts` 虽经 `./src/*` 出口声明可解析，
//     但 Node 对 node_modules 下 .ts 拒绝 type-stripping
//     （ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING，实测 rc.5），
//     vitest 对 node_modules 默认 external 不转换——import 形态不可行；
//   · 故降级**读文件**：`require.resolve` 锚定 profile（apps/host/profile.dev）实装包，
//     pin 文件相对路径（升版漂移即红，符合台账语义），文本解析 zh 字典字面量键值。
//   · `@deepseek-ai/dsh-client-locale` 同形：`lib` 出口不导出 common 字典面，
//     读 `src/locales/zh.ts` 同法解析。
import { describe, expect, it } from 'vitest'
import { PIN_VERSION, expectPinnedVersion, readUpstream } from './pins.js'

/** 覆盖表 workspace NS 16 键（spec.md §5 Goal 3 覆盖表，映射原则：列表行/行操作=Worktree、面板/入口=项目） */
const COVERAGE_WORKSPACE_KEYS: readonly string[] = [
  'section.workspaces',
  'groupBy.workspace',
  'groupBy.workspaceTree',
  'workspace.add',
  'menu.addWorkspace',
  'rename.workspace.title',
  'field.workspaceName',
  'conflict.named',
  'delete.workspace',
  'delete.desc',
  'delete.pending',
  'picker.loading',
  'defaultWorkspace.failed',
  'shortcut.directoryBusy',
  'actions.workspace.aria',
  'draft.workspaceRequired',
]

/** ui-workspace 包内 zh workspace 字典源文件相对路径（升版路径漂移即红） */
const WORKSPACE_ZH_DICT_REL = 'src/client/locales.ts'
/** client-locale 包内 zh common 字典源文件相对路径（升版路径漂移即红） */
const LOCALE_ZH_DICT_REL = 'src/locales/zh.ts'

/**
 * 从字典源文本提取 `export const <name> = { 'k': 'v', ... } satisfies ...` 字面量为对象。
 * 仅匹配单引号键值对（官方 zh 字典键值均单引号、值内无单引号/反引号转义——rc.5 实测；
 * 上游改用反引号模板串时本提取失配 → 键集合为空 → 断言红，属可接受的漂移即红语义）。
 */
function extractDict(src: string, constName: string): Record<string, string> {
  const startMark = `export const ${constName} = {`
  const start = src.indexOf(startMark)
  expect(
    start,
    `字典源文本未找到 ${startMark}（升版形态漂移）`,
  ).toBeGreaterThanOrEqual(0)
  const end = src.indexOf('} satisfies', start)
  expect(
    end,
    `字典 ${constName} 块未按 } satisfies 收口（升版形态漂移）`,
  ).toBeGreaterThan(start)
  const body = src.slice(start + startMark.length, end)
  const dict: Record<string, string> = {}
  for (const m of body.matchAll(/'((?:[^'\\])+)':\s*'((?:[^'\\])*)'/g)) {
    dict[m[1] as string] = m[2] as string
  }
  expect(
    Object.keys(dict).length,
    `字典 ${constName} 提取为零键（源形态漂移）`,
  ).toBeGreaterThan(0)
  return dict
}

describe('pin-16: 官方 zh 字典「工作区」键集合 == 覆盖表 16 键', () => {
  it('上游版本精确 pin（升版窗口外的漂移即红，读文件锚随版本自然重核）', () => {
    expectPinnedVersion('profile', '@deepseek-ai/dsh-client-ui-workspace')
    expectPinnedVersion('profile', '@deepseek-ai/dsh-client-locale')
    expect(PIN_VERSION).toBe('0.2.2-rc.5')
  })

  it('workspace NS：官方 zh 含「工作区」键集合 == 覆盖表 16 键（双向集合相等）', () => {
    const src = readUpstream(
      'profile',
      '@deepseek-ai/dsh-client-ui-workspace',
      WORKSPACE_ZH_DICT_REL,
    )
    const zh = extractDict(src, 'zh')

    const officialWorkspaceKeys = Object.entries(zh)
      .filter(([, value]) => value.includes('工作区'))
      .map(([key]) => key)
      .sort()
    const coverageKeys = [...COVERAGE_WORKSPACE_KEYS].sort()

    expect(coverageKeys).toHaveLength(16)
    // 双向相等：官方新增含「工作区」键（未做补盖决策）即红；覆盖表多列/错列官方不存在的键同样红
    expect(officialWorkspaceKeys).toEqual(coverageKeys)
  })

  it('common NS：workspace.defaultName 在场（覆盖表第 17 键的官方锚键）', () => {
    const src = readUpstream(
      'profile',
      '@deepseek-ai/dsh-client-locale',
      LOCALE_ZH_DICT_REL,
    )
    const zh = extractDict(src, 'zh')
    expect(zh).toHaveProperty('workspace.defaultName')
    expect(zh['workspace.defaultName']).toContain('工作区')
  })

  it('降级注记自证：bundle 主出口不导出 zh 字典（读取形态判据随升版重核）', () => {
    const src = readUpstream(
      'profile',
      '@deepseek-ai/dsh-client-ui-workspace',
      'lib/client.js',
    )
    // bundle 内 zh 为闭包局部：末尾 exports 面不含 zh（若升版改为导出字典面，本 pin 提示可升回 import 形态）
    expect(src).toContain('exports.apply=')
    expect(src).not.toContain('exports.zh=')
  })
})
