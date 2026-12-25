// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1106: the Social panel is built anew whenever something it shows changes (the other side's offer, a friend
// in another cell). What was being typed went with the old fields, and the cursor too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };

class Field {
  value = ''; focused = 0; sel: number[] | null = null;
  selectionStart: number | null = null; selectionEnd: number | null = null;
  private at = new Map<string, string>();
  constructor(readonly type = 'text') {}
  setAttribute(k: string, v: string) { this.at.set(k, v); }
  getAttribute(k: string) { return this.at.get(k) ?? null; }
  focus() { this.focused++; }
  setSelectionRange(a: number, b: number) { if (this.type === 'number') throw new Error('InvalidStateError'); this.sel = [a, b]; }
}
const root = (...f: Field[]) => ({ querySelectorAll: () => f, contains: (x: unknown) => f.includes(x as Field) });
type Fns = { field(x: Field, name: string, keep: boolean): Field; take(r: unknown, active: unknown): unknown; put(r: unknown, kept: unknown): void };
function fns(): Fns {
  const m = /\/\*PANELFIELDS\*\/([\s\S]*?)\/\*END PANELFIELDS\*\//.exec(html);
  assert.ok(m, 'PANELFIELDS block present');
  return new Function(`${m[1]}; return { field: omwField, take: omwFieldsTake, put: omwFieldsPut };`)() as Fns;
}
/** A field as the panel builds it: its value first, then its name. */
const build = (f: Fns, name: string, value: string, type = 'number', keep = true) => { const x = new Field(type); x.value = value; return f.field(x, name, keep); };

test('1106: a typed quantity and the cursor are still there after the panel was built anew', opts, () => {
  const f = fns();
  const gold = build(f, 'trade:Bob:gold_001', '0'), ale = build(f, 'trade:Bob:ale', '2');
  gold.value = '50';
  const kept = f.take(root(gold, ale), gold);
  const gold2 = build(f, 'trade:Bob:gold_001', '0'), ale2 = build(f, 'trade:Bob:ale', '3');
  f.put(root(gold2, ale2), kept);
  assert.equal(gold2.value, '50');
  assert.equal(gold2.focused, 1, 'a number field takes the focus, without a selection it does not have');
  assert.equal(ale2.value, '3', 'one nobody typed in shows the new value');
  const again = f.take(root(gold2, ale2), null);
  const gold3 = build(f, 'trade:Bob:gold_001', '0');
  f.put(root(gold3), again);
  assert.equal(gold3.value, '50', 'and after the next one as well');
  assert.equal(gold3.focused, 0, 'the cursor is only put back where it was');
});

test('1106: a name being typed keeps its text and the place in it', opts, () => {
  const f = fns(), name = build(f, 'addfriend', '', 'text');
  name.value = 'Fargoth'; name.selectionStart = 3; name.selectionEnd = 5;
  const next = build(f, 'addfriend', '', 'text');
  f.put(root(next), f.take(root(name), name));
  assert.equal(next.value, 'Fargoth');
  assert.deepEqual(next.sel, [3, 5]);
});

test('1106: another trade starts empty, and a letter that went is not written again', opts, () => {
  const f = fns(), gold = build(f, 'trade:Bob:gold_001', '0'), body = build(f, 'mail:body', '', 'text', false);
  gold.value = '50'; body.value = 'dear friend'; // the letter form keeps its own draft and clears it when the letter is sent
  const kept = f.take(root(gold, body), body);
  const other = build(f, 'trade:Ann:gold_001', '0'), body2 = build(f, 'mail:body', '', 'text', false);
  f.put(root(other, body2), kept);
  assert.equal(other.value, '0');
  assert.equal(body2.value, '', 'only the cursor is kept there');
  assert.equal(body2.focused, 1);
});

test('1106: the panel takes the fields before it is emptied and puts them back after; its fields have names', opts, () => {
  const take = html.indexOf('omwFieldsTake(sBody, document.activeElement)'), empty = html.indexOf("sBody.innerHTML = '';", take);
  const add = html.indexOf('sBody.appendChild(sec);', empty), put = html.indexOf('omwFieldsPut(sBody, ', add);
  assert.ok(take > 0 && take < empty && empty < add && add < put, `${take} ${empty} ${add} ${put}`);
  for (const n of ["omwField(q, 'trade:'", "omwField(ai, 'addfriend', true)", "omwField(bodyI, 'mail:body', false)"]) assert.ok(html.includes(n), n);
});
