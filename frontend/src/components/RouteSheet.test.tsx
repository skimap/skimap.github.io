import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import RouteSheet, {RouteBody, afterLocate, shouldAskLocation, routeFit, routeToDraw, shouldRefreshDepart, type FromPoint, type RouteBodyProps} from './RouteSheet'
import {LangProvider, STRINGS} from '../i18n'
import type {RouteResult} from '../route/graph'
import type {Manifest} from '../map/manifest'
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
const html = (over: Partial<RouteBodyProps> = {}) => renderToStaticMarkup(<RouteBody {...base} {...over}/>);

describe('RouteBody parts', () => {
    it('picks the mode in a radiogroup and No lifts in a switch', () => {
        const h = html();
        expect(h).toContain('role="radiogroup"');
        expect(h.match(/role="radio"/g)).toHaveLength(3);
        expect(h).toContain('role="switch"');
    });
    it('leaves Go to the sheet footer', () => {
        expect(html()).not.toContain('data-testid="go"');
    });
});

describe('RouteBody', () => {
    it('shows the summary with minutes, lifts and arrival time', () => {
        expect(html()).toContain('18 min · 2 lifts · arrive 14:22');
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
        expect(html({noLifts: true})).toMatch(/role="switch" aria-checked="true"[^>]*>.*Avoid lifts/);
        expect(html()).toMatch(/role="switch" aria-checked="false"[^>]*>.*Avoid lifts/);
    });
    it('shows the three modes with the chosen one checked', () => {
        const h = html({mode: 'red'});
        for (const k of ['route.fastest', 'route.blue', 'route.red', 'route.nolifts'] as const) expect(h).toContain(STRINGS.en[k]);
        expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>Up to red</);
        expect(h).not.toMatch(/role="radio" aria-checked="true"[^>]*>(Fastest|Up to blue)</);
    });
    it('shows the lifts-close time and the From and To values', () => {
        const h = html({from: {kind: 'map', at: null}, to: null});
        expect(h).toContain('value="16:00"');
        expect(h.match(/Tap the map/g)).toHaveLength(2);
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
    it('keeps the plural summary for none or several lifts', () => {
        expect(html({result: {...OK, lifts: 0} as RouteResult})).toContain('0 lifts');
        expect(html()).toContain('2 lifts');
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
                    onShare={noop} following={false} onGo={noop} fixAt={null} onComputed={noop} {...over}/>);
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
                        following={false} onGo={noop} fixAt={null} onComputed={noop}/>
        </LangProvider>);
    it('shows the tap-the-map bar while picking', () => {
        expect(sheet({picking: 'from'})).toContain('role="status"');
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
                            following={false} onGo={noop} fixAt={null} onComputed={noop}/>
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
