import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {UploadLimitView} from './UploadLimit'

const view = (count: number, max: number) => renderToStaticMarkup(<LangProvider><UploadLimitView count={count} max={max}/></LangProvider>)

describe('UploadLimitView', () => {
  it('says nothing while there is room', () => {
    expect(view(292, 20000)).toBe('')
    expect(view(15999, 20000)).toBe('')
  })
  it('warns from 80% of the limit, with the number that is set on the server', () => {
    expect(view(16000, 20000)).toContain('16,000 of 20,000')
    expect(view(16000, 20000)).toContain('At 20,000 nobody can add a day')
    expect(view(16000, 30000)).toBe('')
    expect(view(24000, 30000)).toContain('24,000 of 30,000')
  })
  it('says so when no more days fit', () => {
    for (const h of [view(20000, 20000), view(20001, 20000), view(0, 0)]) {
      expect(h).toContain('Nobody can add a day now')
      expect(h).not.toContain('At 20,000')
    }
  })
  it('names the setting to raise', () => {
    expect(view(16000, 20000)).toContain('DAY_MAX_UPLOADS')
    expect(view(20000, 20000)).toContain('DAY_MAX_UPLOADS')
  })
})
