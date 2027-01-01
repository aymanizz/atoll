import { useId, useState } from 'react';
import NameDialog from '@/components/NameDialog';
import { pageIconDetails } from '@/components/page-icons';
import { pageIcons, type PageIcon } from '../../shared/settings.ts';

/** Asks for the name and icon of a page that the user makes. */
export default function PageDialog({
  icon: saved = pageIcons[0],
  onSave,
  ...dialog
}: {
  title: string;
  detail: string;
  name?: string;
  icon?: PageIcon;
  action: string;
  onSave: (name: string, icon: PageIcon) => void;
  onClose: () => void;
}) {
  const group = useId();
  const [icon, setIcon] = useState(saved);
  return (
    <NameDialog {...dialog} onSave={name => onSave(name, icon)}>
      <fieldset className="space-y-1">
        <legend className="text-muted-foreground">Icon</legend>
        <div className="-mx-1 grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1">
          {pageIcons.map(name => {
            const { icon: Icon, label } = pageIconDetails[name];
            return (
              <label
                key={name}
                title={label}
                className="relative flex h-10 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-popover"
              >
                <input
                  type="radio"
                  name={group}
                  aria-label={label}
                  checked={icon === name}
                  onChange={() => setIcon(name)}
                  className="sr-only"
                />
                <Icon aria-hidden="true" className="size-5" />
              </label>
            );
          })}
        </div>
      </fieldset>
    </NameDialog>
  );
}
