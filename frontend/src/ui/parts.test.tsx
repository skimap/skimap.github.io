import { describe, it, expect } from 'vitest';
import type {ComponentType} from 'react'
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, IconButton, buttonClass } from './Button';
import { Segmented } from './Segmented';
import { SwitchRow } from './SwitchRow';
import { StatTile, SWATCH_RING } from './StatTile';
import { ListGroup, ListRow } from './List';
import { fieldClass } from './field';
import * as icons from './icons';

describe('shared parts', () => {
    it('buttonClass has the accent fill and a focus ring', () => {
        const c = buttonClass('primary');
        expect(c).toContain('bg-accent');
        expect(c).toContain('focus-visible:outline');
        expect(buttonClass('primary', { full: true })).toContain('min-h-[50px]');
    });
    it('Button defaults to type=button', () => {
        expect(renderToStaticMarkup(<Button>Go</Button>)).toContain('type="button"');
    });
    it('Segmented marks exactly the selected option', () => {
        const html = renderToStaticMarkup(
            <Segmented label="L" value="b" onChange={() => {}} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]} />,
        );
        expect(html).toContain('role="radiogroup"');
        expect(html.match(/role="radio"/g)).toHaveLength(3);
        expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
        expect(html).toMatch(/aria-checked="true"[^>]*><span data-mark[^>]*><\/span><span[^>]*>B</);
    });
    it('SwitchRow exposes switch state', () => {
        const html = renderToStaticMarkup(<SwitchRow label="x" checked onChange={() => {}} />);
        expect(html).toContain('role="switch"');
        expect(html).toContain('aria-checked="true"');
    });
    it('StatTile value is tabular', () => {
        expect(renderToStaticMarkup(<StatTile label="Len" value="12.5" unit="km" />)).toMatch(/tabular-nums[^>]*>12\.5/);
    });
    it('ListRow value wraps and right-aligns instead of truncating (large text)', () => {
        const h = renderToStaticMarkup(<ListRow title="a" value="Nincs mentve" />);
        expect(h).toContain('break-words text-right');
        expect(h).not.toContain('truncate');
    });
    it('ListRow title breaks long words instead of running into the value', () => {
        const h = renderToStaticMarkup(<ListRow title="Síelés barátokkal" value="Megosztva" />);
        expect(h).toMatch(/flex-1 min-w-0 break-words[^"]*">Síelés barátokkal/);
    });
    it('ListRow is a button only with onClick', () => {
        expect(renderToStaticMarkup(<ListRow title="a" onClick={() => {}} />)).toContain('<button');
        expect(renderToStaticMarkup(<ListGroup label="g"><ListRow title="a" /></ListGroup>)).not.toContain('<button');
    });
    it('IconButton is labelled', () => {
        expect(renderToStaticMarkup(<IconButton label="Close">x</IconButton>)).toContain('aria-label="Close"');
    });
    it('icons are hidden from assistive tech', () => {
        for (const [name, icon] of Object.entries(icons)) {
            const Icon = icon as ComponentType<{sky: 'rain'}>; // the one of the weather needs to know which
            expect(renderToStaticMarkup(<Icon sky="rain" />), name).toContain('aria-hidden="true"');
        }
        expect(Object.keys(icons)).toHaveLength(60);
    });
    it('unselected segment and switch have pressed states', () => {
        const seg = renderToStaticMarkup(<Segmented label="L" value="a" onChange={() => {}} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
        expect(seg).toMatch(/aria-checked="false"[^>]*class="press-in /);
        expect(renderToStaticMarkup(<SwitchRow label="x" checked={false} onChange={() => {}} />)).toMatch(/class="[^"]*\bswitch\b/);
    });
    it('a truncating Segmented never widens past its container', () => {
        const seg = renderToStaticMarkup(<Segmented truncate label="L" value="a" onChange={() => {}} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
        expect(seg).toContain('auto-cols-[minmax(0,auto)]');
        expect(seg).not.toContain('min-content');
        expect(seg).toContain('truncate');
    });
    it('segments are equal-width grid columns that widen only for their label', () => {
        const seg = renderToStaticMarkup(<Segmented label="L" value="a" onChange={() => {}} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
        const group = seg.match(/<div[^>]*role="radiogroup"[^>]*class="([^"]*)"/)?.[1] ?? seg.match(/class="([^"]*)"[^>]*role="radiogroup"/)![1];
        expect(group).toContain('grid');
        expect(group).toContain('grid-flow-col');
        expect(group).toContain('auto-cols-[minmax(min-content,1fr)]');
        expect(seg).toContain('[overflow-wrap:break-word]');
        expect(seg).not.toContain('anywhere');
        expect(seg).not.toContain('flex-auto');
        expect(seg).toContain('min-h-[44px]');
    });
    it('switch off track is visible', () => {
        expect(renderToStaticMarkup(<SwitchRow label="x" checked={false} onChange={() => {}} />)).toContain('bg-field-border');
    });
    it('IconButton has exactly one text colour per case', () => {
        const colours = (h: string) => h.match(/class="([^"]*)"/)![1].split(' ').filter((c) => c.startsWith('text-'));
        const r = (variant: 'sheet' | 'map', pressed: boolean) =>
            colours(renderToStaticMarkup(<IconButton label="x" variant={variant} pressed={pressed}>i</IconButton>));
        expect(r('sheet', false)).toEqual(['text-ink-2']);
        expect(r('map', false)).toEqual(['text-ink']);
        expect(r('sheet', true)).toEqual(['text-accent-text']);
        expect(r('map', true)).toEqual(['text-accent-text']);
    });
    it('button text colours use the on-accent and on-danger tokens', () => {
        expect(buttonClass('primary')).toContain('text-on-accent');
        expect(buttonClass('destructive-confirm')).toContain('text-on-danger');
        expect(buttonClass('primary')).not.toContain('text-on-live');
    });
    it('ListRow testId and long value handling', () => {
        const html = renderToStaticMarkup(<ListRow title="a" value="v" testId="row-a" />);
        expect(html).toContain('data-testid="row-a"');
        expect(html).toContain('max-w-[40%]');
    });
    it('StatTile swatch is an inline background', () => {
        expect(renderToStaticMarkup(<StatTile label="a" value="1" swatch="#123456" />)).toMatch(/style="background:[^"]*#123456/);
    });
    it('a StatTile sample has a thin ring, so black shows on the dark cards', () => {
        expect(SWATCH_RING).toBe('shadow-[0_0_0_1px_var(--field-border)]');
        expect(renderToStaticMarkup(<StatTile label="a" value="1" swatch="#000000" />)).toContain(SWATCH_RING);
        expect(renderToStaticMarkup(<StatTile label="a" value="1" />)).not.toContain(SWATCH_RING);
    });
    it('field is 16px at least and follows the text scale', () => {
        expect(fieldClass).toContain('text-[length:max(16px,calc(var(--ts)*16px))]');
        expect(fieldClass).not.toContain('text-[16px]');
    });
});
