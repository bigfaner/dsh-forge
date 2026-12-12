import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const singleSourceFiles = [
  'components.tsx',
  'components-mirror.tsx',
  'keyed-sections.ts',
  'keyed-section-component.ts',
  'anchored-projects.tsx',
  'kit-types.ts',
  'rpc-core.ts',
  'rpc-ui-state.ts',
  'forge-globals.ts',
  'forge-remote-namespaces.ts',
  'active-session.ts',
  'composer-span.ts',
] as const

const importStatementPattern =
  /(?:^|\n)\s*(?:import|export)[^;\n]*from\s*['"]([^'"]+)['"]/g

function importedSpecifiers(source: string): string[] {
  return [...source.matchAll(importStatementPattern)].map((m) => m[1])
}

it.each(singleSourceFiles)('单源 %s 的 import 不指向任何插件包', (file) => {
  const source = readFileSync(join(import.meta.dirname, file), 'utf-8')
  expect(source.length).toBeGreaterThan(0)
  const offenders = importedSpecifiers(source).filter((s) =>
    /(^|[/\\])plugins([/\\]|$)|@dsh-forge\/plugin/.test(s),
  )
  expect(offenders).toEqual([])
})
