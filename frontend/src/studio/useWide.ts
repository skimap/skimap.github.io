// Whether the window is wide enough for the laptop layout: the list beside the card instead of a bottom sheet.
import {useSyncExternalStore} from 'react'

const query = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 768px)') : null
const subscribe = (fn: () => void) => {
  const q = query()
  q?.addEventListener('change', fn)
  return () => q?.removeEventListener('change', fn)
}
export const useWide = (): boolean => useSyncExternalStore(subscribe, () => query()?.matches ?? true, () => true)
