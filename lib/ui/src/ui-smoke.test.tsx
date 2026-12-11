import { describe, expect, it } from 'vitest'
import { PRIORITY_PROJECT_OVERVIEW_OWNER } from './ui-seams.js'

describe('lib-ui tsx pool pickup', () => {
  it('collects .tsx test files under lib/ui/src', () => {
    expect(PRIORITY_PROJECT_OVERVIEW_OWNER).toBe(0)
  })
})
