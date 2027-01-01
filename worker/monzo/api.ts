import type { MonzoClient } from './client.ts';

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  user_id: string;
  expires_in: number;
}

export interface AccountsResponse {
  accounts: {
    id: string;
    type?: string;
    is_flex?: boolean;
    closed?: boolean;
    created: string;
    /** Monzo does not document these two, so they may be missing. */
    owners?: { preferred_name?: string; preferred_first_name?: string }[];
    assets?: { image_url?: string };
  }[];
}

export interface BalanceResponse {
  balance: number;
  /** Includes pots. */
  total_balance: number;
  currency: string;
}

export interface PotsResponse {
  pots: {
    id?: string;
    name: string;
    balance: number;
    currency: string;
    deleted: boolean;
    /** Monzo does not document these two, so they may be missing. */
    goal_amount?: number;
    cover_image_url?: string;
  }[];
}

export interface MonzoTransaction {
  id: string;
  account_id?: string;
  amount: number;
  created: string;
  currency: string;
  category?: string;
  /** Signed pence by category. Several when the payment is split. Not documented. */
  categories?: Record<string, number> | null;
  /** Who a bank payment was to or from. Monzo does not document it, so it may be missing. */
  counterparty?: { name?: string; preferred_name?: string } | null;
  decline_reason?: string;
  description?: string;
  is_refund?: boolean;
  merchant?: { name?: string; emoji?: string; logo?: string; group_id?: string } | null;
  /** Other apps can change this, so it must never decide what a payment is. */
  metadata?: Record<string, string | undefined> | null;
  /** What was paid in the merchant's own currency. */
  local_amount?: number;
  local_currency?: string;
  notes?: string;
  original_transaction_id?: string;
  scheme?: string;
}

const apiOrigin = 'https://api.monzo.com';

export class MonzoError extends Error {
  status: number;
  retryAfter: number;

  constructor(status: number, retryAfter = 0) {
    super('Monzo request failed');
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function request(path: string, options: RequestInit) {
  const response = await fetch(apiOrigin + path, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const header = response.headers.get('Retry-After');
    const delay = header && (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now());
    throw new MonzoError(response.status, Number.isFinite(delay) ? Math.max(0, delay as number) : 0);
  }
  return response;
}

export function exchangeToken(client: MonzoClient, grant: Record<string, string>) {
  return request('/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ ...grant, client_id: client.id, client_secret: client.secret }),
  }).then(response => response.json<TokenResponse>());
}

export interface MonzoWebhook {
  id: string;
  url: string;
}

export function addWebhook(token: string, accountId: string, url: string) {
  return request('/webhooks', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: new URLSearchParams({ account_id: accountId, url }),
  });
}

export function deleteWebhook(token: string, id: string) {
  return request(`/webhooks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function revokeToken(token: string) {
  return request('/oauth2/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
}

export function monzoGet<T>(path: string, token: string, params: Record<string, string> = {}) {
  return request(`${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then(response => response.json<T>());
}
