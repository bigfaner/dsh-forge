const RETRY_DELAYS_MS = [50, 150, 350, 750]

export function isDuplicateProviderError(error: Error): boolean {
  return error.message.includes('Duplicate workbench provider')
}

export interface TakeoverHooks {
  readonly tryRegister: () => void
  readonly hasLiveRegistration: () => boolean
  readonly isRetryable: (error: Error) => boolean
  readonly onRegistered: () => void
  readonly onExhausted: () => void
}

export function scheduleTakeoverRetries(hooks: TakeoverHooks): () => void {
  let cancelled = false
  const attempt = (delayMs: number, remaining: number): void => {
    setTimeout(() => {
      if (cancelled || hooks.hasLiveRegistration()) return
      try {
        hooks.tryRegister()
        hooks.onRegistered()
      } catch (error) {
        if (
          remaining === 0 ||
          !(error instanceof Error) ||
          !hooks.isRetryable(error)
        ) {
          hooks.onExhausted()
          return
        }
        attempt(
          RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - remaining]!,
          remaining - 1,
        )
      }
    }, delayMs)
  }
  attempt(RETRY_DELAYS_MS[0]!, RETRY_DELAYS_MS.length - 1)
  return (): void => {
    cancelled = true
  }
}
