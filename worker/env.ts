export interface MonzoEnv {
  /** Optional because the owner can enter the client in the dashboard. */
  MONZO_CLIENT_ID?: string;
  MONZO_CLIENT_SECRET?: string;
  MONZO_TOKEN_KEY: string;
  /** Optional. When set, the Worker answers only on this hostname, whatever else is routed to it. */
  ACCESS_HOSTNAME?: string;
  /** Optional. The secret part of the address where Monzo reports changes. Needs ACCESS_HOSTNAME. */
  WEBHOOK_KEY?: string;
  /** Optional. Identifies the Access application that signs in AI assistants. Without it they have no address. */
  ACCESS_MCP_AUD?: string;
}

// Everything except the assets is optional because the local demo runs without it.
export interface Env extends Partial<MonzoEnv> {
  ASSETS: Fetcher;
  MONZO_STORE?: DurableObjectNamespace;
  ACCESS_ISSUER?: string;
  ACCESS_AUD?: string;
  /** The owner. Access decides who gets in, and everyone can do the same things, but the data is stored under the owner's ID. */
  ACCESS_ALLOWED_EMAIL?: string;
  /** Optional. The installer's https address, without a slash at the end, to check for updates. */
  UPDATE_URL?: string;
}
