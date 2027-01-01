// Turns the page's React components into plain HTML when the site is built, so visitors download no React.
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadPage } from '../scripts/load-page.ts';
import type { SiteSettings } from './settings.ts';

const pages = await loadPage<{
  landingPage: (settings: SiteSettings) => ReactNode;
  missingPage: () => ReactNode;
}>('site/page.tsx');

export const renderLanding = (settings: SiteSettings) => renderToStaticMarkup(pages.landingPage(settings));
export const renderMissing = () => renderToStaticMarkup(pages.missingPage());
