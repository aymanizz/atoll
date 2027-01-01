/** The colours that a custom theme is built from. */
export interface ThemeColors {
  /** Buttons, links and the selected page, as #rrggbb. */
  accent: string;
  /** Its hue colours backgrounds and greys, as #rrggbb. */
  tint: string;
  /** How strongly, from 0 to maxStrength. */
  strength: number;
  /** Money coming in, as #rrggbb. */
  income: string;
}

export const maxStrength = 5;

/** The shapes, fonts and depth of every page. Each one is a stylesheet in src/looks. */
export const lookNames = ['atoll', 'edge', 'graphite', 'pebble', 'glass', 'poster'] as const;
export type LookName = (typeof lookNames)[number];

/** The choices that a look offers. The first is what it starts with. */
export const lookVariants = {
  edge: ['coral', 'iris', 'teal', 'rose', 'slate', 'custom'],
  graphite: ['violet', 'blue', 'magenta', 'copper', 'mono', 'custom'],
  pebble: ['peach', 'mint', 'blueberry', 'lemon', 'strawberry', 'custom'],
  glass: ['frosted', 'clear', 'milky'],
  /** Whether the light is worked out from one hue, or from your own colours. */
  glassLight: ['hue', 'custom'],
  poster: ['sunshine', 'citrus', 'bubblegum', 'surf', 'custom'],
} as const;
type VariantKey = keyof typeof lookVariants;

/** The colours that can be chosen for each look, besides money in. */
export const customFields = {
  edge: ['mark', 'action', 'tint'],
  graphite: ['accent', 'tint'],
  pebble: ['page', 'button', 'detail'],
  glass: ['left', 'right', 'low', 'button'],
  poster: ['main', 'second', 'bold'],
} as const;
export type CustomLook = keyof typeof customFields;
/** Each one as #rrggbb. */
export type CustomColors<Look extends CustomLook = CustomLook> = Record<
  (typeof customFields)[Look][number] | 'income',
  string
>;
type CustomKey<Look extends CustomLook = CustomLook> = `${Look}Custom`;

export const isCustomLook = (look: LookName): look is CustomLook => Object.hasOwn(customFields, look);

export type LookOptions = { [Key in VariantKey]: (typeof lookVariants)[Key][number] } & {
  [Look in CustomLook as CustomKey<Look>]: CustomColors<Look>;
} & {
  /** The colour of the light behind the glass, as a hue in degrees. */
  glassHue: number;
};

export function isLookOption(key: string, value: unknown) {
  if (key === 'glassHue') return typeof value === 'number' && value >= 0 && value <= 360;
  const customLook = lookNames.find(look => key === `${look}Custom`);
  if (customLook && isCustomLook(customLook)) {
    const colors = Object(value) as Record<string, unknown>;
    const fields = [...customFields[customLook], 'income'];
    return Object.keys(colors).length === fields.length && fields.every(field => isHex(colors[field]));
  }
  return Object.hasOwn(lookVariants, key) && lookVariants[key as VariantKey].some(variant => variant === value);
}

export const isLookName = (value: unknown): value is LookName => lookNames.some(name => name === value);

/** The colours of the first look. The others have their own, with choices in lookVariants. */
export const themeNames = ['lagoon', 'coral', 'neutral', 'green', 'blue', 'purple', 'custom'] as const;
export type ThemeName = (typeof themeNames)[number];

const isHex = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export const isThemeName = (value: unknown): value is ThemeName => themeNames.some(name => name === value);

export function isThemeColors(value: unknown): value is ThemeColors {
  if (!value || typeof value !== 'object') return false;
  const { accent, tint, income, strength } = value as Partial<ThemeColors>;
  const validStrength = typeof strength === 'number' && strength >= 0 && strength <= maxStrength;
  return isHex(accent) && isHex(tint) && isHex(income) && validStrength;
}
