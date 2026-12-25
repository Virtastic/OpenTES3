// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 360): a stored character's BASE attribute or skill past 110 was clamped to
// 110 (parseNumberMap, MAX_STAT_VALUE). Retail puts honest points on the base past that: a
// vampire's onset adds +30 to eight skills and +20 to three attributes (skill 90 -> 120), the
// Bittercup +20 to the top attribute (100 -> 120), a birthsign ability +25. The clamp stored
// 110, the next login restored 110, and the cure (or the Bittercup's partner) took the points
// off a value that had already lost them: up to 20 points gone for good on an honest character.
// A first declaration (chargen, the harness template's Acrobatics 125) keeps the old bound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, judgeHeldStatRaises, ABILITY_RAISE_MS, type StateCtx } from '../src/core/playerstate';
import { cureCheck } from '../src/core/curecheck';
import type { Player } from '../src/core/players';

const EFFECTS: Record<string, [number, number][]> = {
  'vampire attributes': [[79, 0], [79, 2], [79, 4]],
  'vampire skills': [[83, -1]],
};
const TYPES: Record<string, number> = { 'vampire attributes': 1, 'vampire skills': 1 };

function rig(stats: Record<string, unknown> | undefined) {
  const doc: Record<string, unknown> = { stats, spells: [] };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} },
    spellType: (id: string) => TYPES[id.toLowerCase()],
    peerFor: () => undefined,
    noteAnomaly: () => {},
  } as unknown as StateCtx;
  const player = {
    id: 36, name: 'v', accountKey: 'acct-360', charId: 'c360', cellKey: '0,0', inWorld: true,
    peer: { sendEvent: () => {} },
  } as unknown as Player;
  return { ctx, player, doc };
}
const map = (o: Record<string, number>) => new Map(Object.entries(o));
const book = (add: string[]) => new Map<string, unknown>([['add', new Map(add.map((id, i) => [i + 1, id]))], ['remove', new Map()]]);

test('finding 360: a vampire at skill 90 / Speed 100 keeps 120 on the base, not 110', (t) => {
  const prev = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => EFFECTS[id.toLowerCase()] as never;
  t.after(() => { cureCheck.effectsOf = prev; });
  const { ctx, player, doc } = rig({ level: 30, attributes: { strength: 90, speed: 100 }, skills: { sneak: 90 } });
  handleStateEvent(ctx, player, 'PlayerSpellbook', book(['Vampire Attributes', 'Vampire Skills']) as never);
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 110, speed: 120 }) as never);
  handleStateEvent(ctx, player, 'PlayerSkills', map({ sneak: 120 }) as never);
  judgeHeldStatRaises(ctx, player, true, Date.now() + ABILITY_RAISE_MS + 1);
  // The raise budget may pace the climb (the rest is deferred and lands as it refills): what the
  // server takes as this character's target is the declared 120, never a clamped 110.
  const d = (player as unknown as { statDeclared: { attributes: Record<string, number>; skills: Record<string, number> } }).statDeclared;
  assert.equal(d.attributes.speed, 120, 'Speed 100 + 20 was clamped');
  assert.equal(d.skills.sneak, 120, 'Sneak 90 + 30 was clamped');
});

test('finding 360: a relog restores 120 and the first declaration of it stands', () => {
  const { ctx, player, doc } = rig({ level: 30, attributes: { strength: 120 }, skills: { sneak: 130 } });
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 120 }) as never);
  handleStateEvent(ctx, player, 'PlayerSkills', map({ sneak: 130 }) as never);
  const s = doc.stats as { attributes: Record<string, number>; skills: Record<string, number> };
  assert.equal(s.attributes.strength, 120);
  assert.equal(s.skills.sneak, 130);
});

test('finding 360: a first declaration (no stored map) still keeps the old 110 bound', () => {
  const { ctx, player, doc } = rig(undefined);
  handleStateEvent(ctx, player, 'PlayerSkills', map({ acrobatics: 125, sneak: 20 }) as never);
  const s = doc.stats as { skills: Record<string, number> } | undefined;
  assert.equal(s?.skills?.acrobatics, undefined, 'the template 125 must not be stored');
});

test('finding 360: a value no retail base reaches is still clamped', () => {
  const { ctx, player, doc } = rig({ level: 30, attributes: { strength: 100 }, skills: {} });
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 5000 }) as never);
  const s = doc.stats as { attributes: Record<string, number> };
  assert.ok((s.attributes.strength ?? 0) <= 200, `stored ${s.attributes.strength}`);
});
