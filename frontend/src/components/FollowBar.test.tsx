import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {ReactElement, ReactNode} from 'react'
import FollowBar from './FollowBar'
import {STRINGS} from '../i18n'
import type {BarInfo} from '../route/follow'
import type {Step} from '../route/graph'

// English, whatever the language the app starts in.
vi.mock('../i18n', async orig => ({
    ...await orig<typeof import('../i18n')>(),
    useLang: () => ({lang: 'en', t: (k: keyof typeof STRINGS.en) => STRINGS.en[k]}),
}));

const step = (over: Partial<Step>): Step => ({
    kind: 'ski', name: 'Hausberg', time: 300, grade: 32, coords: [[12, 47], [12, 47.01]], startOffset: 0, est: false, run: -1, runGrade: null, ...over,
});
const info = (over: Partial<BarInfo> = {}): BarInfo => ({
    step: step({}), next: step({kind: 'lift', name: 'Gamsleiten', grade: null}), stop: null, distLeft: 840, timeLeft: 540, rest: null, waiting: false, arrived: false, ...over,
});
const noop = () => {};
const html = (i: BarInfo | null, over: {noWay?: boolean} = {}) => renderToStaticMarkup(
    <FollowBar info={i} noWay={over.noWay ?? false} onOpen={noop} onStop={noop}/>);
const en = STRINGS.en;

describe('FollowBar', () => {
    it('shows a ski step: arrow down, name, distance left, grade, time, and the next step', () => {
        const h = html(info());
        expect(h).toContain('data-kind="ski"');
        expect(h).toContain('Hausberg');
        expect(h).toContain('840 m');
        expect(h).toContain('32%');
        expect(h).toContain('9 min');
        expect(h).toContain('then: Gamsleiten');
    });
    it('marks an estimated grade with ≈ and writes long distances in km', () => {
        const h = html(info({step: step({est: true}), distLeft: 1240}));
        expect(h).toContain('1.2 km');
        expect(h).toContain('≈32%');
    });
    it('shows a lift step without a grade', () => {
        const h = html(info({step: step({kind: 'lift', name: 'Gamsleiten', grade: 12}), next: step({})}));
        expect(h).toContain('data-kind="lift"');
        expect(h).toContain('Gamsleiten');
        expect(h).not.toContain('12%');
        expect(h).toContain('then: Hausberg');
    });
    it('shows a walk step as "Walk to" the next step', () => {
        const h = html(info({step: step({kind: 'walk', name: null, grade: null}), next: step({kind: 'lift', name: 'Gamsleiten'})}));
        expect(h).toContain('data-kind="walk"');
        expect(h).toContain('Walk to Gamsleiten');
    });
    it('looks one step further on line 2 while walking, and says Arrive on a last walk', () => {
        const walk = step({kind: 'walk', name: null, grade: null});
        const lift = step({kind: 'lift', name: 'Gamsleiten'});
        const next = renderToStaticMarkup(<FollowBar info={info({step: walk, next: lift})} after={step({name: 'Hausberg'})} noWay={false} onOpen={noop} onStop={noop}/>);
        expect(next).toContain('Walk to Gamsleiten');
        expect(next).toContain('then: Hausberg');
        expect(next).not.toContain('then: Gamsleiten');
        const toLast = renderToStaticMarkup(<FollowBar info={info({step: walk, next: lift})} noWay={false} onOpen={noop} onStop={noop}/>);
        expect(toLast).toContain('then: arrive');
        const last = html(info({step: walk, next: null}));
        expect(last).toContain('>Arrive<');
        expect(last).not.toContain('Walk to arrive');
        expect(last).not.toContain('then:');
    });
    it('says "then: Walk to X" when the upcoming step is a walk, and "then: arrive" when that walk is last', () => {
        const walk = step({kind: 'walk', name: null, grade: null});
        const h = renderToStaticMarkup(<FollowBar info={info({next: walk})} after={step({kind: 'lift', name: 'Gamsleiten'})} noWay={false} onOpen={noop} onStop={noop}/>);
        expect(h).toContain('then: Walk to Gamsleiten');
        expect(html(info({next: walk}))).toContain('then: arrive');
    });
    it('keeps the name on line 1 with the distance, and puts grade and time on line 2', () => {
        const h = html(info());
        const line1 = h.slice(0, h.indexOf('then: '));
        expect(line1).toContain('Hausberg');
        expect(line1).toContain('840 m');
        expect(line1).not.toContain('9 min');
        expect(line1).not.toContain('32%');
        const line2 = h.slice(h.indexOf('then: '));
        expect(line2).toContain('9 min');
        expect(line2).toContain('32%');
        expect(line2.indexOf('9 min')).toBeLessThan(line2.indexOf('aria-label'));
    });
    it('says "then: arrive" on the last step', () => {
        expect(html(info({next: null}))).toContain('then: arrive');
    });
    it('during a break says until when, how long that is and what comes next, also without a position', () => {
        const rest = {left: 31 * 60 + 5, until: new Date(2026, 11, 7, 12, 58).getTime()};
        for (const waiting of [false, true]) {
            const h = html(info({rest, waiting}));
            expect(h).toContain('>Break<');
            expect(h).toContain('until 12:58 · then: Hausberg');
            expect(h).toContain('32 min');
            expect(h).not.toContain('840 m');
        }
        expect(html(info({rest, step: step({kind: 'walk', name: null})}))).toContain('then: Walk to Gamsleiten');
        expect(html(info({rest}), {noWay: true})).toContain(en['follow.noWay']);
    });
    it('shows waiting for position, no way, and arrived', () => {
        expect(html(info({waiting: true}))).toContain(en['follow.waiting']);
        expect(html(info({waiting: true}))).not.toContain('Hausberg');
        expect(html(null, {noWay: true})).toContain(en['follow.noWay']);
        expect(html(info(), {noWay: true})).toContain(en['follow.noWay']);
        expect(html(info({arrived: true}))).toContain(en['follow.arrived']);
    });
    it('keeps its close button at least 44 px with a Stop following label', () => {
        const h = html(info());
        expect(h).toContain(`aria-label="${en['follow.stop']}"`);
        expect(h).toMatch(/w-12 h-12/);
    });
    it('opens on a tap and stops on the close button, without opening', () => {
        const onOpen = vi.fn(), onStop = vi.fn();
        const buttons: ReactElement<{onClick: () => void}>[] = [];
        const walk = (n: ReactNode) => {
            if (Array.isArray(n)) { n.forEach(walk); return; }
            const el = n as ReactElement<{children?: ReactNode; onClick?: () => void}> | null;
            if (!el || typeof el !== 'object' || !('props' in el)) return;
            if (el.type === 'button') buttons.push(el as ReactElement<{onClick: () => void}>);
            walk(el.props.children);
        };
        walk(FollowBar({info: info(), noWay: false, onOpen, onStop}));
        expect(buttons).toHaveLength(2);
        buttons[0].props.onClick();
        expect(onOpen).toHaveBeenCalledTimes(1);
        buttons[1].props.onClick();
        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onOpen).toHaveBeenCalledTimes(1);
    });
    it('sits on the live surface, with a 48 px stop target that has a press state', () => {
        const h = html(info());
        expect(h).toContain('bg-live');
        expect(h).toContain('text-on-live-2');
        expect(h).toContain('text-metric-sm');
        expect(h).toMatch(/aria-label="[^"]*"[^>]*w-12 h-12[^>]*active:|w-12 h-12[^>]*active:[^>]*aria-label/);
    });
});
