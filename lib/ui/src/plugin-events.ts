// 插件间 UI 事件契约单源（plugin-interaction-contract M3 §事件类型化）。
// slash/input-insert-* 是官方编辑器的 scoped bail 事件（官方 input.d.ts Events 契约）：
// plugins 目录内只有发射点、无监听点。事件名与线载荷类型在本文件恰一处定义，
// plugins 生产代码的接线实参一律经本文件导出的常量承担——事件名字面量或包内自定义
// 常量即红（tests/contract/cross-plugin-wiring-anchor.test.ts 字面量禁令，扫描面
// host/shared/ui 三段）。零运行时依赖纯常量包。
// emit 以 scoped bail 窄面注入（cordis ctx.bail 同形：actx 作主语、事件名第二实参位）；
// 生产装配传 ctx 本体，测试在测试侧组合根传替身。

/** 官方 scoped 引用插入事件名（上游 input.d.ts Events 契约字面量——span-CAS 变更动词） */
export const SLASH_INPUT_INSERT_REFERENCE_EVENT =
  'slash/input-insert-reference' as const

/** 官方 scoped 文本插入事件名（上游 input.d.ts Events 契约字面量——chip 保持文本动词） */
export const SLASH_INPUT_INSERT_TEXT_EVENT = 'slash/input-insert-text' as const

/**
 * span-CAS 三元组（上游 draft-editor TokenSpan 线形态）：detect 平面坐标 + 草稿版本戳。
 * detect 坐标与 clipboard 投影的换算归发射方（tailSpanOf 等插件侧纯函数），线上只承载结构。
 */
export interface SlashInputSpan {
  readonly start: number
  readonly end: number
  readonly draftRev: number
}

/** 引用 chip 线形态（上游 draft-editor ReferenceInsert 消费切片——四字段整卡） */
export interface SlashInputReference {
  readonly source: string
  readonly ref: string
  readonly label: string
  readonly clipboardText: string
}

/** slash/input-insert-reference 线载荷（引用 chip 原子插入 + span-CAS 坐标） */
export interface SlashInputInsertReferencePayload {
  readonly reference: SlashInputReference
  readonly span: SlashInputSpan
}

/** slash/input-insert-text 线载荷（chip 保持文本插入；span 缺席 = 追加到草稿末尾） */
export interface SlashInputInsertTextPayload {
  readonly text: string
  readonly span?: SlashInputSpan
}
