import assert from 'node:assert/strict';
import test from 'node:test';
import type { MenuGroup } from '../shared/settings.ts';
import {
  barPages,
  dropOnRow,
  menuRows,
  moveGroup,
  moveToRow,
  readMenu,
  removeGroup,
  shownMenu,
  startPage,
} from '../src/menu.ts';

const usual = ['overview', 'month', 'trends', 'transactions', 'recurring', 'merchants'];
const group = (id: string, ...items: string[]): MenuGroup => ({ id, name: id === 'main' ? '' : id, items });

test('new pages join the first group, and SQL has one of its own', () => {
  const [main, tools] = readMenu(undefined, ['food']);
  assert.deepEqual(main, group('main', ...usual, 'food'));
  assert.deepEqual([tools.name, tools.items], ['Tools', ['sql']]);
});

test('the menu keeps its order and groups', () => {
  const saved = [group('main', 'month', 'overview', 'trends'), group('home', 'food', 'recurring', 'sql')];
  const [main, home] = readMenu(saved, ['food', 'new']);
  assert.deepEqual(home.items, ['food', 'recurring', 'sql']);
  assert.deepEqual(main.items, ['month', 'overview', 'trends', 'transactions', 'merchants', 'new']);
});

test('pages that are gone or repeated are left out, and every other page stays in reach', () => {
  const saved = [group('home', 'gone', 'month', 'month'), group('main', 'month'), group('empty')];
  const menu = readMenu(saved, []);
  assert.deepEqual(
    menu.map(({ id }) => id),
    ['main', 'home', 'empty', 'tools'],
  );
  assert.deepEqual(menu.flatMap(({ items }) => items).sort(), [...usual, 'sql'].sort());
  assert.deepEqual(menu[1].items, ['month']);
});

test("a phone's bar has the first four pages of the menu, whatever their group", () => {
  const menu = readMenu(undefined, ['food']);
  assert.deepEqual(barPages(menu), ['overview', 'month', 'trends', 'transactions']);
  assert.deepEqual(barPages(moveToRow(menu, 'merchants', 0)), ['merchants', 'overview', 'month', 'trends']);
  assert.deepEqual(barPages(moveToRow(menu, 'food', 1)), ['overview', 'food', 'month', 'trends']);
  assert.deepEqual(barPages([group('main', 'a', 'b'), group('empty'), group('home', 'c', 'd', 'e')]), [
    'a',
    'b',
    'c',
    'd',
  ]);
});

test('hidden pages leave the menu, and one page always stays', () => {
  const menu = [group('main', 'overview', 'month'), group('home', 'food')];
  assert.deepEqual(shownMenu(menu, ['month', 'gone']), [group('main', 'overview'), group('home', 'food')]);
  assert.deepEqual(shownMenu(menu), menu);
  assert.deepEqual(shownMenu(menu, ['overview', 'month', 'food']), [group('main', 'overview'), group('home')]);
});

test('the app starts on the Overview, or on the first page shown when that is hidden', () => {
  const menu = [group('main', 'month', 'overview'), group('home', 'food')];
  assert.deepEqual(startPage(menu), { view: 'overview', page: null });
  assert.deepEqual(startPage(shownMenu(menu, ['overview'])), { view: 'month', page: null });
  assert.deepEqual(startPage(shownMenu(menu, ['overview', 'month'])), { view: 'page', page: 'food' });
});

test('moves a page within a group and across to another', () => {
  const menu = [group('main', 'a', 'b'), group('home', 'c'), group('work', 'd')];
  assert.deepEqual(moveToRow(menu, 'b', 0)[0].items, ['b', 'a']);
  // The row after the last page of the first group is the next group's name.
  const down = moveToRow(menu, 'b', menuRows(menu).indexOf('b') + 1);
  assert.deepEqual(down, [group('main', 'a'), group('home', 'b', 'c'), group('work', 'd')]);
  assert.deepEqual(moveToRow(down, 'b', menuRows(down).indexOf('b') - 1), menu);
});

test('drops a page where another is, and into an empty group from either side', () => {
  const menu = [group('main', 'a', 'b'), group('empty'), group('work', 'c', 'd')];
  assert.deepEqual(dropOnRow(menu, 'd', 'a')[0].items, ['d', 'a', 'b']);
  assert.deepEqual(dropOnRow(menu, 'a', 'empty')[1].items, ['a']);
  assert.deepEqual(dropOnRow(menu, 'c', 'empty')[1].items, ['c']);
  assert.deepEqual(dropOnRow(menu, 'd', 'work')[1].items, ['d']);
});

test('a group moves with its pages but never above the first, and leaves its pages behind when removed', () => {
  const menu = [group('main', 'a'), group('home', 'b'), group('work', 'c')];
  assert.deepEqual(moveGroup(menu, 'work', -1), [group('main', 'a'), group('work', 'c'), group('home', 'b')]);
  assert.deepEqual(moveGroup(menu, 'home', -1), menu);
  assert.deepEqual(removeGroup(menu, 'home'), [group('main', 'a', 'b'), group('work', 'c')]);
});
