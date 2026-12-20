import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {CleanResult} from '../day/clean'
import {summarize} from '../day/summary'
import {STRINGS, LangProvider, countKey, format} from '../i18n'
import {AccountActions, ActionNote, DayBody, DayFooter, REJECT_CODES, rejectCode, YourDays, type DayView} from './DaySheet'
import {moreRows} from './MoreSheet'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules() })

const wrap = (el: React.ReactElement, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider>{el}</LangProvider>)
}
const result: CleanResult = {
  season: '2025-26', droppedJumps: 2, leftOut: ['lifts', 'jumps'],
  parts: [{points: [[47.2, 12.7, 2000, 0], [47.19, 12.7, 1900, 0]], drop: 120, length: 900}],
}
const preview = (o: Partial<Extract<DayView, {kind: 'preview'}>> = {}): DayView =>
  ({kind: 'preview', file: {} as File, result, summary: summarize(result, 'Kaprun'), sending: false, unconfirmed: false, serverError: false, ...o})

describe('DayBody', () => {
  it('pick: a primary button and the checked-on-the-phone line', () => {
    const h = wrap(<DayBody view={{kind: 'pick'}} onChoose={() => {}}/>)
    expect(h).toContain('Choose your recording (GPX)')
    expect(h).toContain('checked on this phone first')
  })
  it('preview: title with the resort, four stat tiles, the left-out line', () => {
    const h = wrap(<DayBody view={preview()} onChoose={() => {}}/>)
    expect(h).toContain('Your ski day at Kaprun')
    expect(h.match(/rounded-tile/g)?.length).toBe(4)
    for (const l of ['Descents', 'Vertical skied', 'Longest', 'Steepest run (average)']) expect(h).toContain(l)
    expect(h).toContain('Left out: lift rides, GPS jumps.')
    expect(h).not.toContain('confirm that')
  })
  it('preview without a resort says Your ski day; an offline upload says we could not confirm', () => {
    const h = wrap(<DayBody view={preview({summary: summarize(result, null), unconfirmed: true})} onChoose={() => {}}/>)
    expect(h).toContain('Your ski day<')
    expect(h).toContain("We couldn&#x27;t confirm it arrived")
  })
  it('done: thanks and tonight\'s update', () => {
    const h = wrap(<DayBody view={{kind: 'done', parts: 3}} onChoose={() => {}}/>)
    expect(h).toContain('Thanks, it&#x27;s in')
    expect(h).toContain('3 descents added')
    expect(h).toContain('after tonight&#x27;s update')
  })
  it('error: a plain failure, never a crash', () => {
    expect(wrap(<DayBody view={{kind: 'error'}} onChoose={() => {}}/>)).toContain('Something went wrong')
  })
  it.each(REJECT_CODES)('rejected %s has its own message in both languages', code => {
    const en = wrap(<DayBody view={{kind: 'rejected', code}} onChoose={() => {}}/>)
    const hu = wrap(<DayBody view={{kind: 'rejected', code}} onChoose={() => {}}/>, 'hu')
    const key = `day.reject.${code}` as keyof typeof STRINGS.en
    expect(en).toContain(STRINGS.en[key].replace(/'/g, '&#x27;'))
    expect(hu).toContain(STRINGS.hu[key].replace(/'/g, '&#x27;'))
    expect(STRINGS.en[key]).not.toBe(STRINGS.hu[key])
  })
})

describe('server failure and action errors', () => {
  it('shows the server line with the preview kept', () => {
    const h = wrap(<DayBody view={preview({serverError: true})} onChoose={() => {}}/>)
    expect(h).toContain('Your ski day at Kaprun')
    expect(h).toContain('The server had a problem, so nothing was added')
    expect(wrap(<DayBody view={preview({serverError: true})} onChoose={() => {}}/>, 'hu')).toContain('A szerver hibázott')
  })
  it('a failed delete or account delete says it did not happen', () => {
    expect(wrap(<ActionNote error="delete"/>)).toContain('That ski day was not deleted')
    expect(wrap(<ActionNote error="account"/>)).toContain('Your account was not deleted')
    expect(wrap(<ActionNote error="sign_in"/>)).toContain('sign in again')
    expect(wrap(<ActionNote error={null}/>)).toBe('')
  })
})

describe('rejectCode', () => {
  it('maps reader codes without their own message to the nearest one', () => {
    expect(rejectCode('too_many_points')).toBe('too_large')
    expect(rejectCode('too_many_segments')).toBe('too_many_parts')
    expect(rejectCode('no_time')).toBe('not_gpx')
    expect(rejectCode('nonsense')).toBeNull()
  })
})

describe('DayFooter', () => {
  it('has Add to the map only with a preview, disabled offline with the reason', () => {
    expect(wrap(<DayFooter view={{kind: 'pick'}} offline={false} onAdd={() => {}} onChoose={() => {}}/>)).toBe('')
    const on = wrap(<DayFooter view={preview()} offline={false} onAdd={() => {}} onChoose={() => {}}/>)
    expect(on).toContain('Add to the map')
    expect(on).not.toContain('disabled=""')
    const off = wrap(<DayFooter view={preview()} offline onAdd={() => {}} onChoose={() => {}}/>)
    expect(off).toContain('disabled=""')
    expect(off).toContain('Adding needs a connection')
  })
})

describe('discarding, and the end state', () => {
  const foot = (view: DayView, o: Record<string, unknown> = {}, lang = 'en') =>
    wrap(<DayFooter view={view} offline={false} onAdd={() => {}} onChoose={() => {}} {...o}/>, lang)
  it('asking: the question with Discard and Keep, and no Add', () => {
    const h = foot(preview(), {asking: true, onDiscard: () => {}, onKeep: () => {}})
    expect(h).toContain('Discard this ski day?')
    expect(h).toContain('>Discard<')
    expect(h).toContain('>Keep it<')
    expect(h).not.toContain('Add to the map')
  })
  it('not asking: no question', () => {
    expect(foot(preview())).not.toContain('Discard this ski day?')
  })
  it('done: a primary Done and a secondary Add another ski day', () => {
    const h = foot({kind: 'done', parts: 1}, {onDone: () => {}, onAddAnother: () => {}})
    expect(h).toContain('>Done<')
    expect(h).toContain('Add another ski day')
    expect(h.indexOf('>Done<')).toBeLessThan(h.indexOf('Add another ski day'))
  })
  it('the Hungarian footer has both', () => {
    const h = foot({kind: 'done', parts: 1}, {onDone: () => {}, onAddAnother: () => {}}, 'hu')
    expect(h).toContain('Másik síelős nap hozzáadása')
    expect(h).toContain('>Kész<')
  })
  it('one descent is not "1 descents"', () => {
    const one = wrap(<DayBody view={{kind: 'done', parts: 1}} onChoose={() => {}}/>)
    expect(one).toContain('1 descent added')
    expect(one).not.toContain('1 descents')
    expect(wrap(<DayBody view={{kind: 'done', parts: 3}} onChoose={() => {}}/>)).toContain('3 descents added')
  })
  it('countKey picks the singular only for 1', () => {
    expect(countKey(1, 'day.addedOne', 'day.addedN')).toBe('day.addedOne')
    expect(countKey(0, 'day.addedOne', 'day.addedN')).toBe('day.addedN')
    expect(countKey(2, 'day.addedOne', 'day.addedN')).toBe('day.addedN')
  })
  it('Hungarian has no singular: the one-forms read as the plural pattern with 1', () => {
    for (const [one, many] of [['day.addedOne', 'day.addedN'], ['day.descentsOne', 'day.descentsN'], ['day.batch.addOne', 'day.batch.addN']] as const)
      expect(STRINGS.hu[one]).toBe(format(STRINGS.hu[many], {n: 1}))
  })
  it('YourDays says 1 descent for one', () => {
    const mine = {status: 'ready' as const, uploads: [{id: 'a', added: '2026-12-01', season: '2025-26', parts: 1, resort: null}]}
    const h = wrap(<YourDays mine={mine} confirmId={null} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}}/>)
    expect(h).toContain('1 descent<')
    expect(h).not.toContain('1 descents')
  })
  it('the batch Add button reads Add 1 day for one', () => {
    const it1 = {key: 'a', name: 'a', file: null, status: 'ready' as const, code: null, summary: null, parts: null, tries: 0}
    const h = wrap(<DayFooter view={{kind: 'pick'}} offline={false} onAdd={() => {}} onChoose={() => {}} batch={{items: [it1], cut: false, checking: false, running: false, stop: null, asked: false}}/>)
    expect(h).toContain('Add 1 ski day<')
  })
  it('a finished batch has Done first and Add more second', () => {
    const it1 = {key: 'a', name: 'a', file: null, status: 'added' as const, code: null, summary: null, parts: null, tries: 0}
    const h = wrap(<DayFooter view={{kind: 'pick'}} offline={false} onAdd={() => {}} onChoose={() => {}} onDone={() => {}} onMore={() => {}} batch={{items: [it1], cut: false, checking: false, running: false, stop: null, asked: false}}/>)
    expect(h.indexOf('>Done<')).toBeGreaterThan(-1)
    expect(h.indexOf('>Done<')).toBeLessThan(h.indexOf('Add more'))
  })
})

describe('YourDays and AccountActions', () => {
  it('lists days with Delete and an inline confirm', () => {
    const mine = {status: 'ready' as const, uploads: [{id: 'a', added: '2026-12-01', season: '2025-26', parts: 7, resort: null}]}
    const h = wrap(<YourDays mine={mine} confirmId={null} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}}/>)
    expect(h).toContain('Your ski days')
    expect(h).toContain('7 descents')
    expect(h).toContain('Delete')
    const c = wrap(<YourDays mine={mine} confirmId="a" onAsk={() => {}} onDelete={() => {}} onCancel={() => {}}/>)
    expect(c).toContain('Yes, delete')
  })
  it('delete account explains that uploads and originals go too', () => {
    const base = {onSignOut: () => {}, onAsk: () => {}, onConfirm: () => {}, onCancel: () => {}}
    expect(wrap(<AccountActions confirming={false} {...base}/>)).toContain('Delete my account')
    const c = wrap(<AccountActions confirming {...base}/>)
    expect(c).toContain('original files')
    expect(c).toContain('Sign out')
  })
})

describe('the day sheet and the More row', () => {
  it('moreRows no longer carries the day row: the toolbar and bottom bar have it', () => {
    expect(moreRows({routes: true, live: true, day: true})).toEqual(['link', 'offline', 'language', 'about'])
    expect(moreRows({routes: true, live: true})).not.toContain('day')
  })
  async function sheet(url: string) {
    vi.stubEnv('VITE_DAY_URL', url)
    vi.stubGlobal('navigator', {language: 'en', onLine: true})
    vi.resetModules()
    const {default: DaySheet} = await import('./DaySheet')
    const {LangProvider: LP} = await import('../i18n')
    return renderToStaticMarkup(<LP><DaySheet open onClose={() => {}} token={null} onNeedSignIn={() => {}} map={null} resorts={{}}/></LP>)
  }
  it('renders the titled task sheet with the file input in the pick state', async () => {
    const h = await sheet('https://day.example')
    expect(h).toContain('Add your ski day')
    expect(h).toContain('accept=".gpx,application/gpx+xml"')
    expect(h).not.toContain('day-mine')
  })
  it('with VITE_DAY_URL empty, dayEnabled is false so SkiMap renders no day row or sheet', async () => {
    vi.stubEnv('VITE_DAY_URL', '')
    vi.resetModules()
    const {dayEnabled} = await import('../day/client')
    expect(dayEnabled()).toBe(false)
  })
})

describe('adding a batch while signed out', () => {
    it('goes through the batch runner, so the batch carries on by itself after sign-in', async () => {
        const {readProjectFile} = await import('../testSupport')
        const src = readProjectFile('src/components/DaySheet.tsx')
        const add = src.match(/const addBatch = [^\n]*/)?.[0] ?? ''
        expect(add).toContain('batchRun.resume(token')
        expect(add).not.toContain('onNeedSignIn')
    })
})

describe('showing a day on the map', () => {
    const mine = {status: 'ready' as const, uploads: [{id: 'a', added: '2026-12-01', season: '2025-26', parts: 7, resort: null}]}
    it('offers Show on map, and Hide for the day on the map', () => {
        const h = wrap(<YourDays mine={mine} confirmId={null} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} showingId={null} onShow={() => {}}/>)
        expect(h).toContain('Show on map')
        const s = wrap(<YourDays mine={mine} confirmId={null} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} showingId="a" onShow={() => {}}/>)
        expect(s).toContain('Hide from map')
        expect(wrap(<YourDays mine={mine} confirmId={null} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} showingId={null} onShow={() => {}}/>, 'hu')).toContain(STRINGS.hu['day.show'])
    })
})
