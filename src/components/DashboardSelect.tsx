import type { ComponentProps, ReactNode } from 'react';
import type { Select as SelectPrimitive } from '@base-ui/react/select';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type SelectValueOf<Multiple> = Multiple extends true ? string[] : string;

export default function DashboardSelect<Multiple extends boolean | undefined = false>({
  items,
  value,
  onValueChange,
  multiple,
  renderValue,
  ...triggerProps
}: {
  items: { value: string; label: string }[];
  value: SelectPrimitive.Root.Props<string, Multiple>['value'];
  onValueChange: (value: SelectValueOf<Multiple>) => void;
  multiple?: Multiple;
  renderValue?: () => ReactNode;
} & Omit<ComponentProps<typeof SelectTrigger>, 'value' | 'children'>) {
  return (
    <Select
      items={items}
      multiple={multiple}
      value={value}
      onValueChange={nextValue => {
        if (nextValue !== null) onValueChange(nextValue as SelectValueOf<Multiple>);
      }}
    >
      <SelectTrigger {...triggerProps}>
        <SelectValue>{renderValue}</SelectValue>
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="w-max max-w-[min(22rem,var(--available-width))] min-w-[max(9rem,var(--anchor-width))]"
      >
        <SelectGroup>
          {items.map(({ value, label }) => (
            <SelectItem key={value} value={value} className="[&>*:first-child]:whitespace-normal">
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
