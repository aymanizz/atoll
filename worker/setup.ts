import { markPaths, productName } from '../shared/brand.ts';
import type { AccessSetting } from './access.ts';
import type { Env } from './env.ts';
import { privateResponse } from './http.ts';
import { isTokenKey } from './monzo/client.ts';

// Pages for before anyone can sign in. They are public, so they name settings but never show a value,
// read nothing from the request except its method and path, and store nothing.

type SettingName = AccessSetting | 'MONZO_TOKEN_KEY';

interface Problem {
  name: SettingName;
  /** False when there is a value of the wrong form. */
  missing: boolean;
}

/** Explains how to finish the deployment. The names are the Access settings that are missing or malformed. */
export function serveSetup(request: Request, env: Env, names: AccessSetting[]) {
  // The key can be added later, but doing it now saves a second visit to Cloudflare.
  const problems = [...names, ...(isTokenKey(env.MONZO_TOKEN_KEY) ? [] : (['MONZO_TOKEN_KEY'] as const))].map(name => ({
    name,
    missing: !env[name]?.trim(),
  }));
  return page(request, {
    status: 503,
    title: 'Finish setting up your dashboard',
    message: `Cloudflare Access is not set up. Missing or invalid settings: ${names.join(', ')}.`,
    body: setupBody(problems),
  });
}

/** Refuses a request without a valid sign-in. */
export function signInRequired(request: Request) {
  return page(request, {
    status: 403,
    title: 'Sign-in not confirmed',
    message: 'Cloudflare Access sign-in required.',
    body: refusedBody,
  });
}

/** For someone who arrives before the owner. The data is stored under the owner's ID, which is not known yet. */
export function ownerNeeded(request: Request) {
  const message = 'The person who installed this dashboard has to open it once first.';
  if (new URL(request.url).pathname.startsWith('/api/')) {
    return privateResponse(Response.json({ error: message }, { status: 409 }));
  }
  return page(request, {
    status: 409,
    title: 'Not opened yet',
    message,
    body: `<p class="lead">You are signed in. ${message} Ask them to open it, then try again.</p>
<p><a class="button" href="/">Try again</a></p>`,
  });
}

/** A page for a browser, or the message alone for anything else. */
function page(
  request: Request,
  { status, title, message, body }: { status: number; title: string; message: string; body: string },
) {
  const readsPage = request.method === 'GET' || request.method === 'HEAD';
  if (!readsPage || new URL(request.url).pathname.startsWith('/api/')) {
    return privateResponse(new Response(message, { status }));
  }
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const html = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title} - ${productName}</title>
<style nonce="${nonce}">${styles}</style>
</head>
<body>
<main>
<p class="brand">${mark}${productName}</p>
<h1>${title}</h1>
${body}
</main>
<script nonce="${nonce}">${script}</script>
</body>
</html>`;
  return privateResponse(
    new Response(request.method === 'HEAD' ? null : html, {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }),
    `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  );
}

const dashboardLink = (path: string, label: string) =>
  `<a href="https://dash.cloudflare.com/?to=/:account/${path}" target="_blank" rel="noreferrer">${label}<span class="hidden"> (opens in a new tab)</span></a>`;
const workers = dashboardLink('workers-and-pages', 'Workers &amp; Pages');

const help: Record<SettingName, string> = {
  ACCESS_ISSUER: `<p>Your team’s sign-in address, in the form <code>https://your-team.cloudflareaccess.com</code>, with nothing after <code>.com</code>. Your team name is in Cloudflare under <b>Zero Trust → Settings</b>.</p>`,
  ACCESS_AUD: `<p>The code that identifies this dashboard to Cloudflare. In <b>Zero Trust → Access controls → Applications</b>, select <b>Edit</b> on the application for this dashboard. Under <b>Additional settings</b>, copy the <b>Application Audience (AUD) Tag</b>. It is 64 letters and numbers.</p>`,
  ACCESS_ALLOWED_EMAIL: `<p>Your email address, which marks you as the owner of the data. Use the address you sign in to Cloudflare with, unless you set up another way to sign in.</p>`,
  MONZO_TOKEN_KEY: `<p>A random key that encrypts your Monzo connection. Make one here. It is created in your browser and is not sent anywhere.</p>
<p class="key" hidden><code id="key"></code></p>
<p><button type="button" id="make-key">Make a key</button></p>
<noscript><p>Scripts are turned off, so make one in a terminal with <code>openssl rand -base64 32</code>.</p></noscript>
<p class="note">Add it once and leave it alone. Changing it later means connecting Monzo again.</p>`,
};

function setupBody(problems: Problem[]) {
  const settings = problems
    .map(
      ({ name, missing }) => `<li>
<div class="name"><code>${name}</code><button type="button" data-copy="${name}">Copy name</button></div>
<p class="state">${missing ? 'Not added yet' : 'Added, but not in the right form'}</p>
${help[name]}
</li>`,
    )
    .join('\n');
  return `<p class="lead">It is deployed. Until only you can sign in, it stays closed and shows no data. Two things are left, both in your Cloudflare account. Allow about ten minutes.</p>
<section>
<h2>1. Turn on sign-in</h2>
<p>If you have already done this, go to part 2.</p>
<ol>
<li>Open ${workers} and select this dashboard.</li>
<li>Open the <b>Access</b> tab and select <b>Protect this Worker behind Access</b>.</li>
<li>Choose <b>All traffic</b>.</li>
<li>Under <b>Authentication policy</b>, choose <b>Cloudflare account</b>, then <b>Apply Access</b>.</li>
</ol>
<p>Everyone who is a member of this Cloudflare account can then open the dashboard. If you share the account, change the policy in <b>Zero Trust → Access controls → Applications</b> to allow only your email address.</p>
<p>This gives the dashboard its own Access application. Do not share one with your other sites, because a sign-in to them would count here too.</p>
<p class="note">The first time, Cloudflare asks you to set up Zero Trust: choose a team name and the <b>Free</b> plan. It asks for payment details even for the Free plan, which costs nothing.</p>
</section>
<section>
<h2>2. Add ${problems.length === 1 ? 'one setting' : `${problems.length} settings`}</h2>
<ol>
<li>Open ${workers} and select this dashboard.</li>
<li>Go to <b>Settings</b> and find <b>Variables and Secrets</b>.</li>
<li>Select <b>Add</b> for each setting below. Choose the type <b>Secret</b> and use the exact name.</li>
<li>Select <b>Deploy</b>.</li>
</ol>
<ul class="settings">
${settings}
</ul>
</section>
<section>
<h2>3. Open your dashboard</h2>
<p>Cloudflare asks you to sign in, then the dashboard helps you connect Monzo. If this page comes back, it lists what still needs attention.</p>
<p><a class="button" href="/">Check again</a></p>
</section>
<p class="hidden" role="status" id="status"></p>`;
}

const refusedBody = `<p class="lead">This dashboard is private, and it could not confirm that you may open it.</p>
<p class="lead"><a class="button" href="/">Try again</a></p>
<section>
<h2>If this is your dashboard</h2>
<ul>
<li>Sign in with the exact email address you chose for it. To switch, <a href="/cdn-cgi/access/logout">sign out</a> first.</li>
<li>If Cloudflare never asked you to sign in, turn on sign-in: open ${workers}, select this dashboard, then its <b>Access</b> tab.</li>
<li>If you have just set it up, check <code>ACCESS_ISSUER</code>, <code>ACCESS_AUD</code> and <code>ACCESS_ALLOWED_EMAIL</code> under <b>Settings → Variables and Secrets</b>. The audience tag changes if the Access application is deleted and made again.</li>
</ul>
</section>`;

const mark = `<svg viewBox="0 0 40 40" width="28" height="28" aria-hidden="true"><rect width="40" height="40" rx="8"/><g transform="translate(8 8)">${markPaths.map(path => `<path d="${path}"/>`).join('')}</g></svg>`;

// The colours of the default theme, as the page cannot load the dashboard's own files.
const styles = `
:root{color-scheme:light dark;--page:light-dark(oklch(.987 .005 197),oklch(.148 .01 229));--card:light-dark(#fff,oklch(.218 .02 224));--text:light-dark(oklch(.148 .01 229),oklch(.987 .005 197));--soft:light-dark(oklch(.5 .052 214),oklch(.723 .035 214));--line:light-dark(oklch(.925 .012 214),#ffffff1a);--link:light-dark(oklch(.52 .105 223),oklch(.76 .12 215));--accent:#0e7490}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--text);font:16px/1.55 "Inter Variable",Inter,system-ui,sans-serif}
main{max-width:42rem;margin:0 auto;padding:1.5rem 1rem 4rem}
.brand{display:flex;align-items:center;gap:.6rem;font-weight:600;margin:0 0 2.5rem}
.brand rect{fill:var(--accent)}
.brand path{fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
h1{font-size:1.75rem;line-height:1.2;letter-spacing:-.02em;margin:0 0 .75rem}
h2{font-size:1.125rem;margin:0 0 .5rem}
p{margin:0 0 .75rem}
.lead{color:var(--soft);margin-bottom:1.75rem}
section{background:var(--card);border:1px solid var(--line);padding:1.25rem;margin:0 0 1rem}
section>:last-child{margin-bottom:0}
ol,ul{margin:0 0 .75rem;padding-left:1.4rem}
li{margin:.3rem 0}
.note,.state{color:var(--soft);font-size:.875rem}
.settings{list-style:none;padding:0;margin-top:1rem}
.settings>li{border-top:1px solid var(--line);padding:1rem 0 .25rem;margin:0}
.name{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem}
.name code{font-weight:600;font-size:1rem}
.state{margin-bottom:.5rem}
code{font-family:ui-monospace,Menlo,monospace;font-size:.875em;overflow-wrap:anywhere}
a{color:var(--link)}
button,.button{display:inline-block;font:inherit;font-size:.875rem;font-weight:500;color:var(--text);background:transparent;border:1px solid var(--line);padding:.5rem 1rem;min-height:2.5rem;cursor:pointer}
.button{background:var(--accent);border-color:var(--accent);color:#fff;text-decoration:none}
:is(a,button):focus-visible{outline:2px solid var(--link);outline-offset:2px}
.hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
`;

const script = `
const status = document.getElementById('status');
async function copy(button, text) {
  const label = button.textContent;
  let copied = true;
  try { await navigator.clipboard.writeText(text); } catch { copied = false; }
  button.textContent = copied ? 'Copied' : 'Select it to copy';
  status.textContent = copied ? 'Copied' : 'Could not copy. Select the text instead.';
  setTimeout(() => { button.textContent = label; status.textContent = ''; }, 2000);
}
for (const button of document.querySelectorAll('[data-copy]')) button.addEventListener('click', () => copy(button, button.dataset.copy));
const make = document.getElementById('make-key');
make?.addEventListener('click', () => {
  const key = document.getElementById('key');
  if (key.textContent) return copy(make, key.textContent);
  key.textContent = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  key.parentElement.hidden = false;
  make.textContent = 'Copy key';
  status.textContent = 'Key made. Select Copy key to copy it.';
});
`;
