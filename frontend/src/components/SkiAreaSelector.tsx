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
    <div className="bg-white rounded-md shadow-md p-1 border border-gray-300">
      <Select
        options={options}
        onChange={handleChange}
        placeholder={t('search')}
        aria-label={t('search')}
        isClearable={true}
        className="text-base text-black"
        menuPortalTarget={document.body}
        menuPosition="fixed"
        styles={{
          control: (base) => ({
            ...base,
            border: 'none',
            boxShadow: 'none',
            minHeight: '34px',
            fontSize: '16px',
          }),
          placeholder: (base) => ({
            ...base,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }),
          menuPortal: (base) => ({
            ...base,
            zIndex: 1500
          }),
          input: (base) => ({
            ...base,
            fontSize: '16px'
          })
        }}
      />
    </div>
  );
};

export default SkiAreaSelector;
