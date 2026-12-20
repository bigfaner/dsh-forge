import { SPEC_STATUSES } from '../../db/row-types.js'
import type { SpecStatus } from '../../db/row-types.js'

export function effectiveListStatuses(
  statusFilter?: readonly SpecStatus[],
): readonly SpecStatus[] {
  return statusFilter !== undefined && statusFilter.length > 0
    ? statusFilter
    : SPEC_STATUSES.filter((s) => s !== 'discarded')
}
