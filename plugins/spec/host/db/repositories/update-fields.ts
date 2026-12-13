import type Database from '@dsh-forge/lib-db'
import type { SQLInputValue } from 'node:sqlite'
import type { SpecDbTables } from '../migrations/version-1.js'
import type { AcEntry } from '../row-types.js'

export function updateFieldsById(
  db: Database.Database,
  table: SpecDbTables[keyof SpecDbTables],
  id: string,
  patch: { title?: string; brief?: string | null; acJson?: AcEntry[] },
  updatedAt: string,
): void {
  const sets: string[] = ['updated_at = ?']
  const args: SQLInputValue[] = [updatedAt]
  if (patch.title !== undefined) {
    sets.push('title = ?')
    args.push(patch.title)
  }
  if (patch.brief !== undefined) {
    sets.push('brief = ?')
    args.push(patch.brief)
  }
  if (patch.acJson !== undefined) {
    sets.push('ac_json = ?')
    args.push(JSON.stringify(patch.acJson))
  }
  args.push(id)
  db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...args)
}
