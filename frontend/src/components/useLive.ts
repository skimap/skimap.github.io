import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {StringKey, useLang} from '../i18n'
import {cleanName, createGroup, LIVE_URL, type MeetInput, type Member, type WayKind} from '../live/client'
import {inviteUrl} from '../live/invite'
import {defaultSession, type EtaSource, type LiveState, type MeetResult} from '../live/session'
import {noteFix} from '../map/position'
import {setMembers} from '../map/liveLayer'
import {ageText} from './GroupSheet'
import {shareLink} from '../route/share'

const FLY_ZOOM = 15;
const REDRAW_MS = 15000;
const GROUP_ID = /^[A-Za-z0-9_-]{22}$/;

const failureKey = (why: string): StringKey =>
    why === 'busy' ? 'live.busy' : why === 'full' ? 'live.full' : why === 'ended' ? 'live.ended' : why === 'bad-name' ? 'live.badName' : 'live.offline';

/**
 * Everything the group feature does besides drawing the sheet: the session, my position while sharing,
 * the screen being on or off, friends' dots on the map, and the invite link. Inert without VITE_LIVE_URL.
 * Which sheet shows is the app's to say; `onLeaveSheet` asks it to close the group sheet (after stop, or a fly to a friend).
 */
export function useLive(map: maplibregl.Map | null, invite: string | null, getHash: () => string, onToast: (k: StringKey) => void, onLeaveSheet: () => void, /** the signed-in account's name */ suggested: string | null = null) {
    const {t} = useLang();
    const session = useMemo(() => LIVE_URL !== '' ? defaultSession() : null, []);
    const [state, setState] = useState<LiveState | null>(session?.state ?? null);
    const [joining, setJoining] = useState<string | null>(invite && LIVE_URL !== '' ? invite : null);
    // Counts startJoin calls, so the join card can be shown again for a group that is already being joined.
    const [joinAsked, setJoinAsked] = useState(0);
    /** The join card is about the group of the last visit. */
    const [resuming, setResuming] = useState(false);
    const invited = useRef(joining !== null);
    const [joinName, setName] = useState(session?.state.name ?? '');
    const typed = useRef(false);
    const setJoinName = useCallback((v: string) => { typed.current = true; setName(v); }, []);
    // A group of the last visit goes on under the name used in it.
    useEffect(() => { if (suggested && !typed.current && !resuming) setName(suggested); }, [suggested, resuming]);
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
            if (s.status !== last && (s.status === 'ended' || s.status === 'full' || s.status === 'bad-name')) toast.current(failureKey(s.status));
            last = s.status;
        });
        setState(session.state);
        // After more than a few minutes the join card asks, so opening the map does not share a position unasked.
        const ask = session.resume();
        if (ask && !invited.current) { setName(session.state.name); setJoining(ask); setResuming(true); }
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
            pos => { noteFix(pos.coords.latitude, pos.coords.longitude); session.setFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy); },
            () => session.setGeoError(), // the group still sees me by name; the chip says the position is not going out
            {enableHighAccuracy: true, maximumAge: 10000},
        );
        return () => navigator.geolocation.clearWatch(id);
    }, [session, group, visible]);

    // Friends' dots. Ages in the list are as of its arrival, so redraw now and then to write the new ones.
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
            try { setMembers(map, members, me, secs, age => ageText(age, t)); } catch { /* style not ready: styledata comes */ }
        };
        const again = () => { if (members.length && !map.getSource('live')) draw(); };
        draw();
        map.on('styledata', again);
        const timer = window.setInterval(draw, REDRAW_MS);
        return () => { map.off('styledata', again); window.clearInterval(timer); };
    }, [map, members, me, t]);

    const status = state?.status ?? 'idle';
    const sharing = status === 'sharing' || status === 'offline';
    const count = members ? members.filter(m => m.id !== me && m.lat !== null && m.lon !== null).length : 0;

    const start = useCallback(async (name: string): Promise<StringKey | null> => {
        if (!session) return null;
        if (cleanName(name) === '') return 'live.badName';
        const made = await createGroup();
        if (!GROUP_ID.test(made)) return failureKey(made);
        session.start(made, name);
        return null;
    }, [session]);
    const stop = useCallback(() => { session?.stop(); leave.current(); toast.current('live.stopped'); }, [session]);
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
    const startJoin = useCallback((group: string) => { if (session) { setResuming(false); setJoining(group); setJoinAsked(n => n + 1); } }, [session]);
    const dismissJoin = useCallback(() => {
        if (resuming) session?.forget();
        setResuming(false);
        setJoining(null);
    }, [session, resuming]);
    const join = useCallback(() => {
        if (!session || !joining) return;
        session.start(joining, joinName);
        setResuming(false);
        setJoining(null);
    }, [session, joining, joinName]);

    const setMeet = useCallback(async (m: MeetInput): Promise<MeetResult> => session ? session.setMeet(m) : 'offline', [session]);
    const clearMeet = useCallback(async (): Promise<MeetResult> => session ? session.clearMeet() : 'offline', [session]);
    const setWay = useCallback((way: WayKind | null, eta: number | null) => session?.setWay(way, eta), [session]);
    const setEtaSource = useCallback((fn: EtaSource | null) => session?.setEtaSource(fn), [session]);
    const supportsMeet = state?.supportsMeet ?? false;

    return {
        enabled: session !== null, status, sharing, noPosition: state?.noPosition ?? false, count, me, elapsed, members: members ?? [], name: state?.name ?? '',
        start, stop, fly, sendInvite,
        meet: state?.meet ?? null, supportsMeet, canMeet: sharing && supportsMeet, setMeet, clearMeet, setEtaSource,
        supportsSplit: state?.supportsSplit ?? false, way: state?.way ?? null, setWay,
        joining, resuming, joinAsked, startJoin, joinName, setJoinName, join, dismissJoin,
    };
}
