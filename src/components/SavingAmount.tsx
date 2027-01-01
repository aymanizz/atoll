import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { aboutPounds, amountText, readAmount, type FormatMoney } from '../format.ts';
import { makePlan, suggestSaving, type PlanBasis, type SavingSuggestion } from '../plan.ts';

interface Props {
  /** Null without enough history. */
  basis: PlanBasis | null;
  /** Missing until it is chosen. */
  savePence: number | undefined;
  /** Whether to say that it counts all of them. */
  severalAccounts: boolean;
  /** Null ends the plan. */
  onSave: (pence: number | null) => void;
  money: FormatMoney;
  amountsHidden: boolean;
}

/** Sets how much to save each month, and says what that leaves to spend. */
export default function SavingAmount(props: Props) {
  const { basis, savePence, severalAccounts, onSave, money, amountsHidden } = props;
  const [editing, setEditing] = useState(false);
  const suggestion = basis && suggestSaving(basis);

  if (editing && !amountsHidden)
    return <SavingForm {...props} suggestion={suggestion} onClose={() => setEditing(false)} />;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3">
      <div className="min-w-60 flex-1">
        <p>
          <span className="font-medium">Save each month</span>
          {severalAccounts && <span className="text-muted-foreground"> · All accounts</span>}
        </p>
        <p className="text-muted-foreground">
          {savePence === undefined
            ? `${describeUsual(basis, suggestion, money)} ${amountsHidden ? 'Show amounts to choose one. The Overview then' : 'Choose an amount and the Overview'} shows what is left to spend after bills and savings.`
            : basis && describe(basis, savePence / 100, money)}{' '}
          Atoll does not move any money, so set this up in Monzo too.
        </p>
      </div>
      {savePence !== undefined && <span>{money(savePence / 100)}</span>}
      <span className="flex flex-wrap gap-2">
        {savePence === undefined && suggestion && !amountsHidden && (
          <Button type="button" variant="outline" size="sm" onClick={() => onSave(suggestion.pounds * 100)}>
            {suggestion.from === 'saved' ? 'Use your usual' : 'Start with'} £{suggestion.pounds}
          </Button>
        )}
        {!amountsHidden && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={savePence === undefined ? undefined : 'Edit the amount to save each month'}
            onClick={() => setEditing(true)}
          >
            {savePence === undefined ? 'Choose an amount' : 'Edit'}
          </Button>
        )}
        {savePence !== undefined && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Remove the amount to save each month"
            onClick={() => onSave(null)}
          >
            Remove
          </Button>
        )}
      </span>
    </div>
  );
}

function SavingForm({
  basis,
  savePence,
  onSave,
  money,
  suggestion,
  onClose,
}: Props & { suggestion: SavingSuggestion | null; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(amountText(savePence ?? (suggestion?.pounds ?? 0) * 100).replace(/^0$/, ''));
  const pence = readAmount(text);
  const unclear = text.trim() !== '' && !pence;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pence) return;
    if (pence !== savePence) onSave(pence);
    onClose();
  }

  return (
    <form onSubmit={submit} className="my-3 space-y-3 rounded-lg border border-border p-3 sm:p-4">
      <label htmlFor={id} className="block w-fit space-y-1">
        <span className="block text-muted-foreground">Save each month, in £</span>
        <Input
          id={id}
          autoFocus
          aria-describedby={`${id}-note`}
          aria-invalid={unclear}
          inputMode="decimal"
          value={text}
          maxLength={12}
          onChange={event => setText(event.target.value)}
          className="w-36 text-right"
        />
      </label>
      <p
        id={`${id}-note`}
        aria-live="polite"
        className={unclear ? 'text-destructive' : 'text-muted-foreground empty:hidden'}
      >
        {unclear ? 'Type an amount above £0, such as 150.' : pence && basis && describe(basis, pence / 100, money)}
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!pence}>
          Save
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** What is usual, or why there is no amount to suggest. */
function describeUsual(basis: PlanBasis | null, suggestion: SavingSuggestion | null, money: FormatMoney) {
  if (!basis) return 'An amount is suggested here once there are three full months of history.';
  if (suggestion?.from === 'saved') return `You usually save ${aboutPounds(suggestion.pounds, money)} a month.`;
  if (suggestion) return `You usually have ${aboutPounds(Math.round(basis.usualLeft), money)} left from a month.`;
  return `You usually spend ${basis.usualLeft < -5 ? 'more than' : 'about what'} comes in, so there is no amount to suggest.`;
}

function describe(basis: PlanBasis, save: number, money: FormatMoney) {
  const { toSpend, usualSpent } = makePlan(basis, save);
  if (toSpend < 0) return `Bills and savings would come to ${money(-toSpend)} more than your income this month.`;
  const difference = toSpend - usualSpent;
  const comparison =
    Math.abs(difference) < 1
      ? 'about what you usually spend'
      : `${money(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'} than you usually spend`;
  return `Leaves ${money(toSpend)} to spend this month after bills, ${comparison}.`;
}
