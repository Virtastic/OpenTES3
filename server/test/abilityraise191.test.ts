// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 191): vampirism's onset (Vampire_<clan>_PC, a timed global script) adds
// "Vampire Attributes" / "Vampire Skills"; the engine puts their points on the BASE, so the next
// declarations raise three attributes by 20 and eight skills by 30 in one step. Each was noted as
// stat_raise (refusal surface + account anomaly) on an honest vampire. A fresh ability that fortifies
// the stat is the cause, whether its spellbook add lands after the stats (the usual order) or before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, judgeHeldStatRaises, ABILITY_RAISE_MS, type StateCtx } from '../src/core/playerstate';
import { cureCheck } from '../src/core/curecheck';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const EFFECTS: Record<string, [number, number][]> = {
  'vampire attributes': [[79, 0], [79, 2], [79, 4]], // Fortify Strength, Willpower, Speed
  'vampire skills': [[83, -1], [83, -1]],
  'fireball': [[14, -1]],
};
const TYPES: Record<string, number> = { 'vampire attributes': 1, 'vampire skills': 1, 'fireball': 0 };

function rig() {
  const doc: Record<string, unknown> = {
    stats: { level: 5, attributes: { strength: 40, willpower: 40, speed: 40, luck: 40 }, skills: { longblade: 30, sneak: 20 } },
    spells: [],
  };
  const anomalies: string[] = [];
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} },
    spellType: (id: string) => TYPES[id.toLowerCase()],
    peerFor: () => undefined,
    noteAnomaly: (_a: string, k: string) => anomalies.push(k),
  } as unknown as StateCtx;
  const player = {
    id: 9, name: 'v', accountKey: 'acct-191', charId: 'c191', cellKey: '0,0', inWorld: true,
    peer: { sendEvent: () => {} },
  } as unknown as Player;
  return { ctx, player, anomalies };
}
const map = (o: Record<string, number>) => new Map(Object.entries(o));
const book = (add: string[]) => new Map<string, unknown>([['add', new Map(add.map((id, i) => [i + 1, id]))], ['remove', new Map()]]);
const raises = () => metrics.implausibleGains.get({ kind: 'stat_raise' }) ?? 0;

test('finding 191: the onset raises then the vampire abilities: no stat_raise, no anomaly', (t) => {
  const prev = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => EFFECTS[id.toLowerCase()] as never;
  t.after(() => { cureCheck.effectsOf = prev; });
  const { ctx, player, anomalies } = rig();
  const before = raises();
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 60, willpower: 60, speed: 60, luck: 40 }) as never);
  handleStateEvent(ctx, player, 'PlayerSkills', map({ longblade: 60, sneak: 50 }) as never);
  handleStateEvent(ctx, player, 'PlayerSpellbook', book(['Vampire Attributes', 'Vampire Skills']) as never);
  judgeHeldStatRaises(ctx, player, true, Date.now() + ABILITY_RAISE_MS + 1);
  assert.equal(raises(), before, 'an honest onset was noted as stat_raise');
  assert.deepEqual(anomalies, []);
});

test('finding 191: abilities first, raises within the window: explained', (t) => {
  const prev = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => EFFECTS[id.toLowerCase()] as never;
  t.after(() => { cureCheck.effectsOf = prev; });
  const { ctx, player, anomalies } = rig();
  const before = raises();
  handleStateEvent(ctx, player, 'PlayerSpellbook', book(['Vampire Attributes', 'Vampire Skills']) as never);
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 60, willpower: 60, speed: 60, luck: 40 }) as never);
  handleStateEvent(ctx, player, 'PlayerSkills', map({ longblade: 60, sneak: 50 }) as never);
  judgeHeldStatRaises(ctx, player, true);
  assert.equal(raises(), before);
  assert.deepEqual(anomalies, []);
});

test('finding 191: a raise no ability explains is still noted (a plain spell, the wrong attribute)', (t) => {
  const prev = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => EFFECTS[id.toLowerCase()] as never;
  t.after(() => { cureCheck.effectsOf = prev; });
  const { ctx, player, anomalies } = rig();
  const before = raises();
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 40, willpower: 40, speed: 40, luck: 70 }) as never);
  handleStateEvent(ctx, player, 'PlayerSpellbook', book(['Vampire Attributes', 'fireball']) as never);
  judgeHeldStatRaises(ctx, player, false, Date.now() + ABILITY_RAISE_MS + 1);
  assert.equal(raises(), before + 1, 'Luck +30 is not a vampire ability');
  assert.deepEqual(anomalies, ['stat_raise']);
});
