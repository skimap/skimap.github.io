/** Two-step Clear: the state is the key of the meet whose Clear is armed, or null when idle. */
export const CLEAR_CONFIRM_MS = 4000

export function tapClear(state: string | null, key: string): {state: string | null; clear: boolean} {
  return state === key ? {state: null, clear: true} : {state: key, clear: false}
}

/** Armed only for the meet that is on screen now, so a changed or cleared meet reverts by itself. */
export function armed(state: string | null, key: string | null): boolean {
  return key !== null && state === key
}

export function expire(): null { return null }
