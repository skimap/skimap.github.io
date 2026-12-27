import type {ReactNode} from 'react'

/** The map controls under the search on phones: the location button, and the compass under it while the map is
 * turned. From 640 px the toolbar holds them. */
export default function MapControls({locate, compass}: { locate: ReactNode; compass?: ReactNode }) {
    return (
        <div data-testid="map-controls" className="relative pointer-events-auto glass rounded-btn shadow-control flex flex-col items-center shrink-0">
            {locate}
            {compass}
        </div>
    );
}
