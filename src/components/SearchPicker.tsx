import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox';

interface Option {
  key: string;
  name: string;
}

/** A button that opens a list to search. Give it the keys chosen to pick several, or leave them out to pick one. */
export default function SearchPicker({
  label,
  placeholder,
  options,
  chosen,
  onChange,
  children,
}: {
  label: string;
  placeholder: string;
  options: Option[];
  chosen?: string[];
  /** Receives every key chosen, or the one picked. */
  onChange: (keys: string[]) => void;
  /** The button's text. */
  children: ReactNode;
}) {
  return (
    <Combobox
      items={options}
      multiple={chosen !== undefined}
      value={chosen ? options.filter(({ key }) => chosen.includes(key)) : null}
      onValueChange={(value: Option | Option[] | null) => {
        if (value) onChange([value].flat().map(({ key }) => key));
      }}
      itemToStringLabel={({ name }: Option) => name}
      itemToStringValue={({ key }: Option) => key}
      isItemEqualToValue={(a: Option, b: Option) => a.key === b.key}
    >
      <ComboboxTrigger aria-label={label} render={<Button type="button" variant="outline" size="sm" />}>
        {children}
      </ComboboxTrigger>
      <ComboboxContent align="end" aria-label={label} className="w-80">
        <ComboboxInput aria-label={placeholder} placeholder={placeholder} showTrigger={false} />
        <ComboboxEmpty>No matches.</ComboboxEmpty>
        <ComboboxList>
          {(option: Option) => (
            <ComboboxItem key={option.key} value={option}>
              <span className="min-w-0 flex-1 wrap-break-word">{option.name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
