import type { ReactNode } from 'react';
import { AmountsToggle, Brand, type AmountsProps } from '@/components/Navigation';
import { Button } from '@/components/ui/button';
import type { OnboardingStep } from '../../shared/onboarding.ts';
import type { MonzoSnapshot } from '../../shared/snapshot.ts';
import ClientStep from './ClientStep.tsx';
import { ConnectStep, ImportStep, Welcome } from './ConnectSteps.tsx';
import StepFrame from './StepFrame.tsx';
import { availableSteps, currentStep, needsApproval, personalSteps, type PersonalStep } from './steps.ts';

const personalText: Record<PersonalStep, { title: string; intro: string }> = {
  accounts: {
    title: 'Which accounts should count?',
    intro:
      'All of them do to start with. Exclude any that would distort your totals, such as one you manage for someone else.',
  },
  pay: {
    title: 'Check your pay',
    intro: 'Pay is used to show what you keep each month and to estimate the months ahead.',
  },
  moved: {
    title: 'Which transfers are your own money?',
    intro: 'Money sent to your own savings is not spending. Choose the payees that are yours.',
  },
  recurring: {
    title: 'Check your regular payments',
    intro: 'These look like bills and subscriptions. Change how often one repeats, or mark it as not recurring.',
  },
  categories: {
    title: 'Name your categories',
    intro: 'Use the names you gave them in Monzo. The payees beside each one show which it is.',
  },
  theme: {
    title: 'Choose your look',
    intro: 'That is everything. Pick a look and colours, or keep these.',
  },
};

/** Guides the owner from an empty dashboard to a connected one. Replaces the pages while it is open. */
export default function Onboarding({
  snapshot,
  savedStep,
  personal,
  notice,
  onStep,
  onReload,
  onClose,
  ...amounts
}: AmountsProps & {
  snapshot: MonzoSnapshot;
  savedStep: OnboardingStep | undefined;
  /** The controls for each optional step, or null when it has nothing to choose. */
  personal: Record<PersonalStep, ReactNode>;
  /** Shown above every step. */
  notice: ReactNode;
  onStep: (step: OnboardingStep) => void;
  onReload: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, tokenKey } = snapshot.setup;
  const state = {
    connected: snapshot.sync.status !== 'disconnected',
    needsApproval: needsApproval(snapshot),
    canConnect: client !== null && tokenKey,
    needsClient: client !== 'environment' || !tokenKey,
    personal: personalSteps.filter(step => personal[step]),
  };
  const steps = availableSteps(state);
  const step = currentStep(savedStep, state);
  const position = steps.indexOf(step);
  const goBack = () => onStep(steps[position - 1]);
  const importing = snapshot.sync.status === 'syncing';
  /** The page is only told of progress during an import, so this first loads the transactions that are in by now. */
  const withLatest = async (action: () => void) => {
    if (importing) await onReload();
    action();
  };
  const goOn = () => withLatest(() => (position < steps.length - 1 ? onStep(steps[position + 1]) : onClose()));

  const content = () => {
    switch (step) {
      case 'welcome':
        return <Welcome onNext={goOn} />;
      case 'client':
        return <ClientStep setup={snapshot.setup} onReload={onReload} onNext={goOn} onBack={goBack} />;
      case 'connect':
        return <ConnectStep canEditClient={client === 'saved'} onBack={goBack} />;
      case 'import':
        return <ImportStep snapshot={snapshot} onNext={goOn} />;
      default:
        return (
          <StepFrame
            key={step}
            {...personalText[step]}
            onBack={goBack}
            onNext={goOn}
            nextLabel={position === steps.length - 1 ? 'Open the dashboard' : 'Continue'}
          >
            {importing && step !== 'theme' && (
              <p className="text-muted-foreground">
                Your transactions are still importing, so there may be more to choose from soon. You can come back to
                this in Settings.
              </p>
            )}
            {personal[step]}
          </StepFrame>
        );
    }
  };

  return (
    <div className="min-h-screen antialiased">
      <header className="flex h-[calc(3.25rem+var(--safe-top))] items-center justify-between border-b border-sidebar-border pt-(--safe-top) pr-[calc(0.5rem+var(--safe-right))] pl-[calc(1rem+var(--safe-left))] sm:pr-[calc(1.5rem+var(--safe-right))] sm:pl-[calc(1.5rem+var(--safe-left))]">
        <Brand />
        <div className="flex items-center gap-1">
          {(step === 'accounts' || step === 'pay' || step === 'recurring') && <AmountsToggle {...amounts} />}
          <Button type="button" variant="ghost" onClick={() => withLatest(onClose)}>
            {step === 'welcome' ? 'Skip setup' : 'Finish later'}
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl pt-6 pr-[calc(1rem+var(--safe-right))] pb-[calc(4rem+var(--safe-bottom))] pl-[calc(1rem+var(--safe-left))] sm:pt-10">
        {step !== 'welcome' && <Progress steps={steps} step={step} />}
        {notice}
        {content()}
      </main>
    </div>
  );
}

/** Counts each half on its own, because the optional steps depend on what is imported. */
function Progress({ steps, step }: { steps: OnboardingStep[]; step: OnboardingStep }) {
  const optional = (name: OnboardingStep) => personalSteps.some(personal => personal === name);
  const part = steps.filter(name => name !== 'welcome' && optional(name) === optional(step));
  const position = part.indexOf(step);
  return (
    <div className="mb-6">
      <p className="text-muted-foreground">
        {optional(step) ? 'Make it yours' : 'Connect Monzo'}: step {position + 1} of {part.length}
      </p>
      <div aria-hidden="true" className="mt-2 flex gap-1">
        {part.map((name, index) => (
          <span key={name} className={`h-1 flex-1 ${index <= position ? 'bg-primary' : 'bg-foreground/10'}`} />
        ))}
      </div>
    </div>
  );
}
