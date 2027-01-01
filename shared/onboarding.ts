// The guided setup's steps, in order. Progress is saved with the other settings, so it carries on anywhere.
export const onboardingSteps = [
  'welcome',
  'client',
  'connect',
  'import',
  'accounts',
  'pay',
  'moved',
  'recurring',
  'categories',
  'theme',
] as const;
export type OnboardingStep = (typeof onboardingSteps)[number];

/** Empty until the setup is opened. */
export interface OnboardingSettings {
  step?: OnboardingStep;
  /** Set once the setup is finished or put off, which keeps it closed. */
  closed?: boolean;
}

export const isOnboardingStep = (value: unknown): value is OnboardingStep =>
  onboardingSteps.some(step => step === value);
