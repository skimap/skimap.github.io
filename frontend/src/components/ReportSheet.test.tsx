import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'
import {ReportBody, ReportFooter} from './ReportSheet'
import {REASONS, type ReportKind, type ReportProblem} from '../day/reportState'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllGlobals() })

const wrap = (el: React.ReactElement, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider>{el}</LangProvider>)
}
const body = (kind: ReportKind, o: {reason?: string | null; done?: boolean; problem?: ReportProblem | null} = {}, lang = 'en') =>
  wrap(<ReportBody kind={kind} reason={o.reason ?? null} onPick={() => {}} done={o.done ?? false} problem={o.problem ?? null}/>, lang)
const footer = (reason: string | null, o: {done?: boolean; sending?: boolean; offline?: boolean} = {}) =>
  wrap(<ReportFooter reason={reason} sending={o.sending ?? false} done={o.done ?? false} offline={o.offline ?? false} onSend={() => {}} onClose={() => {}}/>)

describe('ReportBody', () => {
  it('lists the four descent reasons as radios in a radiogroup', () => {
    const h = body('descent')
    expect(h).toContain('role="radiogroup"')
    expect(h.match(/role="radio"/g)).toHaveLength(4)
    for (const r of ['not_skiing', 'gps_error', 'wrong_place', 'duplicate']) expect(h).toContain(`report-reason-${r}`)
    expect(h).not.toContain('report-reason-wrong_steepness')
  })
  it('lists the three segment reasons', () => {
    const h = body('segment')
    expect(h.match(/role="radio"/g)).toHaveLength(3)
    for (const r of ['wrong_steepness', 'not_a_run', 'other']) expect(h).toContain(`report-reason-${r}`)
  })
  it('marks only the chosen reason', () => {
    const h = body('descent', {reason: 'gps_error'})
    expect(h.match(/aria-checked="true"/g)).toHaveLength(1)
    expect(h.match(/aria-checked="false"/g)).toHaveLength(3)
  })
  it('has a label for every reason in both languages', () => {
    for (const r of [...REASONS.descent, ...REASONS.segment]) {
      expect(STRINGS.en[`report.reason.${r}` as keyof typeof STRINGS.en]).toBeTruthy()
      expect(STRINGS.hu[`report.reason.${r}` as keyof typeof STRINGS.hu]).toBeTruthy()
    }
  })
  it('thanks for a descent report by saying it is hidden, and for a segment by saying the owner will look', () => {
    expect(body('descent', {done: true})).toContain("Thanks. It&#x27;s hidden from the map now.")
    expect(body('segment', {done: true})).toContain('Thanks. The site owner will look at it.')
    expect(body('descent', {done: true})).not.toContain('radiogroup')
    const track = (target: string) =>
      wrap(<ReportBody kind="track" target={target} reason={null} onPick={() => {}} done={true} problem={null}/>)
    expect(track('day-abc')).toContain('Its line is off the map now. The colours of the slopes follow after tonight')
    expect(wrap(<ReportBody kind="track" target="day-abc" queued reason={null} onPick={() => {}} done problem={null}/>)).toContain('The site owner will check this ski day.')
    expect(track('Mátra 5')).toContain('The site owner will check this ski day.')
  })
  it('says each problem plainly, in Hungarian too', () => {
    for (const p of ['already_reported', 'report_limit', 'not_reportable', 'sign_in', 'offline', 'failed'] as const) {
      expect(body('descent', {problem: p})).toContain('report-problem')
      expect(body('descent', {problem: p}, 'hu')).toContain(STRINGS.hu[`report.err.${p}`].replace(/'/g, '&#x27;'))
    }
    expect(body('descent')).not.toContain('report-problem')
  })
})

describe('ReportFooter', () => {
  it('disables Send and says why until a reason is chosen', () => {
    const h = footer(null)
    expect(h).toContain('Send report')
    expect(h).toMatch(/<button[^>]*\sdisabled=""/)
    expect(h).toContain('Pick a reason.')
  })
  it('enables Send once a reason is chosen', () => {
    const h = footer('gps_error')
    expect(h).not.toMatch(/<button[^>]*\sdisabled=""/)
    expect(h).not.toContain('Pick a reason.')
  })
  it('disables Send while sending and offline', () => {
    expect(footer('gps_error', {sending: true})).toMatch(/<button[^>]*\sdisabled=""/)
    expect(footer('gps_error', {offline: true})).toMatch(/<button[^>]*\sdisabled=""/)
  })
  it('offers Close after the report is in', () => {
    const h = footer('gps_error', {done: true})
    expect(h).toContain('Close')
    expect(h).not.toContain('Send report')
  })
})

describe('strings', () => {
  it('names the sheet in both languages', () => {
    expect(STRINGS.en['report.title']).toBe("What's wrong with it?")
    expect(STRINGS.hu['report.title']).toBe('Mi a baj vele?')
    expect(STRINGS.en['report.send']).toBe('Send report')
    expect(STRINGS.hu['report.send']).toBe('Jelentés küldése')
  })
})
