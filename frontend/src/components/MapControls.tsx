import type {ReactNode} from 'react'

/** The map controls under the search on phones: the location button alone. From 640 px the toolbar holds it. */
export default function MapControls({locate}: { locate: ReactNode }) {
    return (
        <div data-testid="map-controls" className="pointer-events-auto glass rounded-btn shadow-control flex items-center shrink-0">
            {locate}
        </div>
    );
}
