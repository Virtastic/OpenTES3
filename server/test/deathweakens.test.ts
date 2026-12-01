// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-900: an ash vampire's death weakens Dagoth Ur for the characters who own that death (their
// `dead` facts on the vampires), never for the whole world. The shared dagoth_ur_2 is held at his
// fighters' smallest count; a fork's copy at its members'; the peer never runs ashvampire and a
// client's order from it is dropped (core/deathweakens.ts, DECISIONS-V2 OT3-900).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeathWeakens, WEAKEN_SCRIPT, WEAKEN_TARGETS, fightSteps, killsOf, weakenCarriers, weakeningOf, type Weakening } from '../src/core/deathweakens';
import { ContentTable, peerOnlyScriptClasses } from '../src/core/content-table';
import { loadConfig } from '../src/config';
import { ScriptOrders, type ScriptOrderDeps } from '../src/core/scriptorders';
import { PhaseForks, type ForkDeps, type ForkPlayer } from '../src/phase/fork';
import { peerKeyOf, type CellFacts } from '../src/phase/facts';
import { VariantRegistry, withPeerVariants, type VariantWeaken } from '../src/phase/variants';
import type { Player } from '../src/core/players';
import type { ObjRef } from '../src/proto/ref';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { startServer } from '../src/server';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The seven vampires as the scanner's tables list them (phase-refs.json on retail).
const VAMPIRES: [string, string, string][] = [
  ["Kogoruhn, Charma's Breath", 'c:381460:1', 'dagoth uthol'],
  ['Odrosal, Dwemer Training Academy', 'c:257945:1', 'dagoth odros'],
  ['Vemynal, Hall of Torque', 'c:383960:1', 'dagoth vemyn'],
  ["Endusal, Kagrenac's Study", 'c:257766:1', 'dagoth endus'],
  ["Tureynulal, Kagrenac's Library", 'c:234724:1', 'dagoth tureynul'],
  ['Dagoth Ur, Lower Facility', 'c:471813:1', 'dagoth gilvoth'],
  ['Mamaea, Sanctum of Black Hope', 'c:440128:1', 'dagoth araynys'],
];
const CARRIERS = new Set(VAMPIRES.map(([c, r]) => `${c.toLowerCase()}|${r}`));
const CHAMBER = "Akulakhan's Chamber";
const UR2: ObjRef = { kind: 'ref', index: 262014, contentFile: 1, key: 'c:262014:1' };

/** A character's facts holding `dead` on the first `n` vampires (cell keys as the world writes them). */
function slayer(n: number, extra: Record<string, CellFacts> = {}): Record<string, CellFacts> {
  const out: Record<string, CellFacts> = { ...extra };
  for (const [cell, ref] of VAMPIRES.slice(0, n)) out[cell] = { ...(out[cell] ?? {}), [ref]: { t: 'dead' } };
  return out;
}

// ------------------------------------------------------------------ pure

test('pure: one vampire is -5 Strength/Willpower/Speed on both forms, and -50/-50/-250 on dagoth_ur_2 only', () => {
  const ur1 = WEAKEN_TARGETS.get('dagoth_ur_1')!, ur2 = WEAKEN_TARGETS.get('dagoth_ur_2')!;
  assert.deepEqual(weakeningOf(ur2, 7), { steps: 7, attributes: { strength: -35, willpower: -35, speed: -35 },
    dynamic: { health: -350, fatigue: -350, magicka: -1750 } });
  assert.deepEqual(weakeningOf(ur1, 3), { steps: 3, attributes: { strength: -15, willpower: -15, speed: -15 }, dynamic: {} },
    'OpenMW ignores a remote dynamic mod on dagoth_ur_1 outside his cell: attributes only');
  assert.deepEqual(weakeningOf(ur2, 2, false).dynamic, {}, 'a fork copy takes the attributes only');
  assert.deepEqual(weakeningOf(ur2, 0).attributes, { strength: 0, willpower: 0, speed: 0 }, 'nobody: the record\'s own (zero offsets)');
});

test('pure: a character\'s kills are their `dead` facts on the carriers, each once, whatever the cell key\'s case', () => {
  assert.equal(killsOf(undefined, CARRIERS), 0);
  assert.equal(killsOf(slayer(7), CARRIERS), 7);
  const mixed: Record<string, CellFacts> = {
    "kogoruhn, charma's breath": { 'c:381460:1': { t: 'dead' } }, // lower-cased cell key
    'Odrosal, Dwemer Training Academy': { 'c:257945:1': { t: 'forked', id: 'f1' } }, // fighting him now: not dead yet
    'Vemynal, Hall of Torque': { 'c:383960:1': { t: 'disabled' }, 'c:999:1': { t: 'dead' } }, // not a kill; not a vampire
  };
  assert.equal(killsOf(mixed, CARRIERS), 1);
  assert.equal(fightSteps([]), 0, 'nobody fighting: unweakened');
  assert.equal(fightSteps([7, 0, 3]), 0, 'the smallest count among the fighters');
  assert.equal(fightSteps([7, 4]), 4);
});

test('content table: scriptCarriers + phase refs name the seven vampires\' refs', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses({
    ashvampire: { run: 'client', why: ['reads-player'], attachedTo: ['dagoth uthol', 'Dagoth Odros', 'dagoth endus', 'dagoth endus'],
      analysis: { onDeath: true, refWrites: ['modhealth', 'sethealth'] } },
    ambient: { run: 'client', analysis: {} },
  } as never);
  assert.deepEqual([...(ct.scriptCarriers.get('ashvampire') ?? [])].sort(), ['dagoth endus', 'dagoth odros', 'dagoth uthol']);
  assert.equal(ct.scriptCarriers.get('ambient'), undefined, 'a script attached to nothing carries nothing');
  ct.setPhaseRefs({
    "kogoruhn, charma's breath": { 'c:381460:1': { id: 'dagoth uthol', stages: ['c3_destroydagoth:20'] } },
    'odrosal, dwemer training academy': { 'c:257945:1': { id: 'dagoth odros', stages: [] } },
    'balmora': { 'c:1:1': { id: 'someone', stages: [] } },
  });
  const set = weakenCarriers(ct.scriptCarriers.get(WEAKEN_SCRIPT), (rid) => ct.phaseRefsOf(rid));
  assert.deepEqual([...set].sort(), ["kogoruhn, charma's breath|c:381460:1", 'odrosal, dwemer training academy|c:257945:1']);
  assert.equal(weakenCarriers(undefined, () => []).size, 0, 'no table: no carriers (nothing weakens him)');
});

test('config: the peer never runs ashvampire (default peerClientScripts), OT3-901\'s list kept', (t) => {
  const cfg = loadConfig(tmpDataDir(t));
  const pats = cfg.sharing.peerClientScripts.map((p) => p.toLowerCase());
  assert.ok(pats.includes('ashvampire'), JSON.stringify(pats));
  for (const p of ['strong*', 'dagothdoordetector', 'endgame']) assert.ok(pats.includes(p), p);
  const out = peerOnlyScriptClasses({ world: [], client: ['ashvampire', 'DagothUrCreature2'], both: [] }, cfg.sharing.peerClientScripts)!;
  assert.deepEqual(out.client, ['ashvampire'], 'the peer gets it as client-class and skips it');
  assert.ok(out.both.includes('DagothUrCreature2'), 'Dagoth Ur\'s own script still runs on the peer');
});

// ------------------------------------------------------------------ the shared Dagoth Ur

function sharedRig(opts: { facts?: Record<string, Record<string, CellFacts>>; holder?: boolean } = {}) {
  const facts = new Map(Object.entries(opts.facts ?? {}));
  let fighters: string[] = [];
  const sent: { cellKey: string; ref: string; w: Weakening }[] = [];
  const timers: (() => void)[] = [];
  const dw = new DeathWeakens({
    carriers: () => CARRIERS,
    facts: (c) => facts.get(c),
    recordOf: (cellKey, refKey) => (cellKey.toLowerCase() === CHAMBER.toLowerCase() && refKey === UR2.key ? 'dagoth_ur_2' : undefined),
    fighters: () => fighters,
    send: (cellKey, ref, w) => { if (opts.holder === false) return false; sent.push({ cellKey, ref: ref.key, w }); return true; },
    schedule: (fn) => { timers.push(fn); return { cancel: () => { const i = timers.indexOf(fn); if (i >= 0) timers.splice(i, 1); } }; },
  });
  return { dw, facts, sent, timers, fight: (...c: string[]) => { fighters = c; } };
}

test('shared: the fighter\'s own kills weaken the one Dagoth Ur; a bystander\'s and a later player\'s do not', () => {
  const r = sharedRig({ facts: { A: slayer(7), B: slayer(0), C: slayer(2) } });
  r.fight('A');
  r.dw.onFought(CHAMBER, UR2);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0]!.w.steps, 7, 'A killed all seven: A\'s Dagoth Ur is down 35 points');
  assert.equal(r.sent[0]!.w.attributes.strength, -35);
  assert.equal(r.sent[0]!.w.dynamic.health, -350);
  // B, who killed none, lands a blow too: the fight runs on the smaller count, so no fighter faces a
  // Dagoth Ur weaker than their own story made him.
  r.fight('A', 'B');
  r.dw.onFought(CHAMBER, UR2);
  assert.equal(r.sent.at(-1)!.w.steps, 0);
  assert.equal(r.sent.at(-1)!.w.attributes.strength, 0, 'the points are given back (an absolute offset)');
  // The fight lapses (no blow for FIGHT_MS): the timer re-checks; nobody fights -> the record's own.
  r.fight();
  assert.equal(r.timers.length, 1, 'one lapse check, re-armed by every report');
  r.timers.shift()!();
  assert.equal(r.sent.at(-1)!.w.steps, 0);
  assert.equal(r.timers.length, 0, 'nobody fighting: forgotten');
  // A later player C with two kills of their own gets exactly two, not A's seven.
  r.fight('C');
  r.dw.onFought(CHAMBER, UR2);
  assert.equal(r.sent.at(-1)!.w.steps, 2);
  r.dw.close();
});

test('shared: the old behaviour (every death anywhere, again after each reset, on the one actor) cannot happen', () => {
  // A kills Dagoth Uthol, the body resets after 2 h, and A cannot kill "him again" for more: one `dead`
  // fact per ref. B killed the reset copy: B's fact, B's count.
  const r = sharedRig({ facts: { A: slayer(1), B: slayer(1) } });
  r.fight('A');
  r.dw.onFought(CHAMBER, UR2);
  r.dw.onFought(CHAMBER, UR2); // a repeat report: the same absolute offset, not another -5
  assert.deepEqual(r.sent.map((s) => s.w.steps), [1, 1]);
  r.fight('A', 'B');
  r.dw.onFought(CHAMBER, UR2);
  assert.equal(r.sent.at(-1)!.w.steps, 1, 'two characters\' kills of the same vampire are not added up');
  r.dw.close();
});

test('shared: only Dagoth Ur\'s shared body; a fork\'s copy and other actors are left alone; no holder sends nothing', () => {
  const r = sharedRig({ facts: { A: slayer(7) } });
  r.fight('A');
  r.dw.onFought(CHAMBER, UR2, 'fk1');
  r.dw.onFought(CHAMBER, { kind: 'ref', index: 5, contentFile: 1, key: 'c:5:1' });
  r.dw.onFought('Balmora', UR2);
  assert.equal(r.sent.length, 0);
  const n = sharedRig({ facts: { A: slayer(7) }, holder: false });
  n.fight('A');
  n.dw.onFought(CHAMBER, UR2);
  assert.equal(n.sent.length, 0);
  n.dw.close();
  r.dw.close();
});

// ------------------------------------------------------------------ a fork's copy (dagoth_ur_1)

test('fork: dagoth_ur_1\'s copy is stood up with the fork members\' (smallest) count, attributes only', () => {
  const facts = new Map<string, Record<string, CellFacts>>([['A', slayer(4)], ['P', slayer(6)]]);
  const dw = new DeathWeakens({ carriers: () => CARRIERS, facts: (c) => facts.get(c), recordOf: () => undefined,
    fighters: () => [], send: () => true });
  assert.deepEqual(dw.forVariant('Dagoth_Ur_1', ['A']), { steps: 4, attributes: { strength: -20, willpower: -20, speed: -20 }, dynamic: {} });
  assert.equal(dw.forVariant('dagoth_ur_1', ['A', 'P'])?.steps, 4, 'a party fork runs on the smaller count');
  assert.equal(dw.forVariant('dagoth_ur_1', ['nobody']), undefined, 'no kills: the record\'s own stats, nothing on the row');
  assert.equal(dw.forVariant('fargoth', ['A']), undefined, 'not a target');
  assert.equal(dw.forVariant(undefined, ['A']), undefined);
});

test('fork: the weakening rides the variant request and the peer\'s variant row', () => {
  const CELL = 'Dagoth Ur, Facility Cavern', UR1 = 'c:258093:1';
  const facts = new Map<string, Record<string, CellFacts>>([['A', slayer(3)]]);
  const players = new Map<number, ForkPlayer>([[2, { id: 2, charId: 'A', cellKey: CELL }]]);
  const asked: { recordId?: string; members: readonly string[] }[] = [];
  const reqs: { weaken?: VariantWeaken }[] = [];
  const keyOf = (c: string) => peerKeyOf(facts.get(c)?.[CELL]);
  const dw = new DeathWeakens({ carriers: () => CARRIERS, facts: (c) => facts.get(c), recordOf: () => undefined, fighters: () => [], send: () => true });
  const deps: ForkDeps = {
    player: (id) => players.get(id), online: () => players.values(),
    facts: (c, cell) => facts.get(c)?.[cell], allFacts: (c) => facts.get(c),
    writeFacts: (cs, cell, ref, fact) => {
      for (const c of cs) { const all = facts.get(c) ?? {}; const cf = { ...(all[cell] ?? {}) }; if (fact) cf[ref] = fact; else delete cf[ref]; all[cell] = cf; facts.set(c, all); }
      return true;
    },
    keyOf, wantedKeyOf: keyOf,
    requestVariant: (_c, _r, _p, o) => { reqs.push(o); return { ok: true }; },
    retireVariant: () => true, variantState: () => 'live',
    isStory: () => false, licensed: () => false,
    weaken: (rid, members) => { asked.push({ ...(rid ? { recordId: rid } : {}), members }); return dw.forVariant(rid, members); },
  };
  const forks = new PhaseForks(deps);
  assert.equal(forks.request({ cellKey: CELL, refKey: UR1, recordId: 'dagoth_ur_1', playerId: 2, blow: true }), 'forked');
  assert.deepEqual(asked, [{ recordId: 'dagoth_ur_1', members: ['A'] }]);
  assert.equal(reqs[0]!.weaken?.steps, 3);
  assert.equal(reqs[0]!.weaken?.attributes.strength, -15);
  // The registry keeps it and the peer's row carries it (a restarted peer stands the copy up the same).
  const reg = new VariantRegistry();
  reg.request(CELL, UR1, 'K', { combat: 2, weaken: reqs[0]!.weaken! });
  const body: Record<string, unknown> = {};
  withPeerVariants(body, reg.inCell(CELL), ['K']);
  const rows = body['variants'] as { ref: string; weaken?: VariantWeaken }[];
  assert.deepEqual(rows[0]!.weaken, { steps: 3, attributes: { strength: -15, willpower: -15, speed: -15 } });
  const plain = new VariantRegistry();
  plain.request(CELL, UR1, 'K', { combat: 2 });
  const b2: Record<string, unknown> = {};
  withPeerVariants(b2, plain.inCell(CELL), ['K']);
  assert.equal((b2['variants'] as { weaken?: unknown }[])[0]!.weaken, undefined, 'any other copy\'s row is unchanged');
});

// ------------------------------------------------------------------ a client's copy of the script

test('script orders: a client\'s ashvampire order on Dagoth Ur is dropped (server_computed), others pass', async () => {
  const sent: { name: string; body: Record<string, JsLike> }[] = [];
  const peer = { id: 1, name: 'simpeer', charId: '', cellKey: CHAMBER, system: true,
    peer: { sendEvent: (name: string, body: Record<string, JsLike>) => { sent.push({ name, body }); } } } as unknown as Player;
  const a = { id: 7, name: 'Avis', charId: 'A', cellKey: CHAMBER, peer: { sendEvent: () => {} } } as unknown as Player;
  const players = new Map<number, Player>([[1, peer], [7, a]]);
  const deps: ScriptOrderDeps = {
    holderOf: () => 1, player: (id) => players.get(id), phaseRefused: () => false, claimFollow: async () => 'ok',
    serverComputed: (s) => s.toLowerCase() === WEAKEN_SCRIPT,
  };
  const orders = new ScriptOrders(deps);
  const order = (script: string) => ({ kind: 'stat', cellKey: CHAMBER, ref: UR2, args: { op: 'mod', stat: 'health', value: -50, order: true }, script });
  assert.equal(await orders.handle(a, order('AshVampire')), 'server_computed');
  assert.equal(sent.length, 0, 'nothing reached the shared Dagoth Ur');
  assert.equal(await orders.handle(a, order('someotherscript')), 'forwarded');
  orders.close();
});

// ------------------------------------------------------------------ wired

test('wired: the peer\'s ActorFought on the shared Dagoth Ur sends the holder his fighters\' weakening, from their own facts', async (t) => {
  const dir = tmpDir('ot3-900-', t);
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    ashvampire: { run: 'client', why: ['reads-player'], attachedTo: ['dagoth uthol', 'dagoth odros'], analysis: { onDeath: true } },
  }));
  // Scanner keys (Morrowind.esm = file 0); the wire's are file 1 (helpers MANIFEST: builtin first).
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({
    '0,0': { 'c:262014:0': { id: 'dagoth_ur_2', ops: ['kill'], stages: [] } },
    "kogoruhn, charma's breath": { 'c:381460:0': { id: 'dagoth uthol', ops: ['kill'], stages: [] } },
    'odrosal, dwemer training academy': { 'c:257945:0': { id: 'dagoth odros', ops: ['kill'], stages: [] } },
  }));
  const PASS = 'peer-secret';
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const join2 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  const a = await join2('Avis');
  const charA = server.roster.get(a.playerId!)!.charId;
  // A killed both vampires (their dead facts, as a storied shared death files them), plus a fact
  // that is no kill and a dead fact on something else.
  server.playerStore.update(charA, (doc) => {
    doc.facts = { "Kogoruhn, Charma's Breath": { 'c:381460:1': { t: 'dead' } }, 'Odrosal, Dwemer Training Academy': { 'c:257945:1': { t: 'dead' } },
      'Balmora': { 'c:1:1': { t: 'dead' } } };
  });
  const UREF = { __refnum: { index: 262014, contentFile: 1 } };
  const weakenOf = (by?: number) => (v: unknown) => (v as { kind?: string }).kind === 'weaken'
    && (by === undefined || (v as { args: { steps: number } }).args.steps === by);
  peer.sendEvent('ActorFought', { ref: UREF, cellKey: '0,0', by: a.playerId! });
  const got = (await peer.waitEvent('ScriptOrder', weakenOf())).value as { args: Weakening; by?: number; script?: string; ref: unknown };
  assert.equal(got.args.steps, 2, 'A\'s two vampires');
  assert.deepEqual(got.args.attributes, { strength: -10, willpower: -10, speed: -10 });
  assert.deepEqual(got.args.dynamic, { health: -100, fatigue: -100, magicka: -500 });
  assert.equal(got.by, undefined, 'the server\'s order: no player issued it');
  assert.equal(got.script, WEAKEN_SCRIPT);
  assert.deepEqual(got.ref, UREF);
  // B, who killed none, lands a blow: the one Dagoth Ur goes back to the record's own.
  const b = await join2('Brannoc');
  peer.sendEvent('ActorFought', { ref: UREF, cellKey: '0,0', by: b.playerId! });
  const back = (await peer.waitEvent('ScriptOrder', weakenOf(0))).value as { args: Weakening };
  assert.deepEqual(back.args.attributes, { strength: 0, willpower: 0, speed: 0 });
  // Another actor fought in the cell is nobody's weakening.
  const n = peer.inbox.events.filter((e) => e.name === 'ScriptOrder').length;
  peer.sendEvent('ActorFought', { ref: { __refnum: { index: 4242, contentFile: 1 } }, cellKey: '0,0', by: a.playerId! });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder').length, n);
});
