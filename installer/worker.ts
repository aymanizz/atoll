// The hosted installer, served under /install on the landing site's address.
import { randomBytes } from 'node:crypto';
import type { Bundle } from './bundle.ts';
import { allowAssistants, isReturnAddress, maxAddresses, removeAssistants, signOutAssistants } from './assistants.ts';
import { freeName, isName, parseDomain } from './address.ts';
import {
  cloudflare,
  findDashboards,
  inspect,
  install,
  listAccounts,
  newLoginMethods,
  setLogin,
  setOthers,
  update,
  type Account,
} from './install.ts';
import { chosen, worksForOthers } from './login.ts';
import { beginSignIn, exchangeCode, revoke } from './oauth.ts';
import { renderPage } from './page.tsx';
import { base, isUpToDate, type Access, type Choices, type Session } from './session.ts';
import type { Release } from '../shared/release.ts';

interface Env {
  CLIENT_ID: string;
  /** Where people can tip the author. */
  SUPPORT_URL?: string;
  FILES: Pick<Fetcher, 'fetch'>;
  INSTALLATIONS: DurableObjectNamespace;
}

const cookieName = '__Host-installation';
const minute = 60_000;
const day = 24 * 60 * minute;

const maxPeople = 20;

const othersNeedCode =
  'Other people cannot sign in with the methods this dashboard accepts. Run the installer again and turn on codes sent by email first.';

const isEmail = (text: string) => text.length <= 254 && /^[^\s@,*]+@[^\s@,*]+\.[^\s@,*]+$/.test(text);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const refuse = (status: number, text: string) => new Response(text, { status });
const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

function page(session: Session, env: Env) {
  const { headers, html } = renderPage(session, env.SUPPORT_URL);
  return new Response(html, { headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return refuse(404, 'Not found');
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin)
      return refuse(403, 'Use the form on this page.');

    // The cookie is the only way to reach an installation, so its value is never logged or shown.
    const cookie = new RegExp(`(?:^|; )${cookieName}=([\\w-]{43})(?:;|$)`).exec(request.headers.get('Cookie') ?? '');
    const starting = request.method === 'POST' && url.pathname === `${base}/start`;
    if (!cookie && !starting) {
      if (request.method === 'GET' && url.pathname === base) return page({ stage: 'start' }, env);
      return url.pathname === `${base}/callback` ? refuse(403, 'This sign-in was not started here.') : redirect(base);
    }
    const id = cookie?.[1] ?? randomBytes(32).toString('base64url');
    const answer = await env.INSTALLATIONS.get(env.INSTALLATIONS.idFromName(id)).fetch(request);
    if (cookie) return answer;
    const response = new Response(answer.body, answer);
    response.headers.append(
      'Set-Cookie',
      `${cookieName}=${id}; Path=/; Max-Age=${day / 1000}; Secure; HttpOnly; SameSite=Lax`,
    );
    return response;
  },
};

/** One person's installation. It carries on when they leave the page, and forgets everything afterwards. */
export class Installation {
  private readonly storage: DurableObjectStorage;
  private readonly env: Env;
  private session: Session = { stage: 'start' };
  private busy = false;

  constructor(context: Pick<DurableObjectState, 'storage' | 'blockConcurrencyWhile'>, env: Env) {
    this.storage = context.storage;
    this.env = env;
    void context.blockConcurrencyWhile(async () => {
      this.session = (await this.storage.get<Session>('session')) ?? { stage: 'start' };
    });
  }

  private async save(session: Session) {
    this.session = session;
    await this.storage.put('session', session);
    if (session.stage === 'installing') return;
    // Access that is approved but not used ends soon. Choosing a plan can take longer.
    const waits = session.stage === 'plan' || session.stage === 'people' || session.stage === 'done';
    const keep = !waits ? 15 * minute : session.access ? 60 * minute : day;
    await this.storage.setAlarm(Date.now() + keep);
  }

  private async endAccess({ client, token }: Access) {
    try {
      await revoke(client, token);
      return 'The installer’s access has ended, but Cloudflare still lists it under your connected apps.';
    } catch (error) {
      console.error(message(error));
      return 'The installer’s access could not be ended and may still be active, so revoke it now.';
    }
  }

  private async latest() {
    const response = await this.env.FILES.fetch(`https://files${base}/version.json`);
    if (!response.ok) throw new Error('The installer could not read its version.');
    return response.json<Release>();
  }

  /** Looks for dashboards in the account. With one, it opens that, unless the whole list was asked for. */
  private async openAccount({ token, client }: Access, account: Account, listAll = false) {
    const access = { token, client };
    const { dashboards, taken } = await findDashboards(cloudflare(token), account);
    if (!dashboards.length) return this.prepare(access, account, taken, true);
    if (dashboards.length === 1 && !listAll) return this.open(access, account, dashboards[0].name);
    return this.save({ stage: 'list', ...access, account, dashboards, taken });
  }

  private async prepare({ token, client }: Access, account: Account, taken: string[], isFirst = false) {
    const methods = await newLoginMethods(cloudflare(token), account);
    await this.save({ stage: 'ready', token, client, account, name: freeName(taken), methods, isFirst });
  }

  private async open({ token, client }: Access, account: Account, name: string, message?: string) {
    const existing = await inspect(cloudflare(token), { account, name });
    if (!existing) throw new Error(`${account.name} no longer has a dashboard called ${name}.`);
    await this.save({ stage: 'found', token, client, account, existing, latest: await this.latest(), message });
  }

  private async saveLogin(session: Extract<Session, { stage: 'found' }>, keys: string[]) {
    const { account, existing } = session;
    const wrong = !keys.length
      ? 'Choose at least one way to sign in.'
      : existing.others.length && !worksForOthers(keys)
        ? othersNeedCode
        : '';
    if (wrong) return this.save({ ...session, message: undefined, error: wrong });
    try {
      const appIds = [existing.appId, ...(existing.assistants ? [existing.assistants.appId] : [])];
      await setLogin(cloudflare(session.token), account, appIds, keys);
      await this.open(session, account, existing.name, 'Saved how you sign in.');
    } catch (error) {
      console.error(message(error));
      await this.save({ ...session, message: undefined, error: message(error) });
    }
  }

  /** Changes what AI assistants can do, then reads the dashboard again. */
  private async changeAssistants(
    session: Extract<Session, { stage: 'found' }>,
    done: string,
    task: (call: ReturnType<typeof cloudflare>) => Promise<unknown>,
  ) {
    const { account, existing } = session;
    try {
      await task(cloudflare(session.token));
      await this.open(session, account, existing.name, done);
    } catch (error) {
      console.error(message(error));
      const reason = message(error);
      // Part of it may have happened, and trying again depends on which part.
      await this.open(session, account, existing.name).catch(() => {});
      const { session: current } = this;
      if (current.stage === 'found') await this.save({ ...current, message: undefined, error: reason });
    }
  }

  private async savePeople(session: Extract<Session, { stage: 'people' | 'found' }>, text: string) {
    const isNew = session.stage === 'people';
    const access = isNew ? session.access : { ...session, appId: session.existing.appId };
    if (!access) return this.finish();
    const owner = isNew ? session.email : session.existing.owner;
    const people = [...new Set(text.toLowerCase().split(/[\s,;]+/))].filter(email => email && email !== owner);
    const wrong = people.find(email => !isEmail(email));
    if (wrong) return this.save({ ...session, error: `“${wrong.slice(0, 100)}” is not an email address.` });
    const keys = isNew ? session.methods : chosen(session.existing.methods);
    if (people.length && !worksForOthers(keys)) return this.save({ ...session, error: othersNeedCode });
    if (people.length > maxPeople) return this.save({ ...session, error: `Enter up to ${maxPeople} people.` });
    const name = isNew ? session.name : session.existing.name;
    const target = { account: session.account, name, appId: access.appId };
    try {
      if (people.length || !isNew) {
        const removed = !isNew && session.existing.others.some(email => !people.includes(email));
        await setOthers(cloudflare(access.token), target, people, removed);
      }
    } catch (error) {
      console.error(message(error));
      return this.save({ ...session, error: `Not everything was saved. Try again. ${message(error)}` });
    }
    if (isNew) return this.finish();
    const existing = { ...session.existing, others: people };
    return this.save({ ...session, existing, message: 'Saved who can open it.', error: undefined });
  }

  /** Ends the access and moves on. */
  private async finish() {
    const { session } = this;
    if (session.stage === 'plan' || session.stage === 'people') {
      const { access, ...installed } = session;
      const note = access ? await this.endAccess(access) : installed.note;
      return this.save({ ...installed, stage: 'done', note, error: undefined });
    }
    if ('token' in session && session.stage !== 'installing') {
      await this.save({ stage: 'start', note: await this.endAccess(session) });
    }
  }

  /** Runs one change at a time, because a second click could repeat it. */
  private async change(task: () => Promise<unknown>) {
    if (this.busy) return redirect(base);
    this.busy = true;
    try {
      await task();
    } finally {
      this.busy = false;
    }
    return redirect(base);
  }

  private async begin({ token, client }: Access, account: Account, name: string, choices?: Choices) {
    await this.save({ stage: 'installing', steps: [], begun: false, account, name, choices, token, client });
    // An alarm may run for 15 minutes, and does not need the page to stay open.
    await this.storage.setAlarm(Date.now());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { session } = this;
    switch (`${request.method} ${url.pathname.slice(base.length)}`) {
      case 'GET ':
        return page(session, this.env);
      case 'GET /restart':
        if (session.stage === 'approving' || session.stage === 'done') await this.save({ stage: 'start' });
        return redirect(base);
      case 'POST /start': {
        if (session.stage !== 'start' && session.stage !== 'approving') return redirect(base);
        const client = { id: this.env.CLIENT_ID, redirectUri: `${url.origin}${base}/callback` };
        const { url: approval, state, verifier } = beginSignIn(client);
        await this.save({ stage: 'approving', state, verifier, client });
        return redirect(approval);
      }
      case 'GET /callback':
        return this.callback(url.searchParams);
      case 'POST /account': {
        const id = (await request.formData()).get('account');
        return this.change(async () => {
          const { session } = this;
          const account = session.stage === 'choose' && session.accounts.find(candidate => candidate.id === id);
          if (!account) return;
          await this.openAccount(session, account).catch(error => this.save({ ...session, error: message(error) }));
        });
      }
      case 'POST /install': {
        const form = await request.formData();
        const text = (field: string) => (form.get(field)?.toString() ?? '').trim().toLowerCase().slice(0, 300);
        const [email, name, domain] = [text('email'), text('name'), text('domain')];
        const keys = form.getAll('method').map(String);
        const assistants = form.get('assistants') === 'yes';
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'ready') return;
          const methods = session.methods.map(method => ({ ...method, on: keys.includes(method.key) }));
          const hostname = domain ? parseDomain(domain) : undefined;
          const error = !isEmail(email)
            ? 'Enter one email address.'
            : !isName(name)
              ? 'Use only lowercase letters, numbers and hyphens in the name, and up to 50 of them.'
              : hostname === null
                ? 'Enter an address on your own domain, such as money.example.com, or leave it empty.'
                : !chosen(methods).length
                  ? 'Choose at least one way to sign in.'
                  : '';
          if (error || hostname === null)
            return this.save({ ...session, email, name, domain, methods, assistants, error });
          return this.begin(session, session.account, name, {
            email,
            domain: hostname,
            methods: chosen(methods),
            ...(assistants && { assistants: [] }),
          });
        });
      }
      case 'POST /update':
        return this.change(async () => {
          const { session } = this;
          if (session.stage === 'found' && session.existing.owner)
            await this.begin(session, session.account, session.existing.name);
        });
      case 'POST /open': {
        const name = (await request.formData()).get('name');
        return this.change(async () => {
          const { session } = this;
          const dashboard = session.stage === 'list' && session.dashboards.find(candidate => candidate.name === name);
          if (!dashboard) return;
          await this.open(session, session.account, dashboard.name).catch(error =>
            this.save({ ...session, error: message(error) }),
          );
        });
      }
      case 'POST /list':
      case 'POST /new':
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'found' && session.stage !== 'ready' && session.stage !== 'list') return;
          const next =
            session.stage === 'list'
              ? this.prepare(session, session.account, session.taken)
              : this.openAccount(session, session.account, true);
          await next.catch(error => this.save({ ...session, error: message(error) }));
        });
      case 'POST /login': {
        const keys = (await request.formData()).getAll('method').map(String);
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'found' || !session.existing.owner) return;
          const known = session.existing.methods.map(({ key }) => key).filter(key => keys.includes(key));
          await this.saveLogin(session, known);
        });
      }
      case 'POST /assistants': {
        const form = await request.formData();
        const addresses = [...new Set((form.get('addresses')?.toString() ?? '').split(/\s+/).filter(Boolean))];
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'found' || !isUpToDate(session)) return;
          const wrong = addresses.find(address => !isReturnAddress(address));
          const error = wrong
            ? `“${wrong.slice(0, 100)}” cannot be used. Enter whole addresses that start with https:// or an app’s own scheme.`
            : addresses.length > maxAddresses
              ? `Enter up to ${maxAddresses} addresses.`
              : '';
          if (error) return this.save({ ...session, message: undefined, error });
          await this.changeAssistants(session, 'Saved which AI assistants can connect.', call =>
            allowAssistants(call, session, addresses),
          );
        });
      }
      case 'POST /assistants-off':
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'found' || !session.existing.owner) return;
          await this.changeAssistants(session, 'AI assistants can no longer connect.', call =>
            removeAssistants(call, session),
          );
        });
      case 'POST /assistants-sign-out':
        return this.change(async () => {
          const { session } = this;
          if (session.stage !== 'found' || !session.existing.owner || !session.existing.assistants) return;
          const { assistants } = session.existing;
          await this.changeAssistants(session, 'Signed out every AI assistant.', call =>
            signOutAssistants(call, session, assistants),
          );
        });
      case 'POST /confirm-plan': {
        const chosen = (await request.formData()).get('chosen') === 'yes';
        return this.change(async () => {
          const { session } = this;
          if (!chosen || session.stage !== 'plan') return;
          // Nobody can be added once the access has ended.
          if (session.access) await this.save({ ...session, stage: 'people' });
          else await this.finish();
        });
      }
      case 'POST /people': {
        const people = (await request.formData()).get('people')?.toString() ?? '';
        return this.change(async () => {
          const { session } = this;
          if (session.stage === 'people' || (session.stage === 'found' && isUpToDate(session)))
            await this.savePeople(session, people);
        });
      }
      case 'POST /finish':
        return this.change(async () => {
          if (this.session.stage !== 'plan') await this.finish();
        });
      default:
        return refuse(404, 'Not found');
    }
  }

  private async callback(query: URLSearchParams): Promise<Response> {
    const started = this.session;
    if (started.stage !== 'approving' || query.get('state') !== started.state)
      return refuse(403, 'This sign-in was not started here.');
    const { client, verifier } = started;
    // Each state works once.
    await this.save({ stage: 'start' });
    const code = query.get('code');
    if (!code) {
      const reason = query.get('error_description') ?? query.get('error') ?? 'no reason given';
      await this.save({ stage: 'start', error: `Cloudflare did not approve access: ${reason}` });
      return redirect(base);
    }
    try {
      const access = { client, token: await exchangeCode(client, code, verifier) };
      try {
        const accounts = (await listAccounts(cloudflare(access.token))).map(({ id, name }) => ({ id, name }));
        if (!accounts.length) throw new Error('No account was shared.');
        if (accounts.length > 1) await this.save({ stage: 'choose', accounts, ...access });
        else await this.openAccount(access, accounts[0]);
      } catch (error) {
        console.error(message(error));
        await this.save({ stage: 'start', error: message(error), note: await this.endAccess(access) });
      }
    } catch (error) {
      console.error(message(error));
      await this.save({ stage: 'start', error: message(error) });
    }
    return redirect(base);
  }

  async alarm() {
    const { session } = this;
    if (session.stage === 'installing') return this.run(session);
    // The page stays for the day, without the access.
    if ((session.stage === 'plan' || session.stage === 'people') && session.access) {
      const { access, ...rest } = session;
      const note = `${await this.endAccess(access)} To add other people, start again.`;
      return this.save(session.stage === 'plan' ? { ...rest, note } : { ...rest, stage: 'done', note });
    }
    if ('token' in session) await this.endAccess(session);
    this.session = { stage: 'start' };
    await this.storage.deleteAll();
  }

  private async run(started: Extract<Session, { stage: 'installing' }>) {
    const { account, name, choices, token, client } = started;
    const access = { token, client };
    const fail = async (error: string) => this.save({ stage: 'start', error, note: await this.endAccess(access) });
    // Cloudflare runs an alarm again if it was cut short. What that left behind is unknown, so this does not guess.
    if (started.begun) {
      console.error('Interrupted.');
      return fail(
        choices
          ? `The installation was interrupted. In Cloudflare, delete the Worker and the Access application called ${name} if they are there, then try again.`
          : 'The update was interrupted. Your data is safe. Start again to check which version you have.',
      );
    }
    const steps: string[] = [];
    const progress = { ...started, begun: true, steps };
    await this.save(progress);
    try {
      const response = await this.env.FILES.fetch('https://files/bundle.json');
      if (!response.ok) throw new Error('The installer could not read the dashboard’s files.');
      const bundle = await response.json<Bundle>();
      const target = { account, name, bundle, updateUrl: client.redirectUri.replace(/\/callback$/, '') };
      const options = {
        visit: ((input: string, init?: RequestInit) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(10_000) })) as typeof fetch,
        report: (step: string) => {
          steps.push(step);
          console.log(step);
          void this.storage.put('session', progress);
        },
        // Notes start with the new address, which is not ours to keep.
        log: (note: string) => console.log(note.replace(/^\S+: /, '')),
      };
      if (!choices) {
        const { notReady } = await update(token, target, options);
        console.log(notReady ? `Updated, but ${notReady}.` : 'Updated.');
        return await this.open(access, account, name, `Updated to ${bundle.release.version}.`);
      }
      const { hostname, appId, notReady } = await install(token, { ...target, ...choices }, options);
      console.log(notReady ? `Installed, but ${notReady}.` : 'Installed.');
      await this.save({
        stage: 'plan',
        address: `https://${hostname}`,
        notReady,
        email: choices.email,
        methods: choices.methods,
        assistants: Boolean(choices.assistants),
        name,
        account,
        note: '',
        access: { ...access, appId },
      });
    } catch (error) {
      console.error(message(error));
      await fail(message(error));
    }
  }
}
