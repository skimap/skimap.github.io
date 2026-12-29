import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import SunPanel, {dayOptions} from './SunPanel'
import type {SunModel} from './useSun'
import type {Forecast} from '../sun/forecast'
import {createSlotStore} from '../sun/slot'
import {LangProvider} from '../i18n'
import panelSource from './SunPanel.tsx?raw'
import sheetSource from './SunSheet.tsx?raw'

const RESORT = {name: 'Kreischberg', lat: 47.2, lon: 14.2, elev: 1500, tz: 'Europe/Budapest', trees: false,
    bbox: [0, 0, 1, 1], spacing: 20, samples: 2, offset: 0, length: 0} as unknown as NonNullable<SunModel['resort']>;
const FORECAST: Forecast = {fetchedAt: 0, hours: [{t: '2026-01-15T09:00', temp: -4, cloud: 10, snow: 0}]};

const model = (o: Partial<SunModel> = {}): SunModel => ({
    available: true, resort: RESORT, block: {} as SunModel['block'], status: 'ready', slot: createSlotStore({ymd: '2026-01-15', minutes: 570}),
    setSlot: () => {}, now: () => {}, forecast: FORECAST, source: 'network', ageMs: 0, edge: null, selectEdge: () => {},
    ...o,
});
const html = (m: SunModel, covered = false) => renderToStaticMarkup(
    <LangProvider><SunPanel model={m} covered={covered} lang="en" onHeight={() => {}}/></LangProvider>);

beforeEach(() => { vi.useFakeTimers({toFake: ['Date']}); vi.setSystemTime(new Date('2026-01-15T10:00:00Z')); });
afterEach(() => vi.useRealTimers());

describe('dayOptions', () => {
    it('is today, tomorrow and the weekday of the day after in full', () => {
        const d = dayOptions('2026-12-11', 'en'); // a Friday
        expect(d.map(x => x.ymd)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
        expect(d.map(x => x.label)).toEqual(['Today', 'Tomorrow', 'Sunday']);
    });
    it('names the weekday in Hungarian, capitalised', () => {
        expect(dayOptions('2026-12-11', 'hu').map(x => x.label)).toEqual(['Ma', 'Holnap', 'Vasárnap']);
    });
});

describe('SunPanel weather line', () => {
    it('writes the fresh snow with a decimal comma in Hungarian and a point in English', () => {
        const hours = Array.from({length: 24}, (_, i) => new Date(Date.UTC(2026, 0, 14, 10 + i)).toISOString().slice(0, 16))
            .map((t, i) => ({t, temp: -4, cloud: 10, snow: i ? 1 : 1.4}));
        const m = model({forecast: {fetchedAt: 0, hours}});
        const text = (lang: 'hu' | 'en') => renderToStaticMarkup(<LangProvider><SunPanel model={m} covered={false} lang={lang} onHeight={() => {}}/></LangProvider>);
        expect(text('hu')).toContain('24,4 cm');
        expect(text('en')).toContain('24.4 cm');
    });
});

describe('SunPanel mark of our own weather server', () => {
    const own = {...FORECAST, own: true};
    it('is there only for a forecast that our server made', () => {
        expect(html(model({forecast: own}))).toContain('aria-label="From our own weather server, with Open-Meteo data"');
        expect(html(model())).not.toContain('own-weather');
    });
    it('stands right after the last word and cannot be parted from it', () => {
        expect(html(model({forecast: own}))).toMatch(/<span class="whitespace-nowrap">sun <button[^>]*data-testid="own-weather"/);
    });
    it('is not there without a forecast for the hour', () => {
        expect(html(model({forecast: own, source: 'none'}))).not.toContain('own-weather');
        expect(html(model({forecast: {...own, hours: []}}))).not.toContain('own-weather');
    });
});

describe('SunPanel at night, after "Now"', () => {
    const NIGHT: Forecast = {fetchedAt: 0, hours: [{t: '2026-01-15T22:00', temp: -9, cloud: 10, snow: 0}]};
    const night = html(model({slot: createSlotStore({ymd: '2026-01-15', minutes: 1364}), forecast: NIGHT}));
    it('shows the current time and its weather', () => {
        expect(night).toContain('>22:44<');
        expect(night).toContain('−9 °C · 10% cloud');
    });
    it('has a moon and no word about good light', () => {
        expect(night).toContain('data-testid="moon"');
        expect(night).not.toContain('good light');
        expect(html(model())).not.toContain('data-testid="moon"');
    });
});

describe('SunPanel day control', () => {
    it('truncates rather than widening the panel', () => {
        const h = html(model());
        expect(h).toContain('auto-cols-[minmax(0,auto)]');
        expect(h).toContain('truncate');
    });
});

describe('SunPanel', () => {
    it('has a slider with the model value and the day range', () => {
        const h = html(model());
        expect(h).toContain('data-testid="sun-slider"');
        expect(h).toMatch(/type="range"/);
        expect(h).toContain('min="480"');
        expect(h).toContain('max="1020"');
        expect(h).toContain('step="any"');
        expect(h).toContain('value="570"');
        expect(h).toContain('aria-label="Time"');
    });
    it('shows the time as H:MM', () => {
        expect(html(model())).toContain('9:30');
    });
    it('marks only the model day as pressed', () => {
        const h = html(model({slot: createSlotStore({ymd: '2026-01-16', minutes: 570})}));
        expect(h.match(/aria-checked="true"/g)).toHaveLength(1);
        expect(h.match(/aria-checked="false"/g)).toHaveLength(2);
        expect(h).toMatch(/aria-checked="true"[^>]*><span data-mark[^>]*><\/span><span[^>]*>Tomorrow/);
        expect(h).toContain('>Today<');
        expect(h).toContain('>Saturday<');
    });
    it('has 44 px touch targets', () => {
        const h = html(model());
        for (const id of ['sun-slider', 'sun-now']) {
            expect(h).toMatch(new RegExp(`data-testid="${id}"[^>]*min-h-11|min-h-11[^>]*data-testid="${id}"`));
        }
        const days = h.slice(h.indexOf('data-testid="sun-days"'));
        expect(days.match(/min-h-\[44px\]/g)!.length).toBeGreaterThanOrEqual(3);
        expect(h).toContain('>Now<');
    });
    it('says there is no forecast without one', () => {
        expect(html(model({forecast: null, source: 'none'}))).toContain('No forecast: showing where the sun would be');
    });
    it('says how old an offline forecast is', () => {
        expect(html(model({source: 'cache-offline', ageMs: 3 * 3600_000}))).toContain('forecast from 3 h ago');
        expect(html(model({source: 'cache-offline', ageMs: 49 * 3600_000}))).toContain('forecast from 2 days ago');
    });
    it('shows the weather at the slider time', () => {
        const h = html(model());
        expect(h).not.toContain('Clear');
        expect(h).toContain('10% cloud');
        expect(h).toContain('−4 °C');
    });
    it('allows the weather line two lines and keeps the full text in a title', () => {
        const h = html(model());
        expect(h).toMatch(/<span[^>]*line-clamp-2[^>]*title="−4 °C/);
        expect(h.slice(0, h.indexOf('sun-now'))).not.toContain('truncate');
    });
    it('gives the slider a readable value text', () => {
        expect(html(model())).toContain('aria-valuetext="9:30"');
    });
    it('has the days as a segmented radiogroup on the shared surface', () => {
        const h = html(model());
        expect(h).toContain('role="radiogroup"');
        expect(h).toContain('bg-surface');
        expect(h).toContain('rounded-t-sheet');
    });
    it('renders nothing when covered or unavailable', () => {
        expect(html(model(), true)).toBe('');
        expect(html(model({available: false}))).toBe('');
    });
    it('shows the no-data and loading lines instead of the controls', () => {
        const none = html(model({status: 'nodata', resort: null, block: null}));
        expect(none).toContain('No sun data for this area yet');
        expect(none).not.toContain('sun-slider');
        expect(html(model({status: 'loading', block: null}))).toContain('Loading sun data…');
    });
    it('never injects html', () => {
        expect(panelSource).not.toContain('dangerouslySetInnerHTML');
        expect(sheetSource).not.toContain('dangerouslySetInnerHTML');
    });
});

describe('SunPanel, an area with weather but no sun data yet', () => {
    it('says the sun data is coming and still shows the weather and the time controls', () => {
        const h = html(model({status: 'nosun', block: null}));
        expect(h).toContain('Sun data for this area is coming soon.');
        expect(h).toContain('data-testid="sun-slider"');
        expect(h).toContain('°');
    });
    it('has the Hungarian line', async () => {
        const {STRINGS} = await import('../i18n');
        expect(STRINGS.hu['sun.soon']).toBe('A napadatok ehhez a területhez hamarosan érkeznek.');
    });
});

