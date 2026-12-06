import L from 'leaflet'
import {useEffect} from 'react'
import {TileLayer, useMap} from 'react-leaflet'
import {PMTiles} from 'pmtiles'

// 1x1 transparent PNG for track tiles that do not exist (areas without tracks).
const TRANSPARENT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

interface TrackLayerProps {
    url: string;
    maxNativeZoom: number;
    opacity: number;
}

/** Track tiles: a {z}/{x}/{y}.png folder, or one .pmtiles archive read with HTTP range requests. */
export default function TrackLayer(props: TrackLayerProps) {
    if (props.url.endsWith('.pmtiles')) return <PmtilesLayer {...props}/>;
    return (
        <TileLayer
            attribution='Ski Tracks'
            url={props.url}
            minZoom={6}
            maxZoom={19}
            maxNativeZoom={props.maxNativeZoom}
            opacity={props.opacity}
            errorTileUrl={TRANSPARENT_PNG}
        />
    );
}

const archives = new Map<string, PMTiles>();
const archiveFor = (url: string) => {
    let a = archives.get(url);
    if (!a) { a = new PMTiles(url); archives.set(url, a); }
    return a;
};

type TileImg = HTMLImageElement & { abort?: () => void };

// A GridLayer whose tiles come out of a PMTiles archive. Missing tiles stay empty.
const PmtilesGrid = L.GridLayer.extend({
    initialize(this: L.GridLayer & { archive: PMTiles }, archive: PMTiles, options: L.GridLayerOptions) {
        this.archive = archive;
        L.setOptions(this, options);
        this.on('tileunload', (e: L.TileEvent) => {
            const img = e.tile as TileImg;
            img.abort?.();
            if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
        });
    },
    createTile(this: L.GridLayer & { archive: PMTiles }, coords: L.Coords, done: L.DoneCallback) {
        const img = document.createElement('img') as TileImg;
        img.alt = '';
        img.setAttribute('role', 'presentation');
        const ctrl = new AbortController();
        img.abort = () => ctrl.abort();
        this.archive.getZxy(coords.z, coords.x, coords.y, ctrl.signal).then(tile => {
            img.abort = undefined;
            if (!tile) { img.style.visibility = 'hidden'; done(undefined, img); return; }
            img.onload = () => done(undefined, img);
            img.onerror = () => done(new Error('bad tile'), img);
            img.src = URL.createObjectURL(new Blob([tile.data], {type: 'image/png'}));
        }).catch((err: Error) => {
            if (err.name !== 'AbortError') done(err, img);
        });
        return img;
    },
});

function PmtilesLayer({url, maxNativeZoom, opacity}: TrackLayerProps) {
    const map = useMap();
    useEffect(() => {
        const layer = new (PmtilesGrid as any)(archiveFor(url), {
            minZoom: 6, maxZoom: 19, maxNativeZoom, opacity, attribution: 'Ski Tracks',
        }) as L.GridLayer;
        layer.addTo(map);
        return () => { layer.remove(); };
    }, [map, url, maxNativeZoom, opacity]);
    return null;
}
