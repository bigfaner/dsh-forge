const SCOPE_PATH_PROPERTY = (verb: string) =>
  ({
    type: 'array',
    items: { type: 'string' },
    description: `Paths the task will ${verb}, relative to the project root.`,
  }) as const

const SCOPE_PROPERTIES = {
  created: SCOPE_PATH_PROPERTY('create'),
  modified: SCOPE_PATH_PROPERTY('modify'),
  removed: SCOPE_PATH_PROPERTY('delete'),
} as const

const SCOPE_DESCRIPTION_BASE =
  'Files this task will create/modify/delete, each a path relative to the project root (forward slashes);'

export const SCOPE_SCHEMA_ADD = {
  type: 'object',
  additionalProperties: true,
  description:
    `${SCOPE_DESCRIPTION_BASE} keys optional; unknown keys, absolute paths, ` +
    'or the same path in more than one list are errors.',
  properties: SCOPE_PROPERTIES,
} as const

export const SCOPE_SCHEMA_UPDATE = {
  type: 'object',
  additionalProperties: true,
  description: `${SCOPE_DESCRIPTION_BASE} overwritten as a whole; keys optional.`,
  properties: SCOPE_PROPERTIES,
} as const
