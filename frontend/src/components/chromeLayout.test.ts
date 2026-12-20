import {describe, expect, it} from 'vitest'
import {chromeLayout, type ChromeInput} from './chromeLayout'

const base: ChromeInput = {wide: true, top: null, route: 'none', sharing: false};
const L = (o: Partial<ChromeInput>) => chromeLayout({...base, ...o});

describe('chromeLayout', () => {
    it('is empty on a wide screen with nothing open', () => {
        expect(L({})).toEqual({leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: false, bottomBar: false, layersOffset: 0, toolbarOffset: 0});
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
            expect(chromeLayout({wide: false, top, route: 'open', sharing: true})).toEqual({leftPanel: null, rightPanel: null, modal: null, popover: null, searchHidden: false, bottomBar: false, layersOffset: 0, toolbarOffset: 0});
        }
        expect(chromeLayout({wide: false, top: null, route: 'none', sharing: false}).bottomBar).toBe(true);
        expect(chromeLayout({wide: false, top: null, route: 'min', sharing: false}).bottomBar).toBe(true);
        expect(chromeLayout({wide: false, top: 'account', route: 'none', sharing: false}).bottomBar).toBe(true);
    });
});
