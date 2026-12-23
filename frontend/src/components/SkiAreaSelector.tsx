import React, {useEffect, useMemo, useRef, useState} from 'react';
import Select, { SingleValue, StylesConfig } from 'react-select';
import { useLang } from '../i18n';
import {IconButton} from '../ui/Button';
import {RouteIcon} from '../ui/icons';
import {createEuAreasLoader, EuArea, matchOptions, searchOptions} from '../map/euAreas';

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
  /** Shows a route button inside the field (the map has routing); it plans a route. */
  onRoute?: () => void;
}

export interface Option {
  value: string;
  label: string;
  coords: [number, number];
  /** European areas only: the areas.json id. */
  id?: string;
  /** A European area that is listed before anything is typed. */
  listed?: true;
  /** The label folded for matching (see euAreas.fold). */
  key?: string;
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

const SkiAreaSelector: React.FC<SkiAreaSelectorProps> = ({ areas, onSelect, euAreasUrl, computedOnly = false, placeholder, menuPlacement = 'bottom', onRoute }) => {
  const { t } = useLang();
  const loader = useMemo(() => createEuAreasLoader(euAreasUrl), [euAreasUrl]);
  const [eu, setEu] = useState<EuArea[]>([]);
  const [input, setInput] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // The list loads when the search first opens, not before; a failed load is silent and the next open retries.
  const loadOnOpen = () => { void loader.ask().then(a => { if (a && alive.current) setEu(a); }); };

  const all = useMemo(() => searchOptions(areas, computedOnly ? eu.filter(a => !a.more) : eu), [areas, eu, computedOnly]);
  const options = useMemo(() => matchOptions(all, input), [all, input]);

  return (
    <div className="bg-surface rounded-btn shadow-control p-1 border border-field-border flex items-center">
      <div className="flex-1 min-w-0">
      <Select
        options={options}
        onChange={(o: SingleValue<Option>) => pickArea(o, onSelect)}
        inputValue={input}
        onInputChange={(v) => setInput(v)}
        filterOption={null}
        onMenuOpen={loadOnOpen}
        noOptionsMessage={({inputValue}) => noOptionsText(inputValue, t)}
        placeholder={placeholder ?? t('search')}
        aria-label={placeholder ?? t('search')}
        isClearable={true}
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
