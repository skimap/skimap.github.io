// A European run's terrain-model estimate, from the eu_runs or eu_covered layer (tools/europe.py): grades in %,
// length and drop in metres.
import type {StringKey} from '../i18n'

export interface Estimate {
    id: string;
    name: string | null;
    diff: string | null;
    avg: number;
    max: number;
    len: number;
    drop: number;
    /** Tapped where a recorded section covers the run (eu_covered): the measured numbers are behind the switch. */
    recorded?: true;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): string | null => typeof v === 'string' && v !== '' ? v : null;

/** The first feature (MapLibre returns the topmost first) whose numbers are all usable. */
export function pickEstimate(features: { properties: Record<string, unknown> | null }[]): Estimate | null {
    for (const f of features) {
        const p = f.properties;
        if (!p || !num(p.avg) || !num(p.max) || !num(p.len) || !num(p.drop)) continue;
        return {id: String(p.id ?? ''), name: str(p.name), diff: str(p.diff), avg: p.avg, max: p.max, len: p.len, drop: p.drop,
            ...(str(p.seg) === null ? {} : {recorded: true as const})};
    }
    return null;
}

const GROUPS: Record<string, StringKey> = {
    novice: 'group.blue', easy: 'group.blue', intermediate: 'group.red',
    advanced: 'group.black', expert: 'group.black', freeride: 'group.black', extreme: 'group.black',
};

/** OpenSkiData's difficulty as the legend's colour group, or null when it has none we know. */
export function diffGroup(diff: string | null): StringKey | null {
    return diff !== null && diff in GROUPS ? GROUPS[diff] : null;
}
