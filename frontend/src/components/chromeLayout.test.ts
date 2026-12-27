import {describe, expect, it} from 'vitest'
import {chromeLayout, friendsPress, statusBelowCompass, topBarStyle, topBarWidth, topBarGrid, sideBySide, type ChromeInput} from './chromeLayout'

const base: ChromeInput = {wide: true, top: null, route: 'none', sharing: false};
const L = (o: Partial<ChromeInput>) => chromeLayout({...base, ...o});

describe('chromeLayout', () => {
    it('is empty on a wide screen with nothing open', () => {
        expect(L({})).toEqual({leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: false, bottomBar: false, layersOffset: 0, toolbarOffset: 0, toolbarCompact: false, leftWidth: 0, rightWidth: 0});
    });
    it('wide + route open: left panel, search hidden, layers pushed 436', () => {
        const l = L({route: 'open'});
        expect(l.leftPanel).toBe('route');
        expect(l.searchHidden).toBe(true);
        expect(l.layersOffset).toBe(436);
        expect(l.toolbarOffset).toBe(0);
    });
    it('wide + minimised route has no panel', () => {
        expect(L({route: 'min'}).leftPanel).toBeNull();
    });
    it('wide + group + sharing: right panel and toolbar pushed 436', () => {
        const l = L({top: 'group', sharing: true});
        expect(l.rightPanel).toBe('group');
        expect(l.popover).toBeNull();
        expect(l.toolbarOffset).toBe(436);
    });
    it('wide + group + not sharing: popover', () => {
        const l = L({top: 'group'});
        expect(l.popover).toBe('group');
        expect(l.rightPanel).toBeNull();
        expect(l.toolbarOffset).toBe(0);
    });
    it('route and sharing together: both panels, offsets on both sides', () => {
        const l = L({route: 'open', top: 'group', sharing: true});
        expect(l).toMatchObject({leftPanel: 'route', rightPanel: 'group', layersOffset: 436, toolbarOffset: 436, searchHidden: true});
    });
    it('a right panel makes the toolbar icons only, and takes the search away when the room beside it is short', () => {
        expect(L({top: 'group', sharing: true, viewportWidth: 1440})).toMatchObject({toolbarCompact: true, searchHidden: false});
        expect(L({top: 'group', sharing: true, viewportWidth: 1024})).toMatchObject({toolbarCompact: true, searchHidden: false});
        // 640 px: the 420 px panel leaves 204 px, where neither the 300 px search nor the toolbar beside it fit
        expect(L({top: 'group', sharing: true, viewportWidth: 640})).toMatchObject({toolbarCompact: true, searchHidden: true});
        expect(L({top: 'group', sharing: true, viewportWidth: 960})).toMatchObject({searchHidden: true});
        expect(L({route: 'open'}).toolbarCompact).toBe(false);
    });
    it('wide + account or day: modal', () => {
        expect(L({top: 'account'}).modal).toBe('account');
        expect(L({top: 'day'}).modal).toBe('day');
    });
    it('wide + sign-in for account or day: the modal holds the sign-in', () => {
        expect(L({top: 'signIn', signInFor: 'account'}).modal).toBe('account');
        expect(L({top: 'signIn', signInFor: 'day'}).modal).toBe('day');
        expect(L({top: 'signIn'}).modal).toBeNull();
        expect(L({top: 'signIn', signInFor: null}).modal).toBeNull();
    });
    it('phone: no panels, modal or popover; bottom bar unless the route is open', () => {
        for (const top of ['group', 'account', 'day'] as const) {
            expect(chromeLayout({wide: false, top, route: 'open', sharing: true})).toEqual({leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: true, bottomBar: false, layersOffset: 0, toolbarOffset: 0, toolbarCompact: false, leftWidth: 0, rightWidth: 0});
        }
        expect(chromeLayout({wide: false, top: null, route: 'none', sharing: false}).bottomBar).toBe(true);
        expect(chromeLayout({wide: false, top: null, route: 'min', sharing: false}).bottomBar).toBe(true);
        expect(chromeLayout({wide: false, top: 'account', route: 'none', sharing: false}).bottomBar).toBe(true);
    });
    it('phone: the search hides only while the route card is open, and the bottom bar with it', () => {
        const open = chromeLayout({wide: false, top: 'route', route: 'open', sharing: false});
        expect(open).toMatchObject({searchHidden: true, bottomBar: false, leftPanel: null});
        for (const route of ['min', 'none'] as const) expect(chromeLayout({wide: false, top: null, route, sharing: false})).toMatchObject({searchHidden: false, bottomBar: true});
    });
    it('a panel leaves a phone held sideways more than half of its width for the map', () => {
        for (const viewportWidth of [667, 740, 844]) {
            for (const panel of [{route: 'open'}, {top: 'group', sharing: true}] as const) {
                const l = L({...panel, viewportWidth}), width = l.leftWidth + l.rightWidth;
                expect(width).toBeLessThan(viewportWidth / 2);
                expect(width).toBeGreaterThanOrEqual(320);
            }
        }
    });
    it('a single panel is 420 wide on a laptop, narrower on a small screen', () => {
        expect(L({route: 'open'})).toMatchObject({leftWidth: 420, rightWidth: 0});
        expect(L({route: 'open', viewportWidth: 960})).toMatchObject({leftWidth: 420, layersOffset: 436});
        expect(L({route: 'open', viewportWidth: 640})).toMatchObject({leftWidth: 320, layersOffset: 336});
        expect(L({route: 'open', viewportWidth: 300})).toMatchObject({leftWidth: 284, layersOffset: 300});
        expect(L({top: 'group', sharing: true, viewportWidth: 1280})).toMatchObject({rightWidth: 420, toolbarOffset: 436});
    });
    it('both panels at 1100 px share the width without overlapping', () => {
        const l = L({route: 'open', top: 'group', sharing: true, viewportWidth: 1100});
        expect(l.leftWidth).toBe(420);
        expect(l.rightWidth).toBe(420);
        expect(l.leftWidth + l.rightWidth + 16).toBeLessThanOrEqual(1100);
        expect(l.layersOffset).toBe(436);
        expect(l.toolbarOffset).toBe(436);
    });
    it('both panels never overlap at any laptop width', () => {
        for (let w = 640; w <= 1400; w += 8) {
            const l = L({route: 'open', top: 'group', sharing: true, viewportWidth: w});
            expect(l.leftWidth + l.rightWidth + 16).toBeLessThanOrEqual(w);
            expect(l.leftWidth).toBeLessThanOrEqual(420);
        }
    });
});

describe('top bar frame', () => {
    it('goes under the toolbar row when the search is hidden', () => {
        expect(topBarStyle({leftWidth: 420, rightWidth: 0, cardHeight: 0, belowToolbar: true})).toEqual({left: '432px', top: 'calc(0.5rem + env(safe-area-inset-top) + 60px)'});
        expect(topBarStyle({leftWidth: 0, rightWidth: 0, cardHeight: 0, belowToolbar: false})).toBeUndefined();
    });
    it('stays put with no panel or card', () => expect(topBarStyle({leftWidth: 0, rightWidth: 0, cardHeight: 0})).toBeUndefined());
    it('keeps clear of the left and right panels by 12 px', () => {
        expect(topBarStyle({leftWidth: 420, rightWidth: 0, cardHeight: 0})).toEqual({left: '432px'});
        expect(topBarStyle({leftWidth: 420, rightWidth: 420, cardHeight: 0})).toEqual({left: '432px', right: '432px'});
        expect(topBarStyle({leftWidth: 0, rightWidth: 300, cardHeight: 0})).toEqual({right: '312px'});
    });
    it('moves below the route card on a phone, under the safe area', () => {
        expect(topBarStyle({leftWidth: 0, rightWidth: 0, cardHeight: 150})?.top).toBe('calc(0.5rem + env(safe-area-inset-top) + 158px)');
    });
    it('at 640 px with the route open the bar has room', () => {
        const l = L({route: 'open', viewportWidth: 640});
        const w = topBarWidth({leftWidth: l.leftWidth, rightWidth: l.rightWidth, viewportWidth: 640});
        expect(w).toBeGreaterThanOrEqual(190);
        expect(w).toBeLessThanOrEqual(640 - l.leftWidth);
    });
    it('route and group side by side only from 1100 px; both panels show and the bar keeps 200 px', () => {
        const l = L({route: 'open', top: 'group', sharing: true, viewportWidth: 1100});
        expect(l).toMatchObject({leftPanel: 'route', rightPanel: 'group'});
        expect(topBarWidth({leftWidth: l.leftWidth, rightWidth: l.rightWidth, viewportWidth: 1100})).toBeGreaterThanOrEqual(200);
        expect(sideBySide(true, 1100)).toBe(true);
    });
    it.each([1024, 640])('at %i px route + group: the route is minimised, only the group panel remains, the bar keeps 200 px', (w) => {
        expect(sideBySide(true, w)).toBe(false);
        const l = L({route: 'open', top: 'group', sharing: true, viewportWidth: w});
        expect(l).toMatchObject({leftPanel: null, rightPanel: 'group', leftWidth: 0, searchHidden: w === 640, layersOffset: 0});
        expect(topBarWidth({leftWidth: l.leftWidth, rightWidth: l.rightWidth, viewportWidth: w})).toBeGreaterThanOrEqual(200);
    });
    it('drops the search column while the search is hidden, so the status line gets the width', () => {
        expect(topBarGrid(true)).not.toContain('grid-cols');
        expect(topBarGrid(false)).toContain('300px');
    });
    it('keeps the search column while the search shows', () => {
        expect(L({route: 'none'}).searchHidden).toBe(false);
    });
});

describe('friendsPress', () => {
  it('closes an open window and opens a closed one, so the button never closes then reopens', () => {
    expect(friendsPress('group')).toBe('close')
    expect(friendsPress(null)).toBe('open')
    expect(friendsPress('route')).toBe('open')
  })
})

describe('the docked reports panel', () => {
    it('is a right panel with no modal: the toolbar moves out of it, like for the friends panel', () => {
        const l = L({top: 'account', dock: true});
        expect(l.rightPanel).toBe('reports');
        expect(l.modal).toBeNull();
        expect(l.rightWidth).toBe(420);
        expect(l.toolbarOffset).toBe(436);
        expect(l.toolbarCompact).toBe(true);
    });
    it('is only for the account window: any other top, or no dock, changes nothing', () => {
        expect(L({top: 'account'}).modal).toBe('account');
        expect(L({top: 'account'}).rightPanel).toBeNull();
        expect(L({top: 'day', dock: true}).rightPanel).toBeNull();
    });
    it('does not exist on a phone', () => {
        expect(chromeLayout({wide: false, top: 'account', route: 'none', sharing: false, dock: true}).rightWidth).toBe(0);
    });
    it('shrinks on a small laptop like the friends panel', () => {
        expect(L({top: 'account', dock: true, viewportWidth: 960}).rightWidth).toBe(420);
        expect(L({top: 'account', dock: true, viewportWidth: 640}).rightWidth).toBe(320);
        expect(L({top: 'account', dock: true, viewportWidth: 300}).rightWidth).toBe(284);
    });
});

describe('statusBelowCompass', () => {
    const below = (vw: number, o: Partial<ChromeInput> = {}, turned = true) =>
        statusBelowCompass(chromeLayout({...base, ...o, viewportWidth: vw}), {viewportWidth: vw, wide: o.wide ?? true, turned});
    const two: Partial<ChromeInput> = {top: 'group', sharing: true, route: 'open'};
    it('drops the line when the route panel leaves the compass over it', () => {
        expect(below(640, {route: 'open'})).toBe(true);
    });
    it('drops it beside the friends panel, where the search and a full-width line still show', () => {
        expect(chromeLayout({...base, top: 'group', sharing: true, viewportWidth: 987}).searchHidden).toBe(false);
        expect(below(987, {top: 'group', sharing: true})).toBe(true);
    });
    it('leaves it where there is room', () => {
        expect(below(640)).toBe(false);
        expect(below(1024)).toBe(false);
        expect(below(1024, {route: 'open'})).toBe(false);
    });
    it('drops it with both panels open, on wide screens too', () => {
        expect(below(1100, two)).toBe(true);
        expect(below(1280, two)).toBe(true);
    });
    it('never moves it while the map faces north, or on a phone', () => {
        expect(below(1280, two, false)).toBe(false);
        expect(below(375, {wide: false})).toBe(false);
    });
});
