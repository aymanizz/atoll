// The installer's pages. The Worker turns them into plain HTML, so nothing here can respond to clicks. Forms do the work,
// and installer/build.ts makes the styles and scripts.
import type { ComponentProps, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { markPaths, productName } from '../shared/brand.ts';
import { isNewer, shortBuild, type Release } from '../shared/release.ts';
import { Mark, mainButton, plainButton, ThemeControl, TipBox } from '../site/components.tsx';
import { defaultName } from './address.ts';
import { undoing } from './install.ts';
import { worksForOthers, type LoginMethod } from './login.ts';
import { base, isUpToDate, type Session } from './session.ts';

const [ring, islet] = markPaths;

/** The mark on its own, which moves while the installer works. */
const Hero = ({ working = false }: { working?: boolean }) => (
  <svg
    className={working ? 'hero working' : 'hero'}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    aria-hidden="true"
  >
    {working && <circle className="ripple" cx="12" cy="12" r="8" />}
    <g>
      <path d={ring} />
      <path className="islet" d={islet} />
    </g>
  </svg>
);

const Note = (props: ComponentProps<'p'>) => (
  <p {...props} className={cn('text-sm text-muted-foreground', props.className)} />
);

const NewTab = ({ children, ...props }: ComponentProps<'a'>) => (
  <a {...props} target="_blank" rel="noopener">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

const Submit = ({ plain = false, children }: { plain?: boolean; children: ReactNode }) => (
  <Button type="submit" size="lg" variant={plain ? 'outline' : 'default'} className="text-base">
    {children}
  </Button>
);

/** A form that is only a button. */
const Action = ({ to, plain, children }: { to: string; plain?: boolean; children: ReactNode }) => (
  <form method="post" action={`${base}/${to}`} className="mt-4">
    <Submit plain={plain}>{children}</Submit>
  </form>
);

const Finish = ({ children }: { children: ReactNode }) => (
  <Action to="finish" plain>
    {children}
  </Action>
);

const Problem = ({ children }: { children?: ReactNode }) =>
  children ? (
    <Alert variant="destructive" className="mb-4">
      <AlertDescription className="text-base">{children}</AlertDescription>
    </Alert>
  ) : null;

const Success = ({ children }: { children: ReactNode }) => (
  <Alert role="status" className="mb-4 after:bg-primary">
    <AlertTitle className="text-base">{children}</AlertTitle>
  </Alert>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card className="my-6 block p-5 text-base [&>:last-child]:mb-0">
    <h2 className="mb-2 text-xl">{title}</h2>
    {children}
  </Card>
);

const FieldLabel = (props: ComponentProps<typeof Label>) => (
  <Label {...props} className="mb-1.5 text-base tracking-normal normal-case" />
);

/** Cloudflare lists an app until its approval is revoked there, even after its access has ended. */
const AccessNote = ({ note }: { note?: string }) =>
  note ? (
    <Note>
      {note}{' '}
      <NewTab href="https://dash.cloudflare.com/?to=/profile/access-management/authorization">
        Revoke {productName} installer in Cloudflare
      </NewTab>
    </Note>
  ) : null;

const releaseName = (release: Release) => `version ${release.version} (build ${shortBuild(release)})`;

const Steps = ({ steps }: { steps: string[] }) => (
  <ol className="steps">
    {steps.map((step, index) => {
      const [state, label] =
        index === steps.length - 1
          ? ['current', 'Now: ']
          : steps[index + 1] === undoing
            ? ['failed', 'Failed: ']
            : ['done', 'Done: '];
      return (
        <li key={step} className={state} aria-current={state === 'current' ? 'step' : undefined}>
          <span>
            <span className="sr-only">{label}</span>
            <span className="step">{step}</span>
          </span>
        </li>
      );
    })}
  </ol>
);

const PeopleForm = ({ others, button }: { others: string[]; button: string }) => (
  <form method="post" action={`${base}/people`}>
    <FieldLabel htmlFor="people">Other people’s email addresses</FieldLabel>
    <textarea
      id="people"
      name="people"
      rows={3}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      aria-describedby="people-note"
      className="mb-2 block w-full border border-input bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring"
      defaultValue={others.join('\n')}
    />
    <Note id="people-note">
      One on each line. They will share this dashboard with you and can do everything in it, including connecting and
      disconnecting Monzo.
    </Note>
    <Submit>{button}</Submit>
  </form>
);

const MethodChoices = ({ methods }: { methods: LoginMethod[] }) => (
  <>
    <fieldset aria-describedby="login-note" className="mb-3">
      <legend className="mb-1.5 font-semibold">Ways to sign in</legend>
      {methods.map(({ key, label, on }) => (
        <label key={key} className="flex items-center gap-2 py-1">
          <input type="checkbox" name="method" value={key} defaultChecked={on} />
          {label}
        </label>
      ))}
    </fieldset>
    <Note id="login-note">
      Choose one or more. You set up a passkey the first time you sign in. Cloudflare account works only for members of
      this account. Each chosen sign-in method is added to your Zero Trust team, so your other apps may use it too. Who
      can open them does not change.
    </Note>
  </>
);

/** An address to open, which is also worth reading. */
const Address = ({ hostname }: { hostname: string }) => <a href={`https://${hostname}`}>{hostname}</a>;

type Stage<Name extends Session['stage']> = Extract<Session, { stage: Name }>;

const Ready = ({ session }: { session: Stage<'ready'> }) => (
  <>
    <Problem>{session.error}</Problem>
    <p>
      It will be installed in <b>{session.account.name}</b>.
    </p>
    <form method="post" action={`${base}/install`}>
      <FieldLabel htmlFor="email">Your email address</FieldLabel>
      <Input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        defaultValue={session.email ?? ''}
        aria-describedby="email-note"
        className="mb-2 h-12 md:text-base"
      />
      <Note id="email-note">
        You’ll sign in to the dashboard with it. Use the one you sign in to Cloudflare with. You can add other people
        later.
      </Note>
      <details className="my-6" open={Boolean(session.error) || !session.isFirst}>
        <summary className="mb-4 cursor-pointer font-semibold">Name, address and sign-in options</summary>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input
          id="name"
          name="name"
          type="text"
          required
          maxLength={50}
          pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          defaultValue={session.name}
          aria-describedby="name-note"
          className="mb-2 h-12 md:text-base"
        />
        <Note id="name-note">What it is called in Cloudflare. Use lowercase letters, numbers and hyphens.</Note>
        <FieldLabel htmlFor="domain">Your own address (optional)</FieldLabel>
        <Input
          id="domain"
          name="domain"
          type="text"
          inputMode="url"
          placeholder="money.example.com"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          defaultValue={session.domain ?? ''}
          aria-describedby="domain-note"
          className="mb-2 h-12 md:text-base"
        />
        <Note id="domain-note">
          Leave it empty for a free workers.dev address. Otherwise the domain must be active in this Cloudflare account,
          and nothing else may use the address. Cloudflare sets up its DNS and certificate, which lists the address
          publicly. You cannot change it here later.
        </Note>
        <MethodChoices methods={session.methods} />
        <label className="mb-1.5 flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            name="assistants"
            value="yes"
            defaultChecked={session.assistants}
            aria-describedby="assistants-note"
          />
          Let AI assistants connect
        </label>
        <Note id="assistants-note">
          Assistants on your own computer can then read your dashboard once you sign in from them. What they read is
          sent to the company that runs them. Leave this off unless you want it. To allow one that runs on the web, find
          this dashboard in the installer again afterwards.
        </Note>
      </details>
      <Submit>Install</Submit>
    </form>
    {!session.isFirst && (
      <Action to="list" plain>
        Back to your dashboards
      </Action>
    )}
    <Finish>Cancel</Finish>
  </>
);

function Version({ existing, latest }: Pick<Stage<'found'>, 'existing' | 'latest'>) {
  const { release, owner } = existing;
  const canUpdate = !release || isNewer(latest, release);
  return (
    <Section title="Version">
      <p>
        {release
          ? `You have ${releaseName(release)}.`
          : 'Its version is not known, because it was deployed from a terminal.'}
      </p>
      {owner && !canUpdate && (
        <p>
          {isNewer(release, latest)
            ? 'It’s newer than the one offered here, so there is nothing to update.'
            : 'It’s up to date.'}
        </p>
      )}
      {owner && canUpdate && (
        <>
          <p>You can update to {releaseName(latest)}. This keeps your data and settings.</p>
          <Action to="update">Update</Action>
        </>
      )}
    </Section>
  );
}

function AssistantsSection({ session }: { session: Stage<'found'> }) {
  const { hostname, assistants } = session.existing;
  const on = assistants?.on === true;
  return (
    <Section title="AI assistants">
      {on ? (
        <p>
          They can connect at <code className="wrap-anywhere">https://{hostname}/mcp</code>. Choose what they can do in
          the dashboard, under Settings, Advanced.
        </p>
      ) : (
        <p>
          You can let an AI assistant read your dashboard, once you sign in from it. What it reads is sent to the
          company that runs it. This is off.
        </p>
      )}
      {isUpToDate(session) ? (
        <form method="post" action={`${base}/assistants`}>
          <FieldLabel htmlFor="addresses">Return addresses of assistants on the web</FieldLabel>
          <textarea
            id="addresses"
            name="addresses"
            rows={3}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="addresses-note"
            className="mb-2 block w-full border border-input bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring"
            defaultValue={assistants?.addresses.join('\n')}
          />
          <Note id="addresses-note">
            One on each line. An assistant’s own instructions give it, often as its redirect or callback URL. Assistants
            on your own computer need none, so leave this empty to allow only those.
          </Note>
          <Submit>{on ? 'Save assistants' : 'Turn on'}</Submit>
        </form>
      ) : (
        <p>Update it first, then you can change this.</p>
      )}
      {on && (
        <Action to="assistants-sign-out" plain>
          Sign out every assistant
        </Action>
      )}
      {assistants && (
        <Action to="assistants-off" plain>
          Turn off
        </Action>
      )}
    </Section>
  );
}

function Found({ session }: { session: Stage<'found'> }) {
  const { existing, latest, account, message, error } = session;
  const { hostname, owner, others, methods, otherPolicies } = existing;
  return (
    <>
      <Problem>{error}</Problem>
      {message && <Success>{message}</Success>}
      <p>
        In <b>{account.name}</b>, at <Address hostname={hostname} />.
      </p>
      {!owner && (
        <p>
          This one was not set up by the installer, so it cannot be changed here. Update it and its sign-in rules the
          way you deployed it.
        </p>
      )}
      <Version existing={existing} latest={latest} />
      {owner && (
        <>
          <Section title="Who can open it">
            <p>
              <b>{owner}</b> is the owner.
            </p>
            {otherPolicies.length > 0 && (
              <Alert role="note" variant="destructive" className="mb-4">
                <AlertTitle className="text-base">
                  Additional Access policies detected: {otherPolicies.join(', ')}
                </AlertTitle>
                <AlertDescription className="text-base">
                  These Access policies may let in people who are not listed here. Check the policies on Cloudflare.
                </AlertDescription>
              </Alert>
            )}
            {isUpToDate(session) ? (
              <PeopleForm others={others} button="Save people" />
            ) : (
              <p>Update it first, then you can change this.</p>
            )}
            <Note className="mt-4">Removing someone signs everyone out, so you may have to sign in again.</Note>
          </Section>
          <Section title="How you sign in">
            <form method="post" action={`${base}/login`}>
              <MethodChoices methods={methods} />
              <Submit>Save sign-in</Submit>
            </form>
          </Section>
          <AssistantsSection session={session} />
        </>
      )}
      <Action to="list" plain>
        See all dashboards or add another
      </Action>
      <Finish>Finish</Finish>
      <Note className="mt-4">Finishing ends the access you approved. It also ends by itself after 15 minutes.</Note>
    </>
  );
}

const Plan = ({ session }: { session: Stage<'plan'> }) => (
  <>
    <Success>✓ {productName} is installed</Success>
    <p>
      Your sign-in page uses Cloudflare Zero Trust, which asks you to choose a plan. Without one, you could lose access
      to your dashboard.
    </p>
    <Card className="my-6 block border-2 border-link p-5 text-base">
      <ol className="mb-5 list-decimal space-y-2 pl-5">
        <li>
          Open the Zero Trust settings for <b>{session.account.name}</b>. If another page opens, choose <b>Settings</b>{' '}
          in its menu.
        </li>
        <li>
          Find <b>Cloudflare One plan</b>. If it already shows a plan, there is nothing to change.
        </li>
        <li>
          If it says no plan has been chosen, choose the <b>Free</b> plan. Check that the total is $0 before you
          confirm.
        </li>
      </ol>
      <NewTab
        className={mainButton}
        href={`https://one.dash.cloudflare.com/${encodeURIComponent(session.account.id)}/settings`}
      >
        Open Zero Trust settings
      </NewTab>
    </Card>
    <Note>Cloudflare may ask for payment details, even though the Free plan costs nothing.</Note>
    <form method="post" action={`${base}/confirm-plan`}>
      <label className="my-6 flex items-center gap-3">
        <input type="checkbox" name="chosen" value="yes" required />
        This account has a Zero Trust plan
      </label>
      <Submit>Continue</Submit>
    </form>
  </>
);

function Done({ session, title, tipAddress }: { session: Stage<'done'>; title: string; tipAddress?: string }) {
  const { address, notReady, email, note, methods, assistants } = session;
  return (
    <div className={notReady ? undefined : 'text-center'}>
      {!notReady && <Hero />}
      <h1>{title}</h1>
      {notReady && (
        <Problem>
          Cloudflare was still setting it up: {notReady}. It stays private. If the link does not work, try it again in a
          few minutes.
        </Problem>
      )}
      <p>
        Sign in as <b>{email}</b>.{methods.includes('onetimepin') && ' Cloudflare may email you a code.'}
      </p>
      {methods.includes('passkeys') && (
        <p>
          To use a passkey, choose <b>Sign in with a passkey</b>, then <b>Set one up</b>.
        </p>
      )}
      <p>
        <a className={mainButton} href={address}>
          Open your dashboard
        </a>
      </p>
      {assistants && (
        <p>
          To connect an AI assistant, open the dashboard once, then follow Settings, Advanced, <b>AI assistants</b>.
        </p>
      )}
      <p>
        Save its address:
        <br />
        <a href={address}>{address.replace('https://', '')}</a>
      </p>
      <Note>If there’s nothing there yet, wait a minute and refresh.</Note>
      {tipAddress && !notReady && (
        <TipBox className="my-10 bg-card" heading="h2" address={tipAddress} image={`${base}/ko-fi.png`} />
      )}
      <Note>
        To update it or change who can open it, come back to this page. <a href={`${base}/restart`}>Start again</a>
      </Note>
      <AccessNote note={note} />
    </div>
  );
}

function draw(session: Session, tipAddress?: string): { title: string; body: ReactNode; ownHeading?: boolean } {
  switch (session.stage) {
    case 'start':
      return {
        title: `Install or update ${productName}`,
        body: (
          <>
            <Problem>{session.error}</Problem>
            <AccessNote note={session.note} />
            <p>This adds your own dashboard to your Cloudflare account, with its own storage and private sign-in.</p>
            <p>If you already have a dashboard installed, you can update it or change who can open it.</p>
            <Action to="start">Continue to Cloudflare</Action>
            <Note className="mt-4">Cloudflare will ask you to approve access. It ends when you finish here.</Note>
          </>
        ),
      };
    case 'approving':
      return {
        title: 'Waiting for Cloudflare',
        body: (
          <>
            <p>Approve access in the Cloudflare page, or start again.</p>
            <a className={plainButton} href={`${base}/restart`}>
              Start again
            </a>
          </>
        ),
      };
    case 'choose':
      return {
        title: 'Choose an account',
        body: (
          <>
            <Problem>{session.error}</Problem>
            <form method="post" action={`${base}/account`}>
              <fieldset className="mb-5">
                <legend className="mb-3">Which Cloudflare account is your dashboard in, or should it go in?</legend>
                {session.accounts.map(({ id, name }) => (
                  <label key={id} className="flex items-center gap-3 py-1.5">
                    <input type="radio" name="account" value={id} required />
                    {name}
                  </label>
                ))}
              </fieldset>
              <Submit>Continue</Submit>
            </form>
            <Finish>Cancel</Finish>
          </>
        ),
      };
    case 'list':
      return {
        title: 'Your dashboards',
        body: (
          <>
            <Problem>{session.error}</Problem>
            <p>
              In <b>{session.account.name}</b>.
            </p>
            {session.dashboards.map(({ name, hostname }) => (
              <Section key={name} title={name}>
                <p>
                  <Address hostname={hostname} />
                </p>
                <form method="post" action={`${base}/open`}>
                  <input type="hidden" name="name" value={name} />
                  <Submit plain>
                    Manage<span className="sr-only"> {name}</span>
                  </Submit>
                </form>
              </Section>
            ))}
            <p>Each dashboard has its own data, sign-in and Monzo connection.</p>
            <Action to="new">Install another</Action>
            <Finish>Finish</Finish>
          </>
        ),
      };
    case 'ready':
      return { title: 'Ready to install', body: <Ready session={session} /> };
    case 'found': {
      const { name } = session.existing;
      return {
        title: name === defaultName ? 'Your dashboard' : `Your dashboard ${name}`,
        body: <Found session={session} />,
      };
    }
    case 'installing':
      return {
        title: `${session.choices ? 'Installing' : 'Updating'} ${productName}`,
        body: (
          <>
            <Hero working />
            <p role="status" className="sr-only">
              {session.steps.at(-1)}
            </p>
            <Steps steps={session.steps} />
            <Note>
              You can leave this page and come back to it in this browser. This takes a minute or two.
              {session.choices &&
                ' In a new account or on your own domain it can take ten, while Cloudflare sets up the address.'}
            </Note>
          </>
        ),
      };
    case 'plan':
      return { title: 'Choose Cloudflare’s free plan', body: <Plan session={session} /> };
    case 'people':
      return {
        title: 'Should anyone else see it?',
        body: (
          <>
            <Problem>{session.error}</Problem>
            <p>You can let other people open your dashboard, such as a partner you share a joint account with.</p>
            {worksForOthers(session.methods) ? (
              <PeopleForm others={[]} button="Add people" />
            ) : (
              <p>
                They could not sign in with the methods you chose. To add someone, run the installer again and turn on
                codes sent by email first.
              </p>
            )}
            <Finish>Skip</Finish>
            <Note className="mt-4">To change this later, run the installer again.</Note>
          </>
        ),
      };
    case 'done': {
      const title = session.notReady ? 'Installed, but it may need a few minutes' : 'Your dashboard is ready';
      return { title, ownHeading: true, body: <Done session={session} title={title} tipAddress={tipAddress} /> };
    }
  }
}

function toHtml(session: Session, nonce: string, tipAddress?: string) {
  const { title, body, ownHeading } = draw(session, tipAddress);
  const installing = session.stage === 'installing';
  return `<!doctype html>${renderToStaticMarkup(
    <html lang="en-GB">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {installing && (
          <noscript>
            <meta httpEquiv="refresh" content="3" />
          </noscript>
        )}
        <title>{`${title} - ${productName}`}</title>
        {/* Before the styles, so that a saved choice applies from the start. */}
        <script nonce={nonce} src={`${base}/theme.js`} />
        <link rel="stylesheet" href={`${base}/styles.css`} />
        <script nonce={nonce} type="module" src={`${base}/theme-menu.js`} />
      </head>
      <body>
        <header className="top">
          <a className="brand" href="/">
            <Mark />
            {productName}
          </a>
          <ThemeControl />
        </header>
        <main>
          {!ownHeading && <h1>{title}</h1>}
          {body}
        </main>
        {installing && <script nonce={nonce} src={`${base}/steps.js`} />}
      </body>
    </html>,
  )}`;
}

/**
 * Prepared once, when the Worker starts. This page is the only one drawn outside a Durable Object, so it is the only one
 * with the free plan's 10 ms of processing time, and drawing the first page takes most of that.
 */
const startPage = toHtml({ stage: 'start' }, 'NONCE');

export function renderPage(session: Session, tipAddress?: string) {
  const nonce = crypto.randomUUID();
  const isPlainStart = session.stage === 'start' && !session.error && !session.note;
  const installing = session.stage === 'installing';
  return {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'nonce-${nonce}'; ${installing ? "connect-src 'self'; " : ''}form-action 'self' https://dash.cloudflare.com; frame-ancestors 'none'; base-uri 'none'`,
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    },
    html: isPlainStart ? startPage.replaceAll('NONCE', nonce) : toHtml(session, nonce, tipAddress),
  };
}
