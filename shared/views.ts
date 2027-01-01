export const views = [
  'overview',
  'month',
  'trends',
  'recurring',
  'merchants',
  'transactions',
  // One that the user made.
  'page',
  'sql',
  'settings',
] as const;
export type View = (typeof views)[number];

export const viewPath = (view: View) => (view === 'overview' ? '/' : `/${view}`);

/** The page at a path, or undefined when there is none. */
export const viewAt = (pathname: string) => views.find(view => viewPath(view) === pathname);
