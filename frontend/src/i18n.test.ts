import {describe, expect, it} from 'vitest'
import {format, STRINGS} from './i18n'
import {projectFiles} from './testSupport'

describe('format', () => {
    it('fills placeholders', () => expect(format('Segment {k} of {n}', {k: 3, n: 6})).toBe('Segment 3 of 6'));
    it('fills a repeated placeholder and leaves unknown ones', () => {
        expect(format('{a}{a} {b}', {a: 1})).toBe('11 {b}');
    });
});

describe('STRINGS', () => {
    it('has every key in both languages', () => {
        expect(Object.keys(STRINGS.hu).sort()).toEqual(Object.keys(STRINGS.en).sort());
    });
    it('uses the same placeholders in both languages', () => {
        const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        for (const k of Object.keys(STRINGS.en) as (keyof typeof STRINGS.en)[]) {
            expect(holes(STRINGS.hu[k]), k).toEqual(holes(STRINGS.en[k]));
        }
    });
    it('has the segment sheet strings', () => {
        expect(STRINGS.en['seg.of']).toBe('Segment {k} of {n}');
        expect(STRINGS.hu['seg.of']).toBe('{k}. szakasz / {n}');
        expect(STRINGS.en['legend.tapSegment']).toBe('Tap a segment for its numbers');
    });
});

describe('unused strings', () => {
    it('has no bare share key', () => {
        expect('share' in STRINGS.hu).toBe(false);
        expect('share' in STRINGS.en).toBe(false);
    });
});

const KEYS = ['here', 'send', 'label', 'set', 'routeMe', 'clear', 'setBy', 'banner', 'moved', 'everyone', 'there', 'away', 'chip', 'untitled', 'setting', 'clearConfirm'].map(k => `meet.${k}`)
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')

describe('meet strings', () => {
  it.each(KEYS)('%s exists in both languages with the same placeholders', k => {
    const hu = (STRINGS.hu as Record<string, string>)[k], en = (STRINGS.en as Record<string, string>)[k]
    expect(hu).toBeTruthy()
    expect(en).toBeTruthy()
    expect(holes(hu)).toBe(holes(en))
  })
  it('spot checks', () => {
    expect(STRINGS.en['meet.routeMe']).toBe('Route me there')
    expect(STRINGS.hu['meet.everyone']).toBe('Mindenki ott lesz kb. {min} perc múlva')
    expect(STRINGS.en['meet.chip']).toBe('Meet · {min} min')
    expect(STRINGS.hu['meet.setBy']).toBe('{name} állította be · {ago}')
  })
})

describe('sun strings', () => {
    it('keeps the placeholders of the softening hint', () => {
        expect(STRINGS.hu['sun.hint.soften']).toContain('{time}');
        expect(STRINGS.en['sun.hint.soften']).toContain('{time}');
    });
    it('has the panel and card strings', () => {
        for (const k of ['sun.now', 'sun.time', 'sun.day.today', 'sun.day.tomorrow', 'sun.loading', 'sun.noData', 'sun.card.unnamed',
            'sun.card.strip', 'sun.card.estimate', 'sun.card.estimateTerrain', 'sun.card.estimateTrees', 'sun.card.estimateBare'] as const) {
            expect(STRINGS.hu[k], k).toBeTruthy();
            expect(STRINGS.en[k], k).toBeTruthy();
        }
        expect(STRINGS.en['sun.card.strip']).toContain('{day}');
    });
});

describe('unused strings', () => {
    // Every key must appear as a quoted literal somewhere outside i18n.tsx (or match a dynamic prefix used by a template).
    const src = [...projectFiles('src'), ...projectFiles('e2e')].filter(([p]) => p !== 'src/i18n.tsx' && !/\.test\.tsx?$/.test(p)).map(([, t]) => t).join('\n');
    const dynamic = ['route.unnamed'];
    it('has no key that nothing refers to', () => {
        const unused = Object.keys(STRINGS.hu).filter(k => !dynamic.some(d => k.startsWith(d)) && !src.includes(`'${k}'`) && !src.includes(`"${k}"`) && !src.includes(`\`${k}\``));
        expect(unused).toEqual([]);
    });
    it('has dropped the keys the redesign left behind (about is also a More row id, so the scan cannot see it)', () => {
        for (const k of ['about', 'legend.piste', 'lang.switch', 'offline.open', 'route.open', 'live.open', 'sheet.date']) {
            expect(k in STRINGS.hu, k).toBe(false);
            expect(k in STRINGS.en, k).toBe(false);
        }
    });
});

describe('add your day copy', () => {
  it('says a deleted day leaves the map after tonight\'s update', () => {
    expect(STRINGS.en['day.deleteConfirm']).toBe("Delete this day from the map? It leaves the map after tonight's update.")
    expect(STRINGS.hu['day.deleteConfirm']).toContain('esti frissítés után')
  })
  it('has the added-descents line in both languages', () => {
    expect(format(STRINGS.en['day.addedN'], {n: 2})).toBe('2 descents added')
    expect(format(STRINGS.hu['day.addedN'], {n: 2})).toBe('2 lesiklás hozzáadva')
  })
  it('uses the agreed Hungarian wording', () => {
    expect(STRINGS.hu['day.signIn.title']).toBe('Jelentkezz be a nyomvonalaid hozzáadásához')
    expect(STRINGS.hu['day.stat.drop']).toBe('Összes szintkülönbség')
    expect(STRINGS.hu['reports.done']).toBeTruthy()
    expect(STRINGS.en['reports.done']).toBe('Done')
  })
})
