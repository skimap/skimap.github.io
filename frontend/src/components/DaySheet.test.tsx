import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {CleanResult} from '../day/clean'
import {summarize} from '../day/summary'
import {STRINGS, LangProvider, countKey, format} from '../i18n'
import {ActionNote, DayBody, DayFooter, DropZone, daySheetSize, REJECT_CODES, rejectCode, type DayView} from './DaySheet'
import type {BatchSnapshot} from '../day/batchRun'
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
  ({kind: 'preview', file: {} as File, result, summary: summarize(result, 'Kaprun'), sending: false, unconfirmed: false, serverError: false, day: '2025-02-14', detected: '2025-02-14', ...o})

describe('DayBody', () => {
  it('pick: a primary button and the checked-on-the-phone line', () => {
    const h = wrap(<DayBody view={{kind: 'pick'}} onChoose={() => {}}/>)
    expect(h).toContain('Drop GPX or FIT files here, up to 100 at once, or')
    expect(h).toContain('>Choose files<')
    expect(h).toContain('>Choose GPX or FIT files<')
    expect(h).toContain('checked on this phone first')
  })
  it('preview: title with the resort, four stat tiles, the left-out line', () => {
    const h = wrap(<DayBody view={preview()} onChoose={() => {}}/>)
    expect(h).toContain('Your ski day at Kaprun')
    expect(h.match(/rounded-tile/g)?.length).toBe(4)
    for (const l of ['Descents', 'Vertical skied', 'Longest', 'Steepest 200 m']) expect(h).toContain(l)
    expect(h).toContain('Left out: lift rides, GPS jumps.')
    expect(h).not.toContain('confirm that')
  })
  it('preview: the date of the ski day comes first, and can be changed', () => {
    const h = wrap(<DayBody view={preview({day: '2025-02-13'})} onChoose={() => {}}/>)
    expect(h).toMatch(/type="date"[^>]*value="2025-02-13"/)
    expect(h).toContain('The file says 14 February 2025.')
    expect(h.indexOf('type="date"')).toBeLessThan(h.indexOf('Descents'))
    // the good news stands right under the name of the ski area, above the date
    const found = h.indexOf('data-testid="day-found"')
    expect(h.indexOf('Your ski day at Kaprun')).toBeLessThan(found)
    expect(found).toBeLessThan(h.indexOf('type="date"'))
    expect(wrap(<DayBody view={preview({sending: true})} onChoose={() => {}}/>)).toMatch(/type="date"[^>]*disabled=""|disabled=""[^>]*type="date"/)
  })
  it('preview: says how many descents were found', () => {
    const found = (descents: number, lang?: string) =>
      /data-testid="day-found"[^>]*>([^<]*)</.exec(wrap(<DayBody view={preview({summary: {...summarize(result, null), descents}})} onChoose={() => {}}/>, lang))?.[1]
    expect([found(1), found(9), found(9, 'hu')]).toEqual(['We found 1 descent', 'We found 9 descents', '9 lesiklást találtunk benne'])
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
  it('done, but the corrected date was not taken: says so', () => {
    expect(wrap(<DayBody view={{kind: 'done', parts: 3, dateLost: true}} onChoose={() => {}}/>)).toContain('The date you set was not saved')
    expect(wrap(<DayBody view={{kind: 'done', parts: 3}} onChoose={() => {}}/>)).not.toContain('was not saved')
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
  it('Add waits for a possible date', () => {
    const foot = (day: string) => wrap(<DayFooter view={preview({day})} offline={false} onAdd={() => {}} onChoose={() => {}}/>)
    expect(foot('2025-02-13')).not.toContain('disabled=""')
    for (const day of ['', '2999-01-01']) expect(foot(day), day).toMatch(/<button[^>]*disabled=""[^>]*>Add to the map/)
  })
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

describe('the day sheet and the More row', () => {
  it('moreRows no longer carries the day row: the toolbar and bottom bar have it', () => {
    expect(moreRows({routes: true, live: true, day: true})).toEqual(['home', 'link', 'offline', 'update', 'language', 'tour', 'contact', 'about'])
    expect(moreRows({routes: true, live: true})).not.toContain('day')
  })
  async function sheet(url: string, props: Record<string, unknown> = {}) {
    vi.stubEnv('VITE_DAY_URL', url)
    vi.stubGlobal('navigator', {language: 'en', onLine: true})
    vi.resetModules()
    const {default: DaySheet} = await import('./DaySheet')
    const {LangProvider: LP} = await import('../i18n')
    return renderToStaticMarkup(<LP><DaySheet open onClose={() => {}} token={null} onNeedSignIn={() => {}} map={null} resorts={{}} {...props}/></LP>)
  }
  it('phone: a full-screen sheet with Done, Choose GPX or FIT files and the drop text', async () => {
    const h = await sheet('https://day.example')
    expect(h).toContain('Add your ski day')
    expect(h).toContain('inset-0')
    expect(h).toContain('>Done<')
    expect(h).toContain('>Choose GPX or FIT files<')
    expect(h).toContain('accept=".gpx,.fit,.zip,application/gpx+xml,application/zip"')
    expect(h).not.toContain('day-window')
  })
  it('wide: a window titled Your ski days with the drop zone and its text', async () => {
    const h = await sheet('https://day.example', {wide: true})
    expect(h).toContain('data-testid="day-window"')
    expect(h).toContain('aria-label="Your ski days"')
    expect(h).toContain('data-testid="day-drop"')
    expect(h).toContain('Drop GPX or FIT files here, up to 100 at once, or')
    expect(h).toContain('>Choose files<')
    expect(h).not.toContain('role="tablist"')
  })
  it('says under the file button where a GPX file comes from', async () => {
    const h = await sheet('https://day.example')
    expect(h.indexOf('Where do I get a file of my ski day?')).toBeGreaterThan(h.indexOf('>Choose GPX or FIT files<'))
    expect(await sheet('https://day.example', {wide: true})).toContain('Where do I get a file of my ski day?')
  })
  it('signed out with no day to add: a sign-in prompt instead of the tiles, on both layouts', async () => {
    for (const wide of [false, true]) {
      const h = await sheet('https://day.example', {wide})
      expect(h).toContain('Sign in to see your ski days.')
      expect(h).toContain('data-testid="day-signin-prompt"')
      expect(h).not.toContain('data-testid="day-tiles"')
    }
  })
  it('wide: the sign-in for the day shows inside the window, in place of the body', async () => {
    const h = await sheet('https://day.example', {wide: true, open: false, kept: true, signingIn: true})
    expect(h).toContain('data-testid="day-window"')
    expect(h).toContain('Sign in to add your ski day')
    expect(h).not.toContain('data-testid="day-drop"')
  })
  it('signed in: the days load below the drop zone', async () => {
    const h = await sheet('https://day.example', {wide: true, token: 'tok'})
    expect(h).toContain('data-testid="day-drop"')
    expect(h).not.toContain('data-testid="day-signin-prompt"')
    expect(h).toContain('Loading')
  })
  it('the drop zone shows what is inside it', () => {
    const h = wrap(<DropZone onFiles={() => {}} locked={false}><p>inside</p></DropZone>)
    expect(h).toContain('inside')
    expect(h).toContain('border-dashed')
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

describe('daySheetSize', () => {
  it('a day being checked or previewed keeps the map in view; everything else is full screen', () => {
    expect(daySheetSize({kind: 'checking'})).toBe('resizable')
    expect(daySheetSize(preview())).toBe('resizable')
    for (const v of [{kind: 'pick'}, {kind: 'done', parts: 1}, {kind: 'error'}, {kind: 'rejected', code: 'not_gpx'}] as DayView[]) expect(daySheetSize(v)).toBe('full')
  })
})

describe('the offer to tell when the day is on the map', () => {
  const footer = (view: DayView, batch?: BatchSnapshot) => wrap(<DayFooter view={view} batch={batch} offline={false} onAdd={() => {}} onChoose={() => {}}
    offer={<span>OFFER</span>}/>)
  const batch = (...states: string[]) => ({items: states.map((status, i) => ({name: `${i}.gpx`, status})), running: false, checking: false, stop: null}) as unknown as BatchSnapshot
  it('is under a day that was added', () => {
    expect(footer({kind: 'done', parts: 2})).toContain('OFFER')
    expect(footer(preview())).not.toContain('OFFER')
  })
  it('is at the end of a batch with at least one day added', () => {
    expect(footer({kind: 'pick'}, batch('added', 'failed'))).toContain('OFFER')
    expect(footer({kind: 'pick'}, batch('duplicate', 'failed'))).not.toContain('OFFER')
    expect(footer({kind: 'pick'}, {...batch('added', 'ready'), running: true})).not.toContain('OFFER')
    expect(footer({kind: 'pick'}, batch('added', 'ready'))).not.toContain('OFFER')
  })
})
