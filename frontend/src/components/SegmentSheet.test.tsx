import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {SegmentBody, SegmentReport} from './SegmentSheet'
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

describe('SegmentReport', () => {
    it('is a Report button in both languages', () => {
        const h = renderToStaticMarkup(<LangProvider><SegmentReport onReport={() => {}}/></LangProvider>);
        expect(h).toContain('>Report<');
        expect(STRINGS.en['report.button']).toBe('Report');
        expect(STRINGS.hu['report.button']).toBe('Jelentés');
    });
});
