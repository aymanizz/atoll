// Updates the steps in place, because reloading the page would restart the animation.
(() => {
  const list = document.querySelector('.steps');
  const status = document.querySelector('[role=status]');
  let failures = 0;
  async function follow() {
    try {
      const response = await fetch(location.pathname, { cache: 'no-store' });
      if (!response.ok) throw new Error('Not available');
      const next = new DOMParser().parseFromString(await response.text(), 'text/html');
      const items = next.querySelectorAll('.steps li');
      if (!next.querySelector('.steps')) return location.reload();
      for (const [index, item] of items.entries()) {
        const shown = list.children[index];
        if (!shown) {
          list.append(document.adoptNode(item));
          continue;
        }
        shown.className = item.className;
        shown.querySelector('.sr-only').textContent = item.querySelector('.sr-only').textContent;
        if (item.hasAttribute('aria-current')) shown.setAttribute('aria-current', 'step');
        else shown.removeAttribute('aria-current');
      }
      const text = next.querySelector('[role=status]').textContent;
      if (status.textContent !== text) status.textContent = text;
      status.className = 'sr-only';
      failures = 0;
    } catch {
      if (++failures === 3) {
        status.textContent =
          'This page has lost touch with the installer. Trying again. If this message stays, reload the page.';
        status.className = 'lost';
      }
    }
    setTimeout(follow, 2000);
  }
  setTimeout(follow, 2000);
})();
