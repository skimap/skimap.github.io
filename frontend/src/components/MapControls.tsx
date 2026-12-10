import type {ReactNode} from 'react'
import {useLang} from '../i18n'
import {IconButton} from '../ui/Button'
import {LayersIcon, MoreIcon} from '../ui/icons'

const LINE = <span aria-hidden="true" className="shrink-0 h-px w-full sm:h-auto sm:w-px sm:self-stretch bg-separator"/>;

/** The three map controls in one group: Layers, locate, More. A column on phones, a row from 640 px. */
export default function MapControls({onLayers, onMore, locate}: { onLayers: () => void; onMore: () => void; locate: ReactNode }) {
    const {t} = useLang();
    return (
        <div data-testid="map-controls" className="pointer-events-auto glass rounded-btn shadow-control flex flex-col sm:flex-row items-center shrink-0">
            <IconButton variant="map" label={t('layers.title')} onClick={onLayers} testId="layers"><LayersIcon/></IconButton>
            {LINE}
            {locate}
            {LINE}
            <IconButton variant="map" label={t('more.title')} onClick={onMore} testId="more"><MoreIcon/></IconButton>
        </div>
    );
}
