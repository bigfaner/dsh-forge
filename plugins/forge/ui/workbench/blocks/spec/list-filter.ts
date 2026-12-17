import { statusesOf, type ForgeStatusKind } from '../../atomic/status-enum.js'

export const LIST_ALL_VALUE = '__all__'

export function listStatusOptionsOf(
  kind: ForgeStatusKind,
): readonly { value: string; label: string }[] {
  return [
    { value: LIST_ALL_VALUE, label: '全部' },
    ...statusesOf(kind).map((entry) => ({
      value: entry.value,
      label: entry.label,
    })),
  ]
}

export function activeStatusesOf(values: readonly string[]): readonly string[] {
  return values.filter((value) => value !== LIST_ALL_VALUE)
}

export function listFilterActive(
  statusValues: readonly string[],
  keyword: string,
): boolean {
  return activeStatusesOf(statusValues).length > 0 || keyword.trim() !== ''
}

export function listKeywordHit(
  keyword: string,
  fields: readonly (string | null | undefined)[],
): boolean {
  const needle = keyword.trim().toLowerCase()
  if (needle === '') return true
  return fields.some((field) => (field ?? '').toLowerCase().includes(needle))
}
