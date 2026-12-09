import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {StringKey, useLang} from '../i18n'
import {createGroup, LIVE_URL, type MeetInput, type Member} from '../live/client'
import {inviteUrl} from '../live/invite'
import {defaultSession, type EtaSource, type LiveState, type MeetResult} from '../live/session'
import {setMembers} from '../map/liveLayer'
import {shareLink} from '../route/share'
import {controlBox, controlButton} from './controls'

const FLY_ZOOM = 15;
const REDRAW_MS = 15000;
const GROUP_ID = /^[A-Za-z0-9_-]{22}$/;

/** The top-bar button that opens the group sheet; blue while a group is shared. */
export default function GroupControl({onClick, active}: { onClick: () => void; active: boolean }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('live.open')} aria-label={t('live.open')} data-testid="group">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className={active ? 'text-blue-600' : 'text-gray-700'}>
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
            </button>
        </div>
    );
}

const failureKey = (why: string): StringKey =>
    why === 'busy' ? 'live.busy' : why === 'full' ? 'live.full' : why === 'ended' ? 'live.ended' : 'live.offline';

/**
 * Everything the group feature does besides drawing the sheet: the session, my position while sharing,
 * the screen being on or off, friends' dots on the map, and the invite link. Inert without VITE_LIVE_URL.
 * Which sheet shows is the app's to say; `onLeaveSheet` asks it to close the group sheet (after stop, or a fly to a friend).
 */
export function useLive(map: maplibregl.Map | null, invite: string | null, getHash: () => string, onToast: (k: StringKey) => void, onLeaveSheet: () => void) {
    const {t} = useLang();
    const session = useMemo(() => LIVE_URL !== '' ? defaultSession() : null, []);
    const [state, setState] = useState<LiveState | null>(session?.state ?? null);
    const [joining, setJoining] = useState<string | null>(invite && LIVE_URL !== '' ? invite : null);
    // Counts startJoin calls, so the join card can be shown again for a group that is already being joined.
    const [joinAsked, setJoinAsked] = useState(0);
    const [joinName, setJoinName] = useState(session?.state.name ?? '');
    const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
    const toast = useRef(onToast);
    toast.current = onToast;
    const leave = useRef(onLeaveSheet);
    leave.current = onLeaveSheet;

    // Follow the session and pick up a group left running by a reload.
    useEffect(() => {
        if (!session) return;
        let last = session.state.status;
        const off = session.subscribe(s => {
            setState(s);
            if (s.status !== last && (s.status === 'ended' || s.status === 'full')) toast.current(s.status === 'ended' ? 'live.ended' : 'live.full');
            last = s.status;
        });
        setState(session.state);
        session.resume();
        return off;
    }, [session]);

    // Posting follows the screen: nothing is sent while it is hidden.
    useEffect(() => {
        if (!session) return;
        const onVisible = () => { session.setVisible(!document.hidden); setVisible(!document.hidden); };
        onVisible();
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [session]);

    const group = state?.group ?? null;
    // My position, only while a group is shared and the screen is on (battery); stopped on stop, ended, full,
    // hidden and unmount.
    useEffect(() => {
        if (!session || !group || !visible) return;
        if (!navigator.geolocation) { session.setGeoError(); return; }
        const id = navigator.geolocation.watchPosition(
            pos => session.setFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
            () => session.setGeoError(), // the group still sees me by name; the chip says the position is not going out
            {enableHighAccuracy: true, maximumAge: 10000},
        );
        return () => navigator.geolocation.clearWatch(id);
    }, [session, group, visible]);

    // Friends' dots. Ages in the list are as of its arrival, so redraw now and then to let them fade.
    const members = state?.members ?? null;
    const me = state?.member ?? '';
    const arrived = useRef(Date.now());
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => { arrived.current = Date.now(); setElapsed(0); }, [members]);
    useEffect(() => {
        if (!map || !members) return;
        const draw = () => {
            const secs = (Date.now() - arrived.current) / 1000;
            setElapsed(secs);
            try { setMembers(map, members, me, secs); } catch { /* style not ready: styledata comes */ }
        };
        const again = () => { if (members.length && !map.getSource('live')) draw(); };
        draw();
        map.on('styledata', again);
        const timer = window.setInterval(draw, REDRAW_MS);
        return () => { map.off('styledata', again); window.clearInterval(timer); };
    }, [map, members, me]);

    const status = state?.status ?? 'idle';
    const sharing = status === 'sharing' || status === 'offline';
    const count = members ? members.filter(m => m.id !== me && m.lat !== null && m.lon !== null).length : 0;

    const start = useCallback(async (name: string): Promise<StringKey | null> => {
        if (!session) return null;
        const made = await createGroup();
        if (!GROUP_ID.test(made)) return failureKey(made);
        session.start(made, name);
        return null;
    }, [session]);
    const stop = useCallback(() => { session?.stop(); leave.current(); }, [session]);
    const fly = useCallback((m: Member) => {
        if (!map || m.lat === null || m.lon === null) return;
        map.flyTo({center: [m.lon, m.lat], zoom: FLY_ZOOM});
        leave.current();
    }, [map]);
    const sendInvite = useCallback(async () => {
        if (!group) return;
        const url = inviteUrl(window.location.origin + window.location.pathname, group, getHash());
        const r = await shareLink(url, t('live.inviteText'));
        if (r === 'copied') toast.current('share.done');
    }, [group, getHash, t]);
    /** Offer to join `group`, as an invite link does. */
    const startJoin = useCallback((group: string) => { if (session) { setJoining(group); setJoinAsked(n => n + 1); } }, [session]);
    const dismissJoin = useCallback(() => setJoining(null), []);
    const join = useCallback(() => {
        if (!session || !joining) return;
        session.start(joining, joinName.trim());
        setJoining(null);
    }, [session, joining, joinName]);

    const setMeet = useCallback(async (m: MeetInput): Promise<MeetResult> => session ? session.setMeet(m) : 'offline', [session]);
    const clearMeet = useCallback(async (): Promise<MeetResult> => session ? session.clearMeet() : 'offline', [session]);
    const setEtaSource = useCallback((fn: EtaSource | null) => session?.setEtaSource(fn), [session]);
    const supportsMeet = state?.supportsMeet ?? false;

    return {
        enabled: session !== null, status, sharing, noPosition: state?.noPosition ?? false, count, me, elapsed, members: members ?? [], name: state?.name ?? '',
        start, stop, fly, sendInvite,
        meet: state?.meet ?? null, supportsMeet, canMeet: sharing && supportsMeet, setMeet, clearMeet, setEtaSource,
        joining, joinAsked, startJoin, joinName, setJoinName, join, dismissJoin,
    };
}
