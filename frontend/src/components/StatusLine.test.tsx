import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import StatusLine, {InviteChip, pickStatus, SpokenLine, ToastText, UpdateChip} from './StatusLine'
import {format, STRINGS} from '../i18n'
import GroupChip from './GroupChip'
import OfflineChip from './OfflineChip'
import ShownDayChip from './ShownDayChip'
import {LangProvider} from '../i18n'

const none = {toast: null, meet: false, invite: false, group: false, offline: false};

describe('pickStatus', () => {
    it('puts toast over everything', () => {
        expect(pickStatus({...none, toast: {key: 'share.done'}, meet: true, invite: true, group: true, offline: true})).toEqual({kind: 'toast', key: 'share.done'});
    });
    it('orders meet, invite, group, offline', () => {
        expect(pickStatus({...none, meet: true, invite: true})).toEqual({kind: 'meet'});
        expect(pickStatus({...none, invite: true, group: true})).toEqual({kind: 'invite'});
        expect(pickStatus({...none, group: true, offline: true})).toEqual({kind: 'group'});
        expect(pickStatus({...none, offline: true})).toEqual({kind: 'offline'});
    });
    it('offers a new version under a meeting point and an invite, over the rest', () => {
        expect(pickStatus({...none, update: true, invite: true})).toEqual({kind: 'invite'});
        expect(pickStatus({...none, update: true, meet: true})).toEqual({kind: 'meet'});
        expect(pickStatus({...none, update: true, group: true, day: true, resort: true, offline: true, unsaved: true})).toEqual({kind: 'update'});
    });
    it('carries the toast variables', () => {
        expect(pickStatus({...none, toast: {key: 'area.showing', vars: {resort: 'Kaprun'}}})).toEqual({kind: 'toast', key: 'area.showing', vars: {resort: 'Kaprun'}});
    });
    it('says the picked ski area under a shown day and over being offline', () => {
        const s = {toast: null, meet: false, invite: false, group: false, offline: true, resort: true};
        expect(pickStatus(s)).toEqual({kind: 'resort'});
        expect(pickStatus({...s, day: true})).toEqual({kind: 'day'});
    });
    it('says the area that only the zoom brought up last of all', () => {
        expect(pickStatus({...none, zoomed: true})).toEqual({kind: 'resort'});
        expect(pickStatus({...none, zoomed: true, offline: true})).toEqual({kind: 'offline'});
        expect(pickStatus({...none, zoomed: true, group: true})).toEqual({kind: 'group'});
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
    it('wraps instead of truncating, and closes at a tap', () => {
        const h = renderToStaticMarkup(<ToastText text="hosszú üzenet"/>);
        expect(h).toContain('<button');
        expect(h).toContain('line-clamp-3');
        expect(h).not.toContain('truncate');
    });
});

describe('UpdateChip', () => {
    it('is one large button that says what it does', () => {
        const h = renderToStaticMarkup(<LangProvider><UpdateChip onClick={() => {}}/></LangProvider>);
        expect(h.match(/<button/g)).toHaveLength(1);
        expect(h).toContain('min-h-[44px]');
        expect(h).toContain(STRINGS.en['app.newVersion']);
        expect(h).toContain(STRINGS.en['app.update']);
    });
});

describe('SpokenLine', () => {
    it('is on the page before there is anything to say', () => {
        expect(renderToStaticMarkup(<SpokenLine text=""/>)).toContain('role="status"');
    });
});

describe('offline over a place that is not saved', () => {
    it('comes before the name of the ski area, elsewhere after it', () => {
        expect(pickStatus({...none, resort: true, offline: true, unsaved: true})).toEqual({kind: 'offline'});
        expect(pickStatus({...none, resort: true, offline: true})).toEqual({kind: 'resort'});
        expect(pickStatus({...none, resort: true, offline: false, unsaved: true})).toEqual({kind: 'resort'});
    });
});

describe('ToastText with a long resort name', () => {
    it('clamps to three lines and breaks long words', () => {
        const h = renderToStaticMarkup(<ToastText text={format('Showing {resort}', {resort: 'Sankt Johann im Pongau-Wagrain-Kleinarl-Flachau-Zauchensee'})}/>);
        expect(h).toContain('line-clamp-3 break-words');
    });
});

describe('chips wrap instead of truncating (large text)', () => {
    const wraps = (h: string) => {
        expect(h).toContain('line-clamp-2 break-words');
        expect(h).not.toContain('truncate');
    };
    it('invite chip', () => wraps(renderToStaticMarkup(<InviteChip label="Csatlakozás" onClick={() => {}}/>)));
    it('group chip', () => wraps(renderToStaticMarkup(<GroupChip status="sharing" count={2} noPosition={true} onClick={() => {}}/>)));
    it('offline chip', () => wraps(renderToStaticMarkup(<OfflineChip onClick={() => {}}/>)));
});

describe('the shown day in the status line', () => {
    it('comes after the group and before offline', () => {
        expect(pickStatus({...none, day: true, offline: true})).toEqual({kind: 'day'});
        expect(pickStatus({...none, day: true, group: true})).toEqual({kind: 'group'});
    });
    it('the chip says the day and has a labelled clear button', () => {
        const h = renderToStaticMarkup(<LangProvider><ShownDayChip label="2026-01-10 · Kaprun" onClear={() => {}}/></LangProvider>);
        expect(h).toContain('2026-01-10 · Kaprun');
        expect(h).toContain('aria-label="Remove this ski day from the map view"');
        expect(h).toContain('data-testid="shown-day-chip"');
    });
    const chip = (from: 'days' | 'reports') => renderToStaticMarkup(<LangProvider><ShownDayChip label="2026-01-10 · Kaprun" from={from} onBack={() => {}} onClear={() => {}}/></LangProvider>);
    it('has a text button back to where the day came from, before the clear button', () => {
        const days = chip('days'), reports = chip('reports');
        expect(days).toContain('data-testid="shown-day-back"');
        expect(days).toContain('>Your days<');
        expect(reports).toContain('>Reports<');
        expect(reports).not.toContain('>Your days<');
        expect(days.indexOf('shown-day-back')).toBeLessThan(days.indexOf('aria-label="Remove this ski day from the map view"'));
        expect(days).toMatch(/data-testid="shown-day-back"[^>]*class="[^"]*min-h-\[44px\]/);
    });
    it('brings the card of an own day back with a whole touch target, and has none for a reported track', () => {
        const own = renderToStaticMarkup(<LangProvider><ShownDayChip label="Kaprun" onOpen={() => {}} onClear={() => {}}/></LangProvider>);
        expect(own).toMatch(/data-testid="shown-day-open"[^>]*class="[^"]*min-h-\[44px\]/);
        expect(chip('reports')).not.toContain('shown-day-open');
    });
    it('says the same in Hungarian', () => {
        expect(STRINGS.hu['day.backDays']).toBe('Napjaim');
        expect(STRINGS.hu['day.backReports']).toBe('Jelentések');
    });
});
