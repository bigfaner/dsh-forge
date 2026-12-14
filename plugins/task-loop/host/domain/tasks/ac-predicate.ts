// ac-predicate——AC 合格判据单源纯谓词（spec task-loop-ac-required-on-create）。
// addTask / updateTask / collectItemErrors / triage 决策解析四处只消费不重写。
// 判据：缺席、空数组、或任一条 trim 后为空白 → 不合格（返回原因文本）；
// 非字符串数组由工具层入参 schema 拦截，域层不重复校验类型。

/**
 * acceptanceCriteriaIssue——AC 合格判据单源谓词。
 * 返回不合格原因文本；合格返回 undefined。
 */
export function acceptanceCriteriaIssue(
  ac: readonly string[] | undefined,
): string | undefined {
  if (!Array.isArray(ac) || ac.length === 0) {
    return '缺席或为空数组'
  }
  const blankIndex = ac.findIndex(
    (c) => typeof c !== 'string' || c.trim() === '',
  )
  if (blankIndex >= 0) {
    return `第 ${blankIndex + 1} 条为空白`
  }
  return undefined
}
