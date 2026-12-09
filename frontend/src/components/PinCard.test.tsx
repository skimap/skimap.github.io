import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import PinCard, {PinBody, initialFromLink, type PinBodyProps} from './PinCard'
import {useBackClose} from './useBackClose'
import {STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const shared: PinBodyProps = {
    lang: 'en', editable: false, label: 'Hütte', time: '12:30',
    onLabel: noop, onTime: noop, onRouteFromMe: noop, onShare: noop, onClose: noop,
};
const html = (over: Partial<PinBodyProps> = {}) => renderToStaticMarkup(<PinBody {...shared} {...over}/>);

describe('PinBody (a shared pin)', () => {
    it('shows the label and the time as text with Route from me and Close', () => {
        const h = html();
        expect(h).toContain('Hütte');
        expect(h).toContain('12:30');
        expect(h).toContain('Route from me');
        expect(h).toContain('Close');
        expect(h).not.toContain('<input');
        expect(h).not.toContain('Share pin');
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
        const h = html({lang: 'hu'});
        expect(h).toContain(STRINGS.hu['pin.routeFromMe']);
        expect(h).toContain(STRINGS.hu['pin.close']);
    });
});

describe('PinBody (a dropped pin)', () => {
    it('has a label input limited to 60, a time input and Share pin', () => {
        const h = html({editable: true, label: '', time: ''});
        expect(h).toContain('maxLength="60"');
        expect(h).toContain('type="time"');
        expect(h).toContain('Share pin');
        expect(h).toContain('Label');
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
        const props = {editable: false, label: 'x', time: null, onLabel: noop, onTime: noop, onRouteFromMe: noop, onShare: noop, onClose};
        renderToStaticMarkup(<PinCard open {...props}/>);
        expect(useBackClose).toHaveBeenLastCalledWith(true, onClose);
        renderToStaticMarkup(<PinCard open={false} {...props}/>);
        expect(useBackClose).toHaveBeenLastCalledWith(false, onClose);
    });
});

describe('PinBody meet here', () => {
    it('shows Meet here for dropped and shared pins when given', () => {
        for (const editable of [true, false]) {
            expect(html({editable, onMeetHere: noop})).toContain('Meet here');
            expect(html({editable})).not.toContain('Meet here');
        }
    });
    it('speaks Hungarian', () => {
        expect(html({lang: 'hu', onMeetHere: noop})).toContain('Találkozó itt');
    });
});
