import { useState, type FormEvent, type ReactNode } from 'react';
import Panel from '@/components/Panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { categoryLabel, type CategoryNames, type CustomCategory } from '../readable-transactions.ts';

const nameLabel = ({ examples }: CustomCategory) => `Name for the category with ${examples.join(', ')}`;
const inputClass = 'w-full sm:w-64';

interface Props {
  categories: CustomCategory[];
  names: CategoryNames;
  /** Takes only the names that were edited. An empty one removes the name. */
  onRename: (edited: CategoryNames) => void;
}

/** Lets the user name the categories that Monzo identifies only by an ID. */
export default function CustomCategories({
  categories,
  names,
  onRename,
  onOpen,
}: Props & {
  /** Shows the transactions in a category, by the name shown for it. */
  onOpen: (category: string) => void;
}) {
  // Null while nothing is being edited.
  const [edited, setEdited] = useState<CategoryNames | null>(null);
  if (categories.length === 0) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (edited) onRename(edited);
    setEdited(null);
  }

  return (
    <Panel
      title="Your Monzo categories"
      action={
        !edited && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Edit category names"
            onClick={() => setEdited({})}
          >
            Edit
          </Button>
        )
      }
    >
      <Explanation />
      {edited ? (
        <form onSubmit={submit}>
          <ul className="divide-y divide-border">
            {categories.map((category, index) => (
              <Row key={category.key} category={category}>
                <Input
                  autoFocus={index === 0}
                  aria-label={nameLabel(category)}
                  placeholder={categoryLabel(category.key, {})}
                  value={edited[category.key] ?? names[category.key] ?? ''}
                  maxLength={40}
                  onChange={event => setEdited({ ...edited, [category.key]: event.target.value })}
                  className={inputClass}
                />
              </Row>
            ))}
          </ul>
          <div className="flex gap-2 pt-3">
            <Button type="submit" size="sm">
              Save
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setEdited(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <ul className="divide-y divide-border">
          {categories.map(category => {
            const { key, count } = category;
            const label = categoryLabel(key, names);
            return (
              <Row key={key} category={category}>
                <span
                  className={`w-full wrap-break-word sm:w-64 ${names[key] ? 'font-medium' : 'text-muted-foreground'}`}
                >
                  {label}
                </span>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  aria-label={`See ${count} transactions in ${label}`}
                  onClick={() => onOpen(label)}
                  className="px-0 text-sm"
                >
                  See {count} {count === 1 ? 'transaction' : 'transactions'}
                </Button>
              </Row>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** The same during setup, where naming them is the whole step. Each name is saved when its field is left. */
export function CustomCategoriesStep({ categories, names, onRename }: Props) {
  return (
    <Panel title="Your Monzo categories">
      <Explanation />
      <ul className="divide-y divide-border">
        {categories.map(category => (
          <Row key={category.key} category={category}>
            <Input
              // Shows the saved name again if it was changed elsewhere.
              key={names[category.key]}
              aria-label={nameLabel(category)}
              placeholder={categoryLabel(category.key, {})}
              defaultValue={names[category.key]}
              maxLength={40}
              onBlur={event => onRename({ [category.key]: event.target.value })}
              onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              className={inputClass}
            />
          </Row>
        ))}
      </ul>
    </Panel>
  );
}

const Explanation = () => (
  <p className="pb-2 text-muted-foreground">
    Monzo does not send the names of categories you created. Name them here to use the names on every page.
  </p>
);

const Row = ({ category, children }: { category: CustomCategory; children: ReactNode }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
    {children}
    <span className="min-w-0 flex-1 truncate text-muted-foreground">{category.examples.join(', ')}</span>
  </li>
);
