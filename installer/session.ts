// Where someone is in the installer. page.tsx draws it, and worker.ts moves it on.
import { isNewer, type Release } from '../shared/release.ts';
import type { Account, Existing, Summary } from './install.ts';
import type { LoginMethod } from './login.ts';
import type { Client } from './oauth.ts';

/** Access to someone's account, until it is ended. */
export interface Access {
  token: string;
  client: Client;
}

/** What someone chose for a new dashboard. */
export interface Choices {
  email: string;
  domain?: string;
  /** The keys of the login methods. */
  methods: string[];
  /** Where AI assistants may return to after sign-in. Without it, none can connect. */
  assistants?: string[];
}

type Installed = {
  name: string;
  methods: string[];
  address: string;
  notReady?: string;
  email: string;
  /** Whether AI assistants can connect. */
  assistants?: boolean;
  account: Account;
  /** What became of the access. */
  note: string;
  /** Kept for a while, so that other people can be added after the plan is chosen. */
  access?: Access & { appId: string };
  error?: string;
};

/** Where the installer is served. */
export const base = '/install';

export type Session =
  /** The note says what became of earlier access. */
  | { stage: 'start'; error?: string; note?: string }
  | { stage: 'approving'; state: string; verifier: string; client: Client }
  | ({ stage: 'choose'; accounts: Account[]; error?: string } & Access)
  /** Several dashboards to choose from, or one and the chance to add another. */
  | ({ stage: 'list'; account: Account; dashboards: Summary[]; taken: string[]; error?: string } & Access)
  /** About to install a new dashboard. The email and domain are there when something had to be corrected. */
  | ({
      stage: 'ready';
      account: Account;
      name: string;
      methods: LoginMethod[];
      isFirst: boolean;
      email?: string;
      domain?: string;
      assistants?: boolean;
      error?: string;
    } & Access)
  /** One dashboard, which can be updated or shared. */
  | ({
      stage: 'found';
      account: Account;
      existing: Existing;
      latest: Release;
      message?: string;
      error?: string;
    } & Access)
  | ({
      stage: 'installing';
      steps: string[];
      /** Whether the work has started, which must happen only once. */
      begun: boolean;
      account: Account;
      name: string;
      /** For a new dashboard. Without them, this is an update. */
      choices?: Choices;
    } & Access)
  /** Installed, but the person has not yet said that they chose a Cloudflare plan. */
  | ({ stage: 'plan' } & Installed)
  | ({ stage: 'people' } & Installed)
  | ({ stage: 'done' } & Installed);

/** Older builds kept their own list of people, and did not answer AI assistants. They have to be updated first. */
export const isUpToDate = ({ existing, latest }: Extract<Session, { stage: 'found' }>) =>
  Boolean(existing.owner && existing.release && !isNewer(latest, existing.release));
