import React from 'react';
import Select, { SingleValue } from 'react-select';
import { useLang } from '../i18n';

interface SkiAreaSelectorProps {
  areas: Record<string, [number, number]>;
  onSelect: (coords: [number, number]) => void;
}

interface Option {
  value: string;
  label: string;
  coords: [number, number];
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
    if (selectedOption) {
      onSelect(selectedOption.coords);
    }
  };

  return (
    <div className="bg-surface rounded-btn shadow-control border border-field-border">
      <Select
        options={options}
        onChange={handleChange}
        placeholder={t('search')}
        aria-label={t('search')}
        isClearable={true}
        className="text-body text-ink"
        menuPortalTarget={document.body}
        menuPosition="fixed"
        styles={{
          control: (base, state) => ({
            ...base,
            background: 'var(--surface)',
            border: 'none',
            borderRadius: 12,
            boxShadow: state.isFocused ? '0 0 0 2px var(--accent)' : 'none',
            minHeight: 44,
            fontSize: '16px',
          }),
          singleValue: (base) => ({...base, color: 'var(--ink)'}),
          input: (base) => ({...base, color: 'var(--ink)', fontSize: '16px'}),
          placeholder: (base) => ({
            ...base,
            color: 'var(--ink-3)',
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
            fontSize: '16px',
            color: 'var(--ink)',
            background: state.isSelected ? 'var(--accent-tint)' : state.isFocused ? 'var(--surface-2)' : 'transparent',
          }),
          noOptionsMessage: (base) => ({...base, color: 'var(--ink-2)'}),
          menuPortal: (base) => ({
            ...base,
            zIndex: 1500
          }),
        }}
      />
    </div>
  );
};

export default SkiAreaSelector;
