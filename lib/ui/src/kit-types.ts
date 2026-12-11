export type KitSelectorHook = <Selected>(
  selector: (state: KitHookState) => Selected,
) => Selected

export interface KitHookState {
  readonly byId?: Readonly<
    Record<
      string,
      {
        readonly id?: string
        readonly retainedBy?: { readonly mainView?: number }
      }
    >
  >
  readonly items?: LedgerWorkspacesSnapshot['items']
}

export interface LedgerWorkspacesSnapshot {
  readonly items: readonly {
    readonly workspaceId: string
    readonly sessionIds: readonly string[]
    readonly path?: string
  }[]
  readonly archivedSessionIds?: readonly string[]
  readonly pinnedSessionIds?: readonly string[]
}
