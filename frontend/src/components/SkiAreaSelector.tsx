import React from 'react';
import Select, { SingleValue, StylesConfig } from 'react-select';
import { useLang } from '../i18n';

interface SkiAreaSelectorProps {
  areas: Record<string, [number, number]>;
  onSelect: (coords: [number, number], name: string) => void;
}

export interface Option {
  value: string;
  label: string;
  coords: [number, number];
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

/** A pick in the list: the area's coordinates and its name. */
export function pickArea(option: SingleValue<Option>, onSelect: SkiAreaSelectorProps['onSelect']) {
  if (option) onSelect(option.coords, option.label);
}

const SkiAreaSelector: React.FC<SkiAreaSelectorProps> = ({ areas, onSelect }) => {
  const { t } = useLang();
  const options: Option[] = Object.entries(areas)
    .sort(([nameA], [nameB]) => nameA.localeCompare(nameB))
    .map(([name, coords]) => ({
      value: name,
      label: name,
      coords: coords
    }));

  const handleChange = (selectedOption: SingleValue<Option>) => {
    pickArea(selectedOption, onSelect);
  };

  return (
    <div className="bg-surface rounded-btn shadow-control p-1 border border-field-border">
      <Select
        options={options}
        onChange={handleChange}
        placeholder={t('search')}
        aria-label={t('search')}
        isClearable={true}
        className="text-body text-ink"
        menuPortalTarget={document.body}
        menuPosition="fixed"
        styles={selectStyles}
      />
    </div>
  );
};

export default SkiAreaSelector;
