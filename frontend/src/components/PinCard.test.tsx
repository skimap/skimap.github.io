import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import PinCard, {PinActions, PinBody, initialFromLink, type PinBodyProps} from './PinCard'
import {useBackClose} from './useBackClose'
import {LangProvider, STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const shared: PinBodyProps = {
    lang: 'en', editable: false, label: 'Hütte', time: '12:30',
    onLabel: noop, onTime: noop, onRouteHere: noop, onShare: noop, onClose: noop,
};
const html = (over: Partial<PinBodyProps> = {}) => renderToStaticMarkup(<PinBody {...shared} {...over}/>);
const actions = (over: Partial<PinBodyProps> = {}) => renderToStaticMarkup(<PinActions {...shared} {...over}/>);
const card = (over: Partial<PinBodyProps> = {}) => renderToStaticMarkup(<LangProvider><PinCard open {...shared} {...over}/></LangProvider>);

describe('PinBody (a shared pin)', () => {
    it('shows the label and the time as text, with Route here as the one action and the sheet X as the only close', () => {
        const h = html();
        expect(h).toContain('Hütte');
        expect(h).toContain('12:30');
        expect(h).not.toContain('<input');
        vi.stubGlobal('navigator', {language: 'en'});
        const c = card();
        expect(c).toContain('Route here');
        expect(c).not.toContain('Share pin');
        expect(c.match(/>Close</g) ?? []).toHaveLength(0);
        expect(c.match(/aria-label="Close"/g)).toHaveLength(1);
        vi.unstubAllGlobals();
    });
    it('makes Route here the primary action', () => {
        expect(actions()).toMatch(/bg-accent[^>]*>Route here</);
    });
    it('renders a label with markup escaped', () => {
        const h = html({label: '<script>alert(1)</script>'});
        expect(h).toContain('&lt;script&gt;');
        expect(h).not.toContain('<script>');
    });
    it('shows only the label without a time', () => {
        const h = html({time: null});
        expect(h).toContain('Hütte');
        expect(h).not.toContain('12:30');
    });
    it('speaks Hungarian', () => {
        expect(actions({lang: 'hu'})).toContain(STRINGS.hu['pin.routeHere']);
    });
});

describe('PinBody (a dropped pin)', () => {
    it('has a label input limited to 60, a time input and Share pin', () => {
        const h = html({editable: true, label: '', time: ''});
        expect(h).toContain('maxLength="60"');
        expect(h).toContain('type="time"');
        expect(actions({editable: true})).toContain('Share pin');
        expect(h).toContain('Name');
        expect(h).toContain('Time');
    });
    it('keeps a typed label in the input, escaped', () => {
        const h = html({editable: true, label: '"><b>x'});
        expect(h).not.toContain('<b>x');
    });
});

describe('initialFromLink', () => {
    it('opens a pin with its place, label and time', () => {
        expect(initialFromLink({kind: 'pin', at: [47.2, 12.69], label: 'Hütte', time: '12:30'}))
            .toEqual({pin: {at: [47.2, 12.69], label: 'Hütte', time: '12:30'}});
    });
    it('opens a route with from, to and mode', () => {
        expect(initialFromLink({kind: 'route', from: [47.2, 12.69], to: [47.21, 12.7], mode: 'blue', noLifts: true}))
            .toEqual({route: {from: [47.2, 12.69], to: [47.21, 12.7], mode: 'blue', noLifts: true}});
    });
    it('opens nothing without a link', () => {
        expect(initialFromLink(null)).toEqual({});
    });
});

describe('PinCard', () => {
    it('closes on the back button while open, like every other sheet', () => {
        const onClose = vi.fn();
        const props = {editable: false, label: 'x', time: null, onLabel: noop, onTime: noop, onRouteHere: noop, onShare: noop, onClose};
        renderToStaticMarkup(<PinCard open {...props}/>);
        expect(useBackClose).toHaveBeenLastCalledWith(true, onClose);
        renderToStaticMarkup(<PinCard open={false} {...props}/>);
        expect(useBackClose).toHaveBeenLastCalledWith(false, onClose);
    });
});

describe('PinBody meet here', () => {
    it('shows Meet here for dropped and shared pins when given', () => {
        for (const editable of [true, false]) {
            expect(actions({editable, onMeetHere: noop})).toContain('Meet here');
            expect(actions({editable})).not.toContain('Meet here');
        }
    });
    it('speaks Hungarian', () => {
        expect(actions({lang: 'hu', onMeetHere: noop})).toContain('Találkozó itt');
    });
});

it('a route link opens with its stops and avoided places', () => {
    const route = {from: [47, 12] as [number, number], to: [47.1, 12.1] as [number, number], mode: 'blue' as const, noLifts: false};
    const more = {stops: [[47.05, 12.05] as [number, number]], pauses: [45], avoided: [{at: [47.02, 12.02] as [number, number], kind: 'lift' as const}]};
    expect(initialFromLink({kind: 'route', ...route, ...more})).toEqual({route: {...route, ...more}});
    expect(initialFromLink({kind: 'route', ...route})).toEqual({route});
});
