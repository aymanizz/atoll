import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** A value to paste somewhere else. */
export default function CopyValue({ label, value, prose }: { label: string; value: string; prose?: boolean }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2500);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }

  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-stretch overflow-hidden rounded-md border border-input shadow-xs">
        {prose ? (
          <p className="max-h-36 min-w-0 flex-1 overflow-y-auto px-3 py-2 wrap-anywhere whitespace-pre-wrap select-all">
            {value}
          </p>
        ) : (
          <code className="min-w-0 flex-1 self-center px-3 py-2 wrap-anywhere select-all">{value}</code>
        )}
        <Button
          type="button"
          variant="ghost"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={copy}
          className="h-auto min-h-9.5 border-0 border-l border-input"
        >
          {result === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {result === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p role="status" className={result === 'failed' ? 'mt-1' : 'sr-only'}>
        {result === 'copied' && 'Copied'}
        {result === 'failed' && 'Could not copy. Select the text and copy it instead.'}
      </p>
    </div>
  );
}
