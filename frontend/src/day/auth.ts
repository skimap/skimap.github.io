// Signing in to the day server: a passkey or Google. The token goes to localStorage only after a
// successful finish, and is never logged.
import {useCallback, useEffect, useState} from 'react'
import {dayEnabled, dayRequest, logout, me} from './client'
import {checkOwner, ownerAnswered, ownerOf, reportedCount, subscribeOwner} from './owner'
import {pushOffOnSignOut} from './push'

export type AuthResult = {ok: true; token: string} | {ok: false; code: 'cancelled' | 'unsupported' | 'offline' | string}

const bytesToBin = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s }

export const b64url = {
  encode(buf: ArrayBuffer): string {
    return btoa(bytesToBin(new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  },
  decode(s: string): ArrayBuffer {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out.buffer
  },
}

// -- session --

const TOKEN_KEY = 'skimap.day.token'
const listeners = new Set<() => void>()

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}

export function setToken(t: string | null): void {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t)
    else localStorage.removeItem(TOKEN_KEY)
  } catch { /* private mode: the session lasts until the page closes at most */ }
  listeners.forEach(l => l())
}

export function useDaySession(): {token: string | null; signedIn: boolean; owner: boolean; editor: boolean; ownerKnown: boolean; reportCount: number; recheckOwner: (refresh?: boolean) => void; signOut: () => Promise<void>} {
  const [token, setLocal] = useState<string | null>(getToken)
  const [, bump] = useState(0)
  const [editor, setEditor] = useState(false)
  useEffect(() => {
    const sync = () => setLocal(getToken())
    listeners.add(sync)
    window.addEventListener('storage', sync)
    const unOwner = subscribeOwner(() => bump(n => n + 1))
    return () => { listeners.delete(sync); window.removeEventListener('storage', sync); unOwner() }
  }, [])
  // Once per token (and again when asked, while the answer is still unknown); never when day is off.
  const recheckOwner = useCallback((refresh = false) => {
    void checkOwner(token, undefined, refresh).then(r => { if (r === 'signed_out' && getToken() === token) setToken(null) })
  }, [token])
  useEffect(() => { recheckOwner() }, [recheckOwner])
  // Whether this account may open the studio: the same /day/me answer the account window reads.
  useEffect(() => {
    setEditor(false)
    if (!token || !dayEnabled()) return
    let live = true
    void me(token).then(r => { if (live && r.ok) setEditor(r.data.editor === true) })
    return () => { live = false }
  }, [token])
  const signOut = useCallback(async () => {
    const t = getToken()
    const off = t ? pushOffOnSignOut(t) : Promise.resolve() // needs the token: finish before logging out
    setToken(null)
    if (t) { await off; await logout(t) } // best effort: the local token is gone either way
  }, [])
  return {token, signedIn: token !== null, owner: ownerOf(token), editor, ownerKnown: ownerAnswered(token), reportCount: reportedCount(token), recheckOwner, signOut}
}

// -- passkeys --

const post = (path: string, body: unknown, bearer?: string) => dayRequest<{token?: string; merged?: boolean; options?: Record<string, any>; challengeId?: string}>(
  path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}, bearer)

const webauthn = () => typeof navigator !== 'undefined' && !!navigator.credentials && typeof PublicKeyCredential !== 'undefined'

const failureCode = (r: {status: number | 'offline'; code?: string}): string =>
  r.status === 'offline' ? 'offline' : r.code ?? `http_${r.status}`

const failure = (r: {status: number | 'offline'; code?: string}): AuthResult => ({ok: false, code: failureCode(r)})

const dismissed = (e: unknown) =>
  e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')

function decodeIds(options: Record<string, any>): Record<string, any> {
  const o: Record<string, any> = {...options, challenge: b64url.decode(options.challenge)}
  if (options.user) o.user = {...options.user, id: b64url.decode(options.user.id)}
  if (Array.isArray(options.allowCredentials)) {
    o.allowCredentials = options.allowCredentials.map((c: any) => ({...c, id: b64url.decode(c.id)}))
  }
  if (Array.isArray(options.excludeCredentials)) {
    o.excludeCredentials = options.excludeCredentials.map((c: any) => ({...c, id: b64url.decode(c.id)}))
  }
  return o
}

/** Adding a login to the signed-in account: the new session of the account that survives, and whether two accounts were joined. */
export type LinkResult = {ok: true; token: string; merged: boolean} | {ok: false; code: string}

const linked = (r: AuthResult & {merged?: boolean}): LinkResult => r.ok ? {ok: true, token: r.token, merged: r.merged === true} : {ok: false, code: r.code}

/** `link` is the session token of the account to add the login to; without it this signs in. */
async function passkeyFlow(flow: 'register' | 'login', link?: string): Promise<AuthResult & {merged?: boolean}> {
  if (!dayEnabled() || !webauthn()) return {ok: false, code: 'unsupported'}
  const base = link ? `/day/link/passkey/${flow}` : `/day/passkey/${flow}`
  const start = await post(`${base}/start`, {}, link)
  if (!start.ok) return failure(start)
  const {options, challengeId} = start.data
  if (!options || typeof challengeId !== 'string') return {ok: false, code: 'failed'}
  let cred: Credential | null
  try {
    const publicKey = decodeIds(options) as unknown as PublicKeyCredentialCreationOptions & PublicKeyCredentialRequestOptions
    cred = flow === 'register' ? await navigator.credentials.create({publicKey}) : await navigator.credentials.get({publicKey})
  } catch (e) {
    // Named, so a failure on someone's device can be looked up (SecurityError: wrong site for the passkey).
    return {ok: false, code: dismissed(e) ? 'cancelled' : `webauthn_${e instanceof Error ? e.name : 'error'}`}
  }
  if (!cred) return {ok: false, code: 'cancelled'}
  const pk = cred as PublicKeyCredential
  const r = pk.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse
  const body = flow === 'register'
    ? {challengeId, clientDataJSON: b64url.encode(r.clientDataJSON), attestationObject: b64url.encode(r.attestationObject)}
    : {challengeId, id: pk.id, clientDataJSON: b64url.encode(r.clientDataJSON),
       authenticatorData: b64url.encode(r.authenticatorData), signature: b64url.encode(r.signature)}
  const fin = await post(`${base}/finish`, body, link)
  if (!fin.ok) return failure(fin)
  if (typeof fin.data.token !== 'string') return {ok: false, code: 'failed'}
  return link ? {ok: true, token: fin.data.token, merged: fin.data.merged === true} : {ok: true, token: fin.data.token}
}

export const passkeyRegister = (): Promise<AuthResult> => passkeyFlow('register')
export const passkeyLogin = (): Promise<AuthResult> => passkeyFlow('login')
/** Register a new passkey on this account ('register') or prove one that already belongs to an account, which joins that account ('login'). */
export const linkPasskey = async (token: string, mode: 'register' | 'login'): Promise<LinkResult> => linked(await passkeyFlow(mode, token))

// -- Google --

export function googleClientId(): string {
  return dayEnabled() ? (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '') : ''
}

export async function googleSignIn(credential: string): Promise<AuthResult> {
  const r = await post('/day/google', {credential})
  if (!r.ok) return failure(r)
  return typeof r.data.token === 'string' ? {ok: true, token: r.data.token} : {ok: false, code: 'failed'}
}

export async function linkGoogle(token: string, credential: string): Promise<LinkResult> {
  const r = await post('/day/link/google', {credential}, token)
  if (!r.ok) return {ok: false, code: failureCode(r)}
  return typeof r.data.token === 'string' ? {ok: true, token: r.data.token, merged: r.data.merged === true} : {ok: false, code: 'failed'}
}

const GSI_SRC = 'https://accounts.google.com/gsi/client'
let gsi: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (gsi) return gsi
  gsi = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = GSI_SRC
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { gsi = null; s.remove(); reject(new Error('gsi')) }
    document.head.appendChild(s)
  })
  return gsi
}

/** Adds the Google Identity Services script once (only when a client id is given and the day server
 * is on) and renders the sign-in button into `el`: in the app's language, dark on a dark sheet, as wide as
 * `el` up to Google's 400 px. Resolves false when it could not. */
export async function loadGoogle(clientId: string, onCredential: (credential: string) => void,
  el: HTMLElement, look: {lang: string; dark: boolean} = {lang: 'en', dark: false}): Promise<boolean> {
  if (!clientId || !dayEnabled()) return false
  try { await loadScript() } catch { return false }
  const id = (globalThis as any).google?.accounts?.id
  if (!id) return false
  id.initialize({client_id: clientId, callback: (r: {credential?: string}) => { if (r.credential) onCredential(r.credential) }})
  id.renderButton(el, {type: 'standard', theme: look.dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
    text: 'continue_with', locale: look.lang, width: Math.max(200, Math.min(400, el.clientWidth || 280))})
  return true
}
