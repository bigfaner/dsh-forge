export const BUG_CARD_PROPERTIES = {
  bugId: {
    type: 'string',
    required: true,
    description: 'uuid proxy key (resolveBug 回填引用锚).',
  },
  summary: {
    type: 'string',
    required: true,
    description: 'One-line summary (max 50 chars).',
  },
  bugDesc: {
    type: 'string',
    required: true,
    description: 'Bug: full description of the defect.',
  },
  triggerDesc: {
    type: 'string',
    required: true,
    description: 'Trigger: reproduction steps / input.',
  },
  expected: {
    type: 'string',
    required: true,
    description: 'Expected: correct behavior.',
  },
  actual: {
    type: 'string',
    required: true,
    description: 'Actual: observed behavior.',
  },
  suspected: {
    type: 'string',
    description:
      'Suspected location (file:line) — repair lead for open records.',
  },
  errorType: {
    type: 'string',
    description: 'Free-form error type label (stats dimension).',
  },
  bugStatus: {
    type: 'string',
    required: true,
    description: "'open' | 'fixed' | 'unresolved' | 'closed'.",
  },
  commitHash: {
    type: 'string',
    description: 'fixed evidence (atomic commit hash anchor).',
  },
  worktree: {
    type: 'string',
    description: 'fixed evidence (hash-anchored reverse lookup).',
  },
  branch: {
    type: 'string',
    description: 'fixed evidence (hash-anchored reverse lookup).',
  },
  unresolvedReason: {
    type: 'string',
    description: 'unresolved backfill cause (HARD-GATE stop).',
  },
  fixApproach: {
    type: 'string',
    description:
      'Adopted fix approach summary (fixed backfill — ledger review surface).',
  },
  sourceTaskId: {
    type: 'string',
    description:
      'coding-fix delegating source task (absent on standalone paths).',
  },
  reportSessionId: {
    type: 'string',
    description: 'Registering (executing) session.',
  },
  fixSessionId: {
    type: 'string',
    description: 'Fixing session (written on fixed backfill).',
  },
  reporter: {
    type: 'string',
    required: true,
    description:
      'Server-resolved git identity (user.name, fallback user.email).',
  },
  recurrenceOf: {
    type: 'string',
    description: 'Recurrence-chain predecessor bug_id (absent on chain roots).',
  },
  closeKind: {
    type: 'string',
    description:
      "closed close kind: 'not-a-bug' | 'duplicate' | 'wont-fix' (absent on non-closed rows).",
  },
  closeReason: {
    type: 'string',
    description:
      'closed close reason (required at close; absent on non-closed rows).',
  },
  duplicateOf: {
    type: 'string',
    description:
      'duplicate-close target bug_id (closed(duplicate) only; absent otherwise).',
  },
  fixer: {
    type: 'string',
    description: 'Server-resolved fixer git identity (fixed backfill).',
  },
  createdAt: {
    type: 'string',
    required: true,
    description: 'Registration time (ISO-8601).',
  },
  updatedAt: {
    type: 'string',
    required: true,
    description: 'Backfill time (ISO-8601; equals createdAt until backfilled).',
  },
} as const
