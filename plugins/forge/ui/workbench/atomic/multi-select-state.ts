export function applyMultiSelect(
  selected: readonly string[],
  value: string,
  allValue: string | undefined,
): readonly string[] {
  if (value === allValue) return [value]
  const rest = selected.includes(value)
    ? selected.filter((v) => v !== value)
    : [...selected, value]
  return allValue === undefined ? rest : rest.filter((v) => v !== allValue)
}
