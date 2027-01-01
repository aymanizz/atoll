import { onboardingSteps, type OnboardingStep } from '../../shared/onboarding.ts';
import type { Snapshot } from '../../shared/snapshot.ts';

/** Optional steps, which come after the import. */
export const personalSteps = ['accounts', 'pay', 'moved', 'recurring', 'categories', 'theme'] as const;
export type PersonalStep = (typeof personalSteps)[number];

type Progress = Pick<Snapshot, 'source' | 'sync' | 'settings'> & { transactions: unknown[] };

/** Whether nothing has been connected or chosen yet. Anyone with data or settings goes straight to the dashboard. */
export function isFirstVisit({ source, sync, settings, transactions }: Progress) {
  return source === 'monzo' && sync?.status === 'disconnected' && transactions.length === 0 && settings.revision === 0;
}

/** Whether the first import cannot start until the owner approves it in the Monzo app. */
export function needsApproval({ sync, transactions }: Pick<Progress, 'sync' | 'transactions'>) {
  return sync?.status === 'awaiting_approval' && transactions.length === 0;
}

interface SetupState {
  connected: boolean;
  /** The approval is not in yet. Once it is, the import carries on behind the later steps. */
  needsApproval: boolean;
  /** Whether there is a client and a key, so Monzo can be connected. */
  canConnect: boolean;
  /** The client step is left out when the client is set on the Worker. */
  needsClient: boolean;
  /** Optional steps that have something to choose. */
  personal: PersonalStep[];
}

/** The steps that apply, in order. */
export function availableSteps({ needsClient, personal }: Pick<SetupState, 'needsClient' | 'personal'>) {
  return onboardingSteps.filter(step => {
    if (step === 'client') return needsClient;
    return personalSteps.every(name => name !== step) || personal.some(name => name === step);
  });
}

/**
 * The step to show. The saved one can be behind, such as after coming back from Monzo, or ahead, such as after
 * disconnecting on another device.
 */
export function currentStep(saved: OnboardingStep | undefined, state: SetupState): OnboardingStep {
  const steps = availableSteps(state);
  const position = onboardingSteps.indexOf(saved ?? 'welcome');
  const importStep = onboardingSteps.indexOf('import');
  if (state.connected) {
    if (position <= importStep || state.needsApproval) return 'import';
    return steps.find(step => onboardingSteps.indexOf(step) >= position) ?? steps.at(-1)!;
  }
  if (position === 0) return 'welcome';
  return state.canConnect && saved !== 'client' ? 'connect' : 'client';
}
