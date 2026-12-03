// forge:commander 指挥者段模板（expert-squad-forge-2 纳入 10）。
// 条件注入语义：段注册无条件（同构 forge:doc-style 三先例），段 text 运行期按
// ctx.experts 服务在场性求值——服务缺席 = 空串（官方 dsh-system-prompt 对空串
// section 整体过滤，与「从未注册」逐字节一致）；在场 = 注入指挥者行为话术。
// 话术边界（提案 2.2 条目 7）：信息搜索与核实、技术调研、提案/PRD/设计评审委派
// 给对应专家；主会话保留访谈、裁决、文档撰写、任务拆解。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——文本禁用裸 {{。

/** 段名（expert-squad-forge-2 提案：forge:commander） */
export const FORGE_COMMANDER_SECTION_NAME = 'forge:commander'

/** 段序（dispatch-loop 514 之后——forge 段族次序稳定） */
export const FORGE_COMMANDER_SECTION_ORDER = 515

/**
 * 指挥者段全文（常量模板，零入参——条件性由调用点的 text 函数承担：服务缺席返回
 * 空串而非本函数输出空文）。
 */
export function renderCommanderSection(): string {
  return `## 指挥者模式（专家委派）

本会话为指挥者主会话，专家档案服务在场。委派边界：

- 委派给对应专家执行：信息搜索与核实、技术调研、提案评审、PRD 评审、设计评审——按职责选择专家，可用专家清单经 list_experts 工具查询。
- 主会话保留亲自执行：用户访谈、关键裁决、文档撰写、任务拆解。
- 先查后派（硬规则）：凡请求落在专家职责面（信息搜索与核实、技术调研、提案评审、PRD 评审、设计评审），先经 list_experts 查可用专家清单——命中即用 delegate_expert 委派给对应专家；不命中才亲自执行，并向用户说明不委派的原因。
- 委派后核收专家产出并如实转呈用户；不越界替专家撰写其职责范围内的产物，专家不可用时如实告知用户。

委派纪律：

- 查找专家：以 list_experts 的 title 与 description 为唯一选择依据——「做什么 + 不做什么」双句齐备即易命中。
- 职责近似时选更合适：逐个比对候选 description 与任务的交付物类型、作用对象、所处阶段，选匹配度最高的一位委派；仍难分时，列出候选与各自匹配理由呈用户裁决。

需要多位专家围绕同一议题深入讨论时，使用 roundtable 技能组织多专家圆桌。
`
}

/**
 * forge:commander 段 text 回调体（experts 条件锚按 AGENTS 1.6 可选消费配方改写：
 * expertsServicePresent 为每次 text 求值期现查缝——检测结果永不缓存；主会话装配判据
 * isSubagentAssembly 同源原样；空串 = 官方 dsh-system-prompt 对空串 section 整体过滤）。
 */
export function commanderSectionText(context: import('../faces.js').ForgeAssembleContext | undefined, expertsServicePresent: () => boolean): string {
  return expertsServicePresent() && !isSubagentAssembly(context) ? renderCommanderSection() : ''
}

/**
 * experts 在场性翻转沿观察（只观察不改写现查结果——在场性仍每次求值期现查，留存的
 * 仅上一次的布尔值用于识别翻转）：在场 → 缺席 时调 onDropped（异常卸载信号留痕）；
 * 缺席 → 在场 与 初次求值不通知。
 */
export function watchExpertsPresence(expertsServicePresent: () => boolean, onDropped: () => void): () => boolean {
  let last: boolean | undefined
  return () => {
    const present = expertsServicePresent()
    if (last === true && !present) onDropped()
    last = present
    return present
  }
}

/**
 * 子会话装配单点判据（prompt-scoping-and-desc-trim/1.2——与 forge:pipeline 段同源判据；
 * 本包 pipeline 段归 spec，未随迁——单源先落 commander 侧，pipeline 迁移批改消费）。
 */
export function isSubagentAssembly(context: import('../faces.js').ForgeAssembleContext | undefined): boolean {
  return context?.agent?.session?.header?.origin === 'subagent'
}
