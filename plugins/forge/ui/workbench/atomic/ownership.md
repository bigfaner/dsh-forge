# 界面小件归属核对表（forge-workbench / atomic）

一行一件。归属判定口径：`@deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5` 已实查（33 组件 + 88 图标，无 Select/Dropdown、无 ScrollableList）；官方已有同语义件一律直取，atomic/ 只补官方缺件与官方包裹胶水。正本：`design/components.md` §2。

| 界面小件                                     | 归属                                                                                                                         | 依据 / 说明                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 状态胶囊（含悬空琥珀档）                     | 落原子目录 `status-chip.tsx`（官方 `Tag` 包裹）                                                                              | 官方 Tag 无工作台六档状态语义，映射在 `status-tone.ts`；可点形态 = 状态切换弹窗触发钮 |
| 状态语义 → Tag/StateDot 外观映射             | 落原子目录 `status-tone.ts`                                                                                                  | 官方件色档复用，不新造颜色                                                            |
| 状态点                                       | 官方直取 `StateDot`（`status-dot.tsx` 仅透传 size=8 + 语义映射）                                                             | components.md §2.2                                                                    |
| 下拉（单选）                                 | 落原子目录 `select-dropdown.tsx`（自建触发钮 + 官方 `MenuSurface` 浮面）                                                     | 官方无 Select/Dropdown；行首勾选、Esc 还焦、外点收起                                  |
| 下拉（多选态）                               | 落原子目录 `select-dropdown.tsx`（自建，行首勾选用官方 `Checkbox`）                                                          | 官方无多选下拉；「全部」清空其余逻辑在 `multi-select-state.ts`                        |
| 搜索框                                       | 落原子目录 `search-input.tsx`（官方 `Input` 包裹）                                                                           | 官方 Input 无重置图标位；重置图标 `IconRefreshOutlineRegular` 直取                    |
| 滚动列表（内滚 + 展开更多）                  | 落原子目录 `scrollable-list.tsx`                                                                                             | 官方无 ScrollableList；空态复用 `@dsh-forge/lib-ui` `EmptyState`                      |
| 卡头                                         | 落原子目录 `block-header.tsx`                                                                                                | 官方无此容器形态                                                                      |
| 空态                                         | 官方缺件，复用共享件 `@dsh-forge/lib-ui` `EmptyState`（DESIGN.md 自建清单在册）                                              | 不在 atomic/ 重复造件                                                                 |
| 详情浮层壳                                   | 官方直取 `Modal`                                                                                                             | 不经 atomic/ 转手，业务层直接 import                                                  |
| 悬停提示                                     | 官方直取 `Tooltip`                                                                                                           | 不经 atomic/ 转手                                                                     |
| 操作反馈提示                                 | 官方直取 `Toast`                                                                                                             | 不经 atomic/ 转手                                                                     |
| 状态切换弹窗、分段切换、开关、按钮、普通标签 | 官方直取 `Modal` / `SegmentedControl` / `Switch` / `Button` / `Tag`                                                          | 官方已有同语义件，零自建                                                              |
| 图标                                         | 官方直取，出口统一在 `icons.ts`（`IconChevronDownOutlineMedium` / `IconRefreshOutlineRegular` / `IconSearchOutlineRegular`） | 禁散落内联 SVG；官方 88 glyph 全量在库                                                |

边界：atomic/ 全部件零数据语义——选项、选中态、提交回调一律 props 注入，不发起任何数据读取，不引用业务目录、`page/`、`layout/`、`skeleton/` 与其他插件（`lints/lint-imports.mjs` 机械执行）。
