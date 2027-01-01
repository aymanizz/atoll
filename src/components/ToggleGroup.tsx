import { ToggleGroup as ToggleGroupRoot, ToggleGroupItem } from '@/components/ui/toggle-group';

/** A row of buttons for choosing one of a few options. */
export default function ToggleGroup<Option extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: Option; label: string }[];
  /** Empty when none of them applies. */
  value: Option | '';
  onChange: (value: Option) => void;
}) {
  return (
    <ToggleGroupRoot
      aria-label={label}
      spacing={0}
      value={value ? [value] : []}
      // Pressing the chosen option again would clear it, so that is ignored.
      onValueChange={([next]) => next && onChange(next as Option)}
      className="rounded-md border border-input shadow-xs"
    >
      {options.map(option => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-8 min-w-0 group-data-[spacing=0]/toggle-group:px-2.5 max-sm:group-data-[spacing=0]/toggle-group:px-1.5"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroupRoot>
  );
}
