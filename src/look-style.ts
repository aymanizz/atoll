import { type CustomColors, type CustomLook, isCustomLook, type LookName, type LookOptions } from '../shared/theme.ts';
import {
  both,
  buttonFill,
  contrast,
  css,
  colorfulness,
  hexToOklch,
  inGamut,
  labelOn,
  type Oklch,
  paper,
  readable,
  type Scheme,
} from './theme-colors.ts';

/** The sets of colours that each look was designed with, to start custom ones from. */
export const palettes = {
  edge: {
    coral: { mark: '#ff4f40', action: '#0068f8', tint: '#808080', income: '#009966' },
    iris: { mark: '#bc62ed', action: '#6e53ec', tint: '#808080', income: '#009966' },
    teal: { mark: '#00afa9', action: '#007fb7', tint: '#808080', income: '#009966' },
    rose: { mark: '#f5489c', action: '#aa3fb2', tint: '#808080', income: '#009966' },
    slate: { mark: '#4a5666', action: '#212a35', tint: '#808080', income: '#009966' },
  },
  graphite: {
    violet: { accent: '#5753c4', tint: '#6d6f89', income: '#009778' },
    blue: { accent: '#0763c4', tint: '#627389', income: '#009778' },
    magenta: { accent: '#a13384', tint: '#826979', income: '#009778' },
    copper: { accent: '#9a4e22', tint: '#866b5d', income: '#009778' },
    mono: { accent: '#222222', tint: '#6d6f89', income: '#009778' },
  },
  pebble: {
    peach: { page: '#fdeddd', button: '#fc8758', detail: '#7e40ac', income: '#15a179' },
    mint: { page: '#e0f6ec', button: '#ff8274', detail: '#0067bc', income: '#15a179' },
    blueberry: { page: '#e9f0ff', button: '#bc94ff', detail: '#285cc2', income: '#15a179' },
    lemon: { page: '#f5f1dc', button: '#f8cc2f', detail: '#5d4dbe', income: '#15a179' },
    strawberry: { page: '#ffe9ee', button: '#f580b7', detail: '#953490', income: '#15a179' },
  },
  glass: {
    dusk: { left: '#4f7bff', right: '#c65cff', low: '#ff7a8a', button: '#2d5fe8', income: '#0c9c78' },
    sunset: { left: '#ff9a5c', right: '#ff5c8a', low: '#b06cff', button: '#c8385a', income: '#0c9c78' },
    aurora: { left: '#3fe0a0', right: '#6c7bff', low: '#b45cff', button: '#0f7f6a', income: '#0c9c78' },
    lagoon: { left: '#38c6ff', right: '#2ee6c8', low: '#4f7bff', button: '#0b76b8', income: '#0c9c78' },
    orchid: { left: '#e06cff', right: '#ff6cb5', low: '#7a7bff', button: '#9a35c8', income: '#0c9c78' },
    mist: { left: '#8a93a3', right: '#b0b6c0', low: '#7d8794', button: '#3f4b5c', income: '#0c9c78' },
  },
  poster: {
    sunshine: { main: '#fed61a', second: '#ff6baf', bold: '#2148ee', income: '#00a94b' },
    citrus: { main: '#c5ec45', second: '#ff9127', bold: '#6d10d3', income: '#00a94b' },
    bubblegum: { main: '#ffaad5', second: '#40d1f7', bold: '#9800a2', income: '#00a94b' },
    surf: { main: '#5de9e9', second: '#ff8b6d', bold: '#1043a8', income: '#00a94b' },
  },
} satisfies { [Look in CustomLook]: Record<string, CustomColors<Look>> };

/** What each look starts with. */
export const defaultOptions: LookOptions = {
  edge: 'coral',
  edgeCustom: palettes.edge.coral,
  graphite: 'violet',
  graphiteCustom: palettes.graphite.violet,
  pebble: 'peach',
  pebbleCustom: palettes.pebble.peach,
  glass: 'frosted',
  glassLight: 'hue',
  glassHue: 264,
  glassCustom: palettes.glass.dusk,
  poster: 'sunshine',
  posterCustom: palettes.poster.sunshine,
};

/** How far apart two hues are, from 0 to 180. */
const hueDistance = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** Takes most of the colour from spending's bars when it is close to overspending, which is red, or to money in. */
function spendingChroma([, chroma, hue]: Oklch, income: Oklch) {
  const isMeaningful = (income[1] > 0.04 && hueDistance(hue, income[2]) < 50) || hueDistance(hue, 20) < 30;
  return Math.min(chroma, isMeaningful ? 0.03 : 0.15);
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The same hue at another lightness, with no more than this much colour. */
const shade = ([, chroma, hue]: Oklch, lightness: number, most: number) =>
  inGamut([lightness, Math.min(chroma, most), hue]);

/** Buttons, links and bars in one colour, and money in. Text reaches the ratio against the look's plainest surfaces. */
function actionVariables(action: Oklch, income: Oklch, ratio: number): Record<string, string> {
  const fill = (scheme: Scheme) => buttonFill(action, scheme);
  const bars = spendingChroma(action, income);
  return {
    '--primary': both(fill),
    '--primary-foreground': both(scheme => labelOn(fill(scheme))),
    '--link': both(scheme => readable(action, scheme, ratio)),
    '--ring': both(scheme => readable(action, scheme, 3)),
    '--cash-spending': both(scheme => shade(action, scheme === 'light' ? 0.67 : 0.6, bars)),
    '--cash-fixed': both(scheme => shade(action, scheme === 'light' ? 0.4 : 0.85, bars)),
    ...incomeVariables(income, ratio),
  };
}

const incomeVariables = (income: Oklch, ratio: number) => ({
  '--cash-income': both(scheme => readable(income, scheme, 3)),
  '--positive': both(scheme => readable(income, scheme, ratio)),
  '--cash-cumulative': 'color-mix(in oklab, var(--cash-income) 55%, var(--foreground))',
});

/** Turns your own colours into the variables that each look's stylesheet reads. */
const customVariables: { [Look in keyof Customs]: (colors: Customs[Look]) => Record<string, string> } = {
  edge({ mark, action, tint, income }) {
    const markFill = (scheme: Scheme) => readable(mark, scheme, 2.5);
    return {
      ...actionVariables(action, income, 4.8),
      '--brand': both(markFill),
      // A symbol needs less contrast than text, so it stays white on more colours.
      '--brand-foreground': both(scheme =>
        contrast(markFill(scheme), paper) >= 3 ? paper : labelOn(markFill(scheme)),
      ),
      '--grey': tint[2].toFixed(1),
      '--greys': clamp(tint[1] / 0.04, 0, 4).toFixed(2),
    };
  },
  graphite: ({ accent, tint, income }) => ({
    ...actionVariables(accent, income, 4.8),
    '--hue': tint[2].toFixed(1),
    '--greys': clamp(tint[1] / 0.04, 0, 4).toFixed(2),
  }),
  pebble({ page, button, detail, income }) {
    const { '--cash-spending': spending, '--cash-fixed': fixed, '--link': link } = actionVariables(detail, income, 5.7);
    const {
      '--primary': primary,
      '--primary-foreground': label,
      '--ring': ring,
    } = actionVariables(button, income, 5.7);
    const hue = page[2].toFixed(1);
    return {
      '--day': hue,
      '--night': hue,
      '--ink': hue,
      '--tone': clamp(page[1] / 0.027, 0, 1.6).toFixed(2),
      '--sidebar': both(scheme =>
        scheme === 'light' ? shade(page, clamp(page[0], 0.93, 1), 0.06) : shade(page, 0.225, 0.045),
      ),
      '--sidebar-accent': both(scheme => shade(button, scheme === 'light' ? 0.9 : 0.4, 0.07)),
      '--primary': primary,
      '--primary-foreground': label,
      '--ring': ring,
      '--link': link,
      '--cash-spending': spending,
      '--cash-fixed': fixed,
      ...incomeVariables(income, 5.7),
    };
  },
  glass({ left, right, low, button, income }) {
    // Every light has the same lightness, so that text reads the same over each.
    const light = (color: Oklch) => both(scheme => shade(color, scheme === 'light' ? 0.89 : 0.33, 0.13));
    return {
      ...actionVariables(button, income, 6.4),
      '--glass-hue': (left[2] - 16).toFixed(1),
      '--glass-greys': colorfulness(left).toFixed(2),
      '--light-1': light(left),
      '--light-2': light(right),
      '--light-3': light(low),
      '--light-4': light(low),
      '--light-5': light(left),
    };
  },
  poster({ main, second, bold, income }) {
    const inks = (color: Oklch) => css(color).slice('oklch('.length, -1);
    // Black text goes on the first two, and white on the others.
    const bright = (color: Oklch) => inGamut([Math.max(color[0], 0.72), color[1], color[2]]);
    const deep = readable(bold, 'light', 5);
    return {
      '--loud': inks(bright(main)),
      '--second': inks(bright(second)),
      '--bold': inks(deep),
      '--deep': inks(shade(bold, 0.42, 0.2)),
      '--neon': inks(shade(bold, 0.84, 0.14)),
      '--paper': main[2].toFixed(1),
      '--paper-tone': clamp(main[1] / 0.1, 0, 1).toFixed(2),
      '--ink': bold[2].toFixed(1),
      '--ink-tone': clamp(bold[1] / 0.1, 0, 1).toFixed(2),
      ...incomeVariables(income, 5),
      '--cash-cumulative': 'var(--foreground)',
    };
  },
};

type Customs = {
  [Look in 'edge' | 'graphite' | 'pebble' | 'glass' | 'poster']: Record<keyof CustomColors<Look>, Oklch>;
};

const toOklch = <Key extends string>(colors: Record<Key, string>) =>
  Object.fromEntries(Object.entries<string>(colors).map(([key, hex]) => [key, hexToOklch(hex)])) as Record<Key, Oklch>;

function variablesFor(look: LookName, options: LookOptions): Record<string, string> {
  if (look === 'glass' && options.glassLight === 'hue') {
    const hue = options.glassHue;
    // White text can be read on this at any hue.
    const button = inGamut([0.54, 0.21, hue]);
    return {
      '--glass-hue': String(hue),
      '--glass-chroma': button[1].toFixed(3),
      '--glass-bars': Math.min(0.13, spendingChroma(button, [0.6, 0.13, 165])).toFixed(2),
    };
  }
  if (look === 'edge' && options.edge === 'custom') return customVariables.edge(toOklch(options.edgeCustom));
  if (look === 'graphite' && options.graphite === 'custom')
    return customVariables.graphite(toOklch(options.graphiteCustom));
  if (look === 'pebble' && options.pebble === 'custom') return customVariables.pebble(toOklch(options.pebbleCustom));
  if (look === 'glass') return customVariables.glass(toOklch(options.glassCustom));
  if (look === 'poster' && options.poster === 'custom') return customVariables.poster(toOklch(options.posterCustom));
  return {};
}

/** What a look's options put on the page: an attribute, and variables that its stylesheet reads. */
export const lookStyle = (look: LookName, options: LookOptions) => ({
  variant: isCustomLook(look) ? options[look] : undefined,
  variables: variablesFor(look, options),
});

/** Every variable that a look can put on the page. */
export const lookVariableNames = [
  ...new Set(
    (['edge', 'graphite', 'pebble', 'glass', 'poster'] as const).flatMap(look => [
      ...Object.keys(variablesFor(look, defaultOptions)),
      ...Object.keys(
        variablesFor(look, {
          ...defaultOptions,
          edge: 'custom',
          graphite: 'custom',
          pebble: 'custom',
          glassLight: 'custom',
          poster: 'custom',
        }),
      ),
    ]),
  ),
];
