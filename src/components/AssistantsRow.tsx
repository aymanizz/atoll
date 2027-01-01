import { TriangleAlert } from 'lucide-react';
import Caution from '@/components/Caution';
import ToggleGroup from '@/components/ToggleGroup';
import { productName } from '../../shared/brand.ts';
import type { AssistantSettings } from '../../shared/settings.ts';
import { connectPrompt } from '../assistant-prompt.ts';
import CopyValue from '../onboarding/CopyValue.tsx';

const levels = [
  { value: 'off', label: 'Off' },
  { value: 'read', label: 'Read only' },
  { value: 'write', label: 'Read and edit' },
] as const;
type Level = (typeof levels)[number]['value'];

const effects: Record<Level, string> = {
  off: 'Connected assistants are refused.',
  read: 'Assistants can read your balances, transactions, budgets, recurring payments and widgets. They cannot change anything.',
  write:
    'Assistants can also change your budgets, category names, pay, recurring payments and savings choices here, and add or change widgets. They cannot move money or change anything in Monzo.',
};

const linkClass =
  'text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring';

/** Chooses what AI assistants may do. Whether they have an address at all is decided where Atoll is deployed. */
export default function AssistantsRow({
  address,
  installer,
  access,
  onChange,
}: {
  /** Where they connect to this dashboard. Null when it has no address for them. */
  address: string | null;
  /** Where to give it one, when it came from an installer. */
  installer: string | null;
  access: AssistantSettings['access'];
  onChange: (assistant: AssistantSettings) => void;
}) {
  const level: Level = access ?? 'read';
  return (
    <div className="space-y-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-40 flex-1">
          <p className="font-medium">AI assistants</p>
          <p className="text-muted-foreground">
            {address ? effects[level] : 'Lets an AI assistant answer questions about your money. '}
            {!address &&
              (installer ? (
                <>
                  To set it up, find this dashboard in the{' '}
                  <a href={installer} target="_blank" rel="noreferrer" className={linkClass}>
                    installer
                  </a>
                  .
                </>
              ) : (
                `The README that came with ${productName} explains how to set it up.`
              ))}
          </p>
        </div>
        {address && (
          <ToggleGroup
            label="What AI assistants can do"
            options={[...levels]}
            value={level}
            onChange={next => onChange(next === 'read' ? {} : { access: next })}
          />
        )}
      </div>
      {address && level !== 'off' && (
        <>
          {level === 'write' && (
            <Caution icon={TriangleAlert} title="Payments can hide instructions">
              <p className="font-medium">
                Names and notes on payments are written by other people, who could hide instructions in them. Ask your
                assistant to check with you before it changes anything.
              </p>
            </Caution>
          )}
          <CopyValue label="Address for assistants" value={address} />
          <p className="text-muted-foreground">
            Add this address to your assistant as a connector or MCP server, then sign in as the dashboard’s owner. An
            assistant that runs on the web must first be allowed where this dashboard was set up. Whatever an assistant
            reads is sent to the company that runs it.
          </p>
          <CopyValue label="Prompt to connect an assistant" value={connectPrompt(address)} prose />
          <p className="text-muted-foreground">
            Assistants that can run commands connect themselves when you paste this. Others tell you where to add the
            address.
          </p>
        </>
      )}
    </div>
  );
}
