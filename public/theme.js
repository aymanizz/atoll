// Applies the saved theme before the first paint. src/theme.ts saves it and keeps it up to date.
(() => {
  const root = document.documentElement;
  const read = key => {
    try {
      return localStorage.getItem(key);
    } catch {
      // The dashboard also works when browser storage is unavailable.
      return null;
    }
  };

  const appearance = read('atoll-theme');
  root.classList.toggle(
    'dark',
    appearance === 'dark' || (appearance !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches),
  );

  const icon = read('atoll-icon');
  if (icon?.startsWith('/brand/mark.svg?')) document.querySelector('link[rel="icon"]').setAttribute('href', icon);

  const setVariables = variables => {
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  };

  const look = read('atoll-look');
  if (look && look !== 'atoll') {
    root.dataset.look = look;
    root.dataset.theme = 'own';
    try {
      const { variant, variables } = JSON.parse(read('atoll-look-style'));
      if (variant) root.dataset.variant = variant;
      setVariables(variables);
    } catch {
      // The look starts with its first choices.
    }
    return;
  }

  // Only the first look takes other colours.
  const theme = read('atoll-color-theme');
  if (['coral', 'neutral', 'green', 'blue', 'purple'].includes(theme)) root.dataset.theme = theme;
  if (theme !== 'custom') return;
  try {
    setVariables(JSON.parse(read('atoll-custom-theme')).variables);
    root.dataset.theme = 'custom';
  } catch {
    // The default theme stays.
  }
})();
