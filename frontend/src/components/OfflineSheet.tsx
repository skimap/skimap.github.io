import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import type {Manifest} from '../map/manifest'
import {defaultSaveDeps, deleteArea, pruneStaleAssets, recordKey, saveArea, type SaveResult, updateBytes} from '../offline/areas'
import {areaBytes, areaForView, areaOfRecord, loadOfflineIndex, type OfflineArea, type OfflineIndex} from '../offline/extents'
import {installPrompt, isIos, isStandalone} from '../offline/install'
import {savedAreas, tileStore} from '../offline/runtime'
import {setSaving} from '../offline/saving'
import {isOffline, subscribeOffline} from '../offline/status'
import type {AreaRecord} from '../offline/store'
import {Button, type ButtonVariant} from '../ui/Button'
import BottomSheet from './BottomSheet'
import InstallGuide from './InstallGuide'
import {useBackClose} from './useBackClose'

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1e6));

export type AreaState = 'new' | 'partial' | 'current' | 'outdated';

/** `name` is the record key; `title` is what is shown ('' for an area without a name), the key when absent. */
export interface AreaView { name: string; title?: string; bytes: number; state: AreaState; updateBytes: number; noSun?: boolean }

export interface SavedView { name: string; title?: string; bytes: number; savedAt: number; updateBytes: number; noSun?: boolean; partial?: boolean; gone?: boolean }

export type SaveFailure = Exclude<SaveResult, { status: 'done' } | { status: 'cancelled' }>;

export interface OfflineBodyProps {
    /** The store and the area index are still being opened: nothing is shown yet. */
    loading?: boolean;
    /** The tile store opened; without it nothing can be saved. */
    available: boolean;
    offline: boolean;
    lang: Lang;
    area: AreaView | null;
    /** The save that runs now (fraction 0..1 of the named area), null when none runs. */
    running: { name: string; value: number } | null;
    /** How the last save of the named area failed. */
    failure: { name: string; failure: SaveFailure } | null;
    saved: SavedView[];
    /** Name of the saved area whose delete awaits confirmation. */
    confirming: string | null;
    /** Bytes the origin uses on this phone, when the browser says. */
    usage: number | null;
    /** An iPhone or iPad where the site is not on the Home Screen yet. */
    iosGuide: boolean;
    canInstall: boolean;
    /** The browser has not promised to keep what is saved. */
    mayGo?: boolean;
    onSave: (name: string) => void;
    onCancel: () => void;
    onDelete: (name: string) => void;
    /** Asks to delete (a name) or backs out (null). */
    onConfirm: (name: string | null) => void;
    onInstall: () => void;
}

/** Runs a save; a rejection counts as a failed save, so callers always get a result. */
export async function settleSave(save: () => Promise<SaveResult>): Promise<SaveResult> {
    try {
        return await save();
    } catch (error) {
        return {status: 'error', error};
    }
}

/** A record's row in the saved list. Earlier saves have no `sun` field and are not said to lack it.
 *  `found`: the index still has the record's area, so an unfinished save can go on. */
export function savedView(r: AreaRecord, updateBytes: number, found = true): SavedView {
    return {name: r.name, title: r.title, bytes: r.bytes, savedAt: r.savedAt, updateBytes, noSun: r.sun === false, partial: r.complete === false, gone: !found};
}

/** What a saved record needs next, given the index entry for it. */
export function areaState(rec: AreaRecord | undefined, updateNeeds: number): AreaState {
    if (!rec) return 'new';
    if (!rec.complete) return 'partial';
    return updateNeeds > 0 ? 'outdated' : 'current';
}

function InstallSection({p, t}: { p: OfflineBodyProps; t: (k: StringKey) => string }) {
    if (!p.iosGuide && !p.canInstall) return null;
    return (
        <section className="mt-4" data-testid="offline-install">
            {p.iosGuide && <InstallGuide t={t}/>}
            {p.canInstall && <Button variant="secondary" full className="mt-2" onClick={p.onInstall}>{t('offline.install')}</Button>}
        </section>
    );
}

/** The contents of the offline sheet, below its title. */
export function OfflineBody(p: OfflineBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    if (p.loading) return null;
    if (!p.available) {
        return (
            <>
                <p className="m-0 text-body">{t('offline.unavailable')}</p>
                <InstallSection p={p} t={t}/>
            </>
        );
    }
    const a = p.area;
    const shown = (v: { name: string; title?: string }) => (v.title === '' ? t('offline.unnamed') : v.title ?? v.name);
    // One save at a time: while one runs, every other save button waits.
    const action = (label: string, onClick: () => void, variant: ButtonVariant = 'primary') => (
        <Button variant={variant} full disabled={p.offline || p.running !== null} onClick={onClick}>{label}</Button>
    );
    const progressRow = (name: string) => p.running?.name === name && (
        <div className="flex items-center justify-between gap-3">
            <span role="status" className="min-w-0 text-body">{format(t('offline.saving'), {pct: Math.round(p.running.value * 100)})}</span>
            <Button variant="plain" small className="shrink-0" onClick={p.onCancel}>{t('offline.cancel')}</Button>
        </div>
    );
    const failureText = (name: string) => p.failure?.name === name && p.running === null && (
        <span role="alert" className="text-subhead text-danger">
            {p.failure.failure.status === 'full' && t('offline.full')}
            {p.failure.failure.status === 'no-space' && format(t('offline.noSpace'), {mb: mb(p.failure.failure.needBytes)})}
            {p.failure.failure.status === 'error' && t('offline.failed')}
        </span>
    );
    // The saved list shows a running or failed save on the area's own row, so "This area" does not repeat it.
    const listed = !!p.area && p.saved.some(s => s.name === p.area?.name);
    // A listed area is already in the list below, so the block is not repeated, except to resume a partial download.
    const showHere = !listed || p.area?.state === 'partial';
    const here = (name: string) => p.running?.name !== name;
    // "This area" holds the Resume of the area under the map: its row does not repeat it.
    const resumeHere = (name: string) => a?.name === name && a.state === 'partial';
    return (
        <>
            {showHere && <h3 className="text-footnote font-semibold uppercase text-ink-2 mt-3 mb-1">{t('offline.thisArea')}</h3>}
            {!a && <p className="m-0 text-body">{t('offline.zoomIn')}</p>}
            {a && showHere && (
                <div className="flex flex-col gap-2">
                    <div className="flex justify-between gap-3 text-body">
                        <b className="min-w-0">{shown(a)}</b><span className="tabular-nums shrink-0">{mb(a.bytes)} MB</span>
                    </div>
                    {a.noSun && <span className="text-subhead text-ink-2">{t('offline.noSun')}</span>}
                    {!listed && progressRow(a.name)}
                    {here(a.name) && a.state === 'new' && action(format(t('offline.save'), {mb: mb(a.bytes)}), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'partial' && action(t('offline.resume'), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'outdated' && action(format(t('offline.update'), {mb: mb(a.updateBytes)}), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'current' && <span className="text-body font-semibold text-ok">{t('offline.saved')}</span>}
                    {p.offline && a.state !== 'current' && here(a.name) && <span className="text-subhead text-ink-2">{t('offline.needNetwork')}</span>}
                    {!listed && failureText(a.name)}
                </div>
            )}

            {p.saved.length > 0 && (
                <>
                    <h3 className="text-footnote font-semibold uppercase text-ink-2 mt-4 mb-1">{t('offline.savedAreas')}</h3>
                    <ul className="list-none m-0 p-0 flex flex-col gap-4">
                        {p.saved.map(s => (
                            <li key={s.name} className="flex flex-col gap-1">
                                <div className="flex justify-between gap-3 text-body">
                                    <b className="min-w-0 truncate">{shown(s)}</b>
                                    <span className="tabular-nums shrink-0">{!(s.partial && !s.bytes) && `${mb(s.bytes)} MB · `}{new Date(s.savedAt).toLocaleDateString(p.lang)}</span>
                                </div>
                                {s.partial && here(s.name) && <span className="text-subhead text-ink-2">{t('offline.partial')}</span>}
                                {s.noSun && <span className="text-subhead text-ink-2">{t('offline.noSun')}</span>}
                                {progressRow(s.name)}
                                {failureText(s.name)}
                                {p.confirming === s.name ? (
                                    <div className="flex flex-col gap-2">
                                        <span data-focus tabIndex={-1} className="text-body outline-none">{format(t('offline.deleteConfirm'), {name: shown(s)})}</span>
                                        <div className="flex gap-2">
                                            <Button variant="destructive-confirm" className="flex-1" disabled={p.running?.name === s.name} onClick={() => p.onDelete(s.name)}>{t('offline.yes')}</Button>
                                            <Button variant="plain" className="flex-1" onClick={() => p.onConfirm(null)}>{t('offline.no')}</Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-2">
                                        {here(s.name) && s.partial && !s.gone && !resumeHere(s.name) && action(t('offline.resume'), () => p.onSave(s.name), 'secondary')}
                                        {here(s.name) && !s.partial && s.updateBytes > 0 && action(format(t('offline.update'), {mb: mb(s.updateBytes)}), () => p.onSave(s.name), 'secondary')}
                                        <Button variant="destructive" full disabled={p.running?.name === s.name} onClick={() => p.onConfirm(s.name)}>{t('offline.delete')}</Button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {p.usage !== null && <p className="mt-4 mb-0 text-subhead text-ink-2">{format(t('offline.using'), {mb: mb(p.usage)})}</p>}
            {p.mayGo && <p className="mt-2 mb-0 text-subhead text-ink-2">{t('offline.mayGo')}</p>}
            <InstallSection p={p} t={t}/>
        </>
    );
}

interface OfflineSheetProps {
    map: maplibregl.Map | null;
    manifest: Manifest;
    open: boolean;
    onClose: () => void;
}

/** Saving, updating and deleting ski areas for use without network. */
export default function OfflineSheet({map, manifest, open, onClose}: OfflineSheetProps) {
    const {t, lang} = useLang();
    useBackClose(open, onClose);
    const [store, setStore] = useState<Awaited<typeof tileStore> | undefined>(undefined);
    const [index, setIndex] = useState<OfflineIndex | null | undefined>(undefined);
    const [found, setFound] = useState<OfflineArea | null>(null);
    const [wanted, setWanted] = useState(false);
    const [offline, setOffline] = useState(isOffline);
    const [progress, setProgress] = useState<{ name: string; value: number } | null>(null);
    const [result, setResult] = useState<{ name: string; failure: SaveFailure } | null>(null);
    const [confirming, setConfirming] = useState<string | null>(null);
    const [usage, setUsage] = useState<number | null>(null);
    const [kept, setKept] = useState(true);
    const [, bump] = useState(0);
    const abort = useRef<AbortController | null>(null);

    useEffect(() => subscribeOffline(setOffline), []);
    useEffect(() => { tileStore.then(setStore); }, []);
    // The index lists every area of Europe: not loaded before the sheet is first opened.
    useEffect(() => { if (open) setWanted(true); }, [open]);
    useEffect(() => {
        if (!wanted) return;
        let stale = false;
        setIndex(undefined);
        loadOfflineIndex(manifest).then(i => { if (!stale) setIndex(i); });
        return () => { stale = true; };
    }, [wanted, manifest]);

    const refreshUsage = useCallback(() => {
        navigator.storage?.estimate?.().then(e => setUsage(e.usage ?? null)).catch(() => setUsage(null));
        navigator.storage?.persisted?.().then(setKept).catch(() => {});
    }, []);

    useEffect(() => {
        if (!open) return;
        refreshUsage();
        if (!map || !index) { setFound(null); return; }
        const look = () => {
            const c = map.getCenter();
            setFound(areaForView(index, c.lat, c.lng));
        };
        look();
        map.on('moveend', look);
        return () => { map.off('moveend', look); };
    }, [open, map, index, refreshUsage]);

    const run = async (target: string) => {
        const area = index && areaOfRecord(index, target, savedAreas().find(r => r.name === target)?.title);
        if (!store || !index || !area || abort.current) return;
        const controller = new AbortController();
        abort.current = controller;
        setSaving(true);
        setResult(null);
        setProgress({name: target, value: 0});
        let res: SaveResult;
        try {
            res = await settleSave(() => saveArea(target, area, index, manifest, defaultSaveDeps(store), {
                signal: controller.signal,
                onProgress: (done, total) => setProgress({name: target, value: total ? done / total : 1}),
            }));
        } finally {
            abort.current = null;
            setSaving(false);
            setProgress(null);
        }
        if (res.status !== 'done' && res.status !== 'cancelled') setResult({name: target, failure: res});
        refreshUsage();
        void pruneStaleAssets(manifest, savedAreas());
        bump(n => n + 1);
    };

    const remove = async (target: string) => {
        if (!store) return;
        setConfirming(null);
        await deleteArea(target, store);
        refreshUsage();
        void pruneStaleAssets(manifest, savedAreas());
        bump(n => n + 1);
    };

    const records = savedAreas();
    const needs = (rec: AreaRecord) => {
        const area = index && areaOfRecord(index, rec.name, rec.title);
        return area ? updateBytes(rec, area, manifest, index?.json) : 0;
    };
    const inIndex = (rec: AreaRecord) => !!(index && areaOfRecord(index, rec.name, rec.title));
    const key = found && recordKey(found, records);
    const rec = records.find(r => r.name === key);
    const areaView: AreaView | null = found && key && index ? {
        name: key, title: found.was ?? found.name ?? '', bytes: areaBytes(found, index.json),
        state: areaState(rec, rec ? needs(rec) : 0), updateBytes: rec ? needs(rec) : 0, noSun: found.sun === null,
    } : null;
    const install = installPrompt();

    return (
        <BottomSheet open={open} onClose={onClose} title={t('offline.title')} size="resizable" memory="offline">
            <OfflineBody
                loading={store === undefined || index === undefined} available={store !== null}
                offline={offline} lang={lang} area={areaView} running={progress} failure={result}
                saved={records.map(r => savedView(r, needs(r), inIndex(r)))}
                confirming={confirming} usage={usage} mayGo={!kept && records.length > 0}
                iosGuide={isIos(navigator) && !isStandalone()} canInstall={install !== null}
                onSave={target => { void run(target); }}
                onCancel={() => abort.current?.abort()}
                onDelete={target => { void remove(target); }}
                onConfirm={setConfirming}
                onInstall={() => { void install?.().then(() => bump(n => n + 1)); }}
            />
        </BottomSheet>
    );
}
