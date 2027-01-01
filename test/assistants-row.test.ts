import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadPage } from '../scripts/load-page.ts';

/** Typed here, because the types that Node's tests are checked with have no browser in them. */
interface Props {
  address: string | null;
  installer: string | null;
  access: 'off' | 'write' | undefined;
  onChange: () => void;
}
const { default: AssistantsRow } = await loadPage<{ default: FunctionComponent<Props> }>(
  'src/components/AssistantsRow.tsx',
);

const address = 'https://money.example.com/mcp';
const show = (props: Partial<Props>) =>
  renderToStaticMarkup(
    createElement(AssistantsRow, { address, installer: null, access: undefined, onChange() {}, ...props }),
  );

test('gives a prompt that leads to this dashboard, whatever assistants can do', () => {
  for (const access of [undefined, 'write'] as const) {
    const [, prompt] = show({ access }).split('Prompt to connect an assistant');
    assert.ok(prompt.includes(address));
  }
});

test('offers nothing to connect to while assistants are off or not set up', () => {
  const installer = 'https://atoll.example.com/install';
  for (const page of [show({ access: 'off' }), show({ address: null }), show({ address: null, installer })]) {
    assert.doesNotMatch(page, /\/mcp|Copy/);
  }
  assert.ok(show({ address: null, installer }).includes(`href="${installer}"`));
});

test('warns about hidden instructions only while assistants can change something', () => {
  const warning = /hide instructions/;
  assert.match(show({ access: 'write' }), warning);
  for (const access of [undefined, 'off'] as const) assert.doesNotMatch(show({ access }), warning);
});
