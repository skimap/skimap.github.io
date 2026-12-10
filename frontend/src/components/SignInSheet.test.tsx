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
  it('shows the title, the passkey button and the kept line', async () => {
    const h = await html('')
    expect(h).toContain('Sign in to add tracks')
    expect(h).toContain('Continue with a passkey')
    expect(h).toContain('We keep a random account number and the files you add. No name, no email.')
    expect(h).not.toContain('no dates')
    expect(h).toMatch(/class="[^"]*text-subhead text-ink-2[^"]*"/)
    expect(h).toContain('Cancel')
  })
  it('has the Google slot only with a client id', async () => {
    expect(await html('')).not.toContain('google-slot')
    expect(await html('abc.apps.googleusercontent.com')).toContain('google-slot')
  })
  it('speaks Hungarian', async () => {
    const h = await html('', 'hu')
    expect(h).toContain('Jelentkezz be a nyomvonalaid hozzáadásához')
    expect(h).toContain('Csak egy véletlen fiókszámot és a feltöltött fájljaidat tároljuk. Nevet és e-mail-címet nem.')
    expect(h).toContain('Folytatás azonosítókulccsal')
  })
})
