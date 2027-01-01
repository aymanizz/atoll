import { useId, useRef, useState, type FormEvent } from 'react';
import Panel from '@/components/Panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { clientProblems, type ClientProblems } from './client.ts';

/** Takes the Monzo client. The secret is sent once and is not kept in the browser. */
export default function ClientForm({
  submitLabel,
  onSaved,
  onCancel,
  onBack,
}: {
  submitLabel: string;
  onSaved: () => Promise<void> | void;
  onCancel?: () => void;
  /** Given in the guided setup, where the fields get a panel and the buttons go below it, as on its other steps. */
  onBack?: () => void;
}) {
  const id = useId();
  const idInput = useRef<HTMLInputElement>(null);
  const secretInput = useRef<HTMLInputElement>(null);
  const [problems, setProblems] = useState<ClientProblems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const client = { id: idInput.current!.value.trim(), secret: secretInput.current!.value.trim() };
    const found = clientProblems(client);
    setProblems(found);
    setFailure(null);
    if (found.id) return idInput.current!.focus();
    if (found.secret) return secretInput.current!.focus();

    setSaving(true);
    try {
      const response = await fetch('/api/monzo/client', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(client),
      });
      if (!response.ok) throw new Error('Monzo client was not saved');
      if (secretInput.current) secretInput.current.value = '';
      await onSaved();
    } catch {
      setFailure('Could not save these details. Check your internet connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  const field = (name: 'id' | 'secret', label: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Input
        id={`${id}-${name}`}
        ref={name === 'id' ? idInput : secretInput}
        type={name === 'id' ? 'text' : 'password'}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={1000}
        // Password managers would otherwise offer to save the secret as a login.
        data-1p-ignore
        data-lpignore="true"
        aria-invalid={problems[name] ? true : undefined}
        aria-describedby={problems[name] ? `${id}-${name}-problem` : undefined}
      />
      {problems[name] && (
        <p id={`${id}-${name}-problem`} className="text-destructive">
          {problems[name]}
        </p>
      )}
    </div>
  );

  const fields = (
    <div className="space-y-4">
      {field('id', 'Client ID')}
      {field('secret', 'Client secret')}
      <p className="text-muted-foreground">
        The secret is encrypted in your own Cloudflare account. The dashboard never shows it again.
      </p>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
  const save = saving ? 'Saving…' : submitLabel;

  if (onBack) {
    return (
      <form noValidate onSubmit={submit}>
        <Panel title="Paste them here">{fields}</Panel>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button type="button" size="lg" variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button type="submit" size="lg" disabled={saving}>
            {save}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {fields}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {save}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
