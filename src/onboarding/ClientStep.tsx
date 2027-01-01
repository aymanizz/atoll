import { useState } from 'react';
import Panel from '@/components/Panel';
import { Button } from '@/components/ui/button';
import { productName } from '../../shared/brand.ts';
import type { MonzoSetup } from '../../shared/snapshot.ts';
import ClientForm from './ClientForm.tsx';
import CopyValue from './CopyValue.tsx';
import OutsideLink from './OutsideLink.tsx';
import StepFrame from './StepFrame.tsx';

const listClass = 'list-decimal space-y-3 pl-5 marker:text-muted-foreground';

export default function ClientStep({
  setup,
  onReload,
  onNext,
  onBack,
}: {
  setup: MonzoSetup;
  /** Reads what the connection still needs again. */
  onReload: () => Promise<void>;
  onNext: () => void;
  onBack: () => void;
}) {
  const [replacing, setReplacing] = useState(false);
  if (!setup.tokenKey) return <TokenKeyStep onReload={onReload} onBack={onBack} />;

  if (setup.client && !replacing) {
    return (
      <StepFrame
        title="Your Monzo client is saved"
        intro="Its secret is encrypted and cannot be shown again."
        onBack={onBack}
        onNext={onNext}
      >
        {setup.client === 'saved' && (
          <Button type="button" variant="outline" onClick={() => setReplacing(true)}>
            Enter different details
          </Button>
        )}
      </StepFrame>
    );
  }

  return (
    <StepFrame
      title="Create a Monzo client"
      intro="A client is what lets this dashboard, and nothing else, ask Monzo for your data. You make it once on Monzo’s developer site."
    >
      <Panel title="On Monzo’s site">
        <ol className={listClass}>
          <li>
            Open <OutsideLink href="https://developers.monzo.com/">developers.monzo.com</OutsideLink> and sign in with
            your Monzo email address. Approve the sign-in in the Monzo app if it asks.
          </li>
          <li>
            Go to <strong className="font-medium">Clients</strong> and choose{' '}
            <strong className="font-medium">New OAuth Client</strong>.
          </li>
          <li className="space-y-3">
            <p>Fill in the form with these. Leave Logo URL empty.</p>
            <CopyValue label="Name" value={productName} />
            <CopyValue label="Redirect URLs" value={`${window.location.origin}/api/monzo/callback`} />
            <CopyValue label="Description" value="My own finance dashboard" />
            <div>
              <p className="text-muted-foreground">Confidentiality</p>
              <p className="mt-1">
                Change this to <strong className="font-medium">Confidential</strong>. Otherwise the connection ends
                after a few hours, and you would have to make a new client to fix it.
              </p>
            </div>
          </li>
          <li>
            Choose <strong className="font-medium">Submit</strong>, then select the new client under{' '}
            <strong className="font-medium">Your OAuth Clients</strong>.
          </li>
          <li>
            Check that <strong className="font-medium">Confidential</strong> says true. Then copy the{' '}
            <strong className="font-medium">Client ID</strong>, which starts with oauth2client, and the whole{' '}
            <strong className="font-medium">Client secret</strong> below it. The secret is long and can run past the
            edge of the page.
          </li>
        </ol>
      </Panel>
      <ClientForm
        submitLabel="Save and continue"
        onSaved={async () => {
          await onReload();
          onNext();
        }}
        onBack={setup.client ? () => setReplacing(false) : onBack}
      />
    </StepFrame>
  );
}

/** For a deployment without the key that encrypts the connection. */
function TokenKeyStep({ onReload, onBack }: { onReload: () => Promise<void>; onBack: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  return (
    <StepFrame
      title="Add an encryption key"
      intro="The dashboard encrypts your Monzo connection with a key that only your Cloudflare account holds. The key is missing or not in the right form."
      onBack={onBack}
      onNext={async () => {
        setChecked(false);
        await onReload();
        setChecked(true);
      }}
      nextLabel="Check again"
      notice={checked && 'The key is not there yet. After you select Deploy, it can take a minute to arrive.'}
    >
      <Panel title="In Cloudflare">
        <ol className={listClass}>
          <li className="space-y-3">
            <p>Make a key. It is made in your browser and is not sent anywhere.</p>
            {key ? (
              <CopyValue label="Key" value={key} />
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => setKey(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))))}
              >
                Make a key
              </Button>
            )}
          </li>
          <li>
            Open{' '}
            <OutsideLink href="https://dash.cloudflare.com/?to=/:account/workers-and-pages">
              Workers & Pages
            </OutsideLink>
            , select this dashboard, then <strong className="font-medium">Settings</strong>.
          </li>
          <li className="space-y-3">
            <p>
              Under <strong className="font-medium">Variables and Secrets</strong>, select{' '}
              <strong className="font-medium">Add</strong>. Choose the type{' '}
              <strong className="font-medium">Secret</strong>, use this name, and paste the key as its value.
            </p>
            <CopyValue label="Variable name" value="MONZO_TOKEN_KEY" />
          </li>
          <li>
            Select <strong className="font-medium">Deploy</strong>. Do not change the key later, or you will have to
            connect Monzo again.
          </li>
        </ol>
      </Panel>
    </StepFrame>
  );
}
