import assert from 'node:assert/strict';
import test from 'node:test';
import type { PageItem } from '../shared/settings.ts';
import { builtIns, fillRows, moveItem, overviewPage, readPage, withItems, withoutWidget } from '../src/page-layout.ts';

const ids = (items: PageItem[]) => items.map(({ id }) => id);
const usual: string[] = builtIns.map(({ id }) => id);
const half = (id: string): PageItem => ({ id, width: 'half' });
const full = (id: string): PageItem => ({ id, width: 'full' });

test('the Overview starts with every built-in widget', () => {
  assert.deepEqual(ids(readPage(overviewPage, undefined, [])), usual);
});

test('the Overview keeps its order, and what was taken off stays off', () => {
  const start = readPage(overviewPage, undefined, ['mine']);
  const items = moveItem([...start.filter(({ id }) => id !== 'goals'), half('mine')], 'latest', 0);
  const saved = withItems(overviewPage, undefined, items);
  const restored = readPage(overviewPage, saved, ['mine']);
  assert.deepEqual(restored, items);
  assert.equal(restored[0].id, 'latest');
  assert.ok(!ids(restored).includes('goals'));
});

test('a built-in widget from an update appears after the one it usually follows', () => {
  const items = [full('latest'), full('month'), full('balance')];
  const hidden = usual.filter(id => !['latest', 'month', 'balance', 'plan'].includes(id));
  assert.deepEqual(ids(readPage(overviewPage, { name: '', items, hidden }, [])), [
    'latest',
    'month',
    'plan',
    'balance',
  ]);
});

test('pages leave out widgets that are gone or repeated', () => {
  const rule = { name: 'Food', items: [half('mine'), full('gone'), full('due'), full('mine')] };
  assert.deepEqual(readPage('food', rule, ['mine']), [half('mine'), full('due')]);
  // Only the Overview shows widgets that nobody put there.
  assert.deepEqual(readPage('food', { name: 'Food', items: [] }, ['mine']), []);
});

test('subheadings keep their place and words', () => {
  const heading: PageItem = { id: 'bills', width: 'full', heading: 'Bills', description: 'What leaves each month.' };
  const items = [half('mine'), heading, full('due')];
  assert.deepEqual(readPage('food', withItems('food', { name: 'Food', items: [] }, items), ['mine']), items);
});

test('a deleted widget leaves every page', () => {
  const pages = {
    overview: { name: '', items: [half('mine'), full('due')] },
    food: { name: 'Food', items: [half('mine')] },
  };
  const next = withoutWidget(pages, 'mine');
  assert.deepEqual(next.overview.items, [full('due')]);
  assert.deepEqual(next.food, { name: 'Food', items: [] });
});

test('moves a widget to a place and no further than the ends', () => {
  const items = [full('a'), full('b'), full('c')];
  assert.deepEqual(ids(moveItem(items, 'a', 2)), ['b', 'c', 'a']);
  assert.deepEqual(ids(moveItem(items, 'c', -1)), ['c', 'a', 'b']);
  assert.deepEqual(ids(moveItem(items, 'a', 9)), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(items, 'missing', 0), items);
});

test('a half with nothing beside it fills the row', () => {
  const widths = (items: PageItem[]) => fillRows(items).map(({ width }) => width);
  assert.deepEqual(widths([half('a'), half('b'), half('c')]), ['half', 'half', 'full']);
  assert.deepEqual(widths([half('a'), full('b'), half('c'), half('d')]), ['full', 'full', 'half', 'half']);
});

test('a page keeps its name and icon when its widgets change', () => {
  const page = withItems('food', { name: 'Food', icon: 'coffee', items: [] }, [{ id: 'due', width: 'half' }]);
  assert.deepEqual(page, { name: 'Food', icon: 'coffee', items: [{ id: 'due', width: 'half' }] });
});
