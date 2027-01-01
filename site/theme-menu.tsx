// The light and dark menu in the header. It is the only React that runs in the browser on the landing page and installer,
// and it loads after the page. theme.js applies the choice.
import { useState } from 'react';
import { CSPProvider } from '@base-ui/react/csp-provider';
import { Monitor, Moon, Sun } from 'lucide-react';
import { createRoot } from 'react-dom/client';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const options = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

function ThemeMenu() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'system');
  const { label, icon: Icon } = options.find(({ value }) => value === theme)!;

  return (
    <Select
      items={options}
      value={theme}
      onValueChange={value => {
        if (value === null) return;
        setTheme(value);
        document.dispatchEvent(new CustomEvent('choose-theme', { detail: value }));
      }}
    >
      <SelectTrigger
        aria-label={`Appearance: ${label}`}
        className="w-9 justify-center border-transparent bg-transparent p-0 text-muted-foreground hover:text-foreground data-[size=default]:h-9 [&>svg:last-child]:hidden"
      >
        <Icon aria-hidden="true" className="size-5" />
        <SelectValue className="sr-only" />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map(({ value, label, icon: OptionIcon }) => (
            <SelectItem key={value} value={value}>
              <OptionIcon aria-hidden="true" className="self-center" />
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

// The pages do not allow style elements, which would only hide a scrollbar that this short menu never has.
createRoot(document.querySelector('.theme')!).render(
  <CSPProvider disableStyleElements>
    <ThemeMenu />
  </CSPProvider>,
);
