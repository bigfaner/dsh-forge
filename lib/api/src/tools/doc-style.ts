// doc-style 标签常量（prompt-consolidation sp1a 收敛）：段名/段序/渲染本体已随注册迁入
// project 插件（plugins/project/host/prompt/doc-style.ts），lib/api 只保留 XML 标签本地图
// 常量——contracts 侧 xml-tags.test 以对检锚 pin DOC_STYLE_XML_TAG === XML_TAGS.docStyle，
// 漂移即红。定位铁律：纯常量，零逻辑零依赖。

/** doc-style 裸标签名（与旧 contracts XML_TAGS.docStyle 对检 pin 同源） */
export const DOC_STYLE_XML_TAG = 'doc-style'
