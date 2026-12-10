// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-589: the attribute/skill bound (playerstate.ts parseNumberMap). The client sends BASE values
// only (identity.lua snapProgression); Fortify Skill and werewolf form are modifiers and never
// reach it. A base passes 100 honestly through the content's own scripts (Morrowind.esm
// ModMercantile +3, ModStrength +2), and the ?nomw template ships Acrobatics 125: one over-bound
// key must never drop the rest of the map, and a cheat's 250 must not land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';

type Doc = { stats?: { skills?: Record<string, number>; attributes?: Record<string, number> } };
function setup(doc: Doc, harness = false) {
  const player = { id: 1, charId: 'c1', name: 'P1', accountKey: 'a1', cellKey: '0,0', peer: { sendEvent: () => undefined } } as never;
  const ctx = {
    harness,
    store: { getCached: () => doc, update: (_c: string, fn: (d: Doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
  } as never;
  return (name: string, body: Record<string, number>) => handleStateEvent(ctx, player, name, jsToL(body));
}

test('the template\'s Acrobatics 125 is left out; the rest of the first map lands', () => {
  const doc: Doc = {};
  const send = setup(doc, true);
  send('PlayerSkills', { acrobatics: 125, athletics: 30, longblade: 5 });
  assert.equal(doc.stats?.skills?.acrobatics, undefined);
  assert.equal(doc.stats?.skills?.athletics, 30);
  assert.equal(doc.stats?.skills?.longblade, 5);
  // A later diff (the harness is never budgeted) keeps what the record held for that key.
  doc.stats!.skills!.acrobatics = 40;
  assert.equal(send('PlayerSkills', { acrobatics: 125, athletics: 31, longblade: 5 }), true);
  assert.equal(doc.stats?.skills?.acrobatics, 40);
  assert.equal(doc.stats?.skills?.athletics, 31);
});

test('honest: a vanilla script reward past 100 is kept; a fortified skill sends its base', () => {
  const doc: Doc = { stats: { skills: { mercantile: 100, acrobatics: 60 }, attributes: { strength: 100, speed: 50 } } };
  const send = setup(doc);
  // Player->ModMercantile 3 at Mercantile 100; Fortify Acrobatics 100 leaves the base at 60.
  assert.equal(send('PlayerSkills', { mercantile: 103, acrobatics: 60 }), true);
  assert.equal(doc.stats?.skills?.mercantile, 103);
  assert.equal(doc.stats?.skills?.acrobatics, 60);
  // Player->ModStrength 2 at Strength 100.
  assert.equal(send('PlayerAttributes', { strength: 102, speed: 50 }), true);
  assert.equal(doc.stats?.attributes?.strength, 102);
});

test('cheat: a base of 250 does not land, and the honest keys beside it still do', () => {
  const doc: Doc = { stats: { skills: { acrobatics: 100, athletics: 40 } } };
  const send = setup(doc);
  assert.equal(send('PlayerSkills', { acrobatics: 250, athletics: 41 }), true);
  const acro = doc.stats?.skills?.acrobatics ?? -1;
  // Finding 360 (OT3-1753): a stored character's bound is 200, so 250 is clamped to 200 and the
  // 15-point raise bucket paces the rest: at most 100 + 15 lands, never 250.
  assert.ok(acro >= 100 && acro <= 115, `acrobatics stored ${acro}`);
  assert.equal(doc.stats?.skills?.athletics, 41);
  // A malformed body is still refused whole.
  send('PlayerSkills', { acrobatics: 100, athletics: -5 });
  assert.equal(doc.stats?.skills?.athletics, 41);
  // A map with nothing in bound is not stored as an empty map over the record.
  const fresh: Doc = {};
  setup(fresh, true)('PlayerSkills', { acrobatics: 999 });
  assert.equal(fresh.stats, undefined);
});
