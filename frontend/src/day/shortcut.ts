// The iPhone shortcut: web apps cannot be in the iPhone's Share menu, but a shortcut can. It sends the shared GPX file to
// the day server (day/server.py, /day/shortcut) with a key of its own, which adds days to this account and does nothing else.
import {dayRequest} from './client'

/** The shortcut's page on iCloud, from the repository variable SHORTCUT_URL; '' until somebody made the shortcut. Nothing but
 *  Apple's own address is taken: whoever could put another one here would get people's keys. */
export function shortcutUrl(value: string = import.meta.env.VITE_SHORTCUT_URL ?? ''): string {
  return /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}\/?$/.test(value.trim()) ? value.trim() : ''
}

/** What the server tells about the key; the key itself is shown once, when it is made. */
export interface AddKey {
  made: string
  /** When it last added a day; null before the first. */
  used: string | null
  days: number
}

export const addKey = (token: string) => dayRequest<{key: AddKey | null}>('/day/add-key', {}, token)
export const makeAddKey = (token: string) => dayRequest<{secret: string}>('/day/add-key', {method: 'POST'}, token)
export const dropAddKey = (token: string) => dayRequest<void>('/day/add-key', {method: 'DELETE'}, token)

/** Offered on an iPhone once the shortcut exists. A key that exists can be switched off anywhere, and an owner needs one to make the shortcut. */
export const showsShortcut = (s: {ios: boolean; owner: boolean; url: string; key: AddKey | null}): boolean =>
  s.owner || s.key !== null || (s.ios && s.url !== '')
