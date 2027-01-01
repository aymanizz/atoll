// The landing page. site/render.ts turns it into HTML when the site is built, so sections for missing settings are left
// out, and nothing here can respond to clicks. Use native elements for that, or load a script as theme-menu.tsx does.
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { productName } from '../shared/brand.ts';
import { Mark, mainButton, panel, plainButton, ThemeControl, TipBox } from './components.tsx';
import sizes from './images/sizes.json' with { type: 'json' };
import type { SiteSettings } from './settings.ts';

/** A picture of the demo in light and dark. */
function Picture({ name, alt }: { name: keyof typeof sizes; alt: string }) {
  return (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet={`./images/${name}-dark.webp`} />
      <img src={`./images/${name}-light.webp`} {...sizes[name]} alt={alt} loading="lazy" decoding="async" />
    </picture>
  );
}

/** Marks a claim that depends on Cloudflare's free plan, and leads to the note in the footer. */
const FreePlanNote = () => (
  <a className="note-link" href="#free-plan" aria-label="Note about the free plan">
    *
  </a>
);

const Header = ({ demo, repository }: SiteSettings) => (
  <header className="top">
    <a className="brand" href="/">
      <Mark />
      {productName}
    </a>
    <nav aria-label="Main">
      {demo && (
        <a className="demo" href={demo}>
          Demo
        </a>
      )}
      {repository && <a href={repository}>GitHub</a>}
      <a href="#privacy">Privacy</a>
      <a href="#deploy">Set up</a>
    </nav>
    <ThemeControl />
  </header>
);

const Hero = ({ demo }: SiteSettings) => (
  <section className="hero wrap">
    <h1>
      An open-source, <span className="together">easy-to-set-up,</span> <span className="together">zero-cost</span>{' '}
      personal finance dashboard for Monzo accounts.
    </h1>
    <p className="lead">
      {productName} is a private dashboard for your Monzo accounts that we deploy for you on your free Cloudflare
      account
      <FreePlanNote />.
    </p>
    <p className="actions">
      <a className={mainButton} href="#deploy">
        Set up your own
      </a>
      {demo && (
        <a className={plainButton} href={demo}>
          Try the demo
        </a>
      )}
    </p>
    <p className="small">
      This project is an unofficial project and is not affiliated with, endorsed, or sponsored by Monzo or Cloudflare.
      All trademarks and copyrights belong to their respective owners. Estimates are not financial advice.
    </p>
    <div className="screens">
      <div className="wide">
        <Picture
          name="overview"
          alt="The Overview page: total balance, October so far against a usual month, a chart of spending, and payments due in the next 30 days."
        />
      </div>
      <div className="narrow">
        <Picture name="phone" alt="The Month page on a phone: money in, money out and spending by category." />
      </div>
    </div>
  </section>
);

const features = [
  {
    title: 'Track your spending month by month',
    text: 'Compare and forecast your spending this month against your regular spending.',
    name: 'spending',
    alt: 'A chart of October spending so far against a usual month, with an estimate to the end of the month.',
  },
  {
    title: 'View your due payments',
    text: 'View your bills and subscriptions, and expected payment dates.',
    name: 'due',
    alt: 'A list of payments due in the next 30 days, with dates, names, amounts and a total.',
  },
  {
    title: 'Spending breakdown',
    text: 'View each month’s spending by category and compare it against your usual spend.',
    name: 'categories',
    alt: 'A table of spending by category, with the amount spent and the difference from usual.',
  },
  {
    title: 'Compare yearly spending',
    text: 'View your spending over the year and compare it to the previous year.',
    name: 'year',
    alt: 'A chart of spending in 2026 against the same dates in 2025, with an estimate to the end of the year.',
  },
  {
    title: 'Make your own pages',
    text: 'Put the widgets you choose on pages of your own, and change the period for a whole page at once.',
    name: 'page',
    alt: 'A page about food: the total spent in the last 12 months, groceries, eating out and the cost of each week, above a chart of both by month.',
  },
  {
    title: 'Build custom widgets',
    text: 'Show figures, charts, lists and tables. Pick from a form, or write SQL for anything else.',
    name: 'widget',
    alt: 'A widget that lists food shops, cafés and restaurants by the amount spent and number of visits, with a choice of groceries or eating out.',
  },
] as const;

const Features = ({ demo }: SiteSettings) => (
  <section className="wrap">
    <h2>Features</h2>
    <div className="features">
      {features.map(({ title, text, name, alt }) => (
        <article key={name}>
          <h3>{title}</h3>
          <p>{text}</p>
          <Picture name={name} alt={alt} />
        </article>
      ))}
    </div>
    <p className="aside">
      Search every transaction, filter by account, query your data with SQL and more.
      {demo && (
        <>
          {' '}
          <a href={demo}>Try the demo</a>.
        </>
      )}
    </p>
  </section>
);

const Privacy = () => (
  <section className="wrap split" id="privacy">
    <h2>Everything is private, you own the data and the dashboard</h2>
    <div>
      <ol className="route">
        <li>
          <strong>Your Monzo account</strong>
          <span>The dashboard fetches data using Monzo Developer API.</span>
        </li>
        <li>
          <strong>Your Cloudflare account</strong>
          <span>
            Cloudflare is used to run your own installation of the dashboard within the limits of Cloudflare’s free plan
            <FreePlanNote />.
          </span>
        </li>
        <li>
          <strong>Your browser</strong>
          <span>Log in through Cloudflare Zero Trust Access to your dashboard.</span>
        </li>
      </ol>
      <p>
        {productName} reads accounts, balances, pots and transactions via the Monzo Developer API. It does not make a
        payment or move money. You are trusting Cloudflare to store the data, and yourself to keep your Cloudflare and
        Monzo accounts secure.
      </p>
      <p>
        During setup, the installer will request access to your Cloudflare account. This access is used once to set up
        the dashboard. The installer does not have access to Monzo as linking your Monzo account is only done after the
        setup finishes.
      </p>
      <p>We don’t use cookies either :).</p>
    </div>
  </section>
);

const Needs = () => (
  <section className="wrap split">
    <h2>Before you start</h2>
    <ul className="rows">
      <li>
        <strong>A Monzo account</strong>
        <span>
          By default, Monzo lets you connect your own account, not other people’s. Connection requires approval on the
          Monzo mobile app.
        </span>
      </li>
      <li>
        <strong>A Cloudflare account</strong>
        <span>
          Cloudflare runs the dashboard and handles sign-in, all on the free plan
          <FreePlanNote />.
        </span>
      </li>
    </ul>
  </section>
);

const costs: { name: string; detail?: ReactNode }[] = [
  {
    name: 'Running the app',
    detail: (
      <>
        Workers Free, 100,000 requests a day<sup>1</sup>
      </>
    ),
  },
  { name: 'Storing your transactions', detail: 'Durable Objects, 5 GB in total' },
  {
    name: 'Sign-in',
    detail: (
      <>
        Zero Trust Free<sup>2</sup>
      </>
    ),
  },
  { name: 'Monzo’s developer API' },
];

const amount = 'text-right align-top tabular-nums';

const Costs = () => (
  <section className="wrap split" id="costs">
    <div>
      <h2>Free to host and run</h2>
      <p>One person’s use should fit well inside Cloudflare’s free allowances.</p>
    </div>
    <div>
      <Table className="mb-6 text-base">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="text-sm">
              Each month
            </TableHead>
            <TableHead scope="col" className="text-right text-sm">
              Cost
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {costs.map(({ name, detail }) => (
            <TableRow key={name}>
              <TableHead scope="row" className="h-auto py-3 text-base font-medium whitespace-normal text-foreground">
                {name}
                {detail && <span className="block text-sm font-normal text-muted-foreground">{detail}</span>}
              </TableHead>
              <TableCell className={cn(amount, 'py-3 sm:h-auto')}>£0.00</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter className="text-2xl font-semibold">
          <TableRow>
            <TableHead scope="row" className="h-16 text-2xl font-semibold text-foreground">
              Total
            </TableHead>
            <TableCell className="text-right tabular-nums">£0.00</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
      <p className="small">
        <sup>1</sup> The free plan limits how long each request can run. If a very long history needs more, Cloudflare’s
        paid plan starts at US$5 a month, and you would have to choose it. Your own web address is optional and costs
        whatever the domain does.
      </p>
      <p className="small">
        <sup>2</sup> Cloudflare asks for payment details when you turn on Zero Trust, even for the free plan, which it
        doesn’t charge for.
      </p>
    </div>
  </section>
);

const Deploy = ({ installer, support }: SiteSettings) => (
  <section className="deploy" id="deploy">
    <div className="wrap split">
      <div>
        <h2>Set up your own</h2>
        <ol className="steps">
          <li>
            <strong>Press Install.</strong> Enter your email address and approve access in Cloudflare. The installer
            deploys the dashboard on your account and sets up its sign-in.
          </li>
          <li>
            <strong>Choose Cloudflare’s free plan.</strong> Follow the guide on the installer. Cloudflare may ask for
            payment details.
          </li>
          <li>
            <strong>Connect to Monzo.</strong> We will guide you through filling in a short form on Monzo’s developer
            site.
          </li>
          <li>
            <strong>Approve the connection on your phone.</strong> Tap approve in the Monzo app and keep the page open
            to import your data.
          </li>
        </ol>
      </div>
      <div>
        <Card className={panel} id="deploy-step">
          <h3 className="mb-2 text-2xl">Install it</h3>
          <p>
            You’ll sign in to Cloudflare and approve access to add the dashboard. If you don’t have an account, you can
            make a free one there.
          </p>
          <a className={cn(mainButton, 'mb-4 w-full')} href={installer}>
            Install {productName}
          </a>
          <p className="small">It takes a few minutes. The access ends when the installation does.</p>
        </Card>
        {support && <TipBox className="mt-6" address={support} image="./images/ko-fi.png" />}
      </div>
    </div>
  </section>
);

const faqItems = [
  [
    'Is this made by Monzo?',
    'No, it’s a separate project that uses Monzo’s public developer API. If something breaks, Monzo can’t help.',
  ],
  ['Does it work with other banks?', 'No, only Monzo accounts in the UK.'],
  [
    'Will I see my whole history?',
    'Usually. You get about five minutes to import everything, and after that Monzo only shares the last 90 days. If it runs out of time, reconnect and it’ll pick up where it left off.',
  ],
  [
    'Does it stay up to date?',
    'Yes. It updates every day, whenever you open it, and when you press Refresh. Now and then Monzo will ask you to approve it again.',
  ],
  [
    'Can I share it with my partner?',
    'Yes. Add their email address in the installer, when you install it or later. You share one dashboard, and they can do everything you can.',
  ],
  [
    'How do I get updates?',
    'Run the installer again. It finds your dashboard and updates it, and your data and settings are kept.',
  ],
  [
    'How do I remove it?',
    'Choose Disconnect Monzo in Settings, which deletes the imported transactions and ends the connection. Then delete the Worker and its Access application in Cloudflare.',
  ],
];

const Faq = () => (
  <section className="wrap split" id="faq">
    <h2>FAQ</h2>
    <div className="faq">
      {faqItems.map(([question, answer]) => (
        <details key={question}>
          <summary>{question}</summary>
          <p>{answer}</p>
        </details>
      ))}
    </div>
  </section>
);

const Footer = ({ demo, repository }: SiteSettings) => (
  <footer className="wrap">
    <p className="brand">
      <Mark />
      {productName}
    </p>
    <p className="small">
      An unofficial project, not affiliated with Monzo or Cloudflare. Estimates are not financial advice.
    </p>
    <p className="small">
      {demo && <a href={demo}>Demo</a>} {repository && <a href={repository}>GitHub</a>}
    </p>
    <p className="small footnote" id="free-plan">
      * Cloudflare’s free plan covers typical personal use as of December 2026, though we can’t guarantee it always
      will. If you go over a daily limit, the dashboard may stop working until the next day. You won’t be charged unless
      you choose a paid plan.
    </p>
    <p className="small footnote">This project was made with the help of AI tools and may contain mistakes.</p>
  </footer>
);

export const landingPage = (settings: SiteSettings) => (
  <>
    <a className="skip" href="#main">
      Skip to content
    </a>
    <Header {...settings} />
    <main id="main">
      <Hero {...settings} />
      <Features {...settings} />
      <Privacy />
      <Needs />
      <Costs />
      <Deploy {...settings} />
      <Faq />
    </main>
    <Footer {...settings} />
  </>
);

export const missingPage = () => (
  <main className="wrap missing">
    <h1>There’s no page here</h1>
    <p className="lead">The address may be wrong, or the page may have moved.</p>
    <p>
      <a className={mainButton} href="/">
        Go to the home page
      </a>
    </p>
  </main>
);
