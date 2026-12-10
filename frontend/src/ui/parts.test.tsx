import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, IconButton, buttonClass } from './Button';
import { Segmented } from './Segmented';
import { SwitchRow } from './SwitchRow';
import { StatTile } from './StatTile';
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
        expect(html).toMatch(/aria-checked="true"[^>]*>B</);
    });
    it('SwitchRow exposes switch state', () => {
        const html = renderToStaticMarkup(<SwitchRow label="x" checked onChange={() => {}} />);
        expect(html).toContain('role="switch"');
        expect(html).toContain('aria-checked="true"');
    });
    it('StatTile value is tabular', () => {
        expect(renderToStaticMarkup(<StatTile label="Len" value="12.5" unit="km" />)).toMatch(/tabular-nums[^>]*>12\.5/);
    });
    it('ListRow is a button only with onClick', () => {
        expect(renderToStaticMarkup(<ListRow title="a" onClick={() => {}} />)).toContain('<button');
        expect(renderToStaticMarkup(<ListGroup label="g"><ListRow title="a" /></ListGroup>)).not.toContain('<button');
    });
    it('IconButton is labelled', () => {
        expect(renderToStaticMarkup(<IconButton label="Close">x</IconButton>)).toContain('aria-label="Close"');
    });
    it('icons are hidden from assistive tech', () => {
        for (const [name, Icon] of Object.entries(icons)) {
            expect(renderToStaticMarkup(<Icon />), name).toContain('aria-hidden="true"');
        }
        expect(Object.keys(icons)).toHaveLength(13);
    });
    it('field is 16px', () => {
        expect(fieldClass).toContain('text-[16px]');
    });
});
