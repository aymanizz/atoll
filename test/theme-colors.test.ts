import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isThemeColors } from '../shared/theme.ts';
import { contrast, themes, themeVariables } from '../src/theme-colors.ts';

type Color = Parameters<typeof contrast>[0];
const surfaces: Color[] = [
  [0.96, 0, 0],
  [0.275, 0, 0],
];
/** The light and dark values of a variable. */
const parse = (value: string) =>
  [...value.matchAll(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map(match => match.slice(1).map(Number) as Color);

test('custom themes stay readable in light and dark whatever the colours', () => {
  const colors = ['#000000', '#ffffff', '#ffff00', '#0000ff', '#ff4f40', '#00ff00', '#808080', '#1d1d40', '#ffd1dc'];
  for (const color of colors) {
    const variables = themeVariables({ accent: color, tint: color, strength: 5, income: color });
    for (const [name, ratio] of [
      ['--link', 4.5],
      ['--positive', 4.5],
      ['--cash-income', 3],
      ['--primary', 1.5],
    ] as const) {
      const shades = parse(variables[name]);
      assert.equal(shades.length, 2);
      // Values are rounded for the stylesheet.
      for (const [index, shade] of shades.entries()) {
        assert.ok(contrast(shade, surfaces[index]) > ratio - 0.05, `${name} ${color} ${index}`);
      }
    }
    const labels = parse(variables['--primary-foreground']);
    for (const [index, fill] of parse(variables['--primary']).entries()) {
      assert.ok(contrast(fill, labels[index]) >= 4.4, `label on ${color}`);
    }
  }
});

test('keeps a readable accent as chosen and errors apart from a red one', () => {
  const coral = themeVariables(themes.coral.colors);
  assert.equal(coral['--primary'], 'light-dark(oklch(0.673 0.215 28.9), oklch(0.673 0.215 28.9))');
  assert.equal(coral['--destructive'], 'var(--crimson)');
  assert.equal(themeVariables(themes.blue.colors)['--destructive'], undefined);
});

test('checks saved colours', () => {
  for (const { colors } of Object.values(themes)) assert.ok(isThemeColors(colors));
  const { colors } = themes.coral;
  const unusable = [null, {}, { ...colors, accent: 'red' }, { ...colors, strength: 9 }, { ...colors, tint: '#fff' }];
  for (const value of unusable) assert.equal(isThemeColors(value), false);
});

test('warnings can be read in light and dark', async () => {
  const styles = await readFile('src/styles.css', 'utf8');
  const shades = parse(/--warning: (.*);/.exec(styles)![1]);
  assert.equal(shades.length, 2);
  for (const [index, shade] of shades.entries()) assert.ok(contrast(shade, surfaces[index]) >= 4.5);
});

test('black, white and greys never tint the page, however strong the tint', () => {
  for (const tint of ['#000000', '#ffffff', '#808080', '#333333']) {
    assert.equal(Number(themeVariables({ ...themes.lagoon.colors, tint, strength: 5 })['--tint']), 0, tint);
  }
  assert.equal(Number(themeVariables({ ...themes.lagoon.colors, strength: 5 })['--tint']), 5);
});
