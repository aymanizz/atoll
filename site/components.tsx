// What the landing page and the installer share. These become plain HTML, so they cannot respond to clicks.
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { markPaths, productName } from '../shared/brand.ts';
import { tipWording } from '../shared/tip.ts';

export const Mark = () => (
  <svg className="mark" viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="8" />
    <g transform="translate(8 8)">
      {markPaths.map(path => (
        <path key={path} d={path} />
      ))}
    </g>
  </svg>
);

export const NewTab = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
  <a className={className} href={href} target="_blank" rel="noreferrer">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

// Links with a button's looks. cn drops the classes that a variant replaces.
export const mainButton = cn(buttonVariants({ size: 'lg' }), 'text-base no-underline');
export const plainButton = cn(
  buttonVariants({ size: 'lg', variant: 'outline' }),
  'text-base text-foreground no-underline',
);

/** Where theme-menu.tsx puts the light and dark menu. It keeps the room, so that nothing moves when the menu appears. */
export const ThemeControl = () => <div className="theme" />;

export const panel = 'block border-input bg-background p-5 text-base sm:p-8';

export const TipBox = ({
  address,
  image,
  heading: Heading = 'h3',
  className,
}: {
  address: string;
  /** Where the page keeps Ko-fi's button. */
  image: string;
  heading?: 'h2' | 'h3';
  className?: string;
}) => {
  const { label, note } = tipWording(address);
  const isKofi = new URL(address).hostname === 'ko-fi.com';
  return (
    <Card className={cn(panel, className)} id="tip">
      <Heading className="mb-2 text-2xl">Buy me a coffee</Heading>
      <p>{productName} is free and open source. If you like it, you can leave me a tip to say thanks.</p>
      {isKofi ? (
        <NewTab className="kofi" href={address}>
          <img src={image} width="240" height="127" alt={label} />
        </NewTab>
      ) : (
        <NewTab className={cn(plainButton, 'mb-4 w-full')} href={address}>
          {label}
        </NewTab>
      )}
      <p className="small">Completely optional. {note}</p>
    </Card>
  );
};
