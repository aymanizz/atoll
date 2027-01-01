import { useState, type ReactNode } from 'react';
import { ArrowLeftRight, CalendarDays, Landmark, PiggyBank, User, Users, type LucideIcon } from 'lucide-react';
import { accountKind, accountMark } from '../../shared/accounts.ts';
import { logoAddress } from '../../shared/logo.ts';
import { isPotTransfer } from '../../shared/pots.ts';
import type { Account, Pot, Transaction } from '../../shared/snapshot.ts';

type IconRow = Pick<Transaction, 'name' | 'desc' | 'emoji' | 'logo' | 'accountId' | 'internalTransfer'>;

/** The merchant's logo or emoji, or the pot's image, with a badge for the account when several are in view. The text beside it says the same. */
export default function TransactionIcon({
  row,
  accounts = [],
  small = false,
}: {
  row: IconRow;
  /** The accounts in view. Leave them out for a payee, which can have payments from several. */
  accounts?: Account[];
  /** Fits a line of text, without room for a badge. */
  small?: boolean;
}) {
  const account = accounts.length > 1 && accounts.find(({ id }) => id === row.accountId);
  return (
    <span aria-hidden="true" className={`relative shrink-0 ${small ? 'size-4 text-[0.625rem]' : 'size-8'}`}>
      <span className={`block size-full ${small ? 'rounded-icon-sm' : 'rounded-icon-lg'}`}>
        <Picture
          key={row.logo}
          address={row.logo}
          color="bg-muted text-muted-foreground"
          fallback={<MerchantSymbol row={row} small={small} />}
        />
      </span>
      {account && <AccountBadge account={account} accounts={accounts} />}
    </span>
  );
}

/** The pot's image. The name beside it says the same. */
export function PotIcon({ pot, small = false }: { pot: Pick<Pot, 'image'>; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`block shrink-0 ${small ? 'size-6 rounded-icon-md' : 'size-8 rounded-icon-lg'}`}
    >
      <Picture
        key={pot.image}
        address={pot.image}
        color="bg-muted text-muted-foreground"
        fallback={<PiggyBank className={small ? 'size-3.5' : 'size-4'} />}
      />
    </span>
  );
}

/**
 * Fills its parent and takes its rounded corners. Give it the address as its key, so that a new one is tried after a
 * failure. The colour is only for the fallback, because anything behind an image shows through at its rounded edges.
 */
function Picture({ address, color, fallback }: { address?: string; color: string; fallback: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  if (!address || status === 'failed') {
    return <span className={`flex size-full items-center justify-center rounded-[inherit] ${color}`}>{fallback}</span>;
  }
  return (
    <span className="relative block size-full rounded-[inherit]">
      {/* Logos with a clear background are drawn for white. It stops short of the edges so that it stays hidden. */}
      <span className={`absolute inset-px rounded-[inherit] ${status === 'loaded' ? 'bg-white' : 'bg-muted'}`} />
      <img
        src={logoAddress(address)}
        alt=""
        loading="lazy"
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('failed')}
        className="relative size-full rounded-[inherit] object-cover"
      />
    </span>
  );
}

function MerchantSymbol({ row, small }: { row: IconRow; small: boolean }) {
  if (row.emoji) return <span className={`leading-none ${small ? 'text-[0.625rem]' : 'text-lg'}`}>{row.emoji}</span>;
  if (isPotTransfer(row)) return <PiggyBank className={small ? 'size-2.5' : 'size-4'} />;
  if (row.internalTransfer) return <ArrowLeftRight className={small ? 'size-2.5' : 'size-4'} />;
  return <span className="font-medium">{row.name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase()}</span>;
}

/** Used when Monzo has no image, and in the demo. */
const symbols: Record<string, { icon: LucideIcon; color: string }> = {
  personal: { icon: User, color: 'bg-rose-600' },
  joint: { icon: Users, color: 'bg-sky-700' },
  flex: { icon: CalendarDays, color: 'bg-violet-600' },
};
const otherSymbol = { icon: Landmark, color: 'bg-slate-600' };

/** The account's image. The name beside it says the same. */
export function AccountIcon({ account, accounts }: { account: Account; accounts: Account[] }) {
  return (
    <span aria-hidden="true" className="block size-8 shrink-0 rounded-full font-semibold text-white">
      <AccountPicture account={account} accounts={accounts} iconClass="size-4" />
    </span>
  );
}

function AccountBadge({ account, accounts }: { account: Account; accounts: Account[] }) {
  return (
    <span
      title={account.label}
      className="absolute -right-1 -bottom-1 size-4 rounded-full text-[0.625rem] leading-none font-semibold text-white ring-2 ring-card"
    >
      <AccountPicture account={account} accounts={accounts} iconClass="size-2.5" />
    </span>
  );
}

function AccountPicture({
  account,
  accounts,
  iconClass,
}: {
  account: Account;
  accounts: Account[];
  iconClass: string;
}) {
  const { icon: Icon, color } = symbols[accountKind(account.id)] ?? otherSymbol;
  const mark = accountMark(account, accounts);
  return (
    <Picture
      key={account.image}
      address={mark ? undefined : account.image}
      color={color}
      fallback={mark ?? <Icon className={iconClass} strokeWidth={2.75} />}
    />
  );
}
