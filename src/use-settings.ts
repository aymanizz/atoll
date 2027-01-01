import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyChanges,
  hasRoom,
  sectionChanges,
  type SavedSettings,
  type Settings,
  type SettingsChange,
  type SettingsSection,
} from '../shared/settings.ts';

async function saveChanges(changes: SettingsChange[]): Promise<SavedSettings> {
  const response = await fetch('/api/settings', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
  if (!response.ok) throw new Error('Settings were not saved');
  return response.json();
}

/** Settings from the latest snapshot or save, with changes applied before they reach the Worker. */
export function useSettings(loaded: SavedSettings) {
  const [saved, setSaved] = useState(loaded);
  const [unsaved, setUnsaved] = useState<SettingsChange[]>([]);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);

  // A snapshot requested before a save can arrive after it.
  const latest = loaded.revision > saved.revision ? loaded : saved;
  const settings = useMemo(() => applyChanges(latest.settings, unsaved), [latest, unsaved]);

  useEffect(() => {
    if (unsaved.length === 0 || failed || saving.current) return;
    saving.current = true;
    saveChanges(unsaved).then(
      result => {
        saving.current = false;
        setSaved(result);
        // Keeps changes made in the meantime, which are sent next.
        setUnsaved(changes => changes.slice(unsaved.length));
      },
      () => {
        saving.current = false;
        setFailed(true);
      },
    );
  }, [unsaved, failed]);

  function save<Section extends SettingsSection>(section: Section, next: Settings[Section]) {
    const changes = sectionChanges(section, settings[section], next);
    if (changes.length === 0) return;
    setUnsaved(previous => [...previous, ...changes]);
    setFailed(false);
  }

  /** Whether a section could be saved like this. One that is too large would hold up every later change. */
  const fits = <Section extends SettingsSection>(section: Section, next: Settings[Section]) =>
    hasRoom({ ...settings, [section]: next });

  return {
    settings,
    /** What the Worker has. */ saved: latest.settings,
    save,
    fits,
    failed,
    retry: () => setFailed(false),
  };
}
