type NonRecordValue =
  | string
  | number
  | bigint
  | boolean
  | symbol
  | null
  | undefined

export function asRecord<T extends object>(
  value: T | NonRecordValue,
): Readonly<T> | undefined {
  return typeof value === 'object' && value !== null ? value : undefined
}
