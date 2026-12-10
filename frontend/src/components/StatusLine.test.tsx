import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import StatusLine, {pickStatus, ToastText} from './StatusLine'

const none = {toast: null, meet: false, invite: false, group: false, offline: false};

describe('pickStatus', () => {
    it('puts toast over everything', () => {
        expect(pickStatus({...none, toast: 'share.done', meet: true, invite: true, group: true, offline: true})).toEqual({kind: 'toast', key: 'share.done'});
    });
    it('orders meet, invite, group, offline', () => {
        expect(pickStatus({...none, meet: true, invite: true})).toEqual({kind: 'meet'});
        expect(pickStatus({...none, invite: true, group: true})).toEqual({kind: 'invite'});
        expect(pickStatus({...none, group: true, offline: true})).toEqual({kind: 'group'});
        expect(pickStatus({...none, offline: true})).toEqual({kind: 'offline'});
    });
    it('is null when nothing is going on', () => {
        expect(pickStatus(none)).toBeNull();
    });
});

describe('StatusLine', () => {
    it('renders nothing for null', () => {
        expect(renderToStaticMarkup(<StatusLine item={null}>x</StatusLine>)).toBe('');
    });
    it('has no hard-coded offset and keeps clear of the controls', () => {
        const h = renderToStaticMarkup(<StatusLine item={{kind: 'offline'}}>x</StatusLine>);
        expect(h).not.toContain('top-[calc(');
        expect(h).toContain('calc(100%-56px)');
        expect(h).toContain('min-h-[44px]');
    });
});

describe('ToastText', () => {
    it('wraps to two lines instead of truncating', () => {
        const h = renderToStaticMarkup(<ToastText text="hosszú üzenet"/>);
        expect(h).toContain('role="status"');
        expect(h).toContain('line-clamp-2');
        expect(h).not.toContain('truncate');
    });
});
