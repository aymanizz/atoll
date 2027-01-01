import type { ComponentProps } from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { changeTheme, useTheme, type Appearance } from '../theme.ts';

export const appearanceOptions: { value: Appearance; label: string; icon: LucideIcon }[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

/** The appearance in use, and what changes it to the next one. */
export function useAppearance() {
  const { appearance } = useTheme();
  const index = appearanceOptions.findIndex(({ value }) => value === appearance);
  const { icon, label } = appearanceOptions[index];
  const next = appearanceOptions[(index + 1) % appearanceOptions.length].value;
  return { icon, label: `Appearance: ${label}`, onClick: () => changeTheme({ appearance: next }) };
}

/** Goes from light to dark to the system's choice. Other props let a tooltip be attached to it. */
export default function ThemeControl({ onClick, ...props }: ComponentProps<typeof Button>) {
  const { icon: Icon, label, onClick: change } = useAppearance();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      {...props}
      aria-label={label}
      onClick={event => {
        onClick?.(event);
        change();
      }}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}
