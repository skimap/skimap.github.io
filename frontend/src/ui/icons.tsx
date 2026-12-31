import type { ReactNode } from 'react';

type P = { size?: number };

function Svg({ size, fill, children }: { size: number; fill?: boolean; children: ReactNode }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill={fill ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

export const LayersIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 3 3 8l9 5 9-5-9-5Z" />
        <path d="m3 13 9 5 9-5" />
    </Svg>
);
/** A filled circle with a check in the colour of the sheet it stands on. */
export const VerifiedIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="11" fill="currentColor" stroke="none" />
        <path d="m7 12.5 3.5 3.5L17 9" stroke="var(--surface)" strokeWidth={3} />
    </Svg>
);
export const CrossIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
    </Svg>
);
const CLOUD = 'M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 18z';
/** The sky of a day: the sun is amber, what falls from a cloud is blue: drops as lines, snow as flakes. */
export const SkyIcon = ({ sky, size = 22 }: P & { sky: 'sun' | 'part' | 'cloud' | 'rain' | 'snow' }) => (
    <Svg size={size}>
        {sky === 'sun' && <g className="text-warn" stroke="currentColor"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></g>}
        {sky === 'part' && <>
            <path className="text-warn" stroke="currentColor" d="M9 3v1.6M3.6 5.2l1.1 1.1M2 10.5h1.6M14.4 5.2l-1.1 1.1M5.6 11.6A3.6 3.6 0 1 1 12.3 9" />
            <path d="M9 20h8.5a3.4 3.4 0 0 0 0-6.8 5 5 0 0 0-9.6 1.3A2.8 2.8 0 0 0 9 20z" />
        </>}
        {sky === 'cloud' && <path d={CLOUD} />}
        {sky === 'rain' && <path d={CLOUD} transform="translate(0 -3)" />}
        {sky === 'snow' && <path d={CLOUD} transform="translate(0 -4)" />}
        {sky === 'rain' && <path className="text-accent-text" stroke="currentColor" d="m8.5 18.5-1 3M12.5 18.5l-1 3M16.5 18.5l-1 3" />}
        {sky === 'snow' && <path className="text-accent-text" stroke="currentColor" strokeWidth={1.3} d="M8.2 16.7v5.8M5.7 18.2l5 2.8M10.7 18.2l-5 2.8M15.8 16.7v5.8M13.3 18.2l5 2.8M18.3 18.2l-5 2.8" />}
    </Svg>
);
export const LocateIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="7" />
        <circle cx="12" cy="12" r="2" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </Svg>
);
export const LocateFilledIcon = ({ size = 22 }: P) => (
    <Svg size={size} fill>
        <circle cx="12" cy="12" r="7" fill="none" />
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </Svg>
);
export const MoreIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
    </Svg>
);
export const CloseIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
);
export const RouteIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="5" r="2" />
        <path d="M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" />
    </Svg>
);
export const GroupIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1" />
        <path d="M16 5.5a3 3 0 0 1 0 5.5M18 14.5a5 5 0 0 1 3 4.5v1" />
    </Svg>
);
export const UpdateIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M20 11a8 8 0 0 0-14.3-4L4 9" />
        <path d="M4 4v5h5" />
        <path d="M4 13a8 8 0 0 0 14.3 4l1.7-2" />
        <path d="M20 20v-5h-5" />
    </Svg>
);
export const OfflineIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 4v10m0 0-4-4m4 4 4-4" />
        <path d="M5 19h14" />
    </Svg>
);
export const LinkIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
    </Svg>
);
export const LanguageIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18" />
        <path d="M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3Z" />
    </Svg>
);
export const InfoIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" />
        <path d="M12 8h.01" />
    </Svg>
);
export const MailIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m4 7 8 6 8-6" />
    </Svg>
);
export const HelpIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8" />
        <path d="M12 16.5h.01" />
    </Svg>
);
export const FlagIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M5 21V4" />
        <path d="M5 4h11l-2 4 2 4H5" />
    </Svg>
);
export const ChevronIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m9 5 7 7-7 7" />
    </Svg>
);
export const StopIcon = ({ size = 22 }: P) => (
    <Svg size={size} fill>
        <rect x="6" y="6" width="12" height="12" rx="2" />
    </Svg>
);
export const PasskeyIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="10" cy="8" r="4" />
        <path d="M3 21v-1a6 6 0 0 1 6-6h2" />
        <circle cx="18" cy="16" r="2.5" />
        <path d="M18 18.5V22l1.5-1.2L18 19.6" />
    </Svg>
);
export const UploadIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 16V4" />
        <path d="m7 9 5-5 5 5" />
        <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    </Svg>
);
/** The iPhone's Share button. */
export const ShareIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 15V3" />
        <path d="m8 7 4-4 4 4" />
        <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
    </Svg>
);
export const PlusIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 5v14M5 12h14" />
    </Svg>
);
export const MinusIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M5 12h14" />
    </Svg>
);
/** The iPhone's Add to Home Screen row. */
export const AddSquareIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <rect x="4" y="4" width="16" height="16" rx="4" />
        <path d="M12 8v8M8 12h8" />
    </Svg>
);
export const PersonIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </Svg>
);
export const BackIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m15 5-7 7 7 7" />
    </Svg>
);
export const NoEntryIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="12" cy="12" r="9" />
        <path d="M7.5 12h9" strokeWidth={3} />
    </Svg>
);
/** A cabin under its cable. */
export const HomeIcon = ({ size = 22 }: P) => (
    <Svg size={size}><path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6"/></Svg>
);
export const LiftIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M2 7 22 3M12 5v5" />
        <rect x="5" y="10" width="14" height="10" rx="3" />
        <path d="M5 15h14" />
    </Svg>
);
/** How steep: the ground and the slope over it. */
export const SteepIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M3 5v14h18Z" />
    </Svg>
);
export const WalkIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="13" cy="3.5" r="1.5" />
        <path d="M12.5 8 11 14l3.5 3 1 5M11 14l-3 8M12.5 8 8 10.5V14M12.5 8l3 3.5 3.5 1" />
    </Svg>
);
export const UpIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 19V5M6 11l6-6 6 6" />
    </Svg>
);
export const DownIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 5v14M6 13l6 6 6-6" />
    </Svg>
);
export const SwapIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
    </Svg>
);
export const ExpandIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
    </Svg>
);
export const CheckIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
);
/** A compass needle: the red half points north. */
export const CompassIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 2 16 12H8Z" className="fill-danger stroke-danger" />
        <path d="M12 22 8 12h8Z" />
    </Svg>
);
/** A bin. */
export const BinIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </Svg>
);
export const StarIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
    </Svg>
);
/** An eye struck through: hidden from the map. */
export const HideIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m3 3 18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 8.5 4 9.5 6a14 14 0 0 1-2.7 3.5M6.5 7.6A14 14 0 0 0 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.9-.4 4.1-1" />
    </Svg>
);
/** A line with a piece missing: what the cleaning took out. */
export const RemovedIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M3 18c3 0 3.5-4 6-6M15 9c2-2 3-4 6-4M11.4 10.6h.01M13.2 9.6h.01" />
    </Svg>
);
export const ShowIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6Z" />
        <circle cx="12" cy="12" r="2.5" />
    </Svg>
);
export const PenIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m4 20 1-4L16.5 4.5l3 3L8 19z" />
    </Svg>
);
export const WarnIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 4 2.8 19.5h18.4zM12 10v4M12 17h.01" />
    </Svg>
);
export const CalendarIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <rect x="4" y="5" width="16" height="15" rx="2.5" />
        <path d="M4 10h16M8 3v4M16 3v4" />
    </Svg>
);
export const SpeedIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M4.5 18a9 9 0 1 1 15 0" />
        <path d="m12 13 4-4.5" />
        <circle cx="12" cy="13" r="1" />
    </Svg>
);
/** Bars, each filled to another point. */
export const LimitsIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M4 7h16M4 12h16M4 17h16" opacity={0.35} />
        <path d="M4 7h10M4 12h5M4 17h13" />
    </Svg>
);
/** A folded map. */
export const MapIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
        <path d="M9 4v14M15 6v14" />
    </Svg>
);
/** Opens somewhere else. */
export const OpenOutIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M14 4h6v6M20 4l-9 9" />
        <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Svg>
);
export const SignOutIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5" />
        <path d="m15 8 4 4-4 4M19 12H9" />
    </Svg>
);
/** A list with ticks: what there is to do. */
export const TodoIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17M11 6h10M11 12h10M11 18h10" />
    </Svg>
);
/** A break: a cup with something hot in it. */
export const CupIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M5 10h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3.5v3M12.5 3.5v3" />
    </Svg>
);
/** A clock turning back. */
export const HistoryIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M4 5v4.5h4.5M4.5 9.5A8.5 8.5 0 1 1 3.5 13M12 8v4.5l3 2" />
    </Svg>
);
/** A light bulb: the app has an idea. */
export const IdeaIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M9 17c0-2-3-3.6-3-7.5a6 6 0 0 1 12 0c0 3.9-3 5.5-3 7.5zM10 21h4" />
    </Svg>
);
/** A pin put on the ground. */
export const PinIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 17c-3.5-4-5-6.2-5-8.7a5 5 0 0 1 10 0c0 2.5-1.5 4.7-5 8.7zM12 8.3h.01" />
        <path d="M7 18.5c-1.9.4-3 .9-3 1.5 0 1.1 3.6 2 8 2s8-.9 8-2c0-.6-1.1-1.1-3-1.5" />
    </Svg>
);
export const SplitIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M12 21v-5c0-5-7-4-7-12M12 16c0-5 7-4 7-12M2 7l3-3 3 3M16 7l3-3 3 3" />
    </Svg>
);
export const InviteIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <circle cx="9.5" cy="8" r="3.5" />
        <path d="M3 20v-.5a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v.5M19 7v6M16 10h6" />
    </Svg>
);
/** LocateIcon struck through: the place is no longer given out. */
export const LocateOffIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="m3 3 18 18M7.1 7.1a7 7 0 0 0 9.8 9.8M10 5.3A7 7 0 0 1 18.7 14M12 2v3M12 19v3M2 12h3M19 12h3" />
    </Svg>
);
/** The meeting point's flag, crossed out. */
export const FlagOffIcon = ({ size = 22 }: P) => (
    <Svg size={size}>
        <path d="M5 21V4h10l-2 4 2 4H5M16 16l5 5M21 16l-5 5" />
    </Svg>
);
