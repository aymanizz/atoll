import type { Release } from './release.ts';
import type { SavedSettings } from './settings.ts';

// The JSON contract between the Worker's /api/transactions route and the dashboard.
/** What the account is, such as "joint", then a number when there are more of them, such as "joint-2". */
export type AccountId = string;

export type TransactionKind = 'movement' | 'purchase' | 'repayment' | 'refund' | 'moved' | 'flex_movement';

export interface Transaction {
  id: string;
  accountId: AccountId;
  kind: TransactionKind;
  /** UK calendar date as YYYY-MM-DD. */
  dateStr: string;
  timeStr: string;
  name: string;
  desc: string;
  category: string;
  type: string;
  /** The merchant's. Empty when Monzo has none. */
  emoji: string;
  /** The HTTPS address of the merchant's logo. */
  logo?: string;
  notes: string;
  /** Signed pence. Debits are negative. */
  amountPence: number;
  /** One side of a transfer between the imported accounts. */
  internalTransfer?: boolean;
  /** The account on the other side of that transfer. */
  transferAccountId?: AccountId;
  flexLabel?: boolean;
  /** Signed pence by category, which add up to the amount. Only when the payment is split between several. */
  split?: Record<string, number>;
  /** Shared by the payments of one subscription, Direct Debit or scheduled payment. A hint, because it may be missing. */
  recurringId?: string;
  /** A check that a card works, for £0. Often made when a card is saved for a trial. */
  cardCheck?: boolean;
  /** Shared by the branches of one business. */
  merchantGroup?: string;
  /** What was paid in another currency, in its smallest unit, with the currency's code. */
  localAmount?: number;
  localCurrency?: string;
}

export interface Pot {
  id?: string;
  name: string;
  balancePence: number;
  /** The goal set for it in Monzo. Missing when there is none. */
  goalPence?: number;
  /** The HTTPS address of its image. */
  image?: string;
}

/** What Monzo reported at the end of a sync. */
export interface AccountBalance {
  /** Signed pence, without pots. */
  availablePence: number;
  /** Signed pence, with pots. */
  totalPence: number;
  /** Open pots, largest first. Empty when they could not be read. */
  pots: Pot[];
  asOf: string;
}

export interface Account {
  id: AccountId;
  label: string;
  /** First names. Missing until a sync has read them. */
  owners?: string[];
  /** The HTTPS address of Monzo's image for this kind of account. */
  image?: string;
  /** The images of its pots by their IDs. Includes deleted pots, because old transfers still name them. */
  potImages?: Record<string, string>;
  available?: boolean;
  /** Null until a sync has read it. */
  balance: AccountBalance | null;
}

export interface MonzoAccountStatus extends Account {
  available: boolean;
  status: string;
  lastSync: string | null;
  complete: boolean;
  /** Monzo stopped sharing older history before it was all imported. Another approval carries on from there. */
  cutShort: boolean;
  coverage: [start: string, end: string][];
}

export type SyncPhase = 'disconnected' | 'awaiting_approval' | 'syncing' | 'reconnect' | 'stale' | 'ready';

export interface DemoSnapshot {
  source: 'demo';
  accounts: Account[];
  transactions: Transaction[];
  fetchedAt: string;
  settings: SavedSettings;
  /** The landing site's address. Missing when it is not known. */
  siteUrl?: string;
  sync?: undefined;
}

/** What the connection still needs. Says only whether each value exists. */
export interface MonzoSetup {
  /** Where the Monzo client comes from. Null until there is one. */
  client: 'environment' | 'saved' | null;
  /** Whether the Worker has a usable key to encrypt tokens with. */
  tokenKey: boolean;
  /** Whether AI assistants have an address to connect to. */
  mcp: boolean;
}

/** Sync progress without the transactions, for polling while an import runs. */
export interface MonzoStatus {
  accounts: MonzoAccountStatus[];
  fetchedAt: string | null;
  sync: { status: SyncPhase; issue: string | null };
  /** Names of the open accounts that Monzo listed but does not let the app read. Null until a sync has checked. */
  accountsLeftOut: string[] | null;
  /** Whether Monzo reports changes as they happen, and when it last did. */
  liveUpdates: { on: boolean; last: string | null };
  setup: MonzoSetup;
}

export interface MonzoSnapshot extends MonzoStatus {
  source: 'monzo';
  settings: SavedSettings;
  transactions: Transaction[];
}

export type Snapshot = DemoSnapshot | MonzoSnapshot;

/** What the Worker's /api/release route answers. */
export interface ReleaseCheck {
  /** Null when it could not be read. */
  latest: Release | null;
  /** The installer's address. Null when none is set. */
  updateUrl: string | null;
}
