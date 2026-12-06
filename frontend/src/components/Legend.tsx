import {useState} from 'react'
import {HEAT_GRADIENT, LAYER_LABELS, LayerId, LIFT_COLOR, PISTE_LEGEND} from '../legend'
import {useLang} from '../i18n'

interface LegendProps {
    layer: LayerId;
    onLayerChange: (layer: LayerId) => void;
    hasHeat: boolean;
}

/** Layer switch and colour key, bottom-left on the map. Collapsible on small screens. */
export default function Legend({layer, onLayerChange, hasHeat}: LegendProps) {
    const [open, setOpen] = useState(() => window.innerWidth >= 640);
    const {t} = useLang();

    return (
        <div className="absolute bottom-6 left-2 z-[1000] max-w-[calc(100vw-1rem)] rounded-md bg-white/95 shadow-md text-sm text-gray-800">
            <div className="flex items-center gap-1 p-1">
                {hasHeat && (['piste', 'heat'] as LayerId[]).map(id => (
                    <button
                        key={id}
                        onClick={() => onLayerChange(id)}
                        aria-pressed={layer === id}
                        className={`min-h-[36px] px-3 rounded font-medium cursor-pointer border-none ${layer === id ? 'bg-blue-600 text-white' : 'bg-transparent hover:bg-gray-100'}`}
                    >
                        {t(LAYER_LABELS[id])}
                    </button>
                ))}
                <button
                    onClick={() => setOpen(o => !o)}
                    aria-expanded={open}
                    title={open ? t('legend.hide') : t('legend.show')}
                    aria-label={open ? t('legend.hide') : t('legend.show')}
                    className="min-h-[36px] px-2 rounded bg-transparent hover:bg-gray-100 cursor-pointer border-none text-gray-600"
                >
                    {open ? '▾' : 'ⓘ'}
                </button>
            </div>

            {open && layer === 'piste' && (
                <div className="px-3 pb-3 space-y-2">
                    {PISTE_LEGEND.map(group => (
                        <div key={group.name}>
                            <div className="text-xs font-semibold text-gray-600 mb-1">{t(group.name)}</div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {group.items.map(item => (
                                    <span key={item.label} className="flex items-center gap-1 whitespace-nowrap">
                                        <span className="inline-block w-5 h-[5px] rounded" style={{background: item.color}}/>
                                        {item.label}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                    <span className="flex items-center gap-1 whitespace-nowrap">
                        <span className="inline-block w-5 h-[3px]"
                              style={{background: `repeating-linear-gradient(90deg, ${LIFT_COLOR} 0 5px, transparent 5px 9px)`}}/>
                        {t('lift')}
                    </span>
                </div>
            )}

            {open && layer === 'heat' && (
                <div className="px-3 pb-3 w-56">
                    <div className="text-xs font-semibold text-gray-600 mb-1">{t('heat.title')}</div>
                    <div className="h-2 rounded" style={{background: HEAT_GRADIENT}}/>
                    <div className="flex justify-between text-xs text-gray-600 mt-1"><span>{t('heat.rare')}</span><span>{t('heat.often')}</span></div>
                </div>
            )}
        </div>
    )
}
