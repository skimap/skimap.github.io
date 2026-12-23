import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {useLang} from '../i18n'
import {northUp, turned} from '../map/bearing'
import {IconButton} from '../ui/Button'
import {CompassIcon} from '../ui/icons'

/** Something read from the map's bearing, kept up to date while the map turns. */
export function useBearing<T>(map: maplibregl.Map | null, pick: (bearing: number) => T): T {
    const [value, setValue] = useState(() => pick(map?.getBearing() ?? 0));

    useEffect(() => {
        if (!map) return;
        const read = () => setValue(pick(map.getBearing()));
        read();
        map.on('rotate', read);
        return () => { map.off('rotate', read); };
    }, [map, pick]);

    return value;
}

const same = (bearing: number) => bearing;

/** Shows only while the map is turned: the needle points north, a tap turns the map back. */
export default function CompassButton({map}: { map: maplibregl.Map | null }) {
    const {t} = useLang();
    const bearing = useBearing(map, same);

    if (!map || !turned(bearing)) return null;
    return (
        <IconButton variant="map" label={t('compass.north')} testId="compass"
                    onClick={() => northUp(map, window.matchMedia('(prefers-reduced-motion: reduce)').matches)}>
            <span className="flex" style={{transform: `rotate(${-bearing}deg)`}}><CompassIcon/></span>
        </IconButton>
    );
}
