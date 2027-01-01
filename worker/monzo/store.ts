import { applyChanges, hasRoom, noSettings, type SavedSettings, type SettingsChange } from '../../shared/settings.ts';
import { accountKind, accountLabel, accountLabels, compareAccounts } from '../../shared/accounts.ts';
import type { AccountBalance, AccountId, MonzoSnapshot, MonzoStatus, SyncPhase } from '../../shared/snapshot.ts';
import { hasAssistantAccess } from '../access.ts';
import type { MonzoEnv } from '../env.ts';
import { answerAssistant } from '../mcp/server.ts';
import {
  addWebhook,
  deleteWebhook,
  exchangeToken,
  monzoGet,
  revokeToken,
  type AccountsResponse,
  type BalanceResponse,
  type MonzoError,
  type MonzoTransaction,
  type MonzoWebhook,
  type PotsResponse,
  type TokenResponse,
} from './api.ts';
import { environmentClient, isTokenKey, type MonzoClient } from './client.ts';
import { hookAddress, hookBase } from './hook.ts';
import {
  discoverAccounts,
  normalizeBalance,
  normalizeMonzo,
  normalizePots,
  readPotImages,
  reconcileMonzo,
  type MonzoAccount,
  type NormalizedTransaction,
} from './transactions.ts';

type Range = [start: number, end: number];

interface Sealed {
  iv: number[];
  data: number[];
}

interface StoredToken {
  access: string;
  refresh: string;
  expires: number;
  owner: string;
}

interface Challenge {
  state: string;
  owner: string;
  expires: number;
}

interface CallbackArgs {
  state: string;
  owner: string;
  /** The address the browser came back to. Monzo checks that it is the one the connection started with. */
  redirectUri: string;
  code: string | null;
}

interface RefetchArgs {
  /** Monzo's own ID for the transaction. */
  id: string;
  /** The account it is in, as the dashboard or Monzo names it. Used only if Monzo's answer does not say. */
  kind?: AccountId;
  accountId?: string;
  /** Whether Monzo reported the change. */
  hook?: boolean;
}

interface SyncAccount extends MonzoAccount {
  balance?: AccountBalance;
  potImages?: Record<string, string>;
  coverage: Range[];
  issue: string | null;
  cursor?: number | null;
  done?: boolean;
  jobFloor?: number | null;
  lastSync?: number;
  /** Current request window in milliseconds. Follows how full the last page was. */
  span?: number;
}

interface SyncState {
  accountsLeftOut: string[] | null;
  /** Accounts that were imported before but that Monzo no longer returns. Cleared by the next approval. */
  accountsLost: AccountId[];
  /** Version of the import that stored the whole history. An older one is read again on the next approval. */
  rowVersion: number;
  phase: SyncPhase;
  accounts: SyncAccount[];
  lastSync: number | null;
  /** Full history stays open for a short window from this time once approved. */
  approvalFloor: number;
  /** Set from the OAuth exchange until the first successful transaction read. */
  approvalRequested: number | null;
  approvedUntil: number;
  failures: number;
  /** Whether Monzo has been asked to report changes. */
  hooked: boolean;
  forbidden: boolean;
  issue: string | null;
  jobActive: boolean;
  /** When a job last reread everything that Monzo still shows. */
  lastFull: number;
  /** Whether this job rereads only the last few days. */
  quick: boolean;
  nextRun: number;
  retryAt: number | null;
}

interface WindowRead {
  account: SyncAccount;
  start: number;
  end: number;
  jobFloor: number;
}

type SyncStage = 'token' | 'accounts' | 'transactions';

/** JSON values in monzo_state by key. */
interface StoredState {
  challenge: Challenge;
  /** Entered in the dashboard. Kept when Monzo is disconnected. */
  client: Sealed;
  /** Only in the directory. The ID of the owner, whose own store has the data. */
  owner: string;
  /** When Monzo last reported a change. */
  lastHook: number;
  /** Kept when Monzo is disconnected. */
  settings: SavedSettings;
  /** Partial because an update can add fields. */
  sync: Partial<SyncState>;
  token: Sealed;
}

const day = 86_400_000;
/** Raise this when imported rows gain something that stored ones need, to read the whole history again. */
const rowVersion = 4;
const approvalWindow = 270_000;
/** Old history is not asked for this close to the end, to allow for Monzo's clock and the time a read takes. */
const approvalMargin = 8500;
/** How far a quick job rereads before the last sync, because payments can still change while they settle. */
const quickOverlap = 7 * day;
/** Far more than anyone spends, so it only matters if the hook's address leaks. */
const refetchesPerMinute = 60;
/** Between rounds of reading transactions, to go easy on Monzo's rate limit. */
const readPause = 1000;
/** The most transactions that Monzo returns at once. */
const pageSize = 100;
const idPattern = /^[A-Za-z0-9_-]{32,128}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const iso = (value: number) => new Date(value).toISOString();

async function encryptionKey(secret: string) {
  const bytes = Uint8Array.from(atob(secret), character => character.charCodeAt(0));
  if (bytes.length !== 32) throw new Error('Invalid Monzo encryption key');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function seal(key: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(value))),
  );
  return { iv: Array.from(iv), data: Array.from(data) };
}

async function unseal<T>(key: CryptoKey, { iv, data }: Sealed): Promise<T> {
  return JSON.parse(
    decoder.decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(iv) }, key, Uint8Array.from(data)),
    ),
  );
}

function mergeCoverage(ranges: Range[], start: number, end: number) {
  const merged: Range[] = [];
  for (const range of [...ranges, [start, end] as Range].sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && previous[1] >= range[0]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

function nextImportWindow(
  account: Pick<SyncAccount, 'created' | 'cursor' | 'coverage' | 'jobFloor' | 'span'>,
  now: number,
  approvedUntil: number,
) {
  const recentFloor = now - 89 * day;
  const oldHistoryOpen = approvedUntil > now + approvalMargin;
  const floor = Math.max(account.created ?? recentFloor, oldHistoryOpen ? 0 : recentFloor);
  let end = account.cursor ?? now;
  if (account.jobFloor != null && account.jobFloor < floor) account.jobFloor = floor;
  const jobFloor = account.jobFloor ?? floor;
  // On a new rolling job reread the recent window. During backfill skip coverage from previous jobs.
  if (oldHistoryOpen && end <= recentFloor) {
    for (const [start, coveredUntil] of [...account.coverage].reverse()) {
      if (coveredUntil >= end && start < end) end = start;
    }
  }
  if (end <= jobFloor) return null;
  return { start: Math.max(jobFloor, end - (account.span ?? 30 * day)), end, jobFloor };
}

/** Decides how to recover from a failed sync step. Status is undefined for network and validation failures. */
function failureAction(
  state: Pick<SyncState, 'approvalRequested' | 'approvedUntil'>,
  stage: SyncStage,
  status: number | undefined,
  now: number,
): 'await_approval' | 'close_history' | 'reconnect' | 'retry' {
  const denied = status === 401 || status === 403;
  if (denied && stage !== 'token' && state.approvalRequested && now - state.approvalRequested < 10 * 60_000)
    return 'await_approval';
  if (stage === 'transactions' && state.approvedUntil > now && (status === 400 || status === 403))
    return 'close_history';
  if (denied || (status === 400 && stage === 'token')) return 'reconnect';
  return 'retry';
}

function complete(account: SyncAccount | undefined) {
  if (!account?.coverage.length || account.created == null) return false;
  const [first, second] = account.coverage;
  return !second && first[0] <= account.created && (account.lastSync ?? 0) >= first[1] && !account.issue;
}

/** Whether older history is missing that another approval would open. */
function cutShort(account: SyncAccount | undefined) {
  if (!account?.coverage.length || account.created == null || account.issue) return false;
  return account.coverage.length > 1 || account.coverage[0][0] > account.created;
}

export class MonzoStore {
  storage: DurableObjectStorage;
  sql: SqlStorage;
  env: MonzoEnv;
  serial: Promise<unknown>;
  refetches: number[] = [];

  constructor(context: Pick<DurableObjectState, 'storage'>, env: MonzoEnv) {
    this.storage = context.storage;
    this.sql = context.storage.sql;
    this.env = env;
    this.serial = Promise.resolve();
    this.sql.exec('CREATE TABLE IF NOT EXISTS monzo_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS monzo_rows (id TEXT PRIMARY KEY, account TEXT NOT NULL, created INTEGER NOT NULL, value TEXT NOT NULL)',
    );
    this.sql.exec('CREATE INDEX IF NOT EXISTS monzo_rows_account_date ON monzo_rows (account, created)');
  }

  exclusive<T>(task: () => Promise<T>) {
    const result = this.serial.then(task);
    this.serial = result.catch(() => {});
    return result;
  }

  get<K extends keyof StoredState>(key: K): StoredState[K] | null {
    const row = this.sql.exec<{ value: string }>('SELECT value FROM monzo_state WHERE key = ?', key).toArray()[0];
    return row ? JSON.parse(row.value) : null;
  }

  put<K extends keyof StoredState>(key: K, value: StoredState[K]) {
    this.sql.exec('INSERT OR REPLACE INTO monzo_state VALUES (?, ?)', key, JSON.stringify(value));
  }

  state(): SyncState {
    return {
      phase: 'disconnected',
      accounts: [],
      accountsLeftOut: null,
      accountsLost: [],
      rowVersion: 1,
      lastSync: null,
      approvalFloor: 0,
      approvalRequested: null,
      approvedUntil: 0,
      failures: 0,
      hooked: false,
      forbidden: false,
      issue: null,
      jobActive: false,
      lastFull: 0,
      quick: false,
      nextRun: 0,
      retryAt: null,
      ...this.get('sync'),
    };
  }

  status(): MonzoStatus {
    const state = this.state();
    const lastHook = this.get('lastHook');
    const ids = [...state.accounts.map(({ kind }) => kind), ...state.accountsLost];
    // Everyone has a Personal account. Any other that was never there is not a problem to report.
    if (!ids.some(id => accountKind(id) === 'personal')) ids.push('personal');
    const importing = state.phase === 'awaiting_approval' || state.approvedUntil > Date.now() + approvalMargin;
    const labels = accountLabels(
      ids.map(id => ({ id, owners: state.accounts.find(entry => entry.kind === id)?.owners })),
    );
    const accounts = ids.sort(compareAccounts).map(id => {
      const account = state.accounts.find(entry => entry.kind === id);
      return {
        id,
        label: labels.get(id)!,
        owners: account?.owners ?? [],
        ...(account?.image && { image: account.image }),
        ...(account?.potImages && { potImages: account.potImages }),
        available: Boolean(account),
        balance: account?.balance ?? null,
        status: account?.issue ?? (account ? state.phase : 'unavailable'),
        lastSync: account?.lastSync ? iso(account.lastSync) : null,
        complete: complete(account),
        cutShort: !importing && cutShort(account),
        coverage: account?.coverage.map(range => range.map(iso) as [string, string]) ?? [],
      };
    });
    return {
      accounts,
      fetchedAt: state.lastSync ? iso(state.lastSync) : null,
      sync: { status: state.phase, issue: state.issue },
      accountsLeftOut: state.accountsLeftOut,
      liveUpdates: { on: state.hooked, last: lastHook ? iso(lastHook) : null },
      setup: {
        client: environmentClient(this.env) ? 'environment' : this.get('client') ? 'saved' : null,
        tokenKey: isTokenKey(this.env.MONZO_TOKEN_KEY),
        mcp: hasAssistantAccess(this.env),
      },
    };
  }

  snapshot(): MonzoSnapshot {
    const transactions = reconcileMonzo(
      this.sql
        .exec<{ value: string }>('SELECT value FROM monzo_rows ORDER BY created DESC')
        .toArray()
        .map(({ value }) => JSON.parse(value)),
    );
    return { source: 'monzo', transactions, settings: this.get('settings') ?? noSettings, ...this.status() };
  }

  saveSettings(changes: SettingsChange[]) {
    const { revision, settings } = this.get('settings') ?? noSettings;
    const next = { revision: revision + 1, settings: applyChanges(settings, changes) };
    if (!hasRoom(next.settings)) return new Response(null, { status: 413 });
    this.put('settings', next);
    return Response.json(next);
  }

  saveOwner({ owner }: { owner: string }) {
    if (this.get('owner') !== owner) this.put('owner', owner);
    return new Response(null, { status: 204 });
  }

  async fetch(request: Request) {
    const action = new URL(request.url).pathname;
    if (action === '/snapshot' && request.method === 'GET') return Response.json(this.snapshot());
    if (action === '/status' && request.method === 'GET') return Response.json(this.status());
    if (action === '/owner' && request.method === 'GET') return Response.json({ owner: this.get('owner') });
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    if (action === '/mcp') {
      return answerAssistant(request, {
        snapshot: () => this.snapshot(),
        settings: () => (this.get('settings') ?? noSettings).settings,
        save: changes => this.saveSettings(changes).ok,
      });
    }
    // Nothing here waits, so a save cannot overlap another and need not queue behind a sync.
    if (action === '/settings') return this.saveSettings(await request.json<SettingsChange[]>());
    if (action === '/owner') return this.saveOwner(await request.json<{ owner: string }>());
    const args = await request.json<CallbackArgs & MonzoClient & RefetchArgs & { quick?: boolean }>();
    return this.exclusive(async () => {
      switch (action) {
        case '/start':
          return this.start(args);
        case '/client':
          return this.saveClient(args);
        case '/forget-client':
          return this.forgetClient();
        case '/callback':
          return this.connect(args);
        case '/sync':
          return this.enqueue(args.quick);
        case '/refetch':
          return this.refetch(args);
        case '/disconnect':
          return this.disconnect();
        default:
          return new Response(null, { status: 404 });
      }
    });
  }

  /** The client to connect with, or null when none has been entered. */
  async client(): Promise<MonzoClient | null> {
    const stored = this.get('client');
    return (
      environmentClient(this.env) ??
      (stored && (await unseal<MonzoClient>(await encryptionKey(this.env.MONZO_TOKEN_KEY), stored)))
    );
  }

  async start({ state, owner }: CallbackArgs) {
    if (!idPattern.test(state)) return new Response(null, { status: 400 });
    const client = await this.client();
    if (!client) return new Response(null, { status: 409 });
    this.put('challenge', { state, owner, expires: Date.now() + 10 * 60_000 });
    return Response.json({ clientId: client.id });
  }

  async saveClient({ id, secret }: MonzoClient) {
    if (environmentClient(this.env)) return new Response(null, { status: 409 });
    const key = await encryptionKey(this.env.MONZO_TOKEN_KEY);
    // A saved client that can no longer be read is replaced like any other.
    const previous = await this.client().catch(() => null);
    this.put('client', await seal(key, { id, secret }));
    // A sign-in that has already started belongs to the old client, as do its tokens.
    this.sql.exec("DELETE FROM monzo_state WHERE key = 'challenge'");
    if (this.get('token') && previous?.id !== id) await this.requireReconnect(this.state());
    return Response.json(this.status());
  }

  async forgetClient() {
    // Tokens cannot be renewed without their client.
    if (this.get('token')) return new Response(null, { status: 409 });
    this.sql.exec("DELETE FROM monzo_state WHERE key IN ('client', 'challenge')");
    return Response.json(this.status());
  }

  async saveToken(key: CryptoKey, response: TokenResponse, owner?: string) {
    if (
      typeof response.access_token !== 'string' ||
      !response.access_token ||
      typeof response.refresh_token !== 'string' ||
      !response.refresh_token ||
      typeof response.user_id !== 'string' ||
      !response.user_id ||
      !Number.isFinite(response.expires_in) ||
      response.expires_in <= 0
    )
      throw new Error('Invalid token response');
    if (owner && owner !== response.user_id) throw new Error('Monzo account mismatch');
    const token: StoredToken = {
      access: response.access_token,
      refresh: response.refresh_token,
      expires: Date.now() + response.expires_in * 1000,
      owner: response.user_id,
    };
    this.put('token', await seal(key, token));
    return token;
  }

  async connect({ state, owner, redirectUri, code }: CallbackArgs) {
    const challenge = this.get('challenge');
    if (!challenge || challenge.expires < Date.now() || challenge.owner !== owner || challenge.state !== state) {
      return new Response(null, { status: 400 });
    }
    this.sql.exec("DELETE FROM monzo_state WHERE key = 'challenge'");
    if (!code) return new Response(null, { status: 400 });
    const previous = this.state();
    try {
      const key = await encryptionKey(this.env.MONZO_TOKEN_KEY);
      const stored = this.get('token');
      const oldToken = stored && (await unseal<StoredToken>(key, stored));
      const client = await this.client();
      if (!client) return new Response(null, { status: 409 });
      const response = await exchangeToken(client, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });
      await this.saveToken(key, response, oldToken?.owner);
      this.put('sync', {
        ...previous,
        phase: 'awaiting_approval',
        issue: null,
        approvalRequested: Date.now(),
        approvalFloor: Date.now(),
        approvedUntil: 0,
        failures: 0,
        retryAt: null,
        jobActive: false,
        quick: false,
        hooked: false,
        nextRun: Date.now(),
        accountsLost: [],
      });
      await this.storage.setAlarm(Date.now());
      return new Response(null, { status: 204 });
    } catch {
      return new Response(null, { status: 502 });
    }
  }

  async token() {
    const key = await encryptionKey(this.env.MONZO_TOKEN_KEY);
    const stored = this.get('token');
    const token = await unseal<StoredToken>(key, stored!);
    if (token.expires > Date.now() + 60_000) return token;
    const client = await this.client();
    if (!client) throw new Error('No Monzo client');
    const response = await exchangeToken(client, { grant_type: 'refresh_token', refresh_token: token.refresh });
    return this.saveToken(key, response, token.owner);
  }

  /** Starts a sync. A quick one rereads only the last few days. */
  async enqueue(quick = false) {
    const state = this.state();
    if (!this.get('token') || state.phase === 'reconnect') return new Response(null, { status: 409 });
    if (state.phase === 'awaiting_approval' || state.phase === 'syncing' || (state.retryAt ?? 0) > Date.now()) {
      return new Response(null, { status: 202 });
    }
    state.nextRun = Math.max(Date.now(), (state.lastSync ?? 0) + 60_000);
    state.phase = 'syncing';
    state.jobActive = false;
    state.quick = quick;
    state.issue = null;
    this.put('sync', state);
    await this.storage.setAlarm(state.nextRun);
    return new Response(null, { status: 202 });
  }

  async disconnect() {
    let revoked = true;
    try {
      if (this.get('token')) {
        const token = await this.token();
        await this.removeHooks(token.access);
        await revokeToken(token.access);
      }
    } catch {
      revoked = false;
    }
    await this.storage.deleteAlarm();
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM monzo_rows');
      this.sql.exec("DELETE FROM monzo_state WHERE key NOT IN ('settings', 'client')");
    });
    return Response.json({ revoked });
  }

  alarm() {
    return this.exclusive(() => this.syncStep());
  }

  async schedule(state: SyncState, delay: number) {
    state.nextRun = Date.now() + delay;
    this.put('sync', state);
    await this.storage.setAlarm(state.nextRun);
  }

  /** Stops syncing until the owner approves access again. */
  async requireReconnect(state: SyncState) {
    state.phase = 'reconnect';
    state.issue = 'consent';
    this.put('sync', state);
    await this.storage.deleteAlarm();
  }

  /** Runs one step of a sync job. Each step saves its progress and schedules the next. */
  async syncStep() {
    const state = this.state();
    if (!this.get('token') || state.phase === 'reconnect') return;
    if (state.nextRun > Date.now()) {
      await this.storage.setAlarm(state.nextRun);
      return;
    }

    let stage: SyncStage = 'token';
    // Leave a recovery alarm in place if a running invocation is interrupted.
    await this.storage.setAlarm(Date.now() + 120_000);
    try {
      const { access } = await this.token();
      stage = 'accounts';
      if (!state.jobActive && !(await this.startJob(state, access))) return;
      stage = 'transactions';
      const reads = this.nextReads(state);
      if (reads.length && !(await this.importWindows(state, reads, access))) return;
      // Going straight on matters, because Cloudflare can take a minute to run a step that is due at once.
      if (this.nextReads(state).length) await this.schedule(state, readPause);
      else await this.finishJob(state, access);
    } catch (error) {
      await this.recover(state, stage, error as Partial<MonzoError>);
    }
  }

  /** Discovers accounts and resets their cursors. Returns false when there is nothing to sync. */
  async startJob(state: SyncState, access: string) {
    const payload = await monzoGet<AccountsResponse>('/accounts', access);
    const accounts = discoverAccounts(payload, state.accounts);
    state.accountsLeftOut = [];
    if (!accounts.length) {
      state.issue = 'accounts_unavailable';
      state.phase = 'stale';
      await this.schedule(state, day);
      return false;
    }
    // Do not mix rows from a replaced account under a shared account label.
    for (const old of state.accounts) {
      if (!accounts.some(account => account.kind === old.kind && account.id === old.id)) {
        this.sql.exec('DELETE FROM monzo_rows WHERE account = ?', old.kind);
      }
    }
    const now = Date.now();
    // While the whole history is open, or when a full job is due, a quick one would leave a gap.
    state.quick &&= state.approvedUntil <= now && now - state.lastFull < day;
    const previousAccounts = state.accounts;
    const known = new Set([...state.accountsLost, ...previousAccounts.map(({ kind }) => kind)]);
    state.accountsLost = [...known].filter(kind => !accounts.some(account => account.kind === kind));
    state.accounts = accounts.map(account => {
      const previous = previousAccounts.find(saved => saved.id === account.id && saved.kind === account.kind);
      // Going back from the account's own last sync leaves no gap, however long ago that was.
      const jobFloor = state.quick && previous?.lastSync ? previous.lastSync - quickOverlap : null;
      return { coverage: [], ...previous, ...account, issue: null, cursor: now, jobFloor, done: false };
    });
    if (state.phase === 'awaiting_approval') state.approvedUntil = 0;
    state.phase = 'syncing';
    state.jobActive = true;
    state.forbidden = false;
    return true;
  }

  /** Reads what the account holds. Keeps the last known balance when Monzo does not return one. */
  async updateBalance(account: SyncAccount, access: string) {
    try {
      const [balance, pots] = await Promise.all([
        monzoGet<BalanceResponse>('/balance', access, { account_id: account.id }),
        // Each pot belongs to one current account. The total already includes them, so their names are optional.
        accountKind(account.kind) !== 'flex'
          ? monzoGet<PotsResponse>('/pots', access, { current_account_id: account.id }).catch(() => null)
          : null,
      ]);
      if (pots) account.potImages = { ...account.potImages, ...readPotImages(pots) };
      const next = normalizeBalance(balance, pots ? normalizePots(pots) : [], iso(Date.now()));
      if (!next) return;
      const last = account.balance;
      // Without an answer, the last pots still hold if the amount in pots has not changed.
      if (!pots && last && last.totalPence - last.availablePence === next.totalPence - next.availablePence) {
        next.pots = last.pots;
      }
      account.balance = next;
    } catch {
      // The transactions are already imported, so a missing balance must not fail the sync.
    }
  }

  async finishJob(state: SyncState, access: string) {
    await Promise.all(state.accounts.map(account => this.updateBalance(account, access)));
    if (!state.quick || !state.hooked) await this.registerHooks(state, access);
    state.lastSync = Math.max(0, ...state.accounts.map(entry => entry.lastSync ?? 0)) || null;
    state.issue = state.accounts.some(entry => entry.issue)
      ? 'account_read_failed'
      : state.accountsLost.length > 0 || !state.accounts.some(entry => accountKind(entry.kind) === 'personal')
        ? 'accounts_unavailable'
        : null;
    state.phase = state.issue ? 'stale' : 'ready';
    state.jobActive = false;
    state.failures = 0;
    // Quick jobs do not put off the next full one, or it would never come for someone who visits every day.
    if (!state.quick) state.lastFull = Date.now();
    state.quick = false;
    await this.schedule(state, Math.max(0, state.lastFull + day - Date.now()));
  }

  /** The addresses of ours that Monzo reports an account's changes to. Any others are left alone. */
  async readHooks(accountId: string, access: string) {
    const { webhooks } = await monzoGet<{ webhooks: MonzoWebhook[] }>('/webhooks', access, { account_id: accountId });
    return webhooks.filter(({ url }) => url.startsWith(hookBase(this.env)));
  }

  /** Asks Monzo to report changes. The sync does not need this, so a failure waits for the next one. */
  async registerHooks(state: SyncState, access: string) {
    const address = hookAddress(this.env);
    if (!address) {
      state.hooked = false;
      return;
    }
    const registered = await Promise.all(
      state.accounts.map(async ({ id }) => {
        try {
          const hooks = await this.readHooks(id, access);
          if (!hooks.some(({ url }) => url === address)) await addWebhook(access, id, address);
          // An address with an earlier key no longer works.
          for (const hook of hooks) if (hook.url !== address) await deleteWebhook(access, hook.id);
          return true;
        } catch {
          return false;
        }
      }),
    );
    state.hooked = registered.includes(true);
  }

  async removeHooks(access: string) {
    if (!hookAddress(this.env)) return;
    await Promise.all(
      this.state().accounts.map(async ({ id }) => {
        try {
          for (const hook of await this.readHooks(id, access)) await deleteWebhook(access, hook.id);
        } catch {
          // Access is about to be revoked, and the address reads nothing without it.
        }
      }),
    );
  }

  /** Reads one transaction again, however old it is. Monzo limits only lists of them to the last 90 days. */
  async refetch({ id, kind, accountId, hook }: RefetchArgs) {
    const state = this.state();
    if (!this.get('token') || state.phase === 'reconnect' || state.phase === 'awaiting_approval')
      return new Response(null, { status: 409 });
    const now = Date.now();
    this.refetches = this.refetches.filter(time => now - time < 60_000);
    if (this.refetches.length >= refetchesPerMinute) return new Response(null, { status: 429 });
    this.refetches.push(now);

    let raw: MonzoTransaction;
    try {
      const { access } = await this.token();
      const params = { 'expand[]': 'merchant' };
      raw = (await monzoGet<{ transaction: MonzoTransaction }>(`/transactions/${id}`, access, params)).transaction;
      if (raw?.id !== id) return new Response(null, { status: 502 });
    } catch (error) {
      return new Response(null, { status: (error as Partial<MonzoError>).status === 404 ? 404 : 502 });
    }
    const account = state.accounts.find(entry =>
      raw.account_id ? entry.id === raw.account_id : entry.kind === kind || entry.id === accountId,
    );
    if (!account) return new Response(null, { status: 404 });
    if (hook) this.put('lastHook', now);
    const row = normalizeMonzo(raw, account);
    return Response.json({ changed: !row.skipped && this.saveRow(row) });
  }

  /** Saves an imported transaction, and says whether anything about it was new. */
  saveRow(row: NormalizedTransaction) {
    const value = JSON.stringify(row);
    const [saved] = this.sql.exec<{ value: string }>('SELECT value FROM monzo_rows WHERE id = ?', row.id).toArray();
    // Most rows are read again unchanged, and skipping those keeps to the free plan's daily writes.
    if (saved?.value === value) return false;
    this.sql.exec('INSERT OR REPLACE INTO monzo_rows VALUES (?, ?, ?, ?)', row.id, row.accountId, row.created, value);
    return true;
  }

  /** The next window of transactions for each account, working backwards. Marks accounts with nothing left as done. */
  nextReads(state: SyncState): WindowRead[] {
    const now = Date.now();
    const reads: WindowRead[] = [];
    for (const account of state.accounts) {
      if (account.done) continue;
      const window = nextImportWindow(account, now, state.approvedUntil);
      if (window) reads.push({ account, ...window });
      else {
        account.done = true;
        account.cursor = null;
        if (!account.issue) account.lastSync = now;
      }
    }
    // One read is enough to learn whether access has been approved.
    return state.approvalRequested != null ? reads.slice(0, 1) : reads;
  }

  /** Reads and saves a window for each account at once. Returns false when the connection has ended. */
  async importWindows(state: SyncState, reads: WindowRead[], access: string) {
    const now = Date.now();
    const probing = state.approvalRequested != null;
    const isOld = ({ start }: WindowRead) => start < now - 90 * day;
    const results = await Promise.allSettled(
      reads.map(async ({ account, start, end }) => {
        const { transactions } = await monzoGet<{ transactions: MonzoTransaction[] }>('/transactions', access, {
          account_id: account.id,
          since: iso(start - 1),
          before: iso(end),
          limit: String(pageSize),
          'expand[]': 'merchant',
        });
        if (!Array.isArray(transactions)) throw new Error('Invalid transaction response');
        return transactions;
      }),
    );
    // The first successful transaction response marks approval, not the token exchange.
    if (probing && results[0].status === 'fulfilled') {
      state.approvedUntil = state.approvalFloor + approvalWindow;
      state.approvalRequested = null;
      for (const entry of state.accounts) {
        entry.jobFloor = null;
        // Stored rows stay until they are read again and replaced.
        if (state.rowVersion !== rowVersion) entry.coverage = [];
      }
      state.rowVersion = rowVersion;
    }

    const failures: Partial<MonzoError>[] = [];
    let historyClosed = Date.now() >= state.approvedUntil;
    this.storage.transactionSync(() => {
      for (const [index, result] of results.entries()) {
        const read = reads[index];
        if (result.status === 'fulfilled') {
          // Monzo may already have left out older transactions, so an old window that arrives late does not count.
          if (isOld(read) && historyClosed) continue;
          if (!this.saveWindow(read, result.value, probing)) failures.push(new Error('Cannot subdivide window'));
          continue;
        }
        const { status } = result.reason as Partial<MonzoError>;
        const refused = !probing && status !== undefined && [400, 403, 404].includes(status);
        if (refused && !isOld(read)) this.skipAccount(state, read.account, status);
        else if (refused && status !== 404) historyClosed = true;
        else failures.push(result.reason);
      }
      if (historyClosed) state.approvedUntil = 0;
      if (!failures.length) {
        state.failures = 0;
        state.retryAt = null;
        state.issue = null;
      }
      // What did arrive is kept, so only the failed windows are read again.
      this.put('sync', state);
    });
    if (failures.length) {
      // A rejected token ends the connection. Otherwise wait as long as the most patient answer asks.
      throw (
        failures.find(({ status }) => status === 401) ??
        failures.sort((a, b) => (b.retryAfter ?? 0) - (a.retryAfter ?? 0))[0]
      );
    }
    if (!state.forbidden || !state.accounts.every(entry => entry.done && entry.issue)) return true;
    // Losing every account means that consent has expired.
    await this.requireReconnect(state);
    return false;
  }

  /** Saves a window, or makes it smaller if there was too much in it. Returns false if it cannot get smaller. */
  saveWindow({ account, start, end, jobFloor }: WindowRead, transactions: MonzoTransaction[], probing: boolean) {
    if (transactions.length >= pageSize) {
      if (end - start <= 1) return false;
      account.span = Math.floor((end - start) / 2);
      return true;
    }
    for (const raw of transactions) {
      const row = normalizeMonzo(raw, account);
      if (!row.skipped && row.created >= start && row.created < end) this.saveRow(row);
    }
    account.coverage = mergeCoverage(account.coverage, start, end);
    account.cursor = start;
    account.jobFloor = probing ? null : jobFloor;
    // Aims for pages that are mostly full, because the whole history is open only briefly and a full page is wasted.
    const growth = Math.min(2, (pageSize * 0.75) / Math.max(1, transactions.length));
    account.span = Math.min(Math.ceil((account.span ?? 30 * day) * growth), 30 * day);
    return true;
  }

  /** Leaves an unreadable account out of this job. */
  skipAccount(state: SyncState, account: SyncAccount, status: number) {
    account.issue = 'unavailable';
    account.done = true;
    account.cursor = null;
    // Monzo lists some kinds of account that it never lets an app read, which is not a failed sync.
    if (!['personal', 'joint', 'flex'].includes(accountKind(account.kind)) && account.coverage.length === 0) {
      state.accounts = state.accounts.filter(entry => entry !== account);
      state.accountsLeftOut = [...(state.accountsLeftOut ?? []), accountLabel(account.kind)];
    }
    if (status === 403) state.forbidden = true;
  }

  async recover(state: SyncState, stage: SyncStage, { status, retryAfter = 0 }: Partial<MonzoError>) {
    const now = Date.now();
    switch (failureAction(state, stage, status, now)) {
      case 'await_approval':
        state.phase = 'awaiting_approval';
        state.approvalFloor = now;
        state.jobActive = false;
        return this.schedule(state, 3000);
      case 'close_history':
        state.approvedUntil = 0;
        return this.schedule(state, readPause);
      case 'reconnect':
        return this.requireReconnect(state);
      case 'retry': {
        state.failures++;
        const delay = Math.max(retryAfter, Math.min(day, 15_000 * 2 ** Math.min(state.failures - 1, 13)));
        state.retryAt = now + delay;
        state.issue = 'sync_retry';
        return this.schedule(state, delay);
      }
    }
  }
}
