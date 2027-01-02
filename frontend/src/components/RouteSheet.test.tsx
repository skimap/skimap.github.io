import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import RouteSheet, {placeKey, planKey, smallNote, RouteBody, RouteCard, RoutePoints, stepName, routeBarSummary, routeBounds, routeFitPadding, afterLocate, swapPoints, canSwap, leaveRouteWindow, shouldAskLocation, routeFit, routeToDraw, shouldRefreshDepart, type FromPoint, type RouteBodyProps, liftsStopped} from './RouteSheet'
import {LangProvider, STRINGS} from '../i18n'
import type {RouteOk} from '../route/follow'
import type {RouteResult} from '../route/graph'
import type {Manifest} from '../map/manifest'
import {reportNetworkFailure, reportNetworkSuccess} from '../offline/status'
import {useBackClose} from './useBackClose'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const OK: RouteResult = {
    ok: true, total: 18 * 60, lifts: 2, steepest: 32, steepestEst: false,
    steps: [
        {kind: 'lift', name: 'Gamsleiten', time: 300, grade: null, coords: [[12, 47], [12, 47.01]], startOffset: 0, est: false, run: -1, runGrade: null},
        {kind: 'ski', name: null, time: 420, grade: 32, coords: [[12, 47.01], [12, 47]], startOffset: 300, est: false, run: -1, runGrade: null},
        {kind: 'walk', name: null, time: 120, grade: null, coords: [[12, 47], [12.001, 47]], startOffset: 720, est: false, run: -1, runGrade: null},
        {kind: 'lift', name: null, time: 240, grade: null, coords: [[12.001, 47], [12.001, 47.01]], startOffset: 840, est: false, run: -1, runGrade: null},
    ],
};
const noop = () => {};
const base: RouteBodyProps = {
    lang: 'en', from: {kind: 'location', at: [47, 12]}, to: [47.01, 12], mode: 'fastest', noLifts: false, close: '16:00',
    result: OK, depart: new Date(2026, 11, 7, 14, 4, 0), closed: [], noLocation: false, nameOf: () => 'Pointname', loadFailed: false, loading: false,
    onPick: noop, onLocation: noop, onMode: noop, onNoLifts: noop, onClose: noop,
};
const html = (over: Partial<RouteBodyProps> & {onSwap?: () => void} = {}) => renderToStaticMarkup(<RouteBody {...base} {...over}/>);

describe('RouteBody parts', () => {
    it('picks the mode in a radiogroup with one Tab stop, and No lifts as a switch', () => {
        const h = html();
        expect(h).toContain('role="radiogroup"');
        expect(h.match(/role="radio"/g)).toHaveLength(3);
        expect(h.match(/role="radio"[^>]*tabindex="0"/gi)).toHaveLength(1);
        expect(h).toMatch(/role="switch" aria-checked="false"[^]*?>Avoid lifts</);
    });
    it('leaves Go to the sheet footer', () => {
        expect(html()).not.toContain('data-testid="go"');
    });
});

describe('RouteBody', () => {
    it('says to save the area when the route data is missing offline, and only then', () => {
        const failed = {result: null, loadFailed: true};
        expect(html(failed)).toContain(STRINGS.en['route.loadFailed']);
        reportNetworkFailure();
        try {
            expect(html(failed)).toContain(STRINGS.en['route.notSaved']);
            expect(html(failed)).not.toContain(STRINGS.en['route.loadFailed']);
            expect(html()).not.toContain(STRINGS.en['route.notSaved']);
        } finally { reportNetworkSuccess(); }
    });
    it('shows the summary with minutes, lifts and arrival time', () => {
        expect(html()).toContain('18 min · 2 lifts · arrive 14:22');
    });
    it('arrives at the start plus the minutes it shows, also with half a minute or a start within a minute', () => {
        const half = {...OK, total: 630} as typeof OK;
        expect(html({result: half, depart: new Date(2026, 11, 7, 9, 0, 0)})).toContain('11 min · 2 lifts · arrive 09:11');
        expect(html({depart: new Date(2026, 11, 7, 14, 4, 59)})).toContain('18 min · 2 lifts · arrive 14:22');
    });
    it('writes step minutes in the chosen language', () => {
        expect(html()).toContain('>5 min<');
        expect(html({lang: 'hu'})).toContain('>5 perc<');
        expect(html({lang: 'hu'})).not.toMatch(/>\d+ min</);
    });
    it('shows the summary in Hungarian', () => {
        expect(html({lang: 'hu'})).toContain('18 perc · 2 felvonó · érkezés 14:22');
    });
    it('lists the steps with names, minutes, board times and steepness', () => {
        const h = html();
        expect(h).toContain('Gamsleiten');
        expect(h).toContain('board 14:04');
        expect(h).toContain('board 14:18');
        expect(h).toContain(STRINGS.en['route.ski']);
        expect(h).toContain('32%');
        expect(h).toContain(STRINGS.en['route.walk']);
        expect(h).toContain('>Lift<');
    });
    it('draws step strips in the fixed map colours, with the on-scale radius and the shared locate icon', () => {
        const h = html();
        expect(h).not.toContain('var(--ink)');
        expect(h).not.toContain('var(--separator)');
        expect(h.match(/background:#6b7280/g)).toHaveLength(3);
        expect(h).toContain('rounded-[2px]');
        expect(h).not.toContain('M12 20v3M1 12h3M20 12h3');
        expect(h).toContain('M12 2v3M12 19v3M2 12h3M19 12h3');
    });
    it('caps a long step label at two lines and keeps the whole label in the title', () => {
        const long = 'The Challenge, Leogang-Runde, 222 · The Challenge, Leogang-Runde, Sonnkogelabfahrt';
        const step = {kind: 'ski' as const, name: long, time: 60, grade: 20, coords: [[12, 47], [12, 47.01]] as [number, number][], startOffset: 0, est: false, run: 3, runGrade: null};
        const h = html({result: {ok: true, total: 60, lifts: 0, steepest: 20, steepestEst: false, steps: [step]}});
        expect(h).toMatch(/class="[^"]*line-clamp-2[^"]*"[^>]*title="The Challenge, Leogang-Runde, 222 · The Challenge, Leogang-Runde, Sonnkogelabfahrt"/);
    });
    it('shows run names, unnamed labels, estimates and the estimate note', () => {
        const ski = (over: object) => ({kind: 'ski' as const, name: null, time: 60, grade: 20, coords: [[12, 47], [12, 47.01]] as [number, number][], startOffset: 0, est: false, run: 3, runGrade: null, ...over});
        const res = (steps: ReturnType<typeof ski>[], steepestEst = false): RouteResult => ({ok: true, total: 600, lifts: 0, steepest: 22, steepestEst, steps});
        const named = html({result: res([ski({name: '18 · Märchenwald'})])});
        expect(named).toContain('18 · Märchenwald');
        expect(named).not.toContain('route.estimated');
        expect(named).not.toContain(STRINGS.en['route.estimated']);
        expect(named).toContain('steepest 22%');
        expect(html({result: res([ski({runGrade: 0})])})).toContain('Unnamed blue run');
        expect(html({result: res([ski({runGrade: 2})]), lang: 'hu'})).toContain('Névtelen fekete pálya');
        const est = html({result: res([ski({grade: 22, est: true})], true)});
        expect(est).toContain('≈22%');
        expect(est).toContain(STRINGS.en['route.estimated']);
        expect(est).toContain('steepest ≈22%');
    });
    describe('a part of a slope over the limit', () => {
        const ski = (over: object) => ({kind: 'ski' as const, name: '10', time: 60, grade: 33, coords: [[12, 47], [12, 47.01]] as [number, number][], startOffset: 0, est: false, run: 3, runGrade: null, ...over});
        const res = (...steps: ReturnType<typeof ski>[]): RouteResult => ({ok: true, total: 600, lifts: 0, steepest: 48, steepestEst: false, steps});
        const PART = 'data-testid="route-steep"';
        it('is told with its slope and how steep it is, in both languages', () => {
            const r = res(ski({steep: 42, name: '9'}), ski({steep: 48}));
            expect(html({result: r, mode: 'red'})).toContain('Run 10 has a steeper part: 48% over 100 m. There is no good way around it.');
            expect(html({result: r, mode: 'red', lang: 'hu'})).toContain('van egy meredekebb része, 100 méteren 48%. Nincs jó kerülőút.');
        });
        it('is not told within the limit, nor with "Fastest", which has none', () => {
            expect(html({result: res(ski({steep: 40})), mode: 'red'})).not.toContain(PART);
            expect(html({result: res(ski({steep: 40, grade: 20})), mode: 'blue'})).toContain(PART);
            expect(html({result: res(ski({steep: 48})), mode: 'fastest'})).not.toContain(PART);
            expect(html({result: res(ski({})), mode: 'red'})).not.toContain(PART);
        });
        it('stands in its step too when it is of a harder colour, also with "Fastest"', () => {
            expect(html({result: res(ski({steep: 48})), mode: 'fastest'})).toContain('33%, 48% over 100 m');
            expect(html({result: res(ski({steep: 48, est: true})), mode: 'fastest'})).toContain('≈33%, ≈48% over 100 m');
            expect(html({result: res(ski({steep: 38})), mode: 'fastest'})).not.toContain('over 100 m');
        });
    });
    it('flags a boarding after closing and offers the route without lifts', () => {
        const h = html({closed: [3]});
        expect(h).toContain('after closing');
        expect(h).toContain('Route without lifts');
        expect(html()).not.toContain('Route without lifts');
    });
    it('does not offer the route without lifts when already without lifts', () => {
        expect(html({closed: [3], noLifts: true})).not.toContain('Route without lifts');
    });
    it.each([
        ['start-off-network', 'route.startOff'], ['end-off-network', 'route.endOff'], ['no-route', 'route.none'],
    ] as const)('says why for %s', (reason, key) => {
        expect(html({result: {ok: false, reason}})).toContain(STRINGS.en[key]);
    });
    it('offers Show fastest when an easier mode finds no way, not in fastest', () => {
        const none: RouteResult = {ok: false, reason: 'no-route'};
        expect(html({result: none, mode: 'blue'})).toContain('Show fastest');
        expect(html({result: none, mode: 'fastest'})).not.toContain('Show fastest');
    });
    it('says there is no blue or red route in those modes, in both languages', () => {
        const none: RouteResult = {ok: false, reason: 'no-route'};
        expect(html({result: none, mode: 'blue'})).toContain('No blue route from here to there');
        expect(html({result: none, mode: 'red'})).toContain('No red route from here to there');
        expect(html({result: none, mode: 'blue', lang: 'hu'})).toContain('Nincs kék útvonal innen oda');
        expect(html({result: none, mode: 'red', lang: 'hu'})).toContain('Nincs piros útvonal innen oda');
        expect(html({result: none, mode: 'blue'})).toContain('Show fastest');
        for (const mode of ['fastest'] as const) {
            expect(html({result: none, mode})).toContain(STRINGS.en['route.none']);
            expect(html({result: none, mode})).not.toContain('No blue route');
        }
    });
    it('shows No lifts as a switch that follows the flag', () => {
        expect(html({noLifts: true})).toMatch(/role="switch" aria-checked="true"[^]*?>Avoid lifts</);
    });
    it('puts the three chips in a row that wraps, so that none is out of sight, each at least 44 px high', () => {
        const h = html();
        expect(h).toContain('data-testid="route-chips"');
        expect(h).toMatch(/data-testid="route-chips"[^>]*class="[^"]*flex-wrap/);
        expect(h.match(/min-h-\[44px\][^"]*whitespace-nowrap|whitespace-nowrap[^"]*min-h-\[44px\]/g)!.length).toBeGreaterThanOrEqual(3);
        expect(h.match(/aria-pressed=/g)).toHaveLength(1); // the My location button
    });
    it('shows the three modes with the chosen one checked', () => {
        const h = html({mode: 'red'});
        for (const k of ['route.fastest', 'route.blue', 'route.red', 'route.nolifts'] as const) expect(h).toContain(STRINGS.en[k]);
        const chosen = h.match(/role="radio" aria-checked="true".*?<\/button>/g)!;
        expect(chosen).toHaveLength(1);
        expect(chosen[0]).toMatch(/data-mark.*>Up to red</);
    });
    it('shows the lifts-close time and the From and To values', () => {
        const h = html({from: {kind: 'map', at: null}, to: null});
        expect(h).toContain('value="16:00"');
        expect(h.match(/>Tap the map</g)).toHaveLength(2);
        expect(h).toContain('aria-label="From: Tap the map"');
        expect(h).toContain('aria-label="To: Tap the map"');
        expect(html()).toContain('My location');
    });
    it('shows a quiet hint, not an alert, before anything was asked of the person', () => {
        const h = html({noLocation: 'hint'});
        expect(h).toContain(STRINGS.en['route.locationHint']);
        expect(h).not.toContain('text-danger');
        expect(h).not.toContain('role="alert"');
    });
    it('shows the red no-location alert only after the locate button failed', () => {
        const h = html({noLocation: 'failed'});
        expect(h).toContain(STRINGS.en['route.noLocation']);
        expect(h).toContain('role="alert"');
        expect(h).toContain('text-danger');
        const none = html({noLocation: false});
        expect(none).not.toContain(STRINGS.en['route.noLocation']);
        expect(none).not.toContain(STRINGS.en['route.locationHint']);
    });
    it('names picked points instead of showing coordinates', () => {
        const h = html({from: {kind: 'map', at: [47.1891, 12.6848]}, to: [47.2, 12.7], nameOf: at => at[0] > 47.19 ? 'Kaprun' : 'Point on map'});
        expect(h).toContain('Point on map');
        expect(h).toContain('Kaprun');
        expect(h).not.toMatch(/\d+\.\d{4}, \d+\.\d{4}/);
    });
    it('shows nothing under the inputs without a result', () => {
        expect(html({result: null})).not.toContain('<ol');
    });
});

describe('RouteBody summary and sharing', () => {
    const one: RouteResult = {...OK, lifts: 1} as RouteResult;
    it('uses the singular summary for one lift', () => {
        expect(html({result: one})).toContain('18 min · 1 lift · arrive 14:22');
        expect(html({result: one})).not.toContain('1 lifts');
        expect(html({result: one, lang: 'hu'})).toContain('18 perc · 1 felvonó · érkezés 14:22');
    });
    it('counts several lifts, and does not speak of lifts when there are none', () => {
        expect(html()).toContain('2 lifts');
        const none = {...OK, lifts: 0} as RouteOk;
        expect(html({result: none})).toContain('18 min · arrive 14:22');
        expect(html({result: none, lang: 'hu'})).toContain('18 perc · érkezés 14:22');
        expect(routeBarSummary(none, k => STRINGS.hu[k])).toBe('18 perc');
        expect(routeBarSummary({...none, lifts: 2}, k => STRINGS.hu[k])).toBe('18 perc · 2 felvonó');
    });
    it('leaves room for the whole word HONNAN in the card over the map', () => {
        const h = renderToStaticMarkup(<RoutePoints {...base} lang="hu" compact/>);
        expect(h.match(/ w-16 min-w-fit shrink-0/g)).toHaveLength(2); // 64 px; the word takes 58
    });
    it('offers Share route and Share my arrival with a route, in both languages', () => {
        const h = html({onShareRoute: noop, onShareArrival: noop});
        expect(h).toContain('Share route');
        expect(h).toContain('Share my arrival');
        const hu = html({lang: 'hu', onShareRoute: noop, onShareArrival: noop});
        expect(hu).toContain(STRINGS.hu['route.share']);
        expect(hu).toContain(STRINGS.hu['route.shareArrival']);
    });
    it('offers no share buttons without a route', () => {
        const h = html({result: null, onShareRoute: noop, onShareArrival: noop});
        expect(h).not.toContain('Share route');
        expect(html({result: {ok: false, reason: 'no-route'}, onShareRoute: noop})).not.toContain('Share route');
    });
});

describe('afterLocate', () => {
    const loc: FromPoint = {kind: 'location', at: null};
    it('takes a found position while From is still My location', () => {
        expect(afterLocate(loc, [47, 12])).toEqual({kind: 'location', at: [47, 12]});
    });
    it('switches to a tap-the-map start when the position fails and From is still My location', () => {
        expect(afterLocate(loc, null)).toEqual({kind: 'map', at: null});
    });
    it('keeps an earlier fix when a refresh fails', () => {
        const fixed: FromPoint = {kind: 'location', at: [47, 12]};
        expect(afterLocate(fixed, null)).toBe(fixed);
    });
    it('takes a newer fix over an earlier one', () => {
        expect(afterLocate({kind: 'location', at: [47, 12]}, [47.5, 12.5])).toEqual({kind: 'location', at: [47.5, 12.5]});
    });
    it('keeps a start the person tapped meanwhile, whatever arrives', () => {
        const tapped: FromPoint = {kind: 'map', at: [47.1, 12.1]};
        expect(afterLocate(tapped, null)).toBe(tapped);
        expect(afterLocate(tapped, [47, 12])).toBe(tapped);
    });
});


describe('RouteSheet covered', () => {
    const manifest = {routes: 'routes.json'} as Manifest;
    const sheet = (over: {covered?: boolean} = {}) => renderToStaticMarkup(
        <RouteSheet map={null} manifest={manifest} open covered={false} onClose={noop} picking={null} onPicking={noop} picked={null}
                    onShare={noop} following={false} onGo={noop} fix={null} onComputed={noop} {...over}/>);
    // Without a LangProvider the app's default language (Hungarian) is used.
    const dialog = `role="dialog" aria-label="${STRINGS.hu['route.title']}"`;
    it('shows its panel when open', () => {
        expect(sheet()).toContain(dialog);
    });
    it('shows no panel and holds no back-button entry when covered', () => {
        vi.mocked(useBackClose).mockClear();
        expect(sheet({covered: true})).not.toContain('role="dialog"');
        expect(vi.mocked(useBackClose).mock.calls[0][0]).toBe(false);
    });
});

describe('RouteSheet picking bar', () => {
    const manifest = {routes: {}} as unknown as Manifest;
    const sheet = (over: {open?: boolean; covered?: boolean; picking?: 'from' | 'to' | null}) => renderToStaticMarkup(
        <LangProvider>
            <RouteSheet map={null} manifest={manifest} open={over.open ?? true} covered={over.covered ?? false} onClose={noop}
                        picking={over.picking ?? null} onPicking={noop} picked={null} onShare={noop}
                        following={false} onGo={noop} fix={null} onComputed={noop}/>
        </LangProvider>);
    it('shows the tap-the-map bar while picking', () => {
        expect(sheet({picking: 'from'})).toContain('role="status"');
    });
    it('marks the middle of the map while picking, and only then', () => {
        expect(sheet({picking: 'to'})).toContain('data-testid="map-cross"');
        expect(sheet({picking: null})).not.toContain('data-testid="map-cross"');
        expect(sheet({picking: 'to', covered: true})).not.toContain('data-testid="map-cross"');
    });
    it('shows no bar while another sheet covers the route', () => {
        expect(sheet({picking: 'from', covered: true})).not.toContain('role="status"');
    });
    it('shows no bar while closed', () => {
        expect(sheet({picking: 'to', open: false})).not.toContain('role="status"');
    });
});

describe('RouteSheet Back while picking', () => {
    const manifest = {routes: {}} as unknown as Manifest;
    const backHandler = (picking: 'from' | 'to' | null) => {
        const onPicking = vi.fn(), onClose = vi.fn();
        vi.mocked(useBackClose).mockClear();
        renderToStaticMarkup(
            <LangProvider>
                <RouteSheet map={null} manifest={manifest} open covered={false} onClose={onClose}
                            picking={picking} onPicking={onPicking} picked={null} onShare={noop}
                            following={false} onGo={noop} fix={null} onComputed={noop}/>
            </LangProvider>);
        return {handler: vi.mocked(useBackClose).mock.calls[0][1], onPicking, onClose};
    };
    it('cancels the pick and keeps the route open', () => {
        const {handler, onPicking, onClose} = backHandler('from');
        expect(handler()).toBe('stay');
        expect(onPicking).toHaveBeenCalledWith(null);
        expect(onClose).not.toHaveBeenCalled();
    });
    it('closes the route sheet when not picking', () => {
        const {handler, onPicking, onClose} = backHandler(null);
        expect(handler()).not.toBe('stay');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onPicking).not.toHaveBeenCalled();
    });
});

describe('routeToDraw', () => {
    const NO: RouteResult = {ok: false, reason: 'no-way'} as unknown as RouteResult;
    const computed = (result: RouteResult) => ({result, depart: new Date(0)});
    it('draws the computed result, or nothing when closed', () => {
        expect(routeToDraw(true, computed(OK), false, null)).toBe(OK);
        expect(routeToDraw(false, computed(OK), true, OK)).toBeNull();
        expect(routeToDraw(true, null, false, null)).toBeNull();
    });
    it('while following, a re-route with no way keeps the last good route on the map', () => {
        expect(routeToDraw(true, computed(NO), true, OK)).toBe(OK);
        expect(routeToDraw(true, computed(NO), true, null)).toBe(NO);
        expect(routeToDraw(true, computed(NO), false, OK)).toBe(NO);
    });
});

describe('RouteBody send to group', () => {
    it('shows Send to group with a route and the callback only', () => {
        expect(html({onSendToGroup: noop})).toContain('Send to group');
        expect(html({onSendToGroup: noop, lang: 'hu'})).toContain('Küldés a csoportnak');
        expect(html({onSendToGroup: noop, result: null})).not.toContain('Send to group');
        expect(html({onSendToGroup: noop, result: {ok: false, reason: 'no-route'}})).not.toContain('Send to group');
        expect(html()).not.toContain('Send to group');
    });
});


describe('routeFit', () => {
    const r = {from: [47.2, 12.69] as [number, number], to: [47.21, 12.7] as [number, number], mode: 'fastest' as const, noLifts: false};
    it('fits a route the first time it is shown', () => {
        expect(routeFit(null, r)).not.toBeNull();
    });
    it('leaves the map alone when the same route is shown again', () => {
        const k = routeFit(null, r)!;
        expect(routeFit(k, {...r, from: [47.2, 12.69], to: [47.21, 12.7]})).toBeNull();
    });
    it('fits again when the start, destination, mode or lifts change', () => {
        const k = routeFit(null, r)!;
        expect(routeFit(k, {...r, to: [47.22, 12.7]})).not.toBeNull();
        expect(routeFit(k, {...r, from: [47.19, 12.69]})).not.toBeNull();
        expect(routeFit(k, {...r, mode: 'blue' as const})).not.toBeNull();
        expect(routeFit(k, {...r, noLifts: true})).not.toBeNull();
    });
});

describe('shouldAskLocation', () => {
    const ask = {visible: true, fromKind: 'location' as const, following: false, kept: false};
    it('asks when the sheet opens fresh from My location', () => {
        expect(shouldAskLocation(ask)).toBe(true);
    });
    it('does not ask when reopened from the bar or uncovered with a route kept', () => {
        expect(shouldAskLocation({...ask, kept: true})).toBe(false);
    });
    it('does not ask while hidden, following, or from a map point', () => {
        expect(shouldAskLocation({...ask, visible: false})).toBe(false);
        expect(shouldAskLocation({...ask, following: true})).toBe(false);
        expect(shouldAskLocation({...ask, fromKind: 'map'})).toBe(false);
    });
});

describe('shouldRefreshDepart', () => {
    it('refreshes the clock when a kept route becomes visible again, not on first show or while it stays visible', () => {
        expect(shouldRefreshDepart({visible: true, wasVisible: false, kept: true})).toBe(true);
        expect(shouldRefreshDepart({visible: true, wasVisible: false, kept: false})).toBe(false);
        expect(shouldRefreshDepart({visible: true, wasVisible: true, kept: true})).toBe(false);
        expect(shouldRefreshDepart({visible: false, wasVisible: true, kept: true})).toBe(false);
    });
});

describe('RouteSheet on a laptop: the left panel', () => {
    const manifest = {routes: {}} as unknown as Manifest;
    const wideSheet = (over: {covered?: boolean; picking?: 'from' | 'to' | null; leftWidth?: number; following?: boolean; onTop?: boolean} = {}) => renderToStaticMarkup(
        <LangProvider>
            <RouteSheet map={null} manifest={manifest} open covered={over.covered ?? false} onClose={noop} wide leftWidth={over.leftWidth ?? 420}
                        picking={over.picking ?? null} onPicking={noop} picked={null} onShare={noop}
                        following={over.following ?? false} onGo={noop} fix={null} onComputed={noop} onTop={over.onTop}/>
        </LangProvider>);
    it('is a full-height left panel with From, To, swap, the mode chips and Avoid lifts, not a bottom sheet', () => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            const h = wideSheet();
            expect(h).toContain('<aside role="dialog" aria-label="Plan a route"');
            expect(h).toContain('left-0');
            expect(h).toContain('width:420px');
            expect(h).toContain('>From<');
            expect(h).toContain('>To<');
            expect(h).toContain('aria-label="Swap start and destination"');
            expect(h.match(/role="radio"/g)).toHaveLength(3);
            expect(h).toContain('data-testid="route-chips"');
            expect(h).not.toContain('bottom-sheet');
            expect(h).not.toContain('data-testid="route-card"');
        } finally { vi.unstubAllGlobals(); }
    });
    it('takes the width it is given', () => {
        expect(wideSheet({leftWidth: 312})).toContain('width:312px');
    });
    it('holds the back-button entry itself (once), and RouteSheet does not hold a second one', () => {
        vi.mocked(useBackClose).mockClear();
        wideSheet();
        const calls = vi.mocked(useBackClose).mock.calls;
        expect(calls[0][0]).toBe(false);
        expect(calls.filter(c => c[0] === true)).toHaveLength(1);
    });
    it('hands its back-button entry over while another window sits beside it, and shows on', () => {
        vi.mocked(useBackClose).mockClear();
        expect(wideSheet({onTop: false})).toContain('role="dialog"');
        expect(vi.mocked(useBackClose).mock.calls.filter(c => c[0] === true)).toHaveLength(0);
        vi.mocked(useBackClose).mockClear();
        wideSheet({onTop: true});
        expect(vi.mocked(useBackClose).mock.calls.filter(c => c[0] === true)).toHaveLength(1);
    });
    it('stays visible while picking a point, and shows nothing when covered', () => {
        expect(wideSheet({picking: 'from'})).toContain('role="dialog"');
        expect(wideSheet({covered: true})).not.toContain('role="dialog"');
    });
    it('Back, Esc and close cancel a pick first and keep the panel', () => {
        const onPicking = vi.fn(), onClose = vi.fn();
        expect(leaveRouteWindow('to', onPicking, onClose)).toBe('stay');
        expect(onPicking).toHaveBeenCalledWith(null);
        expect(onClose).not.toHaveBeenCalled();
        expect(leaveRouteWindow(null, onPicking, onClose)).toBeUndefined();
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe('RouteSheet on a phone: top card and steps sheet', () => {
    const manifest = {routes: {}} as unknown as Manifest;
    const phone = (over: {covered?: boolean; picking?: 'from' | 'to' | null; onClose?: () => void} = {}) => renderToStaticMarkup(
        <LangProvider>
            <RouteSheet map={null} manifest={manifest} open covered={over.covered ?? false} onClose={over.onClose ?? noop}
                        picking={over.picking ?? null} onPicking={noop} picked={null} onShare={noop}
                        following={false} onGo={noop} fix={null} onComputed={noop}/>
        </LangProvider>);
    it('shows the card with a back button, From, To, swap and the chips above the steps sheet', () => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            const h = phone();
            expect(h).toContain('data-testid="route-card"');
            expect(h).toContain('aria-label="Back to the map"');
            expect(h).toContain('>From<');
            expect(h).toContain('aria-label="Swap start and destination"');
            expect(h.match(/role="radio"/g)).toHaveLength(3);
            expect(h).toContain('role="dialog" aria-label="Plan a route"');
            expect(h).not.toContain('<aside');
            expect(h.indexOf('route-card')).toBeLessThan(h.indexOf('bottom-sheet'));
        } finally { vi.unstubAllGlobals(); }
    });
    it('keeps the From and To fields, chips and swap out of the sheet, and the card clear of the steps', () => {
        const props = {...base, onBack: noop, onSwap: noop};
        const card = renderToStaticMarkup(<RouteCard {...props}/>);
        expect(card).toContain('data-testid="route-chips"');
        expect(card).not.toContain('role="switch"');
        expect(card).not.toContain('18 min');
        expect(card).not.toContain('Share route');
        const sheet = phone();
        expect(sheet.split('data-testid="route-card"')[1].split('bottom-sheet')[1] ?? '').not.toContain('role="radio"');
    });
    it('leaves the room to the map while a place is chosen: no chips and no hint to tap, which the bar below says', () => {
        const card = renderToStaticMarkup(<RouteCard {...base} noLocation="hint" onBack={noop} picker={<i>picker</i>}/>);
        expect(card).toContain('picker');
        expect(card).not.toContain('route-chips');
        expect(card).not.toContain(STRINGS.en['route.locationHint']);
    });
    it('says what to tap once: on a phone in the sheet under the map, on a laptop under the fields', () => {
        expect(renderToStaticMarkup(<RouteCard {...base} noLocation="hint" onBack={noop}/>)).not.toContain(STRINGS.en['route.locationHint']);
        expect(renderToStaticMarkup(<RoutePoints {...base} noLocation="hint"/>)).toContain(STRINGS.en['route.locationHint']);
        const far = renderToStaticMarkup(<RoutePoints {...base} noLocation="hint" farOut/>);
        expect(far).toContain(STRINGS.en['route.farOut']);
        expect(far).not.toContain(STRINGS.en['route.locationHint']);
    });
    it('keeps the sheet at one line until both points are there, so that the map can be tapped', () => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            const h = phone();
            expect(h).toContain(STRINGS.en['route.tapEnd']); // the start is My location
            expect(h).not.toContain('role="switch"');
        } finally { vi.unstubAllGlobals(); }
    });
    it('sits under the safe area, within the screen width, and its targets are 44 px', () => {
        const card = renderToStaticMarkup(<RouteCard {...base} onBack={noop}/>);
        expect(card).toContain('top-[calc(0.5rem+env(safe-area-inset-top))]');
        expect(card).toContain('left-2 right-2');
        expect(card).toContain('w-11 h-11');
    });
    it('the back button minimises: it is the close the app turns into the route bar', () => {
        const onBack = vi.fn();
        const el = RouteCard({...base, onBack}) as {props: {children: unknown[]}};
        const row = el.props.children[0] as {props: {children: {props: {onClick: () => void; label: string}}[]}};
        const button = row.props.children[0];
        button.props.onClick();
        expect(onBack).toHaveBeenCalledTimes(1);
    });
    it('holds the back-button entry itself and cancels a pick first', () => {
        vi.mocked(useBackClose).mockClear();
        phone();
        const [open, handler] = vi.mocked(useBackClose).mock.calls[0];
        expect(open).toBe(true);
        expect(handler()).toBeUndefined();
    });
    it('shows no card when covered or closed', () => {
        expect(phone({covered: true})).not.toContain('route-card');
    });
});

describe('swapPoints', () => {
    it('makes the old destination the start (a map point) and the old start the destination', () => {
        expect(swapPoints({kind: 'location', at: [47, 12]}, [47.1, 12.1])).toEqual({from: {kind: 'map', at: [47.1, 12.1]}, to: [47, 12]});
        expect(swapPoints({kind: 'map', at: [1, 2]}, [3, 4])).toEqual({from: {kind: 'map', at: [3, 4]}, to: [1, 2]});
    });
    it('moves a missing point along, and is off when both are missing', () => {
        expect(swapPoints({kind: 'map', at: null}, [3, 4])).toEqual({from: {kind: 'map', at: [3, 4]}, to: null});
        expect(canSwap({kind: 'location', at: null}, null)).toBe(false);
        expect(canSwap({kind: 'location', at: null}, [3, 4])).toBe(true);
        expect(canSwap({kind: 'map', at: [1, 2]}, null)).toBe(true);
    });
});

describe('RouteBody swap', () => {
    it('has a swap button with a label in both languages, off without a handler or points', () => {
        expect(html({onSwap: noop})).toContain('aria-label="Swap start and destination"');
        expect(html({lang: 'hu', onSwap: noop})).toContain(`aria-label="${STRINGS.hu['route.swap']}"`);
        expect(html()).toMatch(/aria-label="Swap start and destination"[^>]*disabled=""/);
        expect(html({onSwap: noop})).not.toMatch(/aria-label="Swap start and destination"[^>]*disabled=""/);
    });
});

describe('routeFitPadding', () => {
    const room = (p: {top: number; bottom: number}, h: number) => h - p.top - p.bottom;
    it('phone 375x667: card on top, sheet below, and at least 120 px of map stays', () => {
        const p = routeFitPadding({wide: false, height: 667, cardHeight: 250, sheetHeight: 334, leftWidth: 0});
        expect(room(p, 667)).toBeGreaterThanOrEqual(120);
        expect(p.top).toBeGreaterThan(0);
        expect(p.bottom).toBeGreaterThan(0);
        expect(p).toMatchObject({left: 40, right: 40});
    });
    it('phone with room to spare keeps the card and sheet clear (the card hangs 8 px from the top, and the mark of an end is 24 px wide)', () => {
        expect(routeFitPadding({wide: false, height: 900, cardHeight: 150, sheetHeight: 300, leftWidth: 0})).toMatchObject({top: 182, bottom: 320});
    });
    it('laptop: clear of the left panel by its width + 16, little above and below', () => {
        const p = routeFitPadding({wide: true, height: 800, cardHeight: 0, sheetHeight: 0, leftWidth: 420});
        expect(p).toMatchObject({left: 436, top: 90, bottom: 60});
        expect(room(p, 800)).toBeGreaterThanOrEqual(120);
    });
    it('a very short window still keeps 120 px', () => {
        expect(room(routeFitPadding({wide: true, height: 200, cardHeight: 0, sheetHeight: 0, leftWidth: 420}), 200)).toBeGreaterThanOrEqual(120);
    });
});

describe('the sunny switch', () => {
    const PLAIN = {ok: true as const, steps: [], total: 60, lifts: 0, steepest: null, steepestEst: false};
    const line = (sun: RouteBodyProps['sun'], over: Partial<RouteBodyProps> = {}) => html({lang: 'hu', sunny: true, onSunny: noop, sun, ...over});
    const morning = new Date(2026, 11, 8, 10, 0, 0);
    it('is a switch in a row of its own, and only on a map with sun data', () => {
        expect(html({lang: 'hu', sunny: true, onSunny: noop})).toMatch(/role="switch"[^>]*aria-checked="true"[^>]*min-h-\[44px\]/);
        expect(html({lang: 'hu', sunny: true, onSunny: noop})).toContain('Inkább napos úton');
        expect(html({onSunny: noop})).toContain('Prefer sunny slopes');
        expect(html()).not.toContain('Prefer sunny slopes');
    });
    it('says how sunny the way is and what it costs', () => {
        expect(line({kind: 'sunnier', share: 0.97, plain: 0.41, instead: PLAIN, extra: 70, day: null, forecast: true})).toContain('≈95% napon ≈40% helyett · 1 perccel hosszabb · becslés<');
        expect(line({kind: 'sunnier', share: 0.8, plain: 0, instead: PLAIN, extra: 10, day: null, forecast: true})).toContain('≈80% napon ≈0% helyett, ugyanannyi idő alatt · becslés<');
    });
    it('says nothing of the sunny way once another one is chosen, but still why there is no sun', () => {
        expect(line({kind: 'same', share: 0.62, day: null, forecast: true}, {way: 1})).not.toContain('route-sun');
        expect(line('failed', {way: 1})).toContain('A napadat most nem érhető el<');
    });
    it('says that there is no much sunnier way', () => {
        expect(line({kind: 'same', share: 0.62, day: null, forecast: false})).toContain('≈60% napon, nincs jóval naposabb út · becslés előrejelzés nélkül<');
    });
    it('names the time it is for when the sun is down', () => {
        expect(line({kind: 'same', share: 0.62, day: morning, forecast: true})).toContain('Most nem süt a nap. Holnap 10:00-kor: ≈60% napon, nincs jóval naposabb út');
        expect(line({kind: 'same', share: 0.62, day: morning, forecast: true}, {depart: new Date(2026, 11, 8, 5, 0, 0)})).toContain('Ma 10:00-kor: ≈60% napon');
    });
    it('does not promise sun under cloud, nor where nothing is known', () => {
        expect(line({kind: 'cloud', day: null, forecast: true})).toContain('Felhős idő várható, a napot nem számoltuk<');
        expect(line({kind: 'unknown', forecast: false})).toContain('Erre az útra nincs napadat<');
        expect(line('none')).toContain('Erre a területre még nincs napadat<');
        expect(line('failed')).toContain('A napadat most nem érhető el<');
    });
    it('shows the route while the sun data loads, and nothing about the sun when off', () => {
        const h = line('loading');
        expect(h).toContain('18 perc');
        expect(h).toMatch(/data-testid="route-sun"[^>]*>…</);
        expect(html({lang: 'hu', sunny: false, onSunny: noop, sun: null})).not.toContain('route-sun');
    });
    it('frames a sunnier way anew, but not the same way with the switch on', () => {
        const r = {from: [47, 12] as [number, number], to: [47.1, 12.1] as [number, number], mode: 'fastest' as const, noLifts: false};
        const key = routeFit(null, r);
        expect(routeFit(key, {...r, sunnier: false})).toBeNull();
        expect(routeFit(key, {...r, sunnier: true})).not.toBeNull();
    });
});

describe('the lifts have stopped', () => {
    it('from the closing time on', () => {
        expect(liftsStopped(new Date(2026, 11, 26, 15, 59), '16:00')).toBe(false);
        expect(liftsStopped(new Date(2026, 11, 26, 16, 0), '16:00')).toBe(true);
        expect(liftsStopped(new Date(2026, 11, 26, 16, 10), '16:30')).toBe(false);
    });
});

describe('when the way starts', () => {
    it('says that the lifts have stopped and offers the way without them', () => {
        const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0);
        const h = html({departs: 'stopped', depart: tomorrow, lang: 'hu'});
        expect(h).toContain('A felvonók ilyenkor állnak. Holnap 09:00-kor indulva:');
        expect(h).toContain(STRINGS.hu['route.withoutLifts']);
        expect(html({departs: 'now'})).not.toContain('data-testid="route-leaves"');
    });
    it('has a field for the start, and a way back to now', () => {
        expect(html({onLeave: noop})).toContain('value="14:04"');
        expect(html({onLeave: noop})).not.toContain('>Now<');
        expect(html({onLeave: noop, leave: '09:30'})).toMatch(/value="09:30"[^]*>Now</);
        expect(html()).not.toContain('Leave at');
    });
});

describe('step names', () => {
    const t = (k: keyof typeof STRINGS.hu) => STRINGS.hu[k];
    const step = (over: object) => ({kind: 'ski' as const, name: null, time: 60, grade: 20, coords: [], startOffset: 0, est: false, run: 3, runGrade: null, ...over});
    it('say what a bare number is, and which way a gondola goes', () => {
        expect(stepName(step({name: '8b'}), t)).toBe('8b pálya');
        expect(stepName(step({name: '18 · Märchenwald'}), t)).toBe('18 · Märchenwald');
        expect(stepName(step({kind: 'lift', name: 'Gipfelbahn', down: true}), t)).toBe('Gipfelbahn, lefelé');
        expect(stepName(step({kind: 'lift', name: 'Gipfelbahn'}), t)).toBe('Gipfelbahn');
    });
});

describe('routeBounds', () => {
    it('has no box for a way without steps: the person is already there', () => {
        expect(routeBounds([])).toBeNull();
        expect(routeBounds([{coords: []}])).toBeNull();
    });
    it('is west, south, east, north of all steps', () => {
        expect(routeBounds([{coords: [[12.7, 47.2], [12.6, 47.3]]}, {coords: [[12.8, 47.1]]}])).toEqual([12.6, 47.1, 12.8, 47.3]);
    });
});

describe('placeKey', () => {
    it('keeps the name a point was chosen by, whichever end it is', () => {
        const names = {[placeKey([47.18, 12.68])]: 'Gletscherjet 3'};
        const sw = swapPoints({kind: 'location', at: [47, 12]}, [47.18, 12.68]);
        expect(names[placeKey(sw.from.at!)]).toBe('Gletscherjet 3');
        expect(names[placeKey(sw.to!)]).toBeUndefined();
    });
});

describe('planKey', () => {
    const r = {from: [47, 12] as [number, number], to: [47.1, 12.1] as [number, number]};
    it('is another one for another start or destination only', () => {
        expect(planKey('map', r)).toBe(planKey('map', {...r}));
        expect(planKey('map', r)).not.toBe(planKey('map', {...r, to: [47.2, 12.1]}));
        expect(planKey('map', r)).not.toBe(planKey('map', {...r, from: [47.01, 12]}));
    });
    it('does not change while the person moves', () => {
        expect(planKey('location', r)).toBe(planKey('location', {...r, from: [47.01, 12]}));
    });
});

describe('smallNote', () => {
    const t = (k: keyof typeof STRINGS.en) => STRINGS.en[k];
    const now = new Date(2026, 1, 3, 18, 0), next = new Date(2026, 1, 4, 8, 30);
    it('says when the way starts, if not now', () => {
        expect(smallNote({departs: 'stopped', depart: next, closed: []}, now, t)).toBe('Leaving tomorrow at 08:30');
        expect(smallNote({departs: 'chosen', depart: new Date(2026, 1, 3, 19, 0), closed: []}, now, t)).toBe('Leaving today at 19:00');
    });
    it('warns about a lift that will have closed', () => {
        expect(smallNote({departs: 'now', depart: now, closed: [1]}, now, t)).toBe(STRINGS.en['route.small.closed']);
    });
    it('says how much of the time is a break, before a warning', () => {
        expect(smallNote({departs: 'now', depart: now, closed: [], pause: 5400}, now, t)).toBe('1 h 30 min of it break');
        expect(smallNote({departs: 'now', depart: now, closed: [1], pause: 900}, now, t)).toBe(`15 min of it break · ${STRINGS.en['route.small.closed']}`);
    });
    it('names a part over the limit, unless a lift will have closed', () => {
        expect(smallNote({departs: 'now', depart: now, closed: [], steep: 'Run 10: 48% over 100 m', out: 'X'}, now, t)).toBe('Run 10: 48% over 100 m');
        expect(smallNote({departs: 'now', depart: now, closed: [1], steep: 'Run 10: 48% over 100 m'}, now, t)).toBe(STRINGS.en['route.small.closed']);
    });
    it('is silent for a way that starts now', () => {
        expect(smallNote({departs: 'now', depart: now, closed: []}, now, t)).toBeNull();
    });
});

describe('stops and places to avoid', () => {
    const stops = [{name: 'Gipfelbahn', time: '14:10', leaves: null, pause: 0, done: false}, {name: 'Alm', time: '14:20', leaves: '15:05', pause: 45, done: false}], avoided = [{name: 'Piste 5', kind: 'run' as const}];
    const none = {ok: false as const, reason: 'no-route' as const};
    it('lists them on a laptop, with the ones at the ends not to be moved further', () => {
        const h = html({stops, avoided});
        expect(h).toContain('there at 14:10');
        expect(h).toMatch(/aria-label="Move Gipfelbahn up"[^>]*disabled=""|disabled=""[^>]*aria-label="Move Gipfelbahn up"/);
        expect(h).toContain('aria-label="Remove Piste 5"');
    });
    it('names a stop between the steps, with the time there', () => {
        const step = {kind: 'ski' as const, name: '1', time: 300, grade: 20, coords: [[12, 47], [12, 47.01]] as [number, number][], startOffset: 0, est: false, run: 0, runGrade: null};
        const h = html({stops, avoided: [], depart: new Date(2026, 11, 8, 14, 0), result: {ok: true, steps: [step, {...step, startOffset: 300}], total: 600, lifts: 0, steepest: 20, steepestEst: false, stops: [{step: 1, at: 300}, {step: 2, at: 600}]}});
        const list = h.slice(h.indexOf('<ol'));
        expect(list.match(/data-testid="route-stop"/g)).toHaveLength(2);
        expect(list.indexOf('Gipfelbahn')).toBeGreaterThan(list.indexOf('Run 1'));
        expect(list).toContain('14:05');
    });
    it('says in the list how long the break at a stop is, and from when to when one is there', () => {
        const h = html({stops, avoided});
        expect(h).toContain('14:20–15:05');
        expect(h).toMatch(/aria-label="Break at Alm: 45 min break"[^]*?45 min break</);
        expect(h).toMatch(/aria-label="Break at Gipfelbahn"[^]*?>Break</);
        const behind = html({stops: [{...stops[0], time: null, leaves: '15:05', done: true}, {...stops[1], time: null, leaves: null, done: true}], avoided});
        expect(behind).toContain('break until 15:05');
        expect(behind).toContain('you have been there');
        expect(behind).not.toContain('Break at');
    });
    it('counts the breaks in the whole time and says how much they are, but not in the boxes to choose from', () => {
        const step = {kind: 'ski' as const, name: '1', time: 720, grade: 20, coords: [[12, 47], [12, 47.01]] as [number, number][], startOffset: 0, est: false, run: 0, runGrade: null};
        const way = {ok: true as const, steps: [step, {...step, startOffset: 3420}], total: 69 * 60, pause: 2700, lifts: 1, steepest: 20, steepestEst: false, stops: [{step: 1, at: 720, pause: 2700}]};
        const info = {way, sun: null, closed: false};
        const h = html({stops: [stops[1]], avoided: [], depart: new Date(2026, 11, 8, 12, 1), result: way, ways: [info, info], way: 0});
        expect(h).toContain('1 h 9 min · 1 lift · arrive 13:10');
        expect(h).toContain('45 min of it break');
        expect(h.slice(h.indexOf('<ol'))).toContain('12:13–12:58');
        const boxes = h.slice(h.indexOf('data-testid="ways"'), h.indexOf('data-testid="route-break"'));
        expect(boxes).toContain('>24 min<');
        expect(boxes).toContain('aria-label="24 min · 1 lift');
        expect(routeBarSummary({...way, lifts: 0, total: 3600}, k => STRINGS.hu[k])).toBe('1 óra');
    });
    it('says which stop is the trouble, and offers to remove it', () => {
        expect(html({result: none, trouble: {kind: 'stop', stop: 1, off: false}})).toContain('Stop 2: no way there, or on from there');
        expect(html({result: {ok: false, reason: 'end-off-network'}, trouble: {kind: 'stop', stop: 0, off: true}})).toContain('Remove the stop');
        expect(html({mode: 'blue', result: none, trouble: {kind: 'stop', stop: 0, off: false}})).toContain('fastest');
    });
    it('says that the avoided places are in the way', () => {
        const h = html({result: none, trouble: {kind: 'avoided'}});
        expect(h).toContain('No route because of the avoided places');
        expect(h).toContain('Remove the avoided places');
    });
    it('counts another stop as another plan, so the map and the sheet follow it', () => {
        const r = {from: [47, 12] as [number, number], to: [47.1, 12.1] as [number, number], mode: 'fastest' as const, noLifts: false, via: ' |'};
        expect(routeFit(routeFit(null, r), {...r, via: '47.05,12.05 |'})).not.toBeNull();
    });
});
