import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules() })

async function html(clientId: string, lang = 'en') {
  vi.stubEnv('VITE_DAY_URL', 'https://day.example')
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', clientId)
  vi.stubGlobal('navigator', {language: lang})
  vi.resetModules()
  const {default: SignInSheet} = await import('./SignInSheet')
  const {LangProvider: LP} = await import('../i18n')
  return renderToStaticMarkup(<LP><SignInSheet open onClose={() => {}} onSignedIn={() => {}}/></LP>)
}

describe('SignInSheet', () => {
  it('pads its long passkey buttons vertically so wrapped text keeps clear of the edge', async () => {
    const h = await html('')
    const btn = h.match(/<button[^>]*>(?:(?!<\/button>).)*passkey/)?.[0] ?? ''
    expect(btn).toContain('py-3')
    expect(btn).toContain('min-h-[50px]')
  })
  it('shows the title, the passkey button and the kept line', async () => {
    const h = await html('')
    expect(h).toContain('Sign in to add your ski day')
    expect(h).toContain('Continue with a passkey')
    expect(h).toContain('We keep no email, and a name only if you type one in your account.')
    expect(h).not.toContain('no dates')
    expect(h).toMatch(/class="[^"]*text-subhead text-ink-2[^"]*"/)
    expect(h).toContain('Cancel')
  })
  it('has the Google slot only with a client id', async () => {
    expect(await html('')).not.toContain('google-slot')
    expect(await html('abc.apps.googleusercontent.com')).toContain('google-slot')
  })
  it('keeps the Google frame transparent on a dark sheet', async () => {
    // A frame whose colour scheme differs from the page's gets an opaque white backdrop.
    expect(await html('abc.apps.googleusercontent.com')).toMatch(/id="google-slot"[^>]*class="[^"]*\[color-scheme:light\]/)
  })
  it('names the failure in a short code under the message, so it can be looked up', async () => {
    const {signInProblem} = await import('./SignInSheet')
    expect(signInProblem('bad_origin')).toEqual({problem: 'failed', detail: 'bad_origin'})
    expect(signInProblem('webauthn_SecurityError')).toEqual({problem: 'failed', detail: 'webauthn_SecurityError'})
    expect(signInProblem('offline')).toEqual({problem: 'offline', detail: null})
    expect(signInProblem('unsupported')).toEqual({problem: 'unsupported', detail: null})
  })
  it('offers a new passkey as a second choice below, and links the privacy notice', async () => {
    const h = await html('abc.apps.googleusercontent.com')
    expect(h.indexOf('Create a passkey')).toBeGreaterThan(h.indexOf('google-slot'))
    expect(h).toContain('New here?')
    expect(h).toContain('href="adatvedelem/"')
  })
  it('says when a staff account needs the screen lock', async () => {
    const {signInProblem} = await import('./SignInSheet')
    expect(signInProblem('user_not_verified')).toEqual({problem: 'notVerified', detail: null})
  })
  it('speaks Hungarian', async () => {
    const h = await html('', 'hu')
    expect(h).toContain('Jelentkezz be a síelős napod hozzáadásához')
    expect(h).toContain('E-mail-címet nem tárolunk, nevet csak akkor, ha a fiókodban megadsz egyet.')
    expect(h).toContain('Folytatás hozzáférési kulccsal')
  })
})
