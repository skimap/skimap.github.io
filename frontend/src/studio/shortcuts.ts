// Single-key shortcuts of the studio: one letter runs an action. Keys typed into a text
// field, and any key held with Ctrl, Cmd or Alt, belong to somebody else and map to nothing.
import {isTypingTarget} from './listModel'

export type Action =
  | 'sections' | 'approve' | 'bin' | 'hide' | 'official' | 'unofficial' | 'undo' | 'next' | 'prev' | 'clear' | 'nextJump' | 'cutRange'

const KEYS: Record<string, Action> = {
  s: 'sections',
  a: 'approve', b: 'bin', h: 'hide', o: 'official', u: 'unofficial', z: 'undo', j: 'next', k: 'prev', escape: 'clear',
  n: 'nextJump', delete: 'cutRange', backspace: 'cutRange',
}

export interface KeyInput {
  key: string
  /** the element the key was typed into (a DOM event's `target`) */
  target: EventTarget | {tagName?: string; type?: string; isContentEditable?: boolean} | null
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
}

export function keyAction(e: KeyInput): Action | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null
  if (isTypingTarget(e.target as Parameters<typeof isTypingTarget>[0])) return null
  return KEYS[e.key.toLowerCase()] ?? null
}

/** The key chip each action shows. */
export const KEY_CHIP: Partial<Record<Action, string>> = {
  approve: 'A', bin: 'B', hide: 'H', official: 'O', undo: 'Z', next: 'J', prev: 'K', nextJump: 'N', cutRange: 'Del',
}

export interface KeyEventLike extends KeyInput { defaultPrevented?: boolean; repeat?: boolean; preventDefault: () => void }

/** A window keydown: runs the action of a shortcut key and takes the key; leaves repeats, handled keys and
 *  keys typed into fields alone. */
export function handleKey(e: KeyEventLike, run: (a: Action) => void): void {
  if (e.defaultPrevented || e.repeat) return
  const a = keyAction(e)
  if (a === null) return
  e.preventDefault()
  run(a)
}
