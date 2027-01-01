import type { LookName, ThemeColors, ThemeName } from '../shared/theme.ts';

/** Themes in the stylesheet, with colours to start a custom theme from. */
export const themes = {
  lagoon: { label: 'Lagoon', colors: { accent: '#0e7490', tint: '#2a7480', strength: 2, income: '#00965c' } },
  coral: { label: 'Coral', colors: { accent: '#ff4f40', tint: '#1d4f7c', strength: 2.5, income: '#00965c' } },
  neutral: { label: 'Neutral', colors: { accent: '#000000', tint: '#808080', strength: 0, income: '#525252' } },
  green: { label: 'Green', colors: { accent: '#007a55', tint: '#2a7480', strength: 1, income: '#00965c' } },
  blue: { label: 'Blue', colors: { accent: '#2563eb', tint: '#3b5b9d', strength: 2, income: '#00965c' } },
  purple: { label: 'Purple', colors: { accent: '#7c3aed', tint: '#6b4fa0', strength: 2, income: '#00965c' } },
} satisfies Record<Exclude<ThemeName, 'custom'>, { label: string; colors: ThemeColors }>;

export const defaultTheme = 'lagoon';

export const defaultLook = 'atoll';

export const looks: Record<LookName, { label: string; description: string }> = {
  atoll: { label: 'Atoll', description: 'Square and flat' },
  edge: { label: 'Edge', description: 'Tidy, like a cloud console' },
  graphite: { label: 'Graphite', description: 'Compact, quiet and precise' },
  pebble: { label: 'Pebble', description: 'Round, soft and friendly' },
  glass: { label: 'Glass', description: 'Frosted panels over colour' },
  poster: { label: 'Poster', description: 'Thick outlines and hard shadows' },
};

export type Oklch = [lightness: number, chroma: number, hue: number];
type Rgb = [red: number, green: number, blue: number];

/** Linear light from 0 to 1. */
function hexToRgb(hex: string): Rgb {
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

function rgbToOklch([r, g, b]: Rgb): Oklch {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), (hue + 360) % 360];
}

function oklchToRgb([lightness, chroma, hue]: Oklch): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export const hexToOklch = (hex: string) => rgbToOklch(hexToRgb(hex));

const luminance = (rgb: Rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

/** The WCAG contrast ratio, from 1 to 21. */
export function contrast(a: Oklch, b: Oklch) {
  const [dark, light] = [luminance(oklchToRgb(a)), luminance(oklchToRgb(b))].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** Lowers the chroma until a screen can show the colour. */
export function inGamut([lightness, chroma, hue]: Oklch): Oklch {
  let reduced = chroma;
  while (reduced > 0 && oklchToRgb([lightness, reduced, hue]).some(value => value < -0.001 || value > 1.001)) {
    reduced = Math.max(0, reduced - 0.004);
  }
  return [lightness, reduced, hue];
}

// The least favourable backgrounds that text and charts sit on.
const surfaces = { light: [0.96, 0, 0], dark: [0.275, 0, 0] } satisfies Record<string, Oklch>;

/** Darkens a colour on light backgrounds, or lightens it on dark ones, until it reaches a contrast ratio. */
export function readable(color: Oklch, scheme: 'light' | 'dark', ratio: number) {
  let result = color;
  const limit = scheme === 'light' ? 0 : 1;
  while (contrast(result, surfaces[scheme]) < ratio && result[0] !== limit) {
    const lightness = result[0] + (scheme === 'light' ? -0.01 : 0.01);
    result = inGamut([Math.min(1, Math.max(0, lightness)), color[1], color[2]]);
  }
  return result;
}

export const css = ([lightness, chroma, hue]: Oklch) =>
  `oklch(${lightness.toFixed(3)} ${chroma.toFixed(3)} ${hue.toFixed(1)})`;

export const ink: Oklch = [0.17, 0, 0];
export const paper: Oklch = [1, 0, 0];

export type Scheme = 'light' | 'dark';

export const both = (choose: (scheme: Scheme) => Oklch) =>
  `light-dark(${css(choose('light'))}, ${css(choose('dark'))})`;

/** Black or white, whichever is easier to read on a colour. */
export const labelOn = (fill: Oklch) => (contrast(fill, ink) > contrast(fill, paper) ? ink : paper);

/**
 * How much a colour can tint the greys, from 0 to 1. A grey has no hue, but the conversion still gives it one, which is
 * red or yellow, so nothing can be tinted with it.
 */
export const colorfulness = ([, chroma]: Oklch) => Math.min(1, chroma / 0.04);

/** A button's colour. Black, white and greys that would be lost on the page swap: ink on light and paper on dark. */
export function buttonFill(color: Oklch, scheme: Scheme): Oklch {
  const [lightness, chroma, hue] = color;
  if (chroma < 0.04 && contrast(color, surfaces[scheme]) < 1.5) {
    return inGamut([Math.min(0.95, Math.max(0.17, 1.18 - lightness)), chroma, hue]);
  }
  return readable(color, scheme, 1.5);
}

/** The hue that the stylesheet's greys are written around. */
const baseHue = 213;

/** The variables that make up a theme. The stylesheet works out the rest. */
export function themeVariables({ accent, tint, strength, income }: ThemeColors): Record<string, string> {
  const accentColor = hexToOklch(accent);
  const tintColor = hexToOklch(tint);
  const incomeColor = hexToOklch(income);
  const fill = (scheme: Scheme) => buttonFill(accentColor, scheme);
  const [, chroma, hue] = accentColor;

  return {
    '--tint': (strength * colorfulness(tintColor)).toFixed(2),
    '--shift': (tintColor[2] - baseHue).toFixed(1),
    '--primary': both(fill),
    '--primary-foreground': both(scheme => labelOn(fill(scheme))),
    '--link': both(scheme => readable(accentColor, scheme, 4.5)),
    '--cash-income': both(scheme => readable(incomeColor, scheme, 3)),
    '--positive': both(scheme => readable(incomeColor, scheme, 4.5)),
    // Moves errors and overspending away from a red or orange accent.
    ...(chroma > 0.08 && hue > 12 && hue < 60 && { '--destructive': 'var(--crimson)' }),
  };
}
