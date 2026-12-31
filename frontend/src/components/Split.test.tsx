import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {SplitBody, type SplitBodyProps} from './SplitSheet'
import {SplitPickBody, whoText} from './SplitPickSheet'
import {clock, SplitCard, SplitMeetCard} from './SplitCard'
import {gapText} from './SplitWays'
import {STRINGS, type StringKey} from '../i18n'
import type {Meet} from '../live/client'
import type {SplitPlace} from '../live/split'
import type {SplitNews} from '../live/splitNews'
import type {RouteOk} from '../route/follow'

// English, whatever the language the app starts in.
vi.mock('../i18n', async orig => {
    const m = await orig<typeof import('../i18n')>();
    return {...m, useLang: () => ({lang: 'en', t: (k: keyof typeof STRINGS.en) => m.STRINGS.en[k]})};
});

const noop = () => {};
const en = (k: StringKey) => STRINGS.en[k];
const way = (min: number, grade: number): RouteOk => ({ok: true, total: min * 60, lifts: 0, steepest: grade, steepestEst: false,
    steps: [{kind: 'ski', name: 'A', time: min * 60, grade, coords: [[12, 47], [12.01, 47]], startOffset: 0, est: false, run: -1, runGrade: null}]});
const place: SplitPlace = {at: [47, 12], lift: 'Seilbahn', limit: 'red', easy: way(11, 30), hard: way(6, 45), via: [[47.1, 12]], lap: {lift: 'Kopflift', via: [[47.2, 12]], hard: way(12, 45)}};
const find = (over: Partial<SplitBodyProps> = {}) => renderToStaticMarkup(
    <SplitBody lang="en" place={place} busy={false} lap={false} onLap={noop} limit="red" onLimit={noop} look={null} onLook={noop} {...over}/>);

describe('looking for a place to split up', () => {
    it('names the lift, both times and who is there earlier', () => {
        const h = find();
        for (const s of ['Seilbahn bottom', '≈11 min', '≈6 min', 'The harder way is there ≈5 min earlier.', 'Estimated for slower skiers']) expect(h).toContain(s);
        expect(h).not.toContain('Other place');
        expect(find({onOther: noop})).toContain('Other place');
    });
    it('offers one more ride where one group would wait long, and counts with it once it is on', () => {
        expect(find()).toContain('The harder way is then ≈12 min, not 6');
        const h = find({lap: true});
        expect(h).toContain('Both get there at about the same time.');
        expect(find({place: {...place, lap: null}})).not.toContain('Kopflift');
    });
    it('says when there is none, and offers a plain meeting point instead', () => {
        const h = find({place: null, onSuggest: noop});
        expect(h).toContain(en('split.noneRed'));
        expect(h).toContain('Where shall we meet?');
        expect(find({place: null, limit: 'blue'})).toContain(en('split.noneBlue'));
        const busy = find({place: null, busy: true, onSuggest: noop});
        expect(busy).not.toContain(en('split.noneRed'));
        expect(busy).not.toContain('Where shall we meet?');
    });
    it('calls up to two minutes the same time', () => {
        expect(gapText({easy: way(8, 20), hard: way(6, 45)}, en)).toBe(en('split.same'));
        expect(gapText({easy: way(5, 20), hard: way(9, 45)}, en)).toBe('The easier way is there ≈4 min earlier.');
        expect(gapText({easy: null, hard: way(9, 45)}, en)).toBeNull();
    });
});

const AT = new Date(2027, 0, 11, 14, 22).getTime();
const news: SplitNews = {
    groups: [{way: 'easy', mine: true, names: ['Bea'], at: AT, there: false}, {way: 'hard', mine: false, names: ['<b>Peti'], at: null, there: false}],
    waiting: ['Zoli'], old: [{name: '<b>Peti', min: 12}], last: AT, allThere: false,
};
const meet: Meet = {lat: 47, lon: 12, label: 'Seilbahn bottom', mode: 'red', noLifts: false, by: 'a', age: 0, split: {id: 's', via: []}};

describe('choosing a way', () => {
    it('shows who goes where, and says that the phone can go away', () => {
        const h = renderToStaticMarkup(<SplitPickBody lang="en" ways={{easy: way(9, 30), hard: null, via: []}} news={news} look={null} onLook={noop}/>);
        for (const s of ['you, Bea', '&lt;b&gt;Peti', 'No way from here', 'You can put the phone away']) expect(h).toContain(s);
        expect(whoText({...news, groups: []}, 'hard', en)).toBe('');
    });
});

describe('the card of a split group', () => {
    const card = (over: Partial<SplitNews> = {}, onRoute?: () => void) => renderToStaticMarkup(<SplitCard place="Seilbahn bottom" news={{...news, ...over}} onOpen={noop} onDone={noop} onRoute={onRoute}/>);
    it('gives a time of day, and says how old the news is and who has not chosen', () => {
        const h = card();
        expect(clock(AT)).toBe('14:22');
        for (const s of ['≈14:22', 'Old news: &lt;b&gt;Peti (12 min ago)', 'Not chosen yet: Zoli']) expect(h).toContain(s);
        expect(h).not.toContain('<b>Peti');
        expect(h).not.toContain('Route me there');
        expect(card({}, noop)).toContain('Route me there');
    });
    it('ends with everyone there', () => {
        const h = card({allThere: true, groups: news.groups.map(g => ({...g, there: true}))}, noop);
        for (const s of ['Everyone is there', 'there ✓', 'Done']) expect(h).toContain(s);
        expect(h).not.toContain('Route me there');
    });
    it('in the friends window lets a person choose, or take the other way', () => {
        const h = (n: SplitNews) => renderToStaticMarkup(<SplitMeetCard lang="en" meet={meet} news={n} by="Set by Anna" onChoose={noop} onClear={noop}/>);
        expect(h(news)).toContain('Take the other way');
        const none = h({...news, groups: news.groups.map(g => ({...g, mine: false}))});
        expect(none).toContain('Choose a way');
        expect(none).not.toContain('Take the other way');
    });
});
