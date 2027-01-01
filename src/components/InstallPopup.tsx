import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { installSteps, installText } from '../install.ts';
import { useStoredPreference } from '../stored-preference.ts';
import { useInstall } from '../use-install.ts';

/** Offers to install the dashboard as an app, until it is installed or dismissed. */
export default function InstallPopup() {
  const install = useInstall();
  const [choice, setChoice] = useStoredPreference('atoll-install', ['ask', 'dismissed'], 'ask');
  if (!install || choice === 'dismissed') return null;
  const { method } = install;
  const dismiss = () => setChoice('dismissed');

  return (
    <Card
      role="complementary"
      aria-labelledby="install-title"
      // It lies over the page, so a look that lets cards show what is behind them treats it as a popup.
      data-floating
      className="fixed right-[calc(1rem+var(--safe-right))] bottom-[calc(5rem+var(--safe-bottom))] left-[calc(1rem+var(--safe-left))] z-20 gap-0 p-4 shadow-md sm:left-auto sm:w-88 lg:bottom-[calc(1.5rem+var(--safe-bottom))]"
    >
      <h2 id="install-title" data-slot="card-title" className="pr-8 text-base font-semibold">
        {installText.title}
      </h2>
      <p className="mt-1 text-muted-foreground">{installText.description}</p>
      {method !== 'prompt' && <p className="mt-2">{installSteps[method]}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {method === 'prompt' ? (
          <>
            <Button type="button" size="sm" variant="outline" onClick={dismiss}>
              Not now
            </Button>
            <Button type="button" size="sm" onClick={async () => !(await install.install()) && dismiss()}>
              Install
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={dismiss}>
            Got it
          </Button>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        className="absolute top-2 right-2"
        onClick={dismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </Card>
  );
}
