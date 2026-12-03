// zh-CN 语言包覆盖表字典（spec sidebar-official-workspace-browser Goal 3 §5 覆盖表逐键）：
// workspace NS 16 个含「工作区」字样用户可见键 + 新增等待态键 workspace.adding（官方无此键，
// 仅 directoryFlow 缝组件消费）+ common NS workspace.defaultName。映射原则：列表行/行操作
// 语境 = Worktree，面板/入口语境 = 项目，树视图 = 按目录树；引号排版随官方 zh 字典全角引号。
// 不覆盖键（groupBy.flat、排序/筛选/会话级文案、picker.search 等）经 fallback 回落官方 zh。
// 注册元数据：id 固定 zh-CN（裁决 2026-12-03，BCP 47 简式命中官方 detectBrowserLocale 精确
// 匹配）、fallback=zh（依赖内建 zh 在场，链 zh-CN→zh→en）、label 为设置页语言菜单呈现名。

/** 语言包注册的 locale id。 */
export const ZH_CN_LANGUAGE_ID = 'zh-CN'

/** workspace 字典命名空间（官方 ui-workspace 拥有）。 */
export const WORKSPACE_NS = 'workspace'

/** 共享词汇命名空间（官方 dsh-client-locale 拥有）。 */
export const COMMON_NS = 'common'

/** addLanguage 注册元数据（官方 LanguageRegistration 形状）。 */
export const ZH_CN_LANGUAGE = {
  id: ZH_CN_LANGUAGE_ID,
  label: '中文（中国）',
  fallback: 'zh',
} as const

/** workspace NS zh-CN 覆盖字典（16 覆盖键 + 新增 workspace.adding）。 */
export const ZH_CN_WORKSPACE_DICT: Record<string, string> = {
  'section.workspaces': '项目',
  'groupBy.workspace': '按 Worktree',
  'groupBy.workspaceTree': '按目录树',
  'workspace.add': '添加项目',
  'menu.addWorkspace': '添加项目…',
  'rename.workspace.title': '重命名 Worktree',
  'field.workspaceName': 'Worktree 名称',
  'conflict.named': '已存在名为“{name}”的 Worktree。',
  'delete.workspace': '删除 Worktree',
  'delete.desc': '将把“{name}”从项目列表中移除。文件夹与会话记录会保留，其会话将显示在“未分组”下。',
  'delete.pending': '正在删除 Worktree…',
  'picker.loading': '正在加载项目…',
  'defaultWorkspace.failed': '无法创建默认项目，请通过“选择项目”选择文件夹',
  'shortcut.directoryBusy': '正在选择或添加项目',
  'actions.workspace.aria': 'Worktree“{name}”的操作',
  'draft.workspaceRequired': '请先选择项目',
  'workspace.adding': '正在添加项目…',
}

/** common NS zh-CN 覆盖字典（defaultName 单键——其余键回落官方 zh）。 */
export const ZH_CN_COMMON_DICT: Record<string, string> = {
  'workspace.defaultName': '默认项目',
}
