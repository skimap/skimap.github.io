import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {fullyHidden, keepsOpen, Recorded, SegmentBody, SegmentSubtitle, segmentTitle, SegmentTracks, showStep} from './SegmentSheet'
import {readProjectFile} from '../testSupport'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import type {SegmentTrack} from '../day/reportState'
import {GRADE_COLORS, type SegmentStats} from '../map/segments'
import type {CardStatus} from './ResortStatus'
import {drawnTilt, TiltPicture} from './TiltPicture'

const BASE = {avg: 27.4, max: 33.2, tilt: null, drop: null, len: 80, width: 20, passes: 5, rough: false, c: [12.69, 47.2],
    heading: 180, fall: null, run: 'Hang', signed: 0, measured: 1, verdict: 'steeper', steps: 1, k: 1, n: 2, ends: ['a', 'b'],
    time_s: 30} as unknown as SegmentStats;
const html = (s: SegmentStats) => renderToStaticMarkup(<SegmentBody s={s}/>);

/** The colour of the round mark of the marked grade. */
const circle = (h: string) => /w-5 h-5 rounded-full[^>]*background:(#[0-9a-f]{6})/.exec(h)?.[1];
const sub = (s: SegmentStats, over = {}) => renderToStaticMarkup(<SegmentSubtitle s={s} {...over}/>);
const text = (h: string) => h.replace(/<[^>]*>/g, '');
const MARKED = 'Kitáblázva: kék';

describe('SegmentBody', () => {
    it('leaves out the comparison with the sign where it is not wanted, and keeps the numbers', () => {
        const bare = renderToStaticMarkup(<SegmentBody s={BASE} verdict={false}/>);
        expect(html(BASE)).toContain(MARKED);
        expect(bare).not.toContain(MARKED);
        expect(bare).not.toContain(STRINGS.hu['seg.steeper']);
        expect(bare).toContain('27%');
    });
    it('shows plain numbers and the verdict for a well-covered segment', () => {
        const h = html(BASE);
        expect(h).toContain('27%');
        expect(h).not.toContain('≈');
        expect(h).toContain(STRINGS.hu['seg.steeper']);
    });
    it('marks a rough segment with ≈, shows the rough label and no verdict', () => {
        const h = html({...BASE, rough: true, passes: 2});
        expect(h).toContain('≈27%');
        expect(h).toContain('≈33%');
        expect(h).toContain(STRINGS.hu['seg.rough']);
        expect(h).not.toContain(STRINGS.hu['seg.steeper']);
        expect(h).not.toContain(STRINGS.hu['seg.within']);
    });
    it('blames the cover, not the count, for a rough segment with three or more runs', () => {
        const h = html({...BASE, rough: true, passes: 3});
        expect(h).toContain(STRINGS.hu['seg.roughPart']);
        expect(h).not.toContain(STRINGS.hu['seg.rough']);
    });
    it('shows a dash, and no bar or verdict, when there are no numbers', () => {
        const h = html({...BASE, avg: null, max: null, measured: null, verdict: null, steps: 0});
        expect(h).not.toContain('0%');
        expect(h).toContain('–');
        expect(h).not.toContain('mark-avg');
        expect(h).not.toContain(STRINGS.hu['seg.within']);
    });
    it('names the marked colour beside its mark, with the verdict under it', () => {
        const h = html({...BASE, signed: 1, measured: 1, avg: 30, max: 39, verdict: 'within', steps: 0});
        expect(h).toContain('Kitáblázva: piros');
        expect(h).toContain(STRINGS.hu['seg.within']);
        expect(circle(h)).toBe(GRADE_COLORS[1]);
    });
    it('says the grade is not signed for a matched run without one', () => {
        const h = html({...BASE, signed: null, verdict: null, steps: 0});
        expect(h).toContain(STRINGS.hu['seg.ungraded']);
        expect(h).not.toContain(STRINGS.hu['seg.offPiste']);
    });
});

describe('an uphill segment', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const UP = {...BASE, avg: -5, max: -2, len: 140, up: 7, signed: 0, measured: 0, verdict: 'within'} as SegmentStats;
    const en = (s: SegmentStats) => (vi.stubGlobal('navigator', {language: 'en'}),
        renderToStaticMarkup(<LangProvider><SegmentBody s={s}/></LangProvider>));

    it('shows its length and climb in place of a steepness, with no verdict', () => {
        const h = html(UP);
        expect(h).toContain('Hossz');
        expect(h).toContain('140 m');
        expect(h).toContain('Emelkedés');
        expect(h).toContain('7 m');
        expect(h).not.toContain('%');
        expect(h).not.toContain(STRINGS.hu['seg.within']);
        expect(h).not.toContain('seg-scale');
        expect(h).not.toContain(MARKED);
        expect(en(UP)).toContain('Climb');
        expect(en(UP)).toContain('Length');
    });
    it('is titled an uphill stretch, also on a named run', () => {
        const t = (k: StringKey) => STRINGS.hu[k];
        expect(segmentTitle(UP, t)).toBe('Emelkedő szakasz');
        expect(STRINGS.en['seg.uphill']).toBe('Uphill stretch');
        expect(segmentTitle(BASE, t)).toBe('Hang');
        expect(segmentTitle({...BASE, run: null}, t)).toBe(STRINGS.hu['seg.title']);
        expect(segmentTitle(null, t)).toBe(STRINGS.hu['seg.title']);
    });
    it('calls a run that has only a number by it', () => {
        expect(segmentTitle({...BASE, run: '2'}, k => STRINGS.hu[k])).toBe('2. pálya');
        expect(segmentTitle({...BASE, run: '8b'}, k => STRINGS.en[k])).toBe('Run 8b');
    });
});

describe('the picture of the tilt', () => {
    it.each([[3, 7], [14, 11.95], [25, 21.05], [80, 30]])('draws %s%% at %s degrees', (pct, deg) => expect(drawnTilt(pct)).toBeCloseTo(deg, 1));
    it('falls to the side that is lower', () => {
        expect(renderToStaticMarkup(<TiltPicture side="right" pct={25}/>)).toContain('rotate(21.1 62 62)');
        expect(renderToStaticMarkup(<TiltPicture side="left" pct={25}/>)).toContain('rotate(-21.1 62 62)');
    });
});

describe('a level section', () => {
    it('has the picture without an arrow, and no percent', () => {
        const h = html(BASE);
        expect(h).toContain('tilt-level');
        expect(h).toContain('rotate(0.0 62 62)');
        expect(text(h)).toMatch(/Keresztben vízszintes$/);
    });
});

describe('direction, lean, flat areas and two-way links', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const t = (lang: 'hu' | 'en') => (k: StringKey) => STRINGS[lang][k];
    const en = (s: SegmentStats) => (vi.stubGlobal('navigator', {language: 'en'}),
        renderToStaticMarkup(<LangProvider><SegmentBody s={s}/></LangProvider>));

    it('says which way the slope leans, with a picture its percent, right under the steepness', () => {
        const right = {...BASE, tilt: 8, drop: 2} as SegmentStats;
        expect(html(right)).toContain('Jobbra lejt');
        expect(en(right)).toContain('Leans to the right');
        expect(html({...right, tilt: -8})).toContain('Balra lejt');
        expect(en({...right, tilt: -8})).toContain('Leans to the left');
        const signed = html({...right, signed: 0, verdict: 'within'});
        expect(signed.indexOf('tilt-mark')).toBeGreaterThan(signed.indexOf(MARKED));
        expect(text(signed)).toContain('Jobbra lejt8%');
        expect(html({...right, tilt: null, drop: null})).not.toContain('tilt-mark');
    });
    it('names the direction of travel by its compass word, with the travel arrow', () => {
        const h = sub({...BASE, heading: 44});
        expect(text(h)).toBe('1/2. szakasz · 80 m ·északkelet');
        expect(h).toContain('way-arrow');
        expect(text(sub({...BASE, heading: 350}))).toMatch(/·észak$/);
        expect(sub({...BASE, up: 7})).toContain('way-chevron');
    });
    it('turns the travel icon to the heading, in eighths of a turn', () => {
        const turn = (s: Partial<SegmentStats>) => sub({...BASE, ...s}).match(/data-testid="way-\w+"[^>]*rotate\((\d+)deg\)/)?.[1];
        expect(turn({heading: 225})).toBe('225');
        expect(turn({heading: 44})).toBe('45');
        expect(turn({heading: 350})).toBe('0');
        expect(turn({heading: 100, kind: 'link'})).toBe('90');
        expect(turn({heading: 182, up: 7})).toBe('180');
    });
    it('gives a flat area only its length under the title', () => {
        const hub = {...BASE, kind: 'hub', k: 6, n: 6, len: 105} as SegmentStats;
        expect(text(sub(hub))).toBe('105 m');
    });
    it('a flat area has no direction, no steepest part and no lean', () => {
        const hub = {...BASE, kind: 'hub', avg: 4, max: null, tilt: null, heading: 0} as SegmentStats;
        expect(segmentTitle(hub, t('hu'))).toBe('Sík terület');
        expect(segmentTitle(hub, t('en'))).toBe('Flat area');
        const h = html(hub);
        expect(h).not.toContain(STRINGS.hu['seg.maxWord']);
        expect(h).not.toContain('mark-max');
        expect(h).not.toContain(MARKED);
        expect(h).not.toContain(STRINGS.hu['seg.level']);
        expect(h).toContain('4%');
    });
    it('a two-way link says both ways, a steepness without a sign and no lean', () => {
        const link = {...BASE, kind: 'link', avg: -3, max: -5, tilt: null} as SegmentStats;
        const h = html(link);
        expect(text(sub(link))).toContain('Mindkét irányban');
        expect(sub(link)).toContain('way-two');
        expect(h).toContain('>3%<');
        expect(h).toContain('>5%<');
        expect(h).not.toMatch(/>-\d/);
        expect(h).not.toContain(STRINGS.hu['seg.level']);
        expect(en(link)).toContain('average');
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
    const rows = [{track: 'a', date: '2024-03-03', descents: 2, ids: [1, 2]}, {track: 'day-u1', date: null, descents: 1, ids: [3]}]
    const tracks = (onReport?: (t: string) => void, list = rows) =>
        (vi.stubGlobal('navigator', {language: 'en'}), renderToStaticMarkup(<LangProvider><SegmentTracks tracks={list} onReport={onReport} open onOpen={() => {}}/></LangProvider>))
    it('lists each track with its date or as a visitor day, and how many descents it adds', () => {
        const h = tracks(() => {})
        expect(h).toContain('2 ski days here')
        expect(h).toContain('3 March 2024')
        expect(h).not.toContain('2024-03-03')
        expect(h).toContain('2 descents')
        expect(h).toContain('A visitor&#x27;s ski day')
        expect(h.match(/>Report a problem</g)?.length).toBe(2)
    })
    it('has no report buttons while the day server is off', () => {
        expect(tracks()).not.toContain('>Report a problem<')
    })
    it('shows the first 20 and counts the rest', () => {
        const many = Array.from({length: 23}, (_, i) => ({track: `t${i}`, date: null, descents: 1, ids: [i]}))
        const h = tracks(() => {}, many)
        expect(h.match(/>Report a problem</g)?.length).toBe(20)
        expect(h).toContain('and 3 more')
    })
    it('renders nothing for no tracks', () => {
        expect(tracks(() => {}, [])).toBe('')
    })
})

describe('SegmentTracks labels', () => {
    const render = (list: {track: string; date: string | null; descents: number; ids: number[]}[]) =>
        (vi.stubGlobal('navigator', {language: 'en'}), renderToStaticMarkup(<LangProvider><SegmentTracks tracks={list} onReport={() => {}} open onOpen={() => {}}/></LangProvider>))
    it('tells visitor rows with the same label apart by a short id', () => {
        const h = render([{track: 'day-aaaaaa111', date: null, descents: 1, ids: [1]}, {track: 'day-bbbbbb222', date: null, descents: 3, ids: [2, 3, 4]}])
        expect(h).toContain('A visitor&#x27;s ski day · aaaaaa')
        expect(h).toContain('A visitor&#x27;s ski day · bbbbbb')
    })
    it('writes dates out, and tells two tracks of one date apart by their short ids', () => {
        const one = render([{track: 'aaaaaa1', date: '2025-02-14', descents: 1, ids: [1]}])
        expect(one).toContain('>14 February 2025<')
        expect(one).not.toContain('2025-02-14')
        const two = render([{track: 'aaaaaa1', date: '2025-02-14', descents: 1, ids: [1]}, {track: 'bbbbbb2', date: '2025-02-14', descents: 1, ids: [2]}])
        expect(two).toContain('14 February 2025 · aaaaaa')
        expect(two).toContain('14 February 2025 · bbbbbb')
    })
    it('leaves a unique label alone', () => {
        const h = render([{track: 'a', date: '2024-03-03', descents: 2, ids: [1, 2]}, {track: 'day-u1', date: null, descents: 1, ids: [3]}])
        expect(h).not.toContain(' · ')
    })
    it('says 1 descent, not 1 descents', () => {
        const h = render([{track: 'a', date: '2024-03-03', descents: 1, ids: [1]}])
        expect(h).toContain('>1 descent<')
    })
})

describe('SegmentTracks show toggle', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const rows = [{track: 'a', date: '2024-03-03', descents: 2, ids: [1, 2]}, {track: 'b', date: '2024-03-02', descents: 1, ids: []}]
    const render = (props: Record<string, unknown>) =>
        (vi.stubGlobal('navigator', {language: 'en'}),
         renderToStaticMarkup(<LangProvider><SegmentTracks tracks={rows} onReport={() => {}} open onOpen={() => {}} {...props}/></LangProvider>))
    it('has Show only when onShow is given', () => {
        expect(render({})).not.toContain('>Show<')
        expect(render({onShow: () => {}}).match(/>Show</g)?.length).toBe(2)
    })
    it('reads Hide, pressed, on the shown track only, and keeps Report', () => {
        const h = render({onShow: () => {}, showing: 'a'})
        expect(h.match(/>Show</g)?.length).toBe(1)
        expect(h.match(/>Hide</g)?.length).toBe(1)
        expect(h.match(/aria-pressed="true"/g)?.length).toBe(1)
        expect(h.match(/>Report a problem</g)?.length).toBe(2)
    })
    it('has an HU text for both words', () => {
        expect(STRINGS.hu['seg.trackShow']).toBe('Mutat')
        expect(STRINGS.hu['seg.trackHide']).toBe('Elrejt')
        expect(STRINGS.en['seg.trackShow']).toBe('Show')
        expect(STRINGS.en['seg.trackHide']).toBe('Hide')
    })
})

describe('the closed row of ski days', () => {
    const rows = ['a', 'b', 'c'].map((track, i) => ({track, date: `2024-03-0${i + 1}`, descents: 1, ids: [i]}))
    const render = (open: boolean, tracks: SegmentTrack[] = rows) => renderToStaticMarkup(
        <SegmentTracks tracks={tracks} onReport={() => {}} onShow={() => {}} open={open} onOpen={() => {}}/>)
    const button = (h: string) => /<button[^>]*aria-expanded[\s\S]*?<\/button>/.exec(h)![0]
    it('closed: says what it holds and how many, and nothing more', () => {
        const h = render(false)
        expect(text(button(h))).toBe('3 síelős nap itt')
        expect(button(h)).toContain('aria-expanded="false"')
        expect(button(h)).toContain('min-h-[44px]')
        expect(button(h)).not.toContain('rotate-90')
        expect(h.match(/<button/g)).toHaveLength(1)
        expect(h).not.toContain(STRINGS.hu['seg.trackShow'])
    })
    it('open: the arrow points down and every day has Show and Report', () => {
        const h = render(true)
        expect(button(h)).toContain('aria-expanded="true"')
        expect(button(h)).toContain('rotate-90')
        expect(h.split(`>${STRINGS.hu['seg.trackShow']}<`)).toHaveLength(4)
        expect(h.split(`>${STRINGS.hu['report.button']}<`)).toHaveLength(4)
    })
    it('counts all the days, also those past the 20 listed', () => {
        const many = Array.from({length: 23}, (_, i) => ({track: `t${i}`, date: null, descents: 1, ids: [i]}))
        expect(text(button(render(false, many)))).toBe('23 síelős nap itt')
        expect(render(false, many)).not.toContain(STRINGS.hu['seg.trackMore'].replace('{n}', '3'))
    })
    it('is not there without a ski day', () => {
        expect(render(false, [])).toBe('')
    })
})

describe('keepsOpen', () => {
    it('closes for another section, and for a closed card', () => {
        expect(keepsOpen({sameSection: false, kept: false, showing: false})).toBe(false)
    })
    it('stays open on the same section, under the report window, and while a track of it is on the map', () => {
        expect(keepsOpen({sameSection: true, kept: false, showing: false})).toBe(true)
        expect(keepsOpen({sameSection: false, kept: true, showing: false})).toBe(true)
        expect(keepsOpen({sameSection: false, kept: false, showing: true})).toBe(true)
    })
})

describe('showStep', () => {
    const tracks = [{track: 'a', date: null, descents: 2, ids: [1, 2]}, {track: 'b', date: null, descents: 1, ids: [5]}, {track: 'e', date: null, descents: 0, ids: []}]
    it('shows A, then B, then hides', () => {
        const a = showStep({showing: null, ids: []}, {kind: 'toggle', track: 'a', tracks})
        expect(a).toEqual({showing: 'a', ids: [1, 2]})
        const b = showStep(a, {kind: 'toggle', track: 'b', tracks})
        expect(b).toEqual({showing: 'b', ids: [5]})
        expect(showStep(b, {kind: 'toggle', track: null, tracks})).toEqual({showing: null, ids: []})
        expect(showStep(b, {kind: 'toggle', track: 'b', tracks})).toEqual({showing: null, ids: []})
    })
    it('clears on reset', () => {
        expect(showStep({showing: 'a', ids: [1, 2]}, {kind: 'reset'})).toEqual({showing: null, ids: []})
    })
    it('toggles a track with no ids, or an unknown one, without error', () => {
        expect(showStep({showing: null, ids: []}, {kind: 'toggle', track: 'e', tracks})).toEqual({showing: 'e', ids: []})
        expect(showStep({showing: null, ids: []}, {kind: 'toggle', track: 'zz', tracks})).toEqual({showing: 'zz', ids: []})
    })
})

describe('segment card wiring', () => {
    it('passes the shown ids up and clears them when the segment changes', () => {
        const sheet = readProjectFile('src/components/SegmentSheet.tsx')
        expect(sheet).toMatch(/onShowTrack\??\.\(/)
        expect(sheet).toMatch(/kind: 'reset'/)
        expect(readProjectFile('src/components/SkiMap.tsx')).toMatch(/highlight=\{visibleIds\}/)
        expect(readProjectFile('src/components/SkiMap.tsx')).toMatch(/kept=\{held\(sheets, 'segment'\)\}/)
        expect(readProjectFile('src/components/SkiMap.tsx')).toMatch(/onShowTrack=\{setHighlight\}/)
        expect(readProjectFile('src/components/SkiMap.tsx')).toMatch(/!held\(sheets, 'segment'\)\) \{ setSegment\(null\); setHighlight/)
    })
})

describe('rows whose descents are all reported', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const rows = [{track: 'a', date: '2024-03-03', descents: 2, ids: [1, 2]}, {track: 'b', date: '2024-03-02', descents: 2, ids: [3, 4]},
                  {track: 'e', date: null, descents: 0, ids: []}]
    const render = (hidden: number[]) =>
        (vi.stubGlobal('navigator', {language: 'en'}),
         renderToStaticMarkup(<LangProvider><SegmentTracks tracks={rows} onReport={() => {}} onShow={() => {}} hidden={hidden} open onOpen={() => {}}/></LangProvider>))
    it('knows when every id is hidden (never for a row without ids)', () => {
        expect(fullyHidden([1, 2], [1, 2, 9])).toBe(true)
        expect(fullyHidden([1, 2], [1])).toBe(false)
        expect(fullyHidden([], [1])).toBe(false)
        expect(fullyHidden([1], [])).toBe(false)
    })
    it('leaves out a day that is off the map, and counts the others', () => {
        expect(render([]).match(/>Show</g)?.length).toBe(3)
        const h = render([1, 2])
        expect(h.match(/>Show</g)?.length).toBe(2)
        expect(h.match(/>Report a problem</g)?.length).toBe(2)
        expect(render([1, 2, 3, 4])).toContain('1 ski day here')
    })
})

describe('what the section is made of', () => {
    const line = (winter: number | null, over = {}) => renderToStaticMarkup(<Recorded s={{...BASE, ...over}} winter={winter} now={new Date(2026, 11, 23)}/>);

    it('says how many runs and the last winter in one line, with no month or day', () => {
        expect(text(line(2027))).toBe('5 felvett lesiklás, utoljára 2026/27 telén');
        expect(text(line(null))).toBe('5 felvett lesiklás');
        expect(text(line(null, {passes: 1}))).toBe('1 felvett lesiklás');
        expect(STRINGS.en['seg.runsOne']).toBe('1 recorded run');
        expect(line(2027, {passes: 0})).toBe('');
    });
    it('marks a winter more than 3 back', () => {
        expect(line(2024)).not.toContain(STRINGS.hu['seg.lastWinterOld']);
        expect(line(2023)).toMatch(new RegExp(`text-warn">${STRINGS.hu['seg.lastWinterOld']}<`));
    });
    it('stands in the row of the ski days, and alone without them', () => {
        const about = <Recorded s={BASE}/>, row = (tracks: SegmentTrack[]) => renderToStaticMarkup(<SegmentTracks tracks={tracks} about={about} open={false} onOpen={() => {}}/>);
        expect(text(row([{track: 'a', date: null, descents: 1, ids: [1]}]))).toBe('1 síelős nap itt 5 felvett lesiklás');
        expect(text(row([]))).toBe('5 felvett lesiklás');
        expect(row([])).not.toContain('<button');
    });
});

describe('the reported state of a slope', () => {
    const now = new Date('2027-01-02T14:00:00+01:00');
    const status = (state: string, at = '2027-01-02T13:42:00+01:00') => ({now, all: [{
        ties: {key: 'k', name: 'K', lifts: {}, slopes: {'1': ['aaaaaaaaaa']}, hours: {}},
        report: {at, open: 'open', lifts: null, slopes: null, credit: [], l: [], r: [{name: '1', kind: 'easy', state}]}}]}) as unknown as CardStatus;
    it('an open one stands above the line, green when the report is of today', () => {
        const h = sub(BASE, {lines: ['aaaaaaaaaa'], status: status('o')});
        expect(h).toMatch(/data-testid="slope-status" class="[^"]*text-ok/);
        expect(text(h)).toMatch(/^Nyitva.*13:42.*1\/2\. szakasz/);
        const old = sub(BASE, {lines: ['aaaaaaaaaa'], status: status('o', '2027-01-01T13:42:00+01:00')});
        expect(old).toContain('slope-status');
        expect(old).not.toContain('text-ok');
    });
    it('a closed one is not said there', () => {
        expect(sub(BASE, {lines: ['aaaaaaaaaa'], status: status('c')})).not.toContain('slope-status');
    });
});
