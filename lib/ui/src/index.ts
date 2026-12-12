// @dsh-forge/lib-ui —— 公共 ui 子包：slot 键 + priority 约定具名常量、组件与镜像小件单源。
export * from './ui-seams.js'
export * from './forge-globals.js'
export * from './rpc-core.js'
export * from './rpc-ui-state.js'
export * from './components.js'
export * from './anchored-projects.js'
export * from './kit-types.js'
// 两文件各持一份逐字相同的 timeLabelZh/isoTimeLabelZh（副本自含形态如此）——入口只展开一次消歧。
export {
  DEFAULT_MARKDOWN_LABELS,
  MD_PREVIEW_MARKDOWN_LABELS,
  IconFlameFillRegular,
  MarkdownDoc,
  stripMarkdownFrontmatter,
  type DswfIconProps,
  type MarkdownDocProps,
  type MarkdownDocVariant,
} from './components-mirror.js'
