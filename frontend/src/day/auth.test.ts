import {afterEach, describe, expect, it, vi} from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })

// The test environment is node: a small localStorage and document stand in.
function fakeStorage() {
  const m = new Map<string, string>()
  return {getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k)}
}

async function load(url = 'https://day.example') {
  vi.stubGlobal('localStorage', fakeStorage())
  vi.stubEnv('VITE_DAY_URL', url)
  vi.resetModules()
  return import('./auth')
}
const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {status})
const buf = (...n: number[]) => new Uint8Array(n).buffer

describe('b64url', () => {
  it('round-trips bytes and uses the url alphabet without padding', async () => {
    const {b64url} = await load()
    const bytes = new Uint8Array([251, 255, 190, 0, 1])
    const s = b64url.encode(bytes.buffer)
    expect(s).toBe('-_--AAE')
    expect(new Uint8Array(b64url.decode(s))).toEqual(bytes)
    expect(b64url.encode(new ArrayBuffer(0))).toBe('')
  })
})

describe('passkeyLogin', () => {
  const assertion = {
    id: 'Y3JlZA',
    rawId: buf(1, 2, 3),
    response: {clientDataJSON: buf(4), authenticatorData: buf(5, 6), signature: buf(7)},
  }
  it('sends the finish body and stores nothing until the token arrives', async () => {
    const {passkeyLogin, getToken} = await load()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(200, {options: {challenge: 'AQID', rpId: 'siterkep.hu'}, challengeId: 'cid'}))
      .mockImplementationOnce(async () => {
        expect(getToken()).toBeNull()
        return reply(200, {token: 'tok'})
      })
    vi.stubGlobal('fetch', fetchMock)
    const get = vi.fn().mockResolvedValue(assertion)
    vi.stubGlobal('navigator', {credentials: {get}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    const r = await passkeyLogin()
    expect(r).toEqual({ok: true, token: 'tok'})
    const opts = get.mock.calls[0][0].publicKey
    expect(new Uint8Array(opts.challenge)).toEqual(new Uint8Array([1, 2, 3]))
    expect(fetchMock.mock.calls[0][0]).toBe('https://day.example/day/passkey/login/start')
    expect(fetchMock.mock.calls[1][0]).toBe('https://day.example/day/passkey/login/finish')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      challengeId: 'cid', id: 'Y3JlZA', clientDataJSON: 'BA', authenticatorData: 'BQY', signature: 'Bw',
    })
    expect(getToken()).toBeNull() // the caller stores it
  })
  it('maps a dismissed prompt (NotAllowedError) to cancelled', async () => {
    const {passkeyLogin} = await load()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, {options: {challenge: 'AQID'}, challengeId: 'c'})))
    vi.stubGlobal('navigator', {credentials: {get: vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError'))}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    expect(await passkeyLogin()).toEqual({ok: false, code: 'cancelled'})
  })
  it('names the browser error when the passkey prompt fails for another reason', async () => {
    const {passkeyLogin} = await load()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, {options: {challenge: 'AQID'}, challengeId: 'c'})))
    vi.stubGlobal('navigator', {credentials: {get: vi.fn().mockRejectedValue(new DOMException('x', 'SecurityError'))}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    expect(await passkeyLogin()).toEqual({ok: false, code: 'webauthn_SecurityError'})
  })
  it('is unsupported without WebAuthn and offline without a network', async () => {
    const m = await load()
    vi.stubGlobal('navigator', {})
    expect(await m.passkeyLogin()).toEqual({ok: false, code: 'unsupported'})
    vi.stubGlobal('navigator', {credentials: {get: vi.fn()}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('net')))
    expect(await m.passkeyLogin()).toEqual({ok: false, code: 'offline'})
  })
  it('passes the server code for an unknown credential', async () => {
    const {passkeyLogin} = await load()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(reply(200, {options: {challenge: 'AQID'}, challengeId: 'c'}))
      .mockResolvedValueOnce(reply(401, {error: 'unknown_credential'})))
    vi.stubGlobal('navigator', {credentials: {get: vi.fn().mockResolvedValue(assertion)}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    expect(await passkeyLogin()).toEqual({ok: false, code: 'unknown_credential'})
  })
})

describe('passkeyRegister', () => {
  it('decodes user.id and sends attestationObject', async () => {
    const {passkeyRegister} = await load()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(200, {options: {challenge: 'AQID', user: {id: 'BAUG', name: 'n', displayName: 'n'}}, challengeId: 'cid'}))
      .mockResolvedValueOnce(reply(200, {token: 'tok2'}))
    vi.stubGlobal('fetch', fetchMock)
    const create = vi.fn().mockResolvedValue({id: 'x', response: {clientDataJSON: buf(4), attestationObject: buf(9)}})
    vi.stubGlobal('navigator', {credentials: {create}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    expect(await passkeyRegister()).toEqual({ok: true, token: 'tok2'})
    expect(new Uint8Array(create.mock.calls[0][0].publicKey.user.id)).toEqual(new Uint8Array([4, 5, 6]))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({challengeId: 'cid', clientDataJSON: 'BA', attestationObject: 'CQ'})
  })
})

describe('googleSignIn and session', () => {
  it('posts the credential', async () => {
    const {googleSignIn} = await load()
    const f = vi.fn().mockResolvedValue(reply(200, {token: 't'}))
    vi.stubGlobal('fetch', f)
    expect(await googleSignIn('jwt')).toEqual({ok: true, token: 't'})
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({credential: 'jwt'})
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(404, {error: 'not_found'})))
    expect(await googleSignIn('jwt')).toEqual({ok: false, code: 'not_found'})
  })
  it('stores and clears the token, tolerating a broken localStorage', async () => {
    const {getToken, setToken} = await load()
    expect(getToken()).toBeNull()
    setToken('abc')
    expect(localStorage.getItem('skimap.day.token')).toBe('abc')
    expect(getToken()).toBe('abc')
    setToken(null)
    expect(getToken()).toBeNull()
    vi.stubGlobal('localStorage', {getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') }})
    expect(getToken()).toBeNull()
    expect(() => setToken('a')).not.toThrow()
  })
})

describe('loadGoogle', () => {
  it('adds the script once and renders the button when it has loaded', async () => {
    const scripts: {src: string; onload?: () => void; onerror?: () => void; async?: boolean; remove(): void}[] = []
    vi.stubGlobal('document', {
      createElement: () => { const s = {src: '', remove() {}}; scripts.push(s); return s },
      head: {appendChild: () => {}},
    })
    const initialize = vi.fn(), renderButton = vi.fn()
    const {loadGoogle} = await load()
    const el = {clientWidth: 300} as unknown as HTMLElement
    const p1 = loadGoogle('cid', () => {}, el)
    const p2 = loadGoogle('cid', () => {}, el)
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://accounts.google.com/gsi/client')
    vi.stubGlobal('google', {accounts: {id: {initialize, renderButton}}})
    scripts[0].onload!()
    expect(await Promise.all([p1, p2])).toEqual([true, true])
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({client_id: 'cid'}))
    expect(renderButton).toHaveBeenCalledWith(el, expect.objectContaining({type: 'standard'}))
  })
  it('draws the button in the app language, dark on a dark sheet, as wide as its slot (Google allows 400 px)', async () => {
    const scripts: {src: string; remove(): void; onload?: () => void}[] = []
    vi.stubGlobal('document', {createElement: () => { const t = {src: '', remove() {}}; scripts.push(t); return t }, head: {appendChild: () => {}}})
    const renderButton = vi.fn()
    const {loadGoogle} = await load()
    const pending = [
      loadGoogle('cid', () => {}, {clientWidth: 348} as unknown as HTMLElement, {lang: 'hu', dark: true}),
      loadGoogle('cid', () => {}, {clientWidth: 600} as unknown as HTMLElement, {lang: 'en', dark: false}),
    ]
    vi.stubGlobal('google', {accounts: {id: {initialize: vi.fn(), renderButton}}})
    scripts[0].onload!()
    await Promise.all(pending)
    expect(renderButton.mock.calls[0][1]).toEqual(expect.objectContaining({theme: 'filled_black', locale: 'hu', width: 348}))
    expect(renderButton.mock.calls[1][1]).toEqual(expect.objectContaining({theme: 'outline', locale: 'en', width: 400}))
  })
  it('loads nothing without a client id or without the day server', async () => {
    const createElement = vi.fn()
    vi.stubGlobal('document', {createElement, head: {appendChild: () => {}}})
    const el = {} as HTMLElement
    expect(await (await load()).loadGoogle('', () => {}, el)).toBe(false)
    expect(await (await load('')).loadGoogle('cid', () => {}, el)).toBe(false)
    expect(createElement).not.toHaveBeenCalled()
  })
})

describe('linking a login to the signed-in account', () => {
  const stubKeys = (create = vi.fn().mockResolvedValue({id: 'x', response: {clientDataJSON: buf(4), attestationObject: buf(9)}})) => {
    vi.stubGlobal('navigator', {credentials: {create}})
    vi.stubGlobal('PublicKeyCredential', function () {})
  }
  it('linkPasskey posts to /day/link/passkey/<mode>/... with the bearer and returns the new token and merged', async () => {
    const {linkPasskey} = await load()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(200, {options: {challenge: 'AQID', user: {id: 'BAUG', name: 'n', displayName: 'n'}}, challengeId: 'cid'}))
      .mockResolvedValueOnce(reply(200, {token: 'new', merged: true}))
    vi.stubGlobal('fetch', fetchMock)
    stubKeys()
    expect(await linkPasskey('old', 'register')).toEqual({ok: true, token: 'new', merged: true})
    expect(fetchMock.mock.calls[0][0]).toBe('https://day.example/day/link/passkey/register/start')
    expect(fetchMock.mock.calls[1][0]).toBe('https://day.example/day/link/passkey/register/finish')
    for (const c of fetchMock.mock.calls) expect(new Headers(c[1].headers).get('Authorization')).toBe('Bearer old')
  })
  it('linkPasskey in login mode uses the login routes', async () => {
    const {linkPasskey} = await load()
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, {options: {challenge: 'AQID'}, challengeId: 'cid'})).mockResolvedValueOnce(reply(200, {token: 't'}))
    vi.stubGlobal('fetch', fetchMock)
    const get = vi.fn().mockResolvedValue({id: 'c', response: {clientDataJSON: buf(4), authenticatorData: buf(5), signature: buf(7)}})
    vi.stubGlobal('navigator', {credentials: {get}})
    vi.stubGlobal('PublicKeyCredential', function () {})
    expect(await linkPasskey('old', 'login')).toEqual({ok: true, token: 't', merged: false})
    expect(fetchMock.mock.calls[1][0]).toBe('https://day.example/day/link/passkey/login/finish')
  })
  it('a dismissed passkey prompt is cancelled, and a 409 keeps its code', async () => {
    const {linkPasskey} = await load()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, {options: {challenge: 'AQID', user: {id: 'BAUG'}}, challengeId: 'cid'})))
    stubKeys(vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')))
    expect(await linkPasskey('old', 'register')).toEqual({ok: false, code: 'cancelled'})
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(409, {error: 'credential_exists'})))
    expect(await linkPasskey('old', 'register')).toEqual({ok: false, code: 'credential_exists'})
  })
  it('linkGoogle posts {credential} to /day/link/google with the bearer', async () => {
    const {linkGoogle} = await load()
    const fetchMock = vi.fn().mockResolvedValue(reply(200, {token: 'new', merged: false}))
    vi.stubGlobal('fetch', fetchMock)
    expect(await linkGoogle('old', 'cred')).toEqual({ok: true, token: 'new', merged: false})
    expect(fetchMock.mock.calls[0][0]).toBe('https://day.example/day/link/google')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({credential: 'cred'})
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer old')
  })
  it('a 409 staff_account is a code, not a token', async () => {
    const {linkGoogle} = await load()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(409, {error: 'staff_account'})))
    expect(await linkGoogle('old', 'cred')).toEqual({ok: false, code: 'staff_account'})
  })
  it('a 401 from linkGoogle keeps its sign_in code', async () => {
    const {linkGoogle} = await load()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(401, {error: 'sign_in'})))
    expect(await linkGoogle('old', 'cred')).toEqual({ok: false, code: 'sign_in'})
  })
})
