import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import DayDateField from './DayDateField'

afterEach(() => { vi.unstubAllGlobals() })
const field = (o: Partial<Parameters<typeof DayDateField>[0]> = {}, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider><DayDateField day="2025-02-14" detected="2025-02-14" today="2026-12-24" onChange={() => {}} {...o}/></LangProvider>)
}

describe('DayDateField', () => {
  it('shows the date read from the file in a labelled date field, and where it came from', () => {
    const h = field()
    expect(h).toMatch(/<label[^>]*>.*Date of the ski day.*<\/label>/)
    expect(h).toMatch(/<input[^>]*type="date"[^>]*value="2025-02-14"/)
    expect(h).toContain('min="2000-01-01"')
    expect(h).toContain('max="2026-12-24"')
    expect(h).toContain('Read from the times in the file. If it is wrong, change it here.')
    expect(h).not.toContain('Use the file')
  })
  it('is 44 px tall with 16 px text, so a phone does not zoom in', () => {
    expect(field()).toMatch(/<input[^>]*min-h-\[44px\][^>]*max\(16px/)
  })
  it('a changed date still says what the file said, and offers it back', () => {
    const h = field({day: '2025-02-13'})
    expect(h).toContain('The file says 14 February 2025.')
    expect(h).toContain('Use the file&#x27;s date')
    expect(h).not.toContain('Read from the times')
  })
  it('an impossible date says what to do, and the file\'s date can be put back', () => {
    const h = field({day: ''})
    expect(h).toMatch(/role="alert"[^>]*>Choose a day between 2000 and today\./)
    expect(h).toContain('aria-invalid="true"')
    expect(h).toContain('Use the file&#x27;s date')
  })
  it('a date of the file that cannot be right is not offered back', () => {
    const h = field({day: '2031-01-01', detected: '2031-01-01'})
    expect(h).toContain('Choose a day between 2000 and today.')
    expect(h).not.toContain('Use the file')
    const fixed = field({day: '2025-02-13', detected: '2031-01-01'})
    expect(fixed).toContain('The file says 1 January 2031.')
    expect(fixed).not.toContain('Use the file')
  })
  it('is locked while the day is being sent', () => {
    const h = field({day: '2025-02-13', locked: true})
    expect(h).toMatch(/<input[^>]*disabled=""/)
    expect(h).not.toContain('Use the file')
  })
  it('in a list it names its file and leaves out the line that the list says once', () => {
    const h = field({name: 'a.gpx'})
    expect(h).toContain('aria-label="Date of the ski day, a.gpx"')
    expect(h).not.toContain('Read from the times')
  })
  it('speaks Hungarian', () => {
    expect(field({}, 'hu')).toContain('A síelés napja')
    expect(field({day: '2025-02-13'}, 'hu')).toContain('A fájl szerint: 2025. február 14.')
  })
})
