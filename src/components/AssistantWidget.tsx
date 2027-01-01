import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import CopyValue from '../onboarding/CopyValue.tsx';
import { widgetPrompt } from '../widget-guide.ts';
import { readWidgetText, type CategoryOption, type WrittenWidget } from '../widget-import.ts';

/** Gives a prompt for any AI assistant, and reads the widget that it writes. */
export default function AssistantWidget({
  categories,
  schema,
  onRead,
  onClose,
}: {
  categories: CategoryOption[];
  /** Where the format's JSON schema is. Null when there is no site that has it. */
  schema: string | null;
  /** Opens the widget to check before it is added. */
  onRead: (widget: WrittenWidget) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [wish, setWish] = useState('');
  const [answer, setAnswer] = useState('');
  const [problems, setProblems] = useState<string[]>([]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const read = readWidgetText(answer, categories);
    if ('problems' in read) setProblems(read.problems);
    else onRead(read.widget);
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Use an AI assistant</DialogTitle>
          <DialogDescription>
            Copy the prompt into any assistant, then paste its answer here. You see the widget before you add it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <label htmlFor={`${id}-wish`} className="block space-y-1">
            <span className="block text-muted-foreground">What should it show? Optional</span>
            <Textarea
              id={`${id}-wish`}
              value={wish}
              maxLength={2000}
              placeholder="Such as my spending on trains each month, against last year"
              onChange={event => setWish(event.target.value)}
            />
          </label>
          <div className="space-y-1">
            <CopyValue label="Prompt" value={widgetPrompt(wish, { categories, schema })} prose />
            <p className="text-[13px] text-muted-foreground">
              It has the names of your categories, but no transactions, amounts or accounts.
            </p>
          </div>
          <label htmlFor={`${id}-answer`} className="block space-y-1">
            <span className="block text-muted-foreground">Answer</span>
            <Textarea
              id={`${id}-answer`}
              value={answer}
              spellCheck={false}
              aria-invalid={problems.length > 0}
              aria-describedby={problems.length > 0 ? `${id}-problems` : undefined}
              className="max-h-60 min-h-24 font-mono"
              onChange={event => {
                setAnswer(event.target.value);
                setProblems([]);
              }}
            />
          </label>
          {problems.length > 0 && (
            <div id={`${id}-problems`} role="alert" className="space-y-1 text-destructive">
              {problems.map(problem => (
                <p key={problem} className="wrap-anywhere">
                  {problem}
                </p>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!answer.trim()}>
              Continue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
