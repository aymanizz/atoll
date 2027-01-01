// Light or dark, as chosen in the header. It runs before the first paint. Without a choice, the page follows the system.
// The installer has a copy, and shares the choice because it is at the same address.
(() => {
  const root = document.documentElement;
  const key = 'atoll-site-theme';
  const isChoice = value => value === 'light' || value === 'dark';

  let theme = 'system';
  try {
    const saved = localStorage.getItem(key);
    if (isChoice(saved)) theme = saved;
  } catch {
    // The page also works when browser storage is unavailable.
  }

  function apply() {
    if (isChoice(theme)) root.dataset.theme = theme;
    else delete root.dataset.theme;
    // The pictures have a dark version, which only follows the system by itself.
    const media = { system: '(prefers-color-scheme: dark)', light: 'not all', dark: 'all' }[theme];
    for (const source of document.querySelectorAll('picture source')) source.media = media;
  }

  apply();
  document.addEventListener('DOMContentLoaded', apply);
  // Sent by theme-menu.tsx.
  document.addEventListener('choose-theme', ({ detail }) => {
    theme = detail;
    apply();
    try {
      if (isChoice(theme)) localStorage.setItem(key, theme);
      else localStorage.removeItem(key);
    } catch {
      // The choice lasts until the page is closed.
    }
  });
})();
