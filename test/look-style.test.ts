import assert from 'node:assert/strict';
import test from 'node:test';
import { type CustomLook, customFields, isLookOption, lookVariants } from '../shared/theme.ts';
import { defaultOptions, lookStyle, palettes } from '../src/look-style.ts';
import { contrast } from '../src/theme-colors.ts';

type Color = Parameters<typeof contrast>[0];
const numbers = (value: string) => value.trim().split(' ').map(Number) as Color;
/** The light and dark values of a variable. */
const parse = (value: string) => [...value.matchAll(/oklch\(([^)]*)\)/g)].map(match => numbers(match[1]));

const awkward = ['#000000', '#ffffff', '#ffff00', '#0000ff', '#ff0000', '#00ff00', '#808080', '#1d1d40', '#ffd1dc'];

/** The variables of a look when every one of its colours is the same. */
function custom(look: CustomLook, color: string) {
  const colors = Object.fromEntries([...customFields[look], 'income'].map(field => [field, color]));
  assert.ok(isLookOption(`${look}Custom`, colors));
  return lookStyle(look, {
    ...defaultOptions,
    [look === 'glass' ? 'glassLight' : look]: 'custom',
    [`${look}Custom`]: colors,
  }).variables;
}

// The least favourable backgrounds that each look puts text on.
const surfaces = {
  edge: [
    [0.96, 0, 0],
    [0.28, 0, 0],
  ],
  graphite: [
    [0.95, 0, 0],
    [0.29, 0, 0],
  ],
  pebble: [
    [0.94, 0, 0],
    [0.335, 0, 0],
  ],
  glass: [
    [0.89, 0, 0],
    [0.33, 0, 0],
  ],
} satisfies Record<string, Color[]>;

test('links, money in and buttons can be read in every look whatever colours are chosen', () => {
  for (const color of awkward) {
    for (const look of ['edge', 'graphite', 'pebble', 'glass'] as const) {
      const variables = custom(look, color);
      for (const name of ['--link', '--positive']) {
        for (const [index, shade] of parse(variables[name]).entries()) {
          assert.ok(contrast(shade, surfaces[look][index]) >= 4.45, `${look} ${name} ${color} ${index}`);
        }
      }
      const labels = parse(variables['--primary-foreground']);
      for (const [index, fill] of parse(variables['--primary']).entries()) {
        assert.ok(contrast(fill, labels[index]) >= 4.4, `${look} button ${color} ${index}`);
      }
    }
  }
});

test('poster keeps black readable on its bright inks and white on its bold one', () => {
  for (const color of awkward) {
    const variables = custom('poster', color);
    for (const name of ['--loud', '--second', '--neon']) {
      assert.ok(contrast(numbers(variables[name]), [0.235, 0, 0]) >= 4.5, `${name} ${color}`);
    }
    for (const name of ['--bold', '--deep']) {
      assert.ok(contrast(numbers(variables[name]), [1, 0, 0]) >= 4.5, `${name} ${color}`);
    }
  }
});

test('glass gives every light the same lightness, so that text reads the same over each', () => {
  for (const color of awkward) {
    const variables = custom('glass', color);
    for (const light of [1, 2, 3, 4, 5]) {
      const [day, night] = parse(variables[`--light-${light}`]);
      assert.deepEqual([day[0], night[0]], [0.89, 0.33]);
    }
  }
});

test('refuses colours that a look cannot use', () => {
  const colors = defaultOptions.edgeCustom;
  assert.ok(isLookOption('edgeCustom', colors));
  for (const value of [null, {}, 'red', { ...colors, mark: 'red' }, { ...colors, other: '#000000' }]) {
    assert.equal(isLookOption('edgeCustom', value), false);
  }
  assert.equal(isLookOption('atollCustom', colors), false);
});

test('greys add no tint to any look', () => {
  const tints = {
    edge: '--greys',
    graphite: '--greys',
    pebble: '--tone',
    glass: '--glass-greys',
    poster: '--paper-tone',
  };
  for (const [look, name] of Object.entries(tints)) {
    for (const color of ['#000000', '#ffffff', '#808080']) {
      assert.equal(Number(custom(look as CustomLook, color)[name]), 0, `${look} ${color}`);
    }
  }
});

test('custom colours can start from every palette of a look', () => {
  for (const look of ['edge', 'graphite', 'pebble', 'poster'] as const) {
    assert.deepEqual([...Object.keys(palettes[look]), 'custom'], [...lookVariants[look]]);
  }
  for (const [look, sets] of Object.entries(palettes)) {
    for (const [name, colors] of Object.entries(sets)) {
      assert.ok(isLookOption(`${look}Custom`, colors), `${look} ${name}`);
    }
  }
});
