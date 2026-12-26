import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {InAppNoteView} from './InAppNote'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules() })

const FACEBOOK = 'Mozilla/5.0 (iPhone) Mobile/22B83 [FBAN/FBIOS;FBAV/450.0.0.38.108]'

describe('the note in another app\'s own browser', () => {
  const html = (props: Partial<Parameters<typeof InAppNoteView>[0]> = {}, lang = 'hu') => {
    vi.stubGlobal('navigator', {language: lang})
    return renderToStaticMarkup(<LangProvider><InAppNoteView app="facebook" copied={null} onCopy={() => {}} {...props}/></LangProvider>)
  }
  it('says what goes wrong and where to go, in good Hungarian for each app', () => {
    expect(html()).toContain('A Facebook saját böngészőjében a bejelentkezés gyakran nem működik.')
    expect(html({app: 'instagram'})).toContain('Az Instagram saját böngészőjében')
    expect(html()).toContain('Safari vagy Chrome')
    expect(html()).toContain('>Link másolása<')
    expect(html({}, 'en')).toContain('Signing in often fails in Facebook&#x27;s own browser.')
  })
  it('is nothing in a phone\'s own browser', () => {
    expect(html({app: null})).toBe('')
  })
  it('says that the link was copied', () => {
    expect(html({copied: true})).toMatch(/role="status"[^>]*>[^<]*Link másolva/)
    expect(html({copied: true})).not.toContain('https://siterkep.hu/?add=1')
  })
  it('shows the address to select when copying failed', () => {
    expect(html({copied: false})).toMatch(/class="[^"]*select-all[^"]*"[^>]*>https:\/\/siterkep\.hu\/\?add=1</)
    expect(html()).not.toContain('https://siterkep.hu/?add=1')
  })

  async function sheet(agent: string, which: 'day' | 'signIn') {
    vi.stubEnv('VITE_DAY_URL', 'https://day.example')
    vi.stubGlobal('navigator', {language: 'hu', onLine: true, userAgent: agent})
    vi.resetModules()
    const {LangProvider: LP} = await import('../i18n')
    if (which === 'day') {
      const {default: DaySheet} = await import('./DaySheet')
      return renderToStaticMarkup(<LP><DaySheet open onClose={() => {}} token={null} onNeedSignIn={() => {}} map={null} resorts={{}}/></LP>)
    }
    const {default: SignInSheet} = await import('./SignInSheet')
    return renderToStaticMarkup(<LP><SignInSheet open onClose={() => {}} onSignedIn={() => {}}/></LP>)
  }
  it('starts the add sheet and the sign-in sheet, before their buttons', async () => {
    const day = await sheet(FACEBOOK, 'day')
    expect(day.indexOf('A Facebook saját')).toBeGreaterThan(0)
    expect(day.indexOf('A Facebook saját')).toBeLessThan(day.indexOf('GPX- vagy FIT-fájlok választása'))
    const signIn = await sheet(FACEBOOK, 'signIn')
    expect(signIn.indexOf('A Facebook saját')).toBeGreaterThan(0)
    expect(signIn.indexOf('A Facebook saját')).toBeLessThan(signIn.indexOf('Folytatás hozzáférési kulccsal'))
  })
  it('is in neither sheet in Safari', async () => {
    for (const which of ['day', 'signIn'] as const) expect(await sheet('Mozilla/5.0 (iPhone) Version/18.1 Safari/604.1', which)).not.toContain('saját böngészőjében')
  })
})
