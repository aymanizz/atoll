import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '../use-navigation.ts';

/** One step's heading, content and buttons. Moves focus to the heading, so a new step is read out. */
export default function StepFrame({
  title,
  intro,
  onBack,
  onNext,
  nextLabel = 'Continue',
  nextDisabled = false,
  notice,
  children,
}: {
  title: string;
  intro: string;
  onBack?: () => void;
  /** Left out while there is nothing to do but wait. */
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Something that went wrong with the last button pressed. */
  notice?: ReactNode;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  usePageTitle(title);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new title means a new step.
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <>
      <h1
        ref={heading}
        tabIndex={-1}
        className="font-heading text-2xl font-semibold tracking-tight outline-none sm:text-3xl"
      >
        {title}
      </h1>
      <p className="mt-2 mb-6 max-w-[62ch] text-base text-muted-foreground">{intro}</p>
      <div className="space-y-4">{children}</div>
      <p role="status" className={notice ? 'mt-6 text-destructive' : undefined}>
        {notice}
      </p>
      {(onBack || onNext) && (
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {onBack && (
            <Button type="button" size="lg" variant="outline" onClick={onBack}>
              Back
            </Button>
          )}
          {onNext && (
            <Button type="button" size="lg" disabled={nextDisabled} onClick={onNext}>
              {nextLabel}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
