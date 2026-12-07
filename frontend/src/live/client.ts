export const LIVE_URL: string = (import.meta.env.VITE_LIVE_URL ?? '').replace(/\/+$/, '')

export interface Member { id: string; name: string; lat: number | null; lon: number | null; acc: number | null; age: number }
export type LiveFailure = 'offline' | 'ended' | 'busy' | 'full'

const TIMEOUT_MS = 8000
let warnedBadRequest = false

export function newId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function request(path: string, init: RequestInit): Promise<Response | 'offline'> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    return await fetch(LIVE_URL + path, {...init, signal: ctl.signal})
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

function failure(status: number): LiveFailure {
  if (status === 404) return 'ended'
  if (status === 429) return 'busy'
  if (status === 409 || status === 503) return 'full'
  if (status === 400 && !warnedBadRequest) {
    warnedBadRequest = true
    console.warn('live: server rejected a request as malformed (client bug)')
  }
  return 'offline'
}

export async function createGroup(): Promise<string | LiveFailure> {
  const res = await request('/g', {method: 'POST'})
  if (res === 'offline') return 'offline'
  if (!res.ok) return failure(res.status)
  try {
    const body = await res.json()
    return typeof body?.group === 'string' ? body.group : 'offline'
  } catch {
    return 'offline'
  }
}

export async function postPosition(
  group: string,
  me: {member: string; name: string; lat: number | null; lon: number | null; acc: number | null},
): Promise<Member[] | LiveFailure> {
  const res = await request(`/g/${encodeURIComponent(group)}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(me),
  })
  if (res === 'offline') return 'offline'
  if (!res.ok) return failure(res.status)
  try {
    const body = await res.json()
    return Array.isArray(body?.members) ? body.members : 'offline'
  } catch {
    return 'offline'
  }
}

/** Best effort: never throws. */
export async function leaveGroup(group: string, member: string): Promise<void> {
  await request(`/g/${encodeURIComponent(group)}/${encodeURIComponent(member)}`, {method: 'DELETE'})
}
