import React, {useEffect, useMemo, useRef, useState} from 'react';
import Select, { AriaLiveMessages, GroupBase, SingleValue, StylesConfig } from 'react-select';
import { countKey, format, type Lang, type StringKey, useLang } from '../i18n';
import {IconButton} from '../ui/Button';
import {RouteIcon} from '../ui/icons';
import {placeName} from '../resort/places';
import {addRecent, readRecent} from '../map/recentAreas';
import {createEuAreasLoader, EuArea, matchOptions, searchOptions, type Town} from '../map/euAreas';

interface SkiAreaSelectorProps {
  areas: Record<string, [number, number]>;
  onSelect: (coords: [number, number], name: string, id?: string) => void;
  /** areas.json of the European ski areas; fetched when the search first opens. */
  euAreasUrl?: string;
  /** Leaves out the areas that only the search knows: nothing can be computed for them. */
  computedOnly?: boolean;
  placeholder?: string;
  /** Where the menu opens; "auto" flips it above when there is no room below (a selector at the end of a sheet). */
  menuPlacement?: 'auto' | 'bottom' | 'top';
  /** Keeps what is picked on the device, and lists the last ones first. */
  recents?: boolean;
  /** The field lost the focus; a pick is told before it. */
  onLeave?: () => void;
  /** Shows a route button inside the field (the map has routing); it plans a route. */
  onRoute?: () => void;
}

export interface Option {
  value: string;
  label: string;
  coords: [number, number];
  /** The areas.json id; a recorded resort has it when it is one of the European areas. */
  id?: string;
  /** The country's code from areas.json. */
  country?: string;
  /** Somebody recorded a ski day there: it is listed before anything is typed. */
  recorded?: true;
  /** Picked not long ago: on top before anything is typed. */
  recent?: true;
  /** Every name it is found by, folded for matching (see euAreas.fold). */
  keys?: string[];
  /** The towns near it, which find it too. */
  towns?: Town[];
  /** The town that found it, when its own name does not match what was typed. */
  town?: string;
}

/** 16 px at least, so iOS does not zoom on focus; it grows with the text scale. */
const TEXT = 'max(16px, calc(var(--ts) * 16px))';

/** react-select styles on the design tokens. */
export const selectStyles: StylesConfig<Option, false> = {
  control: (base, state) => ({
            ...base,
            background: 'var(--surface)',
            border: 'none',
            borderRadius: 12,
            boxShadow: state.isFocused ? '0 0 0 2px var(--accent)' : 'none',
            minHeight: 44,
            fontSize: TEXT,
          }),
            singleValue: (base) => ({...base, color: 'var(--ink)'}),
            input: (base) => ({...base, color: 'var(--ink)', fontSize: TEXT}),
            placeholder: (base) => ({
            ...base,
            color: 'var(--ink-3)',
            fontSize: TEXT,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }),
            indicatorSeparator: (base) => ({...base, background: 'var(--separator)'}),
            dropdownIndicator: (base) => ({...base, color: 'var(--ink-3)', padding: 12}),
            clearIndicator: (base) => ({...base, color: 'var(--ink-3)', padding: 12}),
            menu: (base) => ({
            ...base,
            background: 'var(--surface)',
            borderRadius: 12,
            overflow: 'hidden',
            boxShadow: '0 2px 8px var(--scrim-shadow)',
          }),
            option: (base, state) => ({
            ...base,
            minHeight: 44,
            display: 'flex',
            alignItems: 'center',
            fontSize: TEXT,
            color: 'var(--ink)',
            background: state.isSelected ? 'var(--accent-tint)' : state.isFocused ? 'var(--surface-2)' : 'transparent',
            ':active': {
              background: state.isSelected ? 'var(--accent-tint)' : 'var(--surface-2)',
              backgroundColor: state.isSelected ? 'var(--accent-tint)' : 'var(--surface-2)',
            },
          }),
            noOptionsMessage: (base) => ({...base, color: 'var(--ink-2)'}),
            menuPortal: (base) => ({
            ...base,
            zIndex: 1500
          }),
};

/** A pick in the list: the area's coordinates, its name and, for a European area, its id. */
export function pickArea(option: SingleValue<Option>, onSelect: SkiAreaSelectorProps['onSelect']) {
  if (!option) return;
  if (option.id) onSelect(option.coords, option.label, option.id);
  else onSelect(option.coords, option.label);
}

/** The text of an empty list: a hint before typing, "no match" after. */
export function noOptionsText(input: string, t: (key: 'search.none' | 'search.type') => string): string {
  return t(input.trim() ? 'search.none' : 'search.type');
}

/** What a screen reader hears from the list; react-select only has these in English. */
export const spokenList = (t: (key: StringKey) => string): AriaLiveMessages<Option, false, GroupBase<Option>> => ({
  guidance: ({context}) => context === 'input' || context === 'menu' ? t('search.guide') : '',
  onChange: ({action, label = ''}) => action === 'select-option' ? format(t('search.chosen'), {name: label}) : action === 'clear' ? t('search.cleared') : '',
  onFocus: ({context, focused, label = '', options}) => {
    const i = options.indexOf(focused);
    return context === 'menu' && i >= 0 ? format(t('search.focused'), {name: label, i: i + 1, n: options.length}) : label;
  },
  onFilter: ({inputValue, resultsMessage}) => inputValue ? resultsMessage : '',
});

/** The second line of an option in the list: whether it was picked lately, the town that found it, its country, and whether somebody recorded there. */
export function optionNote(o: Option, lang: Lang, t: (key: 'search.recorded' | 'search.recent') => string): string {
  let country = o.country;
  if (country) {
    try { country = new Intl.DisplayNames([lang], {type: 'region'}).of(country) ?? country; } catch { /* the code itself */ }
  }
  return [o.recent && t('search.recent'), o.town, country, !o.recent && o.recorded && t('search.recorded')].filter(Boolean).join(' · ');
}

const SkiAreaSelector: React.FC<SkiAreaSelectorProps> = ({ areas, onSelect, euAreasUrl, computedOnly = false, placeholder, menuPlacement = 'bottom', recents = false, onRoute, onLeave }) => {
  const { t, lang } = useLang();
  const loader = useMemo(() => createEuAreasLoader(euAreasUrl), [euAreasUrl]);
  const [eu, setEu] = useState<EuArea[]>([]);
  const [input, setInput] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // The list loads when the search first opens, not before; a failed load is silent and the next open retries.
  const loadOnOpen = () => { void loader.ask().then(a => { if (a && alive.current) setEu(a); }); };

  const all = useMemo(() => searchOptions(areas, computedOnly ? eu.filter(a => !a.more) : eu, a => placeName(a, t)), [areas, eu, computedOnly, t]);
  const [last, setLast] = useState(() => recents ? readRecent() : []);
  const options = useMemo(() => matchOptions(all, input, 50, last), [all, input, last]);

  return (
    <div className="bg-surface rounded-btn shadow-control p-1 border border-field-border flex items-center">
      <div className="flex-1 min-w-0">
      <Select
        options={options}
        // The field is for searching: what was picked is written on the map and in the line under the field.
        value={null}
        onChange={(o: SingleValue<Option>) => { if (o && recents) setLast(addRecent(o.value)); pickArea(o, onSelect); }}
        inputValue={input}
        onInputChange={(v) => setInput(v)}
        filterOption={null}
        formatOptionLabel={(o, {context}) => {
          const note = context === 'menu' ? optionNote(o, lang, t) : '';
          return note ? <span className="block min-w-0"><span className="block">{o.label}</span><span className="block text-footnote text-ink-2">{note}</span></span> : o.label;
        }}
        onMenuOpen={loadOnOpen}
        onBlur={onLeave}
        ariaLiveMessages={spokenList(t)}
        screenReaderStatus={({count}) => format(t(countKey(count, 'search.countOne', 'search.count')), {n: count})}
        noOptionsMessage={({inputValue}) => noOptionsText(inputValue, t)}
        placeholder={placeholder ?? t('search')}
        aria-label={placeholder ?? t('search')}
        className="text-body text-ink"
        menuPortalTarget={typeof document === 'undefined' ? undefined : document.body}
        menuPosition="fixed"
        menuPlacement={menuPlacement}
        styles={selectStyles}
      />
      </div>
      {onRoute && <IconButton variant="map" label={t('route.title')} onClick={onRoute} testId="search-route"><RouteIcon/></IconButton>}
    </div>
  );
};

export default SkiAreaSelector;
