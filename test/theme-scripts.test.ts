import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { lookNames, themeNames } from '../shared/theme.ts';
import { defaultOptions, lookStyle } from '../src/look-style.ts';
import { defaultLook, defaultTheme } from '../src/theme-colors.ts';

type Saved = Record<string, string>;

/** Runs a script in a made-up page. Without saved values, browser storage is unavailable. */
function open(script: string, saved: Saved | null, prefersDark = false) {
  const root = { dataset: {} as Record<string, string>, dark: false, style: {} as Record<string, string> };
  let chosen = (_event: { detail: string }) => {};
  const storage = {
    getItem: (key: string) => saved![key] ?? null,
    setItem: (key: string, value: string) => {
      saved![key] = value;
    },
    removeItem: (key: string) => void delete saved![key],
  };
  const page = {
    document: {
      documentElement: {
        dataset: root.dataset,
        classList: {
          toggle: (_name: string, on: boolean) => {
            root.dark = on;
          },
        },
        style: {
          setProperty: (name: string, value: string) => {
            root.style[name] = value;
          },
        },
      },
      querySelectorAll: () => [],
      addEventListener: (type: string, listener: typeof chosen) => {
        if (type === 'choose-theme') chosen = listener;
      },
    },
    matchMedia: () => ({ matches: prefersDark }),
    get localStorage() {
      if (!saved) throw new Error('unavailable');
      return storage;
    },
  };
  runInNewContext(script, page);
  return { root, choose: (theme: string) => chosen({ detail: theme }) };
}

const landing = await readFile('site/theme.js', 'utf8');
const dashboard = await readFile('public/theme.js', 'utf8');

test('the landing page and installer follow the system until a choice is made', () => {
  const saved: Saved = {};
  const { root, choose } = open(landing, saved);
  assert.equal(root.dataset.theme, undefined);

  for (const theme of ['dark', 'light']) {
    choose(theme);
    assert.equal(root.dataset.theme, theme);
    assert.equal(open(landing, saved).root.dataset.theme, theme);
  }
  choose('system');
  assert.equal(root.dataset.theme, undefined);
  assert.equal(open(landing, saved).root.dataset.theme, undefined);
});

test('the landing page and installer work without browser storage', () => {
  const { root, choose } = open(landing, null);
  choose('dark');
  assert.equal(root.dataset.theme, 'dark');
});

test('the dashboard applies every saved theme before it loads', () => {
  const custom = JSON.stringify({ variables: { '--primary': 'red' } });
  for (const name of themeNames) {
    const { root } = open(dashboard, { 'atoll-color-theme': name, 'atoll-custom-theme': custom });
    assert.equal(root.dataset.theme ?? defaultTheme, name);
    assert.deepEqual(root.style, name === 'custom' ? { '--primary': 'red' } : {});
  }
});

test('the dashboard applies a saved look with its options before it loads', () => {
  for (const look of lookNames.filter(name => name !== defaultLook)) {
    const { variant, variables } = lookStyle(look, defaultOptions);
    const style = JSON.stringify({ variant, variables });
    // Colours chosen for the first look stay with it.
    const { root } = open(dashboard, { 'atoll-look': look, 'atoll-look-style': style, 'atoll-color-theme': 'coral' });
    assert.equal(root.dataset.look, look);
    assert.equal(root.dataset.theme, 'own');
    assert.equal(root.dataset.variant, variant);
    assert.deepEqual(root.style, variables);
  }
});

test('the dashboard applies a look when its options cannot be read', () => {
  const { root } = open(dashboard, { 'atoll-look': 'glass', 'atoll-look-style': '{' });
  assert.equal(root.dataset.look, 'glass');
  assert.equal(root.dataset.variant, undefined);
});

test('the dashboard keeps the default theme when what was saved cannot be used', () => {
  for (const saved of [
    null,
    {},
    { 'atoll-color-theme': 'plaid' },
    { 'atoll-color-theme': 'custom' },
    { 'atoll-color-theme': 'custom', 'atoll-custom-theme': '{' },
  ] as (Saved | null)[])
    assert.equal(open(dashboard, saved).root.dataset.theme, undefined);
});

test('the dashboard is dark when chosen, or when the system is and nothing else was chosen', () => {
  const isDark = (saved: Saved | null, prefersDark: boolean) => open(dashboard, saved, prefersDark).root.dark;
  assert.equal(isDark({ 'atoll-theme': 'dark' }, false), true);
  assert.equal(isDark({ 'atoll-theme': 'light' }, true), false);
  assert.equal(isDark({}, true), true);
  assert.equal(isDark(null, true), true);
  assert.equal(isDark({}, false), false);
});
