import { answer, type DemoStorage } from './api.ts';

const unavailable: DemoStorage = { getItem: () => null, setItem: () => {} };

function browserStorage(): DemoStorage {
  try {
    return window.localStorage;
  } catch {
    return unavailable;
  }
}

const storage = browserStorage();
const request = window.fetch.bind(window);

// The dashboard is unchanged, so its requests to the Worker are answered here and never leave the page.
window.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return request(input, init);
  return answer(url.pathname, init, storage, import.meta.env.DEMO_SITE_URL);
};

// The real dashboard starts with amounts hidden. There is nothing to hide here.
try {
  if (storage.getItem('atoll-hide-amounts') === null) storage.setItem('atoll-hide-amounts', 'false');
} catch {
  // The amounts can still be shown from the navigation.
}
