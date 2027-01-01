import { useSyncExternalStore } from 'react';
import {
  isLookName,
  isLookOption,
  isThemeColors,
  isThemeName,
  type LookName,
  type LookOptions,
  type ThemeColors,
  type ThemeName,
} from '../shared/theme.ts';
import { defaultOptions, lookStyle, lookVariableNames } from './look-style.ts';
import { defaultLook, defaultTheme, themes, themeVariables } from './theme-colors.ts';

export const appearances = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof appearances)[number];

export interface ThemeState extends LookOptions {
  appearance: Appearance;
  look: LookName;
  /** The colours of the first look, kept while another look is in use. */
  name: ThemeName;
  /** Kept while another theme is in use. */
  custom: ThemeColors;
}

// public/theme.js reads the same keys.
const keys = {
  appearance: 'atoll-theme',
  look: 'atoll-look',
  style: 'atoll-look-style',
  name: 'atoll-color-theme',
  custom: 'atoll-custom-theme',
};

/** The look's own options, with what they put on the page. */
function readOptions(): Partial<LookOptions> {
  try {
    const options: object = JSON.parse(localStorage.getItem(keys.style) ?? '{}').options ?? {};
    return Object.fromEntries(Object.entries(options).filter(([key, value]) => isLookOption(key, value)));
  } catch {
    return {};
  }
}

const iconKey = 'atoll-icon';

function readCustom() {
  try {
    const colors: unknown = JSON.parse(localStorage.getItem(keys.custom) ?? 'null')?.colors;
    return isThemeColors(colors) ? colors : null;
  } catch {
    return null;
  }
}

function readState(): ThemeState {
  const custom = readCustom();
  const state: ThemeState = {
    appearance: 'system',
    look: defaultLook,
    ...defaultOptions,
    ...readOptions(),
    name: defaultTheme,
    custom: custom ?? themes[defaultTheme].colors,
  };
  try {
    state.appearance = appearances.find(value => value === localStorage.getItem(keys.appearance)) ?? 'system';
    const look = localStorage.getItem(keys.look);
    if (isLookName(look)) state.look = look;
    const name = localStorage.getItem(keys.name);
    if (isThemeName(name) && (name !== 'custom' || custom)) state.name = name;
  } catch {
    // The defaults apply when browser storage is unavailable.
  }
  return state;
}

let state = readState();
const listeners = new Set<() => void>();
const system = window.matchMedia('(prefers-color-scheme: dark)');

/** A theme variable as the rrggbb that the page shows. */
function shownColor(variable: string) {
  const probe = document.createElement('span');
  probe.style.color = `var(${variable})`;
  document.body.append(probe);
  const context = document.createElement('canvas').getContext('2d')!;
  context.fillStyle = getComputedStyle(probe).color;
  probe.remove();
  context.fillRect(0, 0, 1, 1);
  const channels = [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  return channels.map(channel => channel.toString(16).padStart(2, '0')).join('');
}

/** Colours the browser tab's icon. The Worker serves it, as the content policy allows no other source. */
function applyIcon() {
  const icon = document.querySelector('link[rel="icon"]');
  const address = `/brand/mark.svg?fill=${shownColor('--brand')}&ink=${shownColor('--brand-foreground')}`;
  if (icon?.getAttribute('href') !== address) icon?.setAttribute('href', address);
  try {
    localStorage.setItem(iconKey, address);
  } catch {
    // The icon is coloured again on the next visit.
  }
}

// Coral sets every variable that a custom theme can.
const variableNames = new Set([...Object.keys(themeVariables(themes.coral.colors)), ...lookVariableNames]);

let iconTimer: ReturnType<typeof setTimeout> | undefined;

function apply() {
  const root = document.documentElement;
  const { appearance, look, name: theme, custom } = state;
  root.classList.toggle('dark', appearance === 'dark' || (appearance === 'system' && system.matches));
  root.dataset.look = look;
  // Only the first look takes other colours.
  root.dataset.theme = look === defaultLook ? theme : 'own';
  const { variant, variables: lookVariables } = lookStyle(look, state);
  if (variant) root.dataset.variant = variant;
  else delete root.dataset.variant;

  const variables = look === defaultLook && theme === 'custom' ? themeVariables(custom) : lookVariables;
  for (const name of variableNames) root.style.setProperty(name, variables[name] ?? null);

  const background = getComputedStyle(document.body).backgroundColor;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  // Each address is a request, so dragging through colours asks for one.
  clearTimeout(iconTimer);
  iconTimer = setTimeout(applyIcon, 300);
}

system.addEventListener('change', apply);
apply();

/** Applies the changes and remembers them in this browser, for the first paint. useSavedTheme also saves them. */
export function changeTheme(changes: Partial<ThemeState>) {
  state = { ...state, ...changes };
  // Settings can hold a look or theme that this version does not have.
  if (!isLookName(state.look)) state.look = defaultLook;
  if (!isThemeName(state.name)) state.name = defaultTheme;
  apply();
  for (const listener of listeners) listener();
  try {
    localStorage.setItem(keys.appearance, state.appearance);
    localStorage.setItem(keys.look, state.look);
    localStorage.setItem(keys.name, state.name);
    const options = Object.fromEntries(Object.entries(state).filter(([key]) => Object.hasOwn(defaultOptions, key)));
    localStorage.setItem(keys.style, JSON.stringify({ options, ...lookStyle(state.look, state) }));
    if (state.name === 'custom') {
      const saved = { colors: state.custom, variables: themeVariables(state.custom) };
      localStorage.setItem(keys.custom, JSON.stringify(saved));
    }
  } catch {
    // The theme applies until the page is reloaded.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useTheme = () => useSyncExternalStore(subscribe, () => state);
