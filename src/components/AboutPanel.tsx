import Panel from '@/components/Panel';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { productName } from '../../shared/brand.ts';
import { shortBuild } from '../../shared/release.ts';
import { tipWording } from '../../shared/tip.ts';
import { formatTime } from '../format.ts';
import { installSteps, installText } from '../install.ts';
import type { ManualCheck, Update } from '../update-check.ts';
import { useInstall } from '../use-install.ts';

const rowClass = 'flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0';

/** Which copy of the dashboard this is, whether there is a newer one, and how to install it as an app. */
export default function AboutPanel({
  update,
  manualCheck,
  offerInstall,
}: {
  update: Update;
  /** Null where there is nothing to check. */
  manualCheck: ManualCheck | null;
  offerInstall: boolean;
}) {
  const { version, build } = atollRelease;
  return (
    <Panel title="About">
      <div className="divide-y divide-border">
        <div className={rowClass}>
          <div className="min-w-52 flex-1 text-muted-foreground">
            <p className="flex flex-wrap gap-x-3">
              <span>
                {productName} {version}
                {build && ` (build ${shortBuild(atollRelease)})`}
              </span>
              <TipLink />
            </p>
            <div aria-live="polite">
              {manualCheck?.state === 'failed' ? (
                <p>Could not check for updates. Try again later.</p>
              ) : manualCheck?.state === 'not-set-up' ? (
                <p>This copy is not set up to look for updates.</p>
              ) : (
                update.state === 'current' && (
                  <p>Up to date. Checked {formatTime(new Date(update.checkedAt).toISOString())}.</p>
                )
              )}
            </div>
            {update.state === 'available' && (
              <>
                <p className="font-medium text-foreground">
                  {productName} {update.latest.version} is available.
                </p>
                <p>Opens the installer. Your data and settings are kept.</p>
              </>
            )}
          </div>
          {manualCheck && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={manualCheck.state === 'checking'}
              onClick={manualCheck.start}
            >
              {manualCheck.state === 'checking' ? 'Checking…' : 'Check for updates'}
            </Button>
          )}
          {update.state === 'available' && (
            <a
              href={update.updateUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
            >
              Update
            </a>
          )}
        </div>
        {offerInstall && <InstallRow />}
      </div>
    </Panel>
  );
}

/** Only a link, so nothing from the other site loads here. Left out unless the build names an address. */
function TipLink() {
  const address = import.meta.env.VITE_SUPPORT_URL;
  if (!address) return null;
  const { label, note } = tipWording(address);
  return (
    <a
      href={address}
      target="_blank"
      rel="noreferrer"
      title={note}
      className="text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
    </a>
  );
}

/** Stays after the popup is dismissed, until the dashboard is installed. */
function InstallRow() {
  const install = useInstall();
  if (!install) return null;
  return (
    <div className={rowClass}>
      <div className="min-w-52 flex-1">
        <p className="font-medium">{installText.title}</p>
        <p className="text-muted-foreground">
          {installText.description}
          {install.method !== 'prompt' && ` ${installSteps[install.method]}`}
        </p>
      </div>
      {install.method === 'prompt' && (
        <Button type="button" variant="outline" size="sm" onClick={install.install}>
          Install
        </Button>
      )}
    </div>
  );
}
