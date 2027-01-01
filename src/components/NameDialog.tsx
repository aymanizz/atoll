import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { maxDescription, maxName } from '../../shared/settings.ts';

/** Asks for the name of a page or group, or for what a subheading says. */
export default function NameDialog({
  title,
  detail,
  label = 'Name',
  name: saved = '',
  description: savedDescription,
  children,
  action,
  onSave,
  onClose,
}: {
  title: string;
  detail: string;
  label?: string;
  name?: string;
  /** Left out for something without one. */
  description?: string;
  /** Any other fields. */
  children?: ReactNode;
  /** The button that saves it. */
  action: string;
  onSave: (name: string, description: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(saved);
  const [description, setDescription] = useState(savedDescription ?? '');
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form
          className="grid gap-6"
          onSubmit={event => {
            event.preventDefault();
            if (!name.trim()) return;
            onClose();
            onSave(name.trim(), description.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{detail}</DialogDescription>
          </DialogHeader>
          <label htmlFor={id} className="block space-y-1">
            <span className="block text-muted-foreground">{label}</span>
            <Input id={id} value={name} maxLength={maxName} onChange={event => setName(event.target.value)} />
          </label>
          {savedDescription !== undefined && (
            <label htmlFor={`${id}-description`} className="block space-y-1">
              <span className="block text-muted-foreground">Description, optional</span>
              <Textarea
                id={`${id}-description`}
                value={description}
                maxLength={maxDescription}
                onChange={event => setDescription(event.target.value)}
              />
            </label>
          )}
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!name.trim()}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
