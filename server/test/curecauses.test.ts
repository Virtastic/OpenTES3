// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-328: EVERY HONEST CURE AND REPAIR HAS A CAUSE THE SERVER SEES. Each test replays one way the
// retail game cures attribute damage, takes a disease or a transformation's spell away, or raises
// an item's condition or charge, and asserts that cureCheck / the repair observer neither counts
// nor refuses it -- the evidence [limits] cureCheck needs before it may enforce (DECISIONS-V2
// OT3-421: only after a playtest's counters show zero false refusals). Each honest path new here
// failed on the code before it; the dishonest canaries at the end must still be flagged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { cureCheck, CURE_CAUSE_MS, CURE_GRACE_MS, ACTIVATE_CURE_MS, STANDING_MS, ENDED_MS, type Eff } from '../src/core/curecheck';
import { observeItemRestore, noteRepairService, isLycanthrope } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { JsLike } from '../src/proto/lser';
import { metrics } from '../src/metrics';
import { blessings } from '../src/core/blessings';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PEER_PASS = 'peer-secret-328';

// ---------------------------------------------------------------- unit: cureCheck with a fake table
const FX: Record<string, Eff[]> = {
  p_restore_strength_s: [[74, 0]],
  ingred_bear_pelt: [[74, 0], [79, 0]], // an ingredient eaten (Restore + Fortify Strength)
  sc_restore_luck: [[74, 7]],
  ring_restore_agi: [[74, 3]], // cast on use
  'restore speed': [[74, 4]], // vanilla spell: 5-20 pts for 30 s
  p_cure_common_s: [[69, -1]],
  sp_fireball: [[14, -1]],
};
// OT3-949: what a shrine's placed ref casts at the player (blessing-refs.json), by spell.
// shrineTemple / shrineImperial: Cure Common Disease Other, Cure Blight, Almsivi Restoration
const ALTAR_TEMPLE = ['cure common disease other', 'cure blight disease', 'almsivi restoration'];
// shrineAralor & co.: the cures, and a blessing that restores no attribute.
const SHRINE_ARALOR = ['cure common disease other', 'cure blight disease', "aralor's intervention"];
Object.assign(FX, {
  'cure common disease other': [[69, -1]], 'cure blight disease': [[70, -1]],
  'almsivi restoration': [[74, 0], [74, 1], [74, 2], [74, 3], [74, 4], [74, 5], [74, 6], [74, 7]],
  "aralor's intervention": [[90, -1]], // Resist Disease
});
const SPEAKERS: Record<string, Eff[]> = { 'temple healer': [[69, -1], [70, -1]] };

const OBSERVED = ['attr_nocause_observed', 'attr_mismatch_observed', 'spell_nocause_observed', 'spell_mismatch_observed',
  'attr_budget_observed', 'attr_combat', 'spell_combat', 'attr_nocause', 'attr_mismatch', 'spell_nocause', 'spell_mismatch',
  'attr_budget', 'spell_protected'];
const anomalies = () => OBSERVED.reduce((n, k) => n + (metrics.cureRefused.get({ kind: k }) ?? 0), 0);

function unit(mode: 'observe' | 'enforce') {
  let now = 9_000_000;
  const saved = { mode: cureCheck.mode, now: cureCheck.now, e: cureCheck.effectsOf, d: cureCheck.dialogueEffects };
  cureCheck.mode = mode;
  cureCheck.now = () => now;
  cureCheck.effectsOf = (id) => FX[id] ?? [];
  cureCheck.dialogueEffects = (sp) => SPEAKERS[sp] ?? [];
  const restore = () => Object.assign(cureCheck, { mode: saved.mode, now: saved.now, effectsOf: saved.e, dialogueEffects: saved.d });
  let n = 0;
  return { fresh: () => ({ name: `c${n++}`, accountKey: 'k328' } as Player), advance: (ms: number) => { now += ms; }, restore };
}
const attr = (p: Player, a: string) => cureCheck.check(p, `attr:${a}`, { what: 'attr', attr: a });
const disease = (p: Player, id: string, t: number) => cureCheck.check(p, `spell:${id}`, { what: 'spell', id, t });

test('OT3-328 honest cures, both modes: every retail cause cures what it restores, with no anomaly counted', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const u = unit(mode);
    const before = anomalies();
    try {
      let p = u.fresh();
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_strength_s']));
      assert.equal(attr(p, 'strength'), 'accept', `${mode}: potion drunk`);
      p = u.fresh();
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['ingred_bear_pelt']));
      assert.equal(attr(p, 'strength'), 'accept', `${mode}: ingredient eaten`);
      p = u.fresh();
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['sc_restore_luck']));
      assert.equal(attr(p, 'luck'), 'accept', `${mode}: scroll read`);
      p = u.fresh();
      cureCheck.noteCause(p, 'charge', cureCheck.effectsOfIds(['ring_restore_agi']));
      assert.equal(attr(p, 'agility'), 'accept', `${mode}: enchanted item used`);
      p = u.fresh();
      cureCheck.noteCause(p, 'cast', cureCheck.effectsOfIds(['restore speed']));
      cureCheck.noteCause(p, 'effect', FX['restore speed']);
      assert.equal(attr(p, 'speed'), 'accept', `${mode}: own spell`);
      p = u.fresh();
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_cure_common_s']));
      assert.equal(disease(p, 'rust chancre', 3), 'accept', `${mode}: Cure Common Disease potion`);
      p = u.fresh();
      cureCheck.noteTalk(p, 'temple healer');
      assert.equal(disease(p, 'ash-chancre', 2), 'accept', `${mode}: a healer's cure bought in dialogue`);
      p = u.fresh();
      cureCheck.noteCause(p, 'quest'); // Divayth Fyr: Journal A2_3_CorprusCure 50 in the same result
      assert.equal(disease(p, 'corprus', 2), 'accept', `${mode}: a quest result`);
      // OT3-947: a rest heals attribute damage only through a running Restore it fast-forwards
      // to its end (actors.cpp Actors::rest -> adjustMagicEffects): the removal goes out on the
      // 0.5 s active diff, the fallen damage on the 1 s attribute report after it.
      p = u.fresh();
      cureCheck.noteCause(p, 'effect', FX['restore speed']);
      cureCheck.noteActive(p, 'inst-r', FX['restore speed']);
      u.advance(CURE_CAUSE_MS + 5_000); // into the 30 s spell, then the bed
      cureCheck.noteCause(p, 'rest');
      cureCheck.dropActive(p, 'inst-r');
      u.advance(1_000);
      assert.equal(attr(p, 'speed'), 'accept', `${mode}: a rest that ran a Restore to its end`);
      assert.equal(anomalies(), before, `${mode}: nothing counted`);
    } finally { u.restore(); }
  }
});

test('OT3-328: a shrine or altar cure stands through its two message boxes; an object that cures nothing does not', () => {
  const u = unit('enforce');
  const before = anomalies();
  try {
    const p = u.fresh();
    cureCheck.noteActivate(p, ALTAR_TEMPLE); // "donate?" ... "which blessing?" ... Cure Disease
    u.advance(CURE_CAUSE_MS + 25_000);
    assert.equal(disease(p, 'swamp fever', 3), 'accept', 'Cure Disease, chosen 45 s after the activation');
    assert.equal(attr(p, 'personality'), 'accept', 'Almsivi Restoration');
    assert.equal(anomalies(), before);
    u.advance(ACTIVATE_CURE_MS);
    assert.equal(disease(p, 'rattles', 3), 'refuse', 'the menu window is bounded');
    const q = u.fresh();
    cureCheck.noteActivate(q, undefined);
    assert.equal(attr(q, 'strength'), 'refuse', 'a lever cures nothing');
  } finally { u.restore(); }
});

test('OT3-949: an activation cures only what THAT ref casts; one the server does not know as a shrine, nothing', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const u = unit(mode);
    try {
      const before = anomalies();
      const p = u.fresh();
      cureCheck.noteActivate(p, SHRINE_ARALOR);
      u.advance(CURE_CAUSE_MS + 25_000); // through its menus
      assert.equal(disease(p, 'swamp fever', 3), 'accept', `${mode}: the shrine's Cure Common Disease`);
      assert.equal(anomalies(), before, `${mode}: nothing counted`);
      // The quests.ts caller passes undefined for any ref the table does not list (a barrel named
      // as a shrine's record): the activation is a cause that cures nothing.
      const q = u.fresh();
      cureCheck.noteActivate(q, undefined);
      if (mode === 'enforce') {
        assert.equal(attr(q, 'strength'), 'refuse', 'enforce: a forged shrine is no cause');
        assert.equal(disease(q, 'rattles', 3), 'refuse', 'enforce: nor for a disease');
        assert.equal(attr(p, 'strength'), 'refuse', "enforce: Aralor's shrine restores no attribute");
      } else {
        const k = metrics.cureRefused.get({ kind: 'attr_mismatch_observed' }) ?? 0;
        assert.equal(attr(q, 'strength'), 'accept', 'observe: applied...');
        assert.equal(metrics.cureRefused.get({ kind: 'attr_mismatch_observed' }) ?? 0, k + 1, '...and counted (a cause that cures nothing)');
      }
    } finally { u.restore(); }
  }
});

test('OT3-328: a running effect stands as a cause until it ends (a 30 s Restore spell, past CURE_CAUSE_MS)', () => {
  const u = unit('enforce');
  const before = anomalies();
  try {
    const p = u.fresh();
    cureCheck.noteCause(p, 'effect', FX['restore speed']);
    cureCheck.noteActive(p, 'inst-1', FX['restore speed']);
    for (let s = 0; s < 30; s += 5) { assert.equal(attr(p, 'speed'), 'accept', `second ${s}`); u.advance(5_000); }
    assert.equal(anomalies(), before, 'no tick of the spell is counted');
    assert.equal(attr(p, 'strength'), 'refuse', 'it restores Speed, not Strength');
    cureCheck.dropActive(p, 'inst-1');
    assert.equal(attr(p, 'speed'), 'accept', "OT3-947: its last tick, reported after the removal");
    u.advance(ENDED_MS + 1);
    assert.equal(attr(p, 'speed'), 'refuse', 'gone: no cause');
    // A client that never reports the end cannot keep one for the session.
    const q = u.fresh();
    cureCheck.noteActive(q, 'inst-2', FX['restore speed']);
    u.advance(STANDING_MS + 1);
    assert.equal(attr(q, 'speed'), 'refuse', 'bounded by STANDING_MS');
    assert.equal(cureCheck.standingCount(q), 0);
    // Only cure effects stand: a Fireball is no cause.
    const r = u.fresh();
    cureCheck.noteActive(r, 'inst-3', FX.sp_fireball);
    assert.equal(cureCheck.standingCount(r), 0);
  } finally { u.restore(); }
});

test('OT3-328: a lycanthrope changing form clears the damage, mid-fight too (the avatar transforms with them)', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const u = unit(mode);
    const before = anomalies();
    try {
      const p = u.fresh();
      cureCheck.noteHit(p);
      cureCheck.noteAttrHit(p, 'strength');
      cureCheck.noteCause(p, 'transform');
      assert.equal(attr(p, 'strength'), 'accept', `${mode}: nightfall in a fight`);
      assert.equal(anomalies(), before);
    } finally { u.restore(); }
  }
  assert.equal(isLycanthrope({ globals: { PCWerewolf: 1 } } as unknown as PlayerDoc), true);
  assert.equal(isLycanthrope({ globals: { pcwerewolf: -2 } } as unknown as PlayerDoc), true, "Hircine's Ring");
  assert.equal(isLycanthrope({ spells: ['werewolf blood'] } as unknown as PlayerDoc), true, 'the disease');
  assert.equal(isLycanthrope({ globals: { PCWerewolf: -1 } } as unknown as PlayerDoc), false, 'cured');
  assert.equal(isLycanthrope({} as PlayerDoc), false);
});

test('OT3-328 dishonest canary (observe): a bare cure is applied but counted after the grace; mid-fight it is refused', () => {
  const u = unit('observe');
  try {
    const p = u.fresh();
    const was = metrics.cureRefused.get({ kind: 'attr_nocause_observed' }) ?? 0;
    assert.equal(cureCheck.check(p, 'attr:luck', { what: 'attr', attr: 'luck' }, { accept() {}, refuse() {} }), 'accept', 'observe never undoes it');
    u.advance(CURE_GRACE_MS + 1);
    cureCheck.sweep();
    assert.equal(metrics.cureRefused.get({ kind: 'attr_nocause_observed' }), was + 1, 'counted: no cause');
    const q = u.fresh();
    cureCheck.noteHit(q);
    cureCheck.noteCause(q, 'rest'); // a rest is no mid-fight cause
    assert.equal(attr(q, 'strength'), 'refuse', 'mid-fight with no relayed effect: refused in every mode');
  } finally { u.restore(); }
});

test('OT3-947: a rest or a level-up cures nothing (the engine heals no attribute damage on either)', () => {
  const u = unit('enforce');
  try {
    for (const kind of ['rest', 'level'] as const) {
      const was = metrics.cureRefused.get({ kind: 'attr_nocause' }) ?? 0;
      const p = u.fresh();
      cureCheck.noteCause(p, kind);
      assert.equal(attr(p, 'endurance'), 'refuse', `${kind}: a bare attribute cure`);
      assert.equal(metrics.cureRefused.get({ kind: 'attr_nocause' }), was + 1, `${kind}: counted attr_nocause, not a mismatch`);
      assert.equal(disease(p, 'rust chancre', 3), 'refuse', `${kind}: nor a disease (the causes-only fallback)`);
      assert.ok(cureCheck.causes(p).includes(kind), `${kind}: still noted (progresscheck reads it)`);
    }
    // ...and a Restore that ended stands only ENDED_MS, not CURE_CAUSE_MS.
    const q = u.fresh();
    cureCheck.noteActive(q, 'inst-e', FX['restore speed']);
    cureCheck.dropActive(q, 'inst-e');
    u.advance(ENDED_MS + 1);
    assert.equal(attr(q, 'speed'), 'refuse', 'the ended effect no longer explains a cure');
  } finally { u.restore(); }
  const o = unit('observe');
  try {
    const was = metrics.cureRefused.get({ kind: 'attr_nocause_observed' }) ?? 0;
    const p = o.fresh();
    cureCheck.noteCause(p, 'rest');
    assert.equal(attr(p, 'luck'), 'accept', 'observe never undoes a cure');
    assert.equal(metrics.cureRefused.get({ kind: 'attr_nocause_observed' }), was + 1, 'but it is counted');
  } finally { o.restore(); }
});

test('OT3-946: a worn constant-effect Restore cures while worn (mid-fight too, past STANDING_MS); a cast-on-use one does not', () => {
  const u = unit('enforce');
  const saved = cureCheck.constantEffectsOf;
  cureCheck.constantEffectsOf = (id) => (id === 'ring_const_str' ? [[74, 0], [79, 3]] : id === 'amulet_const_fortify' ? [[79, 0]] : undefined);
  const before = anomalies();
  try {
    const p = u.fresh();
    cureCheck.noteEquipped(p, ['ring_use_str', 'amulet_const_fortify']); // cast on use; a constant Fortify
    assert.equal(attr(p, 'strength'), 'refuse', 'a cast-on-use ring in the slot cures nothing until used');
    const counted = anomalies();
    cureCheck.noteEquipped(p, ['ring_const_str']);
    assert.equal(attr(p, 'strength'), 'accept', 'the self-made constant Restore Strength ring');
    u.advance(STANDING_MS + 60_000);
    assert.equal(attr(p, 'strength'), 'accept', 'worn for hours: still a cause');
    cureCheck.noteHit(p);
    assert.equal(attr(p, 'strength'), 'accept', 'mid-fight: the avatar wears it too');
    assert.equal(anomalies(), counted, 'none of the honest ticks counted');
    assert.equal(attr(p, 'agility'), 'refuse', 'it restores Strength only');
    u.advance(5_001); // out of the fight
    cureCheck.noteEquipped(p, []);
    assert.equal(attr(p, 'strength'), 'accept', 'its last tick, reported after it came off');
    u.advance(ENDED_MS + 1);
    assert.equal(attr(p, 'strength'), 'refuse', 'off: no cause');
    assert.ok(anomalies() > before);
  } finally { cureCheck.constantEffectsOf = saved; u.restore(); }
});

// ---------------------------------------------------------------- unit: repairs and recharges
const P = () => ({ name: 'smith', accountKey: 'r328' } as Player);
const inv = (o: Record<string, number>) => Object.entries(o).map(([id, n]) => ({ id, n }));

test('OT3-328 honest repairs and recharges: none is unexplained', () => {
  const p = P();
  const base = { iron_sword: [{ condition: 100 }], hammer_repair: [{ condition: 20, own: true as const }], ring_x: [{ charge: 10 }] };
  observeItemRestore(p, base, base, new Map(), [], 0);
  assert.deepEqual(observeItemRestore(p, base, { ...base, iron_sword: [{ condition: 160 }], hammer_repair: [{ condition: 19, own: true as const }] },
    new Map(), [], 1_000), [], 'repair hammer: a use wears it');
  assert.deepEqual(observeItemRestore(p, base, { iron_sword: [{ condition: 160 }], ring_x: [{ charge: 10 }] },
    new Map([['hammer_repair', 1]]), [], 2_000), [], "the hammer's last use (it is gone)");
  noteRepairService(p, 2_500);
  assert.deepEqual(observeItemRestore(p, base, { ...base, iron_sword: [{ condition: 300 }] },
    new Map([['gold_001', 500]]), inv({ gold_001: 380 }), 3_000), [], "a smith's (Armorer service) repair: gold paid");
  assert.deepEqual(observeItemRestore(p, base, { ...base, ring_x: [{ charge: 300 }] },
    new Map([['misc_soulgem_greater', 1]]), [], 4_000), [], 'a soul gem recharge');
  assert.deepEqual(observeItemRestore(p, { ring_x: [{ charge: 10 }], misc_soulgem_azura: [{ soul: 'golden saint' }] },
    { ring_x: [{ charge: 300 }], misc_soulgem_azura: [{}] }, new Map(), [], 5_000), [], "Azura's Star: its soul spent");
  assert.deepEqual(observeItemRestore(p, base, { ...base, ring_x: [{ charge: 40 }] }, new Map(), [], 65_000), [], 'natural recharge');
});

test('OT3-328: states are compared per record, not per position (selling the worse sword, picking up a fresh one, stacking)', () => {
  const p = P();
  const two = { iron_sword: [{ condition: 30 }, { condition: 100 }] };
  observeItemRestore(p, two, two, new Map(), [], 0);
  assert.deepEqual(observeItemRestore(p, two, { iron_sword: [{ condition: 100 }] }, new Map([['iron_sword', 2]]), inv({ iron_sword: 1 }), 1_000), [],
    'the damaged one sold: the good one moved into its slot');
  assert.deepEqual(observeItemRestore(p, two, { iron_sword: [{ condition: 100 }, { condition: 30 }] }, new Map(), [], 2_000), [], 'reordered');
  assert.deepEqual(observeItemRestore(p, { iron_sword: [{ condition: 30 }] }, { iron_sword: [{ condition: 100 }, { condition: 30 }] },
    new Map([['iron_sword', 1]]), inv({ iron_sword: 2 }), 3_000), [], 'a fresh one picked up ahead of it');
  assert.deepEqual(observeItemRestore(p, { iron_sword: [{ n: 1, condition: 100 }, { n: 1, condition: 100 }] }, { iron_sword: [{ n: 2, condition: 100 }] },
    new Map(), [], 4_000), [], 'two stacks merged');
  assert.deepEqual(observeItemRestore(p, { ring_x: [{ charge: 5 }, { charge: 50 }] }, { ring_x: [{ charge: 50 }] }, new Map(), [], 4_500), [],
    'the spent one of two rings given away');
});

test("OT3-328: a snapshot taken before the client applied the peer's wear is no repair claim (statesSeen)", () => {
  const p = P();
  p.itemStateStamps = new Map([['iron_sword#0', { pv: 7 }]]);
  const worn = { iron_sword: [{ condition: 95 }] }; // the peer's wear, already stored
  observeItemRestore(p, worn, worn, new Map(), [], 0);
  assert.deepEqual(observeItemRestore(p, worn, { iron_sword: [{ condition: 100 }] }, new Map(), [], 1_000, 6), [], 'seen 6 < the peer change 7');
  assert.deepEqual(observeItemRestore(p, worn, { iron_sword: [{ condition: 100 }] }, new Map(), [], 2_000, 7), ['condition:iron_sword'],
    'a snapshot that had the wear and still reads higher is a rise');
});

test('OT3-328 dishonest canary: a repair with no cause is still unexplained (and so is a refill)', () => {
  const p = P();
  const two = { iron_sword: [{ condition: 30 }, { condition: 100 }], ring_x: [{ charge: 5 }] };
  observeItemRestore(p, two, two, new Map(), [], 0);
  assert.deepEqual(observeItemRestore(p, two, { iron_sword: [{ condition: 100 }, { condition: 100 }], ring_x: [{ charge: 5 }] }, new Map(), [], 1_000),
    ['condition:iron_sword'], 'the worse sword raised with no hammer, smith or gold');
  assert.deepEqual(observeItemRestore(p, two, { ...two, ring_x: [{ charge: 500 }] }, new Map(), [], 2_000), ['charge:ring_x']);
});

// ---------------------------------------------------------------- wire: a server with a content table
const TABLE = {
  items: ['gold_001', 'p_cure_common_s'],
  spells: {
    'restore strength': { mag: 20, dur: 30, t: 0 },
    'companion restore': { mag: 20, dur: 30, t: 0 },
    'vampire blood aundae': { mag: 0, dur: 0, t: 3 },
    'vampire attributes': { mag: 0, dur: 0, t: 1 },
    'vampire aundae specials': { mag: 0, dur: 0, t: 1 },
    'werewolf blood': { mag: 0, dur: 0, t: 3 },
    'werewolf vision': { mag: 0, dur: 0, t: 1 },
    'werewolf regeneration': { mag: 0, dur: 0, t: 1 },
    'almsivi restoration': { mag: 10, dur: 1, t: 0 },
    'rust chancre': { mag: 0, dur: 0, t: 3 }, // OT3-951: a common disease
    'ash-chancre': { mag: 0, dur: 0, t: 2 }, // and a blight
    corprus: { mag: 0, dur: 0, t: 2 },
  },
  effects: {
    p_cure_common_s: [[69, -1]], // 1783
    'restore strength': [[74, 0]], 'companion restore': [[74, 0]],
    'vampire blood aundae': [[17, 0]], 'vampire attributes': [[79, 0]], 'werewolf blood': [[17, 0]],
    'werewolf vision': [[43, -1]], 'werewolf regeneration': [[75, -1]],
    'almsivi restoration': [[74, 0], [74, 1], [74, 2], [74, 3], [74, 4], [74, 5], [74, 6], [74, 7]],
  },
  // OT3-949: the record-keyed list the old code read from the client's `rid`; a forged rid must buy nothing.
  objectEffects: { furn_shrine_tribunal_cure_01: [[74, 0], [74, 1], [74, 2], [74, 3], [74, 4], [74, 5], [74, 6], [74, 7]] },
  // OT3-951: Divayth Fyr's own results cure both (gen-content-table: ONAM divayth fyr).
  dialogueEffects: { 'divayth fyr': [[69, -1], [70, -1]] },
};
// OT3-946: what world.lua recordData() sends for a self-enchanted ring (recordschema.test.ts).
const RING = (enchant: string) => ({ name: 'My Ring', model: 'meshes/c/c_ring_common01.nif', icon: 'icons/c/tx_ring_common01.dds',
  weight: 0.1, value: 300, type: 8, enchantCapacity: 10, enchant });
const RESTORE_STR = [{ id: 'restoreattribute', affectedAttribute: 'strength', range: 0, area: 0, magnitudeMin: 1, magnitudeMax: 1, duration: 0 }];
async function world(t: { after(fn: () => unknown): void }, opts: { mode?: 'observe' | 'enforce'; phase?: Record<string, unknown> } = {}) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(TABLE));
  // OT3-951: phase tables (speaker-refs.json) through the real loader, as the image ships them.
  const prevTables = process.env.OMW_PHASE_TABLES;
  if (opts.phase) {
    const dir = tmpDataDir();
    for (const [f, v] of Object.entries(opts.phase)) writeFileSync(join(dir, f), JSON.stringify(v));
    process.env.OMW_PHASE_TABLES = dir;
  }
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, cureCheck: opts.mode ?? 'enforce' } },
    });
  } finally {
    if (opts.phase) { if (prevTables === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prevTables; }
  }
  const savedNow = cureCheck.now;
  t.after(() => { cureCheck.now = savedNow; return server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Lycan');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 12 });
  await sleep(200);
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  return { server, peer, a };
}
const adSent = (peer: TestClient) => peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 2500);
const cureOf = (peer: TestClient, id: string) => peer.waitEvent('AvatarRestore',
  (v) => Array.isArray((v as { cure?: unknown }).cure) && (v as { cure: string[] }).cure.includes(id), 3000);
const givenBack = (a: TestClient, id: string) => a.inbox.events.some((e) => e.name === 'SelfSpells'
  && ((e.value as { add?: string[] }).add ?? []).includes(id));

test('OT3-328 wire, enforce: a Restore a companion (the world) lands on the avatar mid-fight cures the owner', async (t) => {
  const { peer, a } = await world(t);
  const before = anomalies();
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, effectsAdd: [{ id: 'companion restore', effects: [0] }] }] });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const got = await adSent(peer);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 12 } });
  assert.equal(anomalies(), before, 'not a combat refusal');
});

test('OT3-328 wire, enforce: a relayed 30 s Restore Strength still cures 25 s after its add; not after it ended', async (t) => {
  const { peer, a } = await world(t);
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  a.sendEvent('PlayerSpellbook', { add: ['restore strength'], remove: [] });
  await sleep(150);
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '41', id: 'restore strength', effects: [0] }], remove: [] });
  await peer.waitEvent('AvatarActiveSpells', undefined, 2000);
  shift = CURE_CAUSE_MS + 5_000;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 6 });
  const got = await adSent(peer);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 6, by: 6 } });
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerActiveSpells', { add: [], remove: [{ key: '41', id: 'restore strength' }] });
  await sleep(150);
  shift += ENDED_MS + 1; // OT3-947: past the ended effect's last-tick window
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000); // refused after the grace
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 6 });
});

test('OT3-946 wire, enforce: a self-enchanted constant Restore Strength ring worn cures; the cast-on-use one in its slot does not', async (t) => {
  const { peer, a } = await world(t); // (its RecordsSync came with the join)
  const make = async (tempId: number, kind: string, data: JsLike) => {
    a.sendEvent('RecordCreate', { tempId, kind, data });
    return ((await a.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { recordNetId: string }).recordNetId;
  };
  const constEnch = await make(1, 'enchantment', { type: 3, charge: 0, cost: 0, isAutocalc: false, effects: RESTORE_STR });
  const useEnch = await make(2, 'enchantment', { type: 2, charge: 50, cost: 5, isAutocalc: false, effects: RESTORE_STR });
  const constRing = await make(3, 'clothing', RING(constEnch));
  const useRing = await make(4, 'clothing', { ...RING(useEnch), name: 'Used Ring' });
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: useRing, n: 1 }, { id: constRing, n: 1 }] });
  await sleep(200);
  // Canary first: the cast-on-use ring worn, never used.
  a.sendEvent('PlayerEquipment', { slots: new Map([[9, useRing]]) });
  await sleep(150);
  a.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 11 });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000); // refused after the grace
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 12 });
  await sleep(150);
  peer.inbox.events.length = 0;
  const before = anomalies();
  a.sendEvent('PlayerEquipment', { slots: new Map([[9, constRing]]) });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 10 });
  const got = await adSent(peer);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 10, by: 2 } });
  assert.equal(anomalies(), before, 'the constant ring explains it');
});

// OT3-949: the shrine is a content ref the server knows (blessing-refs.json), checked in the named
// cell and in reach; the `rid` the client sends is never read.
const SHRINE = { __refnum: { index: 949, contentFile: 0 } };
const BARREL = { __refnum: { index: 950, contentFile: 0 } };
function shrineAt(t: { after(fn: () => unknown): void }) {
  const saved = blessings.castsOf;
  blessings.castsOf = (cell, ref) => (cell.toLowerCase() === '0,0' && ref === 'c:949:0' ? ['almsivi restoration'] : undefined);
  t.after(() => { blessings.castsOf = saved; });
}

test('OT3-949 wire, enforce: a barrel activated under a shrine\'s record id buys no cure; neither does a shrine claimed in another cell', async (t) => {
  const { server, a } = await world(t);
  shrineAt(t);
  a.sendEvent('ObjectActivated', { ref: BARREL, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000); // refused after the grace
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 12 });
  // The content files put c:949:0 in Balmora's temple: a claim that it stands in 0,0 is no cause.
  a.inbox.events.length = 0;
  server.world.contentRefCell = (key) => (key === 'c:949:0' ? 'balmora, temple' : undefined);
  a.sendEvent('ObjectActivated', { ref: SHRINE, cellKey: '0,0', rid: 'furn_shrine_tribunal_cure_01' });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const again = await a.waitEvent('SelfAttrDamage', undefined, 6000);
  assert.deepEqual((again.value as { damage: Record<string, number> }).damage, { strength: 12 });
});

test('OT3-949 wire, enforce: the shrine itself cures through its menus, whatever record id the client names', async (t) => {
  const { peer, a } = await world(t);
  shrineAt(t);
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  const before = anomalies();
  a.sendEvent('ObjectActivated', { ref: SHRINE, cellKey: '0,0', rid: 'barrel_01' });
  await sleep(150);
  shift = CURE_CAUSE_MS + 25_000; // "donate?" ... "which blessing?"
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const got = await adSent(peer);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 12 } });
  assert.equal(anomalies(), before, 'nothing counted');
});

// OT3-951: the speaker of a conversation is the NPC the server knows the player talks to -- the
// granted ref, a placed speaker of speaker-refs.json in its own cell -- never the client's `rid`
// (nor the `@dialogue:<speaker>` a ScriptEffect names).
const FYR_CELL = 'Tower of Tel Fyr, Hall of Fyr';
// The scanner keys Morrowind.esm as file 0; the world (builtin.omwscripts first) as file 1.
const FYR = { __refnum: { index: 370589, contentFile: 1 } };
const GUARD = { __refnum: { index: 951, contentFile: 1 } };
const SPEAKERS_TABLE = { 'speaker-refs.json': { 'tower of tel fyr, hall of fyr': { 'c:370589:0': 'divayth fyr' } } };
const SPELL_OBSERVED = ['spell_nocause_observed', 'spell_mismatch_observed'];
const spellObserved = () => SPELL_OBSERVED.reduce((n, k) => n + (metrics.cureRefused.get({ kind: k }) ?? 0), 0);
async function diseased(peer: TestClient, a: TestClient, ids: string[]) {
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ids }] });
  await a.waitEvent('SelfSpells');
  await sleep(150);
  a.inbox.events.length = 0;
  peer.inbox.events.length = 0;
}
const talk = async (a: TestClient, ref: JsLike, cellKey: string, rid: string) => {
  a.sendEvent('DialogueLock', { ref, cellKey, want: true, rid });
  const r = await a.waitEvent('DialogueLockResult');
  assert.equal((r.value as { granted?: boolean }).granted, true, 'the conversation itself is granted');
};

test('OT3-951 scan: speaker-refs.json lists each placed NPC whose own dialogue results cast at or remove a spell from the player', async () => {
  const { speakerRefs } = await import('../tools/scan-quests.mjs' as string) as {
    speakerRefs: (placed: Map<string, { id: string; cell?: string }>, dials: Map<string, { infos: Map<string, { actor?: string; result: string }> }>) => Record<string, Record<string, string>>;
  };
  const placed = new Map([
    ['c:370589:0', { id: 'divayth fyr', cell: 'tower of tel fyr, hall of fyr' }],
    ['c:16846:1', { id: 'mehra helas', cell: 'mournhold, temple courtyard' }],
    ['c:7:0', { id: 'fargoth', cell: 'seyda neen' }],
    ['c:8:0', { id: 'imperial guard', cell: '0,0' }],
  ]);
  const dials = new Map([
    ['cure disease', { infos: new Map([
      ['1', { actor: 'divayth fyr', result: 'Player->RemoveSpell "ash-chancre"\nJournal A2_3_CorprusCure 50' }],
      ['2', { actor: 'mehra helas', result: 'Cast "cure common disease other" player' }],
      ['3', { actor: 'fargoth', result: 'Journal MS_Lookout 10' }],
      ['4', { result: 'player->removespell "rust chancre"' }], // any speaker's: the '*' results, no ref
    ]) }],
  ]);
  assert.deepEqual(speakerRefs(placed, dials), {
    'tower of tel fyr, hall of fyr': { 'c:370589:0': 'divayth fyr' },
    'mournhold, temple courtyard': { 'c:16846:1': 'mehra helas' },
  });
});

test('OT3-951 unit: a dialogue result is the conversation\'s cause the server knows, whatever speaker it names', () => {
  const u = unit('enforce');
  try {
    const p = u.fresh();
    cureCheck.noteTalk(p, 'temple healer');
    cureCheck.noteTalk(p, undefined); // Goodbye
    u.advance(CURE_CAUSE_MS - 1_000);
    cureCheck.noteDialogueResult(p); // its result lands after the window shut
    u.advance(5_000);
    assert.equal(disease(p, 'rust chancre', 3), 'accept', 'the healer\'s result, past the close\'s own window');
    const q = u.fresh();
    cureCheck.noteTalk(q, ''); // a speaker with no results of its own (a guard)
    cureCheck.noteDialogueResult(q);
    assert.equal(disease(q, 'rust chancre', 3), 'refuse', 'a guard\'s conversation cures nothing');
    const r = u.fresh();
    cureCheck.noteDialogueResult(r); // no conversation at all
    assert.equal(disease(r, 'rust chancre', 3), 'refuse', 'nor a result with no conversation');
  } finally { u.restore(); }
});

test('OT3-951 wire, enforce: a guard talked to under Divayth Fyr\'s record id cures nothing; neither does his ref claimed in another cell', async (t) => {
  const { peer, a } = await world(t, { phase: SPEAKERS_TABLE });
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  await diseased(peer, a, ['rust chancre']);
  shift = 6_000; // past the combat window the peer's effect opened
  await talk(a, GUARD, '0,0', 'divayth fyr');
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await a.waitEvent('SelfSpells', (v) => ((v as { add?: string[] }).add ?? []).includes('rust chancre'), 6000); // refused after the grace
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore'), 'no cure reached the avatar');
  // A dialogue result naming him is no speaker either.
  a.inbox.events.length = 0;
  a.sendEvent('ScriptEffect', { ref: GUARD, cellKey: '0,0', kind: 'additem', args: { item: 'gold_001', count: 1 }, script: '@dialogue:divayth fyr' });
  await sleep(150);
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await a.waitEvent('SelfSpells', (v) => ((v as { add?: string[] }).add ?? []).includes('rust chancre'), 6000);
  // His real ref, claimed to stand in 0,0 (the files put him in Tel Fyr): no speaker.
  a.inbox.events.length = 0;
  await sleep(1_100); // the DialogueLock rate (two a second)
  await talk(a, FYR, '0,0', 'divayth fyr');
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await a.waitEvent('SelfSpells', (v) => ((v as { add?: string[] }).add ?? []).includes('rust chancre'), 6000);
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarRestore'), 'still no cure');
});

test('OT3-951 wire, observe: the forged speaker is counted (and the cure applied, as observe does)', async (t) => {
  const { peer, a } = await world(t, { mode: 'observe', phase: SPEAKERS_TABLE });
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  await diseased(peer, a, ['rust chancre']);
  shift = 6_000;
  const before = spellObserved();
  await talk(a, GUARD, '0,0', 'divayth fyr');
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await cureOf(peer, 'rust chancre');
  await sleep(CURE_GRACE_MS + 800); // its count waits the grace for a late cause (OT3-732)
  assert.equal(spellObserved(), before + 1, 'counted as unexplained');
});

test('OT3-951 wire, enforce: talking to the real Divayth Fyr in his hall cures, whatever record id the client names', async (t) => {
  const { peer, a } = await world(t, { phase: SPEAKERS_TABLE });
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  await diseased(peer, a, ['rust chancre', 'ash-chancre']);
  shift = 6_000;
  a.sendCellChange(FYR_CELL, 0, 0, 0);
  await sleep(200);
  const before = anomalies();
  await talk(a, FYR, FYR_CELL, 'fargoth');
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await cureOf(peer, 'rust chancre');
  // Goodbye, then the result's ScriptEffect and the blight it took (reported after the window shut).
  a.sendEvent('DialogueLock', { ref: FYR, cellKey: FYR_CELL, want: false });
  await a.waitEvent('DialogueLockResult', (v) => (v as { released?: boolean }).released === true);
  shift += CURE_CAUSE_MS - 2_000;
  a.sendEvent('ScriptEffect', { ref: FYR, cellKey: FYR_CELL, kind: 'additem', args: { item: 'gold_001', count: 1 }, script: '@dialogue:fargoth' });
  await sleep(150);
  shift += 5_000; // past the Goodbye's own window: the result's cause, his effects
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['ash-chancre'] });
  await cureOf(peer, 'ash-chancre');
  assert.equal(anomalies(), before, 'nothing counted');
});

test('OT3-328 wire: becoming a vampire takes the disease out (Vampire_Aundae_PC); without the change it stays', async (t) => {
  const { peer, a } = await world(t);
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['vampire blood aundae'] }] });
  await a.waitEvent('SelfSpells');
  await sleep(150);
  a.inbox.events.length = 0;
  // Canary first: a bare removal is refused and handed back.
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['vampire blood aundae'] });
  await a.waitEvent('SelfSpells', (v) => ((v as { add?: string[] }).add ?? []).includes('vampire blood aundae'), 6000); // refused after the grace (1783)
  a.inbox.events.length = 0;
  peer.inbox.events.length = 0;
  // The script's frame: remove the blood, add the vampire's spells.
  a.sendEvent('PlayerSpellbook', { add: ['vampire attributes', 'vampire aundae specials'], remove: ['vampire blood aundae'] });
  await cureOf(peer, 'vampire blood aundae');
  await sleep(200);
  assert.ok(!givenBack(a, 'vampire blood aundae'), 'not handed back');
});

// OT3-1063 finding 1783: THE BLOOD OF A VAMPIRE OR A WEREWOLF IS A COMMON DISEASE for its first three days (SPDT 3): a Cure
// Common Disease ends it in the game. Protected by its name, it was handed back whatever had cured it.
for (const blood of ['vampire blood aundae', 'werewolf blood']) {
  test(`finding 1783 wire: a Cure Common Disease ends "${blood}" in its first three days`, async (t) => {
    const { peer, a } = await world(t);
    let shift = 0;
    cureCheck.now = () => Date.now() + shift;
    a.sendEvent('PlayerInventory', { items: [{ id: 'p_cure_common_s', n: 1 }] });
    await diseased(peer, a, [blood]);
    shift = 6_000; // past the fight in which it was caught
    a.sendEvent('PlayerInventory', { items: [] }); // drunk
    await sleep(150);
    a.sendEvent('PlayerSpellbook', { add: [], remove: [blood] });
    await cureOf(peer, blood);
    await sleep(CURE_GRACE_MS + 800);
    assert.ok(!givenBack(a, blood), 'not handed back');
  });
}

// OT3-1063 finding 988: cured in the middle of the fight with the sick animal, and bitten again within 5 s. The report
// was dropped as one from before the cure, and the sim peer says a spell once: the body that fights stayed sick, with
// its strength drained, under a sheet that showed a healthy player.
test('finding 988 wire: a disease caught again right after its cure is not left on the body alone', async (t) => {
  const { peer, a } = await world(t, { mode: 'observe' });
  await diseased(peer, a, ['rust chancre']);
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['rust chancre'] });
  await cureOf(peer, 'rust chancre');
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['rust chancre'] }] });
  await cureOf(peer, 'rust chancre'); // the body goes with the sheet
  assert.ok(!givenBack(a, 'rust chancre'), 'a report from before the cure still gives nothing back (OT3-300)');
});

// OT3-1063 finding 987: the page closed in the second after the cure. The journal and PCVampire -1 were heard then;
// the spells come from the next page's storage, minutes later, when the journal is no longer a fresh cause.
test('finding 987 wire: the spells of a cure told late (the next page\'s replay) go, for a character the cure is on record for', async (t) => {
  const { peer, a } = await world(t);
  let shift = 0;
  cureCheck.now = () => Date.now() + shift;
  const VAMP = ['vampire attributes', 'vampire aundae specials'];
  a.sendEvent('GlobalVarUpdate', { name: 'PCVampire', value: 1, seq: 1 });
  a.sendEvent('PlayerSpellbook', { add: [...VAMP, 'corprus'], remove: [] });
  await sleep(200);
  shift = CURE_CAUSE_MS + 5_000;
  // Canary: still a vampire, still corprus: nothing goes.
  a.sendEvent('PlayerSpellbook', { add: [], remove: [...VAMP, 'corprus'] });
  await sleep(300);
  for (const id of [...VAMP, 'corprus']) assert.ok(givenBack(a, id), `${id} stays with a vampire who was not cured`);
  a.inbox.events.length = 0;
  peer.inbox.events.length = 0;
  a.sendEvent('GlobalVarUpdate', { name: 'PCVampire', value: -1, seq: 2 });
  a.sendEvent('JournalEntry', { questId: 'a2_3_corpruscure', index: 50 });
  await sleep(200);
  shift += CURE_CAUSE_MS + 5_000;
  a.sendEvent('PlayerSpellbook', { add: [], remove: [...VAMP, 'corprus'] });
  await cureOf(peer, 'vampire attributes');
  await sleep(200);
  for (const id of [...VAMP, 'corprus']) assert.ok(!givenBack(a, id), `${id} is not handed back to the cured`);
});

test('OT3-328 wire: a werewolf\'s first change takes the disease, and each dawn its form\'s gifts, with no refusal', async (t) => {
  const { peer, a } = await world(t);
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['werewolf blood'] }] });
  await a.waitEvent('SelfSpells');
  await sleep(150);
  const before = metrics.cureRefused.get({ kind: 'spell_protected' }) ?? 0;
  a.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1 }); // WereCheckScript, 5 s before the change
  await sleep(150);
  a.inbox.events.length = 0;
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: ['werewolf vision'], remove: ['werewolf blood'] }); // WereChangeScript, nightfall
  await cureOf(peer, 'werewolf blood');
  a.sendEvent('PlayerSpellbook', { add: ['werewolf regeneration'], remove: [] });
  await sleep(150);
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['werewolf vision', 'werewolf regeneration'] }); // dawn
  await sleep(300);
  assert.ok(!givenBack(a, 'werewolf blood') && !givenBack(a, 'werewolf vision') && !givenBack(a, 'werewolf regeneration'), 'nothing handed back');
  assert.equal(metrics.cureRefused.get({ kind: 'spell_protected' }) ?? 0, before, 'no protected-spell refusal');
});
