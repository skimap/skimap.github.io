import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {fullyHidden, keepsOpen, SegmentBody, segmentSubtitle, segmentTitle, SegmentTracks, showStep} from './SegmentSheet'
import {readProjectFile} from '../testSupport'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import type {SegmentTrack} from '../day/reportState'
import {GRADE_COLORS, type SegmentStats} from '../map/segments'
import {drawnTilt, TiltPicture} from './TiltPicture'

const BASE = {avg: 27.4, max: 33.2, tilt: null, drop: null, len: 80, width: 20, passes: 5, rough: false, c: [12.69, 47.2],
    heading: 180, fall: null, run: 'Hang', signed: 0, measured: 1, verdict: 'steeper', steps: 1, k: 1, n: 2, ends: ['a', 'b'],
    time_s: 30} as unknown as SegmentStats;
const html = (s: SegmentStats) => renderToStaticMarkup(<SegmentBody s={s}/>);

/** The colours of the round grade marks, in order. */
const circles = (h: string) => [...h.matchAll(/class="w-9 h-9 rounded-full[^>]*background:(#[0-9a-f]{6})/g)].map(m => m[1]);

describe('SegmentBody', () => {
    it('leaves out the comparison with the sign where it is not wanted, and keeps the numbers', () => {
        const bare = renderToStaticMarkup(<SegmentBody s={BASE} verdict={false}/>);
        expect(html(BASE)).toContain(STRINGS.hu['seg.signed']);
        expect(bare).not.toContain(STRINGS.hu['seg.signed']);
        expect(bare).toContain(STRINGS.hu['seg.avg']);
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
        expect(h.indexOf(STRINGS.hu['seg.rough'])).toBeLessThan(h.indexOf('seg-passes') < 0 ? Infinity : h.indexOf('seg-passes'));
    });
    it('blames the cover, not the count, for a rough segment with three or more runs', () => {
        const h = html({...BASE, rough: true, passes: 3});
        expect(h).toContain(STRINGS.hu['seg.roughPart']);
        expect(h).not.toContain(STRINGS.hu['seg.rough']);
    });
    it('shows a dash and no verdict or grade circles when there are no numbers', () => {
        const h = html({...BASE, avg: null, max: null, measured: null, verdict: null, steps: 0});
        expect(h).not.toContain('0%');
        expect(h).toContain('–');
        expect(h).not.toContain(STRINGS.hu['seg.within']);
        expect(h).not.toContain(STRINGS.hu['seg.onAverage']);
    });
    it('shows the average beside the marked colour, and the steep stretch in words', () => {
        const h = html({...BASE, signed: 0, measured: 1, avg: 20, max: 39, verdict: 'within', steps: 0});
        expect(h).toContain(STRINGS.hu['seg.onAverage']);
        expect(h).toContain(STRINGS.hu['seg.within']);
        expect(h).toContain('Van benne egy 39%\u2011os piros rész');
        expect(circles(h)).toEqual([GRADE_COLORS[0], GRADE_COLORS[0]]);
    });
    it('has no stretch sentence when the average has the steepest part\'s colour', () => {
        expect(html({...BASE, measured: 1, avg: 27, max: 33})).not.toContain('Van benne egy');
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
        expect(h).not.toContain(STRINGS.hu['seg.onAverage']);
        expect(en(UP)).toContain('Climb');
        expect(en(UP)).toContain('Length');
    });
    it('names the lower edge in the direction of travel, not looking downhill', () => {
        const tilted = {...UP, tilt: 12, drop: 3, fall: 90} as SegmentStats; // falls to the right of travel
        const h = html(tilted);
        expect(h).toContain('Haladási irányban nézve a jobb széle kb. 3 méterrel mélyebben van, mint a bal.');
        expect(h).not.toContain('Lefelé nézve');
        expect(en(tilted)).toContain('In the direction of travel, the right edge sits about 3 m lower than the left.');
        expect(en(tilted)).not.toContain('Looking downhill');
        expect(html({...BASE, tilt: 12, drop: 3})).toContain('Lefelé nézve a jobb széle');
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

describe('direction, lean, flat areas and two-way links', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const t = (lang: 'hu' | 'en') => (k: StringKey) => STRINGS[lang][k];
    const en = (s: SegmentStats) => (vi.stubGlobal('navigator', {language: 'en'}),
        renderToStaticMarkup(<LangProvider><SegmentBody s={s}/></LangProvider>));

    it('says which way the slope leans, with a picture right under the steepness', () => {
        const right = {...BASE, tilt: 8, drop: 2} as SegmentStats;
        expect(html(right)).toContain('Jobbra lejt');
        expect(en(right)).toContain('Leans to the right');
        expect(html({...right, tilt: -8})).toContain('Balra lejt');
        expect(en({...right, tilt: -8})).toContain('Leans to the left');
        const signed = html({...right, signed: 0, verdict: 'within'});
        expect(signed.indexOf('tilt-mark')).toBeGreaterThan(signed.indexOf(STRINGS.hu['seg.max']));
        expect(signed.indexOf('tilt-mark')).toBeLessThan(signed.indexOf(STRINGS.hu['seg.signed']));
        expect(html({...right, tilt: null, drop: null})).not.toContain('tilt-mark');
    });
    it('names the direction of travel by its compass word, with the travel arrow', () => {
        const h = html({...BASE, heading: 44});
        expect(h).toContain('Irány');
        expect(h).toContain('északkelet');
        expect(h).toContain('way-arrow');
        expect(en({...BASE, heading: 350})).toContain('Direction');
        expect(en({...BASE, heading: 350})).toMatch(/>north</);
        expect(en({...BASE, heading: 225})).toContain('southwest');
        expect(html({...BASE, up: 7})).toContain('way-chevron');
    });
    it('turns the travel icon to the heading, in eighths of a turn', () => {
        const turn = (s: Partial<SegmentStats>) => html({...BASE, ...s}).match(/data-testid="way-\w+"[^>]*rotate\((\d+)deg\)/)?.[1];
        expect(turn({heading: 225})).toBe('225');
        expect(turn({heading: 44})).toBe('45');
        expect(turn({heading: 350})).toBe('0');
        expect(turn({heading: 100, kind: 'link'})).toBe('90');
        expect(turn({heading: 182, up: 7})).toBe('180');
    });
    it('gives a flat area only its length under the title', () => {
        const hub = {...BASE, kind: 'hub', k: 6, n: 6, len: 105} as SegmentStats;
        expect(segmentSubtitle(hub, t('hu'))).toBe('105 m hosszú');
        expect(segmentSubtitle(hub, t('en'))).toBe('105 m long');
        expect(segmentSubtitle({...BASE, k: 1, n: 2}, t('en'))).toBe('Slope section 1 of 2 · 80 m long');
        expect(segmentSubtitle(null, t('en'))).toBeUndefined();
    });
    it('lets a long stat label wrap instead of cutting it', () => {
        expect(html(BASE)).not.toContain('truncate');
    });
    it('a flat area has no direction, no steepest part and no lean', () => {
        const hub = {...BASE, kind: 'hub', avg: 4, max: null, tilt: null, heading: 0} as SegmentStats;
        expect(segmentTitle(hub, t('hu'))).toBe('Sík terület');
        expect(segmentTitle(hub, t('en'))).toBe('Flat area');
        const h = html(hub);
        expect(h).not.toContain('Irány');
        expect(h).not.toContain(STRINGS.hu['seg.max']);
        expect(h).not.toContain(STRINGS.hu['seg.level']);
        expect(h).toContain('4%');
    });
    it('a two-way link says both ways, a steepness without a sign and no lean', () => {
        const link = {...BASE, kind: 'link', avg: -3, max: -5, tilt: null} as SegmentStats;
        const h = html(link);
        expect(h).toContain('Mindkét irányban');
        expect(h).toContain('way-two');
        expect(h).toContain('>3%<');
        expect(h).toContain('>5%<');
        expect(h).not.toMatch(/>-\d/);
        expect(h).not.toContain(STRINGS.hu['seg.level']);
        expect(en(link)).toContain('Both ways');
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
        expect(h).toContain('Ski days here')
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

describe('passes line plural', () => {
    it('says 1 recorded run for one pass and N recorded runs otherwise (hu has the same text)', () => {
        expect(html({...BASE, passes: 1})).toContain(STRINGS.hu['seg.passesOne']);
        expect(html({...BASE, passes: 3})).toContain('3 felvett lesiklás alapján');
        expect(STRINGS.en['seg.passesOne']).toBe('Based on 1 recorded run');
        expect(STRINGS.hu['seg.passesOne']).toBe('1 felvett lesiklás alapján');
    });
});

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

describe('the closed "Ski days here" row', () => {
    const rows = ['a', 'b', 'c'].map((track, i) => ({track, date: `2024-03-0${i + 1}`, descents: 1, ids: [i]}))
    const render = (open: boolean, tracks: SegmentTrack[] = rows) => renderToStaticMarkup(
        <SegmentTracks tracks={tracks} onReport={() => {}} onShow={() => {}} open={open} onOpen={() => {}}/>)
    const button = (h: string) => /<button[^>]*aria-expanded[\s\S]*?<\/button>/.exec(h)![0]
    it('closed: says what it holds and how many, and nothing more', () => {
        const h = render(false)
        expect(button(h)).toContain('Síelős napok itt')
        expect(button(h)).toMatch(/>3</)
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
        expect(button(render(false, many))).toMatch(/>23</)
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
        expect(render([1, 2, 3, 4])).toContain('>1</span>')
    })
})

describe('the last recorded winter', () => {
    const card = (winter: number | null) => renderToStaticMarkup(
        <SegmentBody s={BASE} winter={winter} now={new Date(2026, 11, 23)}/>);
    const line = (w: string) => STRINGS.hu['seg.lastWinter'].replace('{winter}', w);

    it('is named under the passes line, with no month or day', () => {
        const h = card(2027);
        expect(h).toContain(line('2026/27'));
        expect(h.indexOf('seg-passes')).toBeLessThan(h.indexOf('seg-winter'));
        const text = /data-testid="seg-winter"[^>]*>([^<]*)</.exec(h)![1];
        expect(text).toBe('Utoljára felvéve: 2026/27 telén');
        expect(h).not.toContain(STRINGS.hu['seg.lastWinterOld']);
    });
    it('marks a winter more than 3 back', () => {
        expect(card(2024)).not.toContain(STRINGS.hu['seg.lastWinterOld']);
        const h = card(2023);
        expect(h).toContain(line('2022/23'));
        expect(h).toMatch(new RegExp(`text-warn">${STRINGS.hu['seg.lastWinterOld']}<`));
    });
    it('says nothing when no winter is known', () => {
        expect(card(null)).not.toContain('seg-winter');
        expect(html(BASE)).not.toContain('seg-winter');
    });
});
