// host/dirs · forge:doc-style 系统提示段出口（prompt-consolidation B3a——段归属自 lib/api
// 迁回 project 插件：段名/段序/渲染三导出的实现落 host/prompt/doc-style.ts（project 本地
// 新实现，正文 = prompts/doc-style.md 构建期内联正本），此处保持 host/dirs 出口形状不变
// （消费面零改动）；DOC_STYLE_XML_TAG 标签常量仍单源 lib/api，可继续引用）。
export { DOC_STYLE_XML_TAG } from '@dsh-forge/lib-api/tools/doc-style'
export {
  FORGE_DOC_STYLE_SECTION_NAME,
  FORGE_DOC_STYLE_SECTION_ORDER,
  renderDocStyleSection,
} from '../prompt/doc-style.js'
