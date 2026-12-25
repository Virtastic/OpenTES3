// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1104: the Players tab offered "add friend" for a friend, and never "accept" for somebody whose request was
// waiting: its rows lost where you stand with a player when the roster on the wire became id and name (OT3-76).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
type Row = { id: number; name: string };
type Rel = { friend: boolean; reqIn: boolean };
function relation(): (p: Row, friends: unknown, reqs: unknown) => Rel {
  const m = /\/\*PLAYERREL\*\/([\s\S]*?)\/\*END PLAYERREL\*\//.exec(html);
  assert.ok(m, 'PLAYERREL block present');
  return new Function(`${m[1]}; return omwPlayerRel;`)() as ReturnType<typeof relation>;
}

test('1104: a row knows a friend and a waiting request from the lists the panel already has', opts, () => {
  const rel = relation();
  const friends = [{ acct: 'x1', name: 'Ann', online: true, playerId: 4 }, { acct: 'x2', name: 'Old Name', online: true, playerId: 9 }, { acct: 'x3', name: 'Away', online: false }];
  const reqs = [{ acct: 'x5', name: 'Cid' }];
  assert.deepEqual(rel({ id: 4, name: 'ann' }, friends, reqs), { friend: true, reqIn: false });
  assert.deepEqual(rel({ id: 9, name: 'New Name' }, friends, reqs), { friend: true, reqIn: false }, 'renamed meanwhile: the id says it');
  assert.deepEqual(rel({ id: 5, name: 'Cid' }, friends, reqs), { friend: false, reqIn: true });
  assert.deepEqual(rel({ id: 6, name: 'Dora' }, friends, reqs), { friend: false, reqIn: false });
  assert.deepEqual(rel({ id: 6, name: 'Dora' }, null, undefined), { friend: false, reqIn: false });
});

test('1104: the Players tab asks for it, and reads no flag the roster does not carry', opts, () => {
  const at = html.indexOf('function playerRow(p, here){'), tab = html.slice(at, html.indexOf('function(){ return personRow(', at)); // 1710: a row of its own
  assert.ok(at > 0 && tab.includes('omwPlayerRel(p, friends, reqs)'));
  assert.equal(/\bp\.(friend|reqIn|reqOut)\b/.exec(tab)?.[0], undefined);
});
