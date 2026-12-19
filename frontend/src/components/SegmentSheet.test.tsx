import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {SegmentBody, SegmentTracks} from './SegmentSheet'
import {readProjectFile} from '../testSupport'
import {LangProvider, STRINGS} from '../i18n'
import type {SegmentStats} from '../map/segments'

const BASE = {avg: 27.4, max: 33.2, tilt: null, drop: null, len: 80, width: 20, passes: 5, rough: false, c: [12.69, 47.2],
    heading: 180, fall: null, run: 'Hang', signed: 0, measured: 1, verdict: 'steeper', steps: 1, k: 1, n: 2, ends: ['a', 'b'],
    time_s: 30} as unknown as SegmentStats;
const html = (s: SegmentStats) => renderToStaticMarkup(<SegmentBody s={s}/>);

describe('SegmentBody', () => {
    it('shows plain numbers and the verdict for a well-covered segment', () => {
        const h = html(BASE);
        expect(h).toContain('27%');
        expect(h).not.toContain('≈');
        expect(h).toContain(STRINGS.hu['seg.steeper']);
    });
    it('marks a rough segment with ≈, shows the rough label and no verdict', () => {
        const h = html({...BASE, rough: true});
        expect(h).toContain('≈27%');
        expect(h).toContain('≈33%');
        expect(h).toContain(STRINGS.hu['seg.rough']);
        expect(h).not.toContain(STRINGS.hu['seg.steeper']);
        expect(h).not.toContain(STRINGS.hu['seg.within']);
        expect(h.indexOf(STRINGS.hu['seg.rough'])).toBeLessThan(h.indexOf('seg-passes') < 0 ? Infinity : h.indexOf('seg-passes'));
    });
    it('shows a dash and no verdict or grade circles when there are no numbers', () => {
        const h = html({...BASE, avg: null, max: null, measured: null, verdict: null, steps: 0});
        expect(h).not.toContain('0%');
        expect(h).toContain('–');
        expect(h).not.toContain(STRINGS.hu['seg.within']);
        expect(h).not.toContain(STRINGS.hu['seg.measured']);
    });
    it('says the grade is not signed for a matched run without one', () => {
        const h = html({...BASE, signed: null, verdict: null, steps: 0});
        expect(h).toContain(STRINGS.hu['seg.ungraded']);
        expect(h).not.toContain(STRINGS.hu['seg.offPiste']);
    });
    it('hides the passes line when there are none', () => {
        expect(html({...BASE, passes: 0})).not.toContain('seg-passes');
        expect(html(BASE)).toContain('seg-passes');
    });
});

describe('segment card', () => {
    it('reports the tracks it is made of, never the segment itself', () => {
        expect(readProjectFile('src/components/SegmentSheet.tsx')).not.toContain("'segment'");
        expect(readProjectFile('src/components/SkiMap.tsx')).toMatch(/<SegmentSheet[^>]*onReport=\{onReportTrack\}/);
    });
});

describe('SegmentTracks', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const rows = [{track: 'a', date: '2024-03-03', descents: 2}, {track: 'day-u1', date: null, descents: 1}]
    const tracks = (onReport?: (t: string) => void, list = rows) =>
        (vi.stubGlobal('navigator', {language: 'en'}), renderToStaticMarkup(<LangProvider><SegmentTracks tracks={list} onReport={onReport}/></LangProvider>))
    it('lists each track with its date or as a visitor day, and how many descents it adds', () => {
        const h = tracks(() => {})
        expect(h).toContain('Ski days on this slope section')
        expect(h).toContain('2024-03-03')
        expect(h).toContain('2 descents')
        expect(h).toContain('A visitor&#x27;s ski day')
        expect(h.match(/>Report a problem</g)?.length).toBe(2)
    })
    it('has no report buttons while the day server is off', () => {
        expect(tracks()).not.toContain('>Report a problem<')
    })
    it('shows the first 20 and counts the rest', () => {
        const many = Array.from({length: 23}, (_, i) => ({track: `t${i}`, date: null, descents: 1}))
        const h = tracks(() => {}, many)
        expect(h.match(/>Report a problem</g)?.length).toBe(20)
        expect(h).toContain('and 3 more')
    })
    it('renders nothing for no tracks', () => {
        expect(tracks(() => {}, [])).toBe('')
    })
})

describe('SegmentTracks labels', () => {
    const render = (list: {track: string; date: string | null; descents: number}[]) =>
        (vi.stubGlobal('navigator', {language: 'en'}), renderToStaticMarkup(<LangProvider><SegmentTracks tracks={list} onReport={() => {}}/></LangProvider>))
    it('tells visitor rows with the same label apart by a short id', () => {
        const h = render([{track: 'day-aaaaaa111', date: null, descents: 1}, {track: 'day-bbbbbb222', date: null, descents: 3}])
        expect(h).toContain('A visitor&#x27;s ski day · aaaaaa')
        expect(h).toContain('A visitor&#x27;s ski day · bbbbbb')
    })
    it('leaves a unique label alone', () => {
        const h = render([{track: 'a', date: '2024-03-03', descents: 2}, {track: 'day-u1', date: null, descents: 1}])
        expect(h).not.toContain(' · ')
    })
    it('says 1 descent, not 1 descents', () => {
        const h = render([{track: 'a', date: '2024-03-03', descents: 1}])
        expect(h).toContain('>1 descent<')
    })
})

describe('passes line plural', () => {
    it('says 1 recorded run for one pass and N recorded runs otherwise (hu has the same text)', () => {
        expect(html({...BASE, passes: 1})).toContain(STRINGS.hu['seg.passesOne']);
        expect(html({...BASE, passes: 3})).toContain('3 rögzített lesiklás alapján');
        expect(STRINGS.en['seg.passesOne']).toBe('Based on 1 recorded run');
        expect(STRINGS.hu['seg.passesOne']).toBe('1 rögzített lesiklás alapján');
    });
});
