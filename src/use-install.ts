import { useSyncExternalStore } from 'react';
import { findInstallMethod } from './install.ts';

/** Only Chrome, Edge and similar browsers send this, so TypeScript does not include it. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let promptEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const installed = window.matchMedia('(display-mode: standalone)');

function setPromptEvent(event: InstallPromptEvent | null) {
  promptEvent = event;
  for (const listener of listeners) listener();
}

// The browser can send this before the dashboard has loaded its data, so it is kept from the start.
window.addEventListener('beforeinstallprompt', event => {
  // Stops Chrome on Android from also showing its own banner.
  event.preventDefault();
  setPromptEvent(event as InstallPromptEvent);
});
window.addEventListener('appinstalled', () => setPromptEvent(null));

function subscribe(listener: () => void) {
  listeners.add(listener);
  installed.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    installed.removeEventListener('change', listener);
  };
}

/** How to install the dashboard here. Null once it is installed, or when this browser cannot. */
export function useInstall() {
  const event = useSyncExternalStore(subscribe, () => promptEvent);
  const isInstalled = useSyncExternalStore(subscribe, () => installed.matches);
  const method = findInstallMethod(navigator, event !== null);
  if (!method || isInstalled) return null;

  return {
    method,
    /** Opens the browser's own prompt and says whether it was accepted. */
    async install() {
      if (!event) return false;
      // Each event works once. The browser can send another as soon as this one is answered, so it is dropped first.
      setPromptEvent(null);
      const { outcome } = await event.prompt();
      return outcome === 'accepted';
    },
  };
}
