import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import type {Manifest} from '../map/manifest'
import {defaultSaveDeps, deleteArea, pruneStaleAssets, saveArea, type SaveResult, updateBytes} from '../offline/areas'
import {areaForView, loadOfflineIndex, type OfflineIndex} from '../offline/extents'
import {installPrompt, isIosSafari, isStandalone} from '../offline/install'
import {savedAreas, tileStore} from '../offline/runtime'
import {setSaving} from '../offline/saving'
import {isOffline, subscribeOffline} from '../offline/status'
import type {AreaRecord} from '../offline/store'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1e6));

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white disabled:bg-[#c9cfda] disabled:text-[#4a5263] disabled:cursor-not-allowed';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';

export type AreaState = 'new' | 'partial' | 'current' | 'outdated';

/** The ski area under the map centre, as the sheet shows it. */
export interface AreaView { name: string; bytes: number; state: AreaState; updateBytes: number }

export interface SavedView { name: string; bytes: number; savedAt: number; updateBytes: number }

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
    iosHint: boolean;
    canInstall: boolean;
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

/** What a saved record needs next, given the index entry for it. */
export function areaState(rec: AreaRecord | undefined, updateNeeds: number): AreaState {
    if (!rec) return 'new';
    if (!rec.complete) return 'partial';
    return updateNeeds > 0 ? 'outdated' : 'current';
}

function InstallSection({p, t}: { p: OfflineBodyProps; t: (k: StringKey) => string }) {
    if (!p.iosHint && !p.canInstall) return null;
    return (
        <section className="mt-4" data-testid="offline-install">
            {p.iosHint && <p className="m-0 text-sm text-[#4a5263]">{t('offline.iosHint')}</p>}
            {p.canInstall && <button type="button" className={BUTTON + ' mt-2'} onClick={p.onInstall}>{t('offline.install')}</button>}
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
                <p className="m-0 text-[15px]">{t('offline.unavailable')}</p>
                <InstallSection p={p} t={t}/>
            </>
        );
    }
    const a = p.area;
    // One save at a time: while one runs, every other save button waits.
    const action = (label: string, onClick: () => void) => (
        <button type="button" className={BUTTON} disabled={p.offline || p.running !== null} onClick={onClick}>{label}</button>
    );
    const progressRow = (name: string) => p.running?.name === name && (
        <div className="flex items-center justify-between gap-3">
            <span role="status">{format(t('offline.saving'), {pct: Math.round(p.running.value * 100)})}</span>
            <button type="button" className={QUIET} onClick={p.onCancel}>{t('offline.cancel')}</button>
        </div>
    );
    const failureText = (name: string) => p.failure?.name === name && p.running === null && (
        <span role="alert" className="text-sm text-[#b3261e]">
            {p.failure.failure.status === 'full' && t('offline.full')}
            {p.failure.failure.status === 'no-space' && format(t('offline.noSpace'), {mb: mb(p.failure.failure.needBytes)})}
            {p.failure.failure.status === 'error' && t('offline.failed')}
        </span>
    );
    // The saved list shows a running or failed save on the area's own row, so "This area" does not repeat it.
    const listed = !!p.area && p.saved.some(s => s.name === p.area?.name);
    const here = (name: string) => p.running?.name !== name;
    return (
        <>
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[#4a5263] mt-3 mb-1">{t('offline.thisArea')}</h3>
            {!a && <p className="m-0 text-[15px]">{t('offline.zoomIn')}</p>}
            {a && (
                <div className="flex flex-col gap-2">
                    <div className="flex justify-between gap-3 text-[15px]">
                        <b>{a.name}</b><span className="tabular-nums">{mb(a.bytes)} MB</span>
                    </div>
                    {!listed && progressRow(a.name)}
                    {here(a.name) && a.state === 'new' && action(format(t('offline.save'), {mb: mb(a.bytes)}), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'partial' && action(t('offline.resume'), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'outdated' && action(format(t('offline.update'), {mb: mb(a.updateBytes)}), () => p.onSave(a.name))}
                    {here(a.name) && a.state === 'current' && <span className="text-[15px] font-semibold text-[#1d7a3c]">{t('offline.saved')}</span>}
                    {p.offline && a.state !== 'current' && here(a.name) && <span className="text-sm text-[#4a5263]">{t('offline.needNetwork')}</span>}
                    {!listed && failureText(a.name)}
                </div>
            )}

            {p.saved.length > 0 && (
                <>
                    <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[#4a5263] mt-4 mb-1">{t('offline.savedAreas')}</h3>
                    <ul className="list-none m-0 p-0 flex flex-col gap-2">
                        {p.saved.map(s => (
                            <li key={s.name} className="flex flex-col gap-1">
                                <div className="flex justify-between gap-3 text-[15px]">
                                    <b className="min-w-0 truncate">{s.name}</b>
                                    <span className="tabular-nums shrink-0">{mb(s.bytes)} MB · {new Date(s.savedAt).toLocaleDateString(p.lang)}</span>
                                </div>
                                {progressRow(s.name)}
                                {failureText(s.name)}
                                {p.confirming === s.name ? (
                                    <div className="flex items-center gap-2">
                                        <span className="flex-1 text-sm">{format(t('offline.deleteConfirm'), {name: s.name})}</span>
                                        <button type="button" className={BUTTON} disabled={p.running?.name === s.name} onClick={() => p.onDelete(s.name)}>{t('offline.yes')}</button>
                                        <button type="button" className={QUIET} onClick={() => p.onConfirm(null)}>{t('offline.no')}</button>
                                    </div>
                                ) : (
                                    <div className="flex gap-2">
                                        {here(s.name) && s.updateBytes > 0 && action(format(t('offline.update'), {mb: mb(s.updateBytes)}), () => p.onSave(s.name))}
                                        <button type="button" className={QUIET} disabled={p.running?.name === s.name} onClick={() => p.onConfirm(s.name)}>{t('offline.delete')}</button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {p.usage !== null && <p className="mt-4 mb-0 text-sm text-[#4a5263]">{format(t('offline.using'), {mb: mb(p.usage)})}</p>}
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
    const [name, setName] = useState<string | null>(null);
    const [offline, setOffline] = useState(isOffline);
    const [progress, setProgress] = useState<{ name: string; value: number } | null>(null);
    const [result, setResult] = useState<{ name: string; failure: SaveFailure } | null>(null);
    const [confirming, setConfirming] = useState<string | null>(null);
    const [usage, setUsage] = useState<number | null>(null);
    const [, bump] = useState(0);
    const abort = useRef<AbortController | null>(null);

    useEffect(() => subscribeOffline(setOffline), []);
    useEffect(() => { tileStore.then(setStore); }, []);
    useEffect(() => {
        let stale = false;
        setIndex(undefined);
        loadOfflineIndex(manifest).then(i => { if (!stale) setIndex(i); });
        return () => { stale = true; };
    }, [manifest]);

    const refreshUsage = useCallback(() => {
        navigator.storage?.estimate?.().then(e => setUsage(e.usage ?? null)).catch(() => setUsage(null));
    }, []);

    useEffect(() => {
        if (!open) return;
        refreshUsage();
        if (!map || !index) { setName(null); return; }
        const look = () => { const c = map.getCenter(); setName(areaForView(index, c.lat, c.lng)); };
        look();
        map.on('moveend', look);
        return () => { map.off('moveend', look); };
    }, [open, map, index, refreshUsage]);

    const run = async (target: string) => {
        const area = index?.areas[target];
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
        const area = index?.areas[rec.name];
        return area ? updateBytes(rec, area, manifest, index?.json) : 0;
    };
    const current = name && index?.areas[name] ? index.areas[name] : null;
    const rec = name ? records.find(r => r.name === name) : undefined;
    const areaView: AreaView | null = name && current ? {
        name, bytes: current.bytes, state: areaState(rec, rec ? needs(rec) : 0), updateBytes: rec ? needs(rec) : 0,
    } : null;
    const install = installPrompt();

    return (
        <BottomSheet open={open} onClose={onClose} label={t('offline.title')}>
            <h2 className="text-xl font-bold m-0 pr-12">{t('offline.title')}</h2>
            <OfflineBody
                loading={store === undefined || index === undefined} available={store !== null}
                offline={offline} lang={lang} area={areaView} running={progress} failure={result}
                saved={records.map(r => ({name: r.name, bytes: r.bytes, savedAt: r.savedAt, updateBytes: needs(r)}))}
                confirming={confirming} usage={usage}
                iosHint={isIosSafari(navigator.userAgent) && !isStandalone()} canInstall={install !== null}
                onSave={target => { void run(target); }}
                onCancel={() => abort.current?.abort()}
                onDelete={target => { void remove(target); }}
                onConfirm={setConfirming}
                onInstall={() => { void install?.().then(() => bump(n => n + 1)); }}
            />
        </BottomSheet>
    );
}
