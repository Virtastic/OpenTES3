// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-607: THE SIM PEER DOES NOT TOGGLE A QUEST REF FROM ITS OWN COPY OF A SELF-GATING SCRIPT.
//
// s223 (sweeps 4 and 5): A and B stand in Vivec, Telvanni Underworks on EB_Pest 20, their own
// engines show the ten rats, and every hit A sends is answered on the peer with "hp=0 dead=true"
// (sweep 4) or "dropped: body disabled" (sweep 5): the peer's rats are disabled. With [sharing]
// scriptClasses off the peer runs the rats' eb_pestScript against its dummy player (journal 0):
// "if GetJournalIndex EB_Pest < 20: Disable". The server drops the peer's report of that
// (peerUnattributedPhase), corrects the copy once in 30 s, and the script disables it again the
// next frame. The first fix skipped the toggle only while the ref carried a phase tag; the replay
// below shows why that did not hold: at EB_Pest 20 both characters' `disabled` facts clear, no
// overlay names the rats, and the peer's view of the cell carries no tag at all.
//
// The fix: the server names the scripts that toggle their own object (the scan's implicit
// enable/disable) to the peer as ScriptClasses `selfGates`; the peer's engine skips their
// implicit Enable/Disable (mwscript/miscextensions.cpp, covered by the Lua runner's source checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs, missedGatedEnables } from '../src/phase/stageenable';
import { peerOnlyScriptClasses } from '../src/core/content-table';
import { PhaseCapture, type CaptureEvent } from '../src/phase/capture';
import { peerPhaseView, BASE_PHASE, type PhaseOverlay } from '../src/phase/peertags';
import type { CellFacts, Fact } from '../src/phase/facts';
import { Quests } from '../src/core/quests';
import type { Player } from '../src/core/players';

const CELL = 'vivec, telvanni underworks';
const RAT = 'c:440500:0';

// Rows as server/tools/scan-quests.mjs writes them (phase-ref-effects.json).
const EFFECTS = {
  stages: {
    'eb_pest:20': [
      { op: 'enable', cmd: 'enable', args: [], source: 'script:eb_pestscript', site: 'script:eb_pestscript:15', implicit: true, target: 'rat_telvanni_unique' },
      // A dialogue result's Enable of a named ref: not a script toggling itself.
      { op: 'enable', cmd: 'enable', args: [], source: 'info:rat infestation:1', site: 'info:rat infestation:1:3', target: 'rat_telvanni_unique' },
      // An explicit x->Enable from a script (OT3-665: listed as the pair controller|some_npc).
      { op: 'enable', cmd: 'enable', args: [], source: 'script:controller', site: 'script:controller:4', target: 'some_npc' },
      // A script started on an object: the id is the script that executes the line (`via`).
      { op: 'disable', cmd: 'disable', args: [], source: 'script:starter', via: ['Started_One'], site: 'script:Started_One:7', implicit: true, target: 'crate_x' },
      // An implicit AddItem is not a toggle.
      { op: 'additem', cmd: 'additem', args: ['gold_001', '5'], source: 'script:giver', site: 'script:giver:2', implicit: true, target: 'npc_y' },
    ],
  },
  unattributed: [
    { op: 'disable', cmd: 'disable', args: [], source: 'script:eb_pestscript', site: 'script:eb_pestscript:19', implicit: true, target: 'rat_telvanni_unique' },
    // The scan could not place the object: its refs are not phase refs, the toggle stays the world's.
    { op: 'disable', cmd: 'disable', args: [], source: 'script:nowhere', site: 'script:nowhere:3', implicit: true, target: 'never_placed', unresolved: 'not-placed' },
    { op: 'disable', cmd: 'disable', args: [], source: 'script:noobject', site: 'script:noobject:3', implicit: true, target: null, unresolved: 'script-no-object' },
    { op: 'disable', cmd: 'disable', args: [], source: 'script:worldtimer', site: 'script:worldtimer:9', implicit: true, target: 'gate_z' },
    { op: 'disable', cmd: 'disable', args: [], source: 'script:strong1', site: 'script:strong1:5', implicit: true, target: 'wall_1' },
    // OT3-665: explicit toggles of another ref by name.
    { op: 'disable', cmd: 'disable', args: [], source: 'script:controller', site: 'script:controller:9', target: 'Some_NPC' },
    { op: 'disable', cmd: 'disable', args: [], source: 'script:controller', site: 'script:controller:11', target: 'lost_ref', unresolved: 'not-placed' },
    { op: 'enable', cmd: 'enable', args: [], source: 'script:worldtimer', site: 'script:worldtimer:12', target: 'gate_z' },
    { op: 'additem', cmd: 'additem', args: ['gold_001', '1'], source: 'script:controller', site: 'script:controller:13', target: 'some_npc' },
  ],
};

test('the scan\'s implicit enable/disable names the scripts that toggle their own object', () => {
  const t = buildEffectTables(EFFECTS);
  assert.deepEqual([...t.selfToggles].sort(), ['eb_pestscript', 'started_one', 'strong1', 'worldtimer']);
  assert.equal(buildEffectTables({ stages: {} }).selfToggles.size, 0);
  // The op|target index is unchanged by it.
  assert.equal(t.byOpTarget.get('enable|rat_telvanni_unique')?.length, 2);
  assert.equal(t.byOpTarget.get('disable|never_placed')?.length, 1);
});

// OT3-665: a script's explicit "x"->Enable/Disable of a phase ref, keyed by the pair.
test('OT3-665: the scan\'s explicit toggles of a placed ref are listed as script|target pairs', () => {
  const t = buildEffectTables(EFFECTS);
  assert.deepEqual([...t.refToggles].sort(), ['controller|some_npc', 'worldtimer|gate_z'],
    'not a dialogue result (info:), not an unresolved target, not an implicit toggle, not an AddItem; lowercased');
  const table = { world: ['worldtimer', 'lookout'], client: ['eb_pestscript', 'controller', 'strong1'], both: ['Started_One'] };
  const out = peerOnlyScriptClasses(table, ['strong*'], t.selfToggles, t.refToggles)!;
  assert.deepEqual(out.refGates, ['controller|some_npc'], 'a world-class script\'s toggle is the world\'s');
  assert.deepEqual(peerOnlyScriptClasses(table, ['controller'], undefined, t.refToggles)?.refGates, undefined,
    'a script the peer skips whole needs no gate');
  const alone = peerOnlyScriptClasses(table, [], undefined, t.refToggles)!;
  assert.deepEqual(alone.refGates, ['controller|some_npc'], 'the pairs alone still make a table');
  assert.equal(peerOnlyScriptClasses(table, [], undefined, new Set(['worldtimer|gate_z'])), undefined, 'nothing to say: no table');
});

test('OT3-665: refGates goes to the sim peer only, in the ScriptClasses parts', () => {
  const table = { world: [], client: [], both: ['controller'], refGates: ['controller|some_npc'] };
  const sent: Record<string, unknown>[] = [];
  const mk = (system: boolean) => ({ system, peer: { sendEvent: (_n: string, b: Record<string, unknown>) => sent.push(b) } }) as unknown as Player;
  const q = new Quests({ scriptClasses: () => undefined, peerScriptClasses: () => table } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptClasses(mk(false));
  assert.equal(sent.length, 0);
  q.sendScriptClasses(mk(true));
  assert.deepEqual(sent[0]!['refGates'], ['controller|some_npc']);
  assert.equal('selfGates' in sent[0]!, false);
});

test('the peer\'s table lists them as selfGates: never a world-class script, never one it skips anyway', () => {
  const table = { world: ['worldtimer', 'lookout'], client: ['eb_pestscript', 'strong1', 'main_quest'], both: ['Started_One', 'ambient'] };
  const self = buildEffectTables(EFFECTS).selfToggles;
  const out = peerOnlyScriptClasses(table, ['strong*'], self)!;
  assert.deepEqual(out.selfGates?.slice().sort(), ['Started_One', 'eb_pestscript']);
  assert.deepEqual(out.client, ['strong1'], 'OT3-350 is unchanged');
  assert.ok(out.both.includes('eb_pestscript') && out.both.includes('worldtimer'), 'a self-gating script still RUNS on the peer');
  assert.deepEqual(out.world, []);
  // No pattern configured: the self-gating scripts alone still make a table.
  const only = peerOnlyScriptClasses(table, [], self)!;
  assert.deepEqual(only.client, []);
  assert.deepEqual(only.selfGates?.slice().sort(), ['Started_One', 'eb_pestscript', 'strong1']);
  // Nothing to say: no table at all, as before.
  assert.equal(peerOnlyScriptClasses(table, [], new Set()), undefined);
  assert.equal(peerOnlyScriptClasses(table, [], undefined), undefined);
  assert.equal(peerOnlyScriptClasses(table, ['nomatch'], new Set(['not_in_the_table'])), undefined);
  assert.equal(peerOnlyScriptClasses(undefined, ['strong*'], self), undefined);
  assert.equal(peerOnlyScriptClasses(table, ['strong*'])!.selfGates, undefined, 'no list from the tables: the key is absent');
});

test('selfGates goes to the sim peer only, in the ScriptClasses parts', () => {
  const table = { world: [], client: ['strong1'], both: ['eb_pestscript', 'lookout'], selfGates: ['eb_pestscript'] };
  const sent: { who: string; body: Record<string, unknown> }[] = [];
  const mk = (who: string, system: boolean) => ({ system, peer: { sendEvent: (_n: string, b: Record<string, unknown>) => sent.push({ who, body: b }) } }) as unknown as Player;
  const q = new Quests({ scriptClasses: () => undefined, peerScriptClasses: () => table } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptClasses(mk('human', false));
  assert.equal(sent.length, 0, 'a client gets no table with the class split off: its own script copy toggles its own view');
  q.sendScriptClasses(mk('peer', true));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.body.selfGates, ['eb_pestscript']);
  assert.deepEqual(sent[0]!.body.both, ['eb_pestscript', 'lookout']);
  // A table without the list carries no such key (an engine that does not know it is unaffected).
  sent.length = 0;
  new Quests({ scriptClasses: () => undefined, peerScriptClasses: () => ({ world: [], client: ['strong1'], both: [] }) } as unknown as ConstructorParameters<typeof Quests>[0])
    .sendScriptClasses(mk('peer', true));
  assert.equal('selfGates' in sent[0]!.body, false);
});

// The server half of s223, replayed through PhaseCapture and the peer's phase view.
test('s223: at EB_Pest 20 nothing tags the rats on the peer, and the peer\'s own Disable is dropped', () => {
  const facts: Record<string, CellFacts> = { a: {}, b: {} };
  const corrected: { on: boolean; baseOn: boolean | undefined }[] = [];
  const cap = new PhaseCapture({
    isPhaseRef: (cellKey, refKey) => cellKey === CELL && refKey === RAT,
    facts: (charId) => facts[charId],
    writeFacts: (chars, _cell, refKey, fact: Fact | undefined) => {
      for (const c of chars) { if (fact) facts[c]![refKey] = fact; else delete facts[c]![refKey]; }
      return true;
    },
    peerUnattributed: () => 'drop', // [sharing] peerUnattributedPhase default; eb_pestScript is client-class
    correctPeer: (_id, _cell, _ref, on, baseOn) => corrected.push({ on, baseOn }),
  });
  const human = (charId: string, id: number, on: boolean): CaptureEvent => ({
    kind: on ? 'enable' : 'disable', origin: 'object', cellKey: CELL, refKey: RAT, args: {}, causerCharId: charId, fromId: id, system: false, script: 'eb_pestScript',
  });
  const peer = (on: boolean): CaptureEvent => ({
    kind: on ? 'enable' : 'disable', origin: 'object', cellKey: CELL, refKey: RAT, args: {}, fromId: 1, system: true, script: 'eb_pestScript',
  });
  const overlays = (): Record<string, PhaseOverlay> | undefined => {
    const out: Record<string, PhaseOverlay> = {};
    for (const [c, f] of Object.entries(facts)) {
      const off = Object.keys(f).filter((k) => f[k]!.t === 'disabled');
      const on = Object.keys(f).filter((k) => f[k]!.t === 'enabled');
      if (off.length + on.length > 0) out[`k-${c}`] = { ...(on.length ? { enabled: on } : {}), ...(off.length ? { disabled: off } : {}) };
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  // Both arrive on EB_Pest 0: each client's own eb_pestScript disables the rat for that character.
  assert.equal(cap.capture(human('a', 2, false)), 'captured');
  assert.equal(cap.capture(human('b', 3, false)), 'captured');
  assert.deepEqual(facts.a, { [RAT]: { t: 'disabled' } });
  // The base has it (content default): tagged for the base phase only, standing on the peer.
  let view = peerPhaseView({ enabled: [], disabled: [] }, overlays())!;
  assert.deepEqual(view.phaseRefs[RAT], [BASE_PHASE]);
  assert.ok(view.enabled.includes(RAT));

  // EB_Pest 20 on both: each client's script enables it, which clears the fact (back to the base).
  assert.equal(cap.capture(human('a', 2, true)), 'captured');
  assert.equal(cap.capture(human('b', 3, true)), 'captured');
  assert.deepEqual(facts, { a: {}, b: {} });
  view = peerPhaseView({ enabled: [], disabled: [] }, overlays())!;
  assert.equal(view, undefined, 'no overlay, no phaseRefs: the peer clears every tag in the cell (objects.lua applyPhaseRefs)');

  // 3 s later (outside the dedupe window) the peer's copy of the script, journal 0, disables it.
  // The world never takes that; the one correction is rate-limited to 30 s in server.ts while the
  // script runs every frame. So the engine must not make the toggle in the first place.
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 10_000;
    assert.equal(cap.capture(peer(false), () => assert.fail('the peer\'s unattributed disable must never reach the shared world')), 'dropped');
  } finally { Date.now = realNow; }
  assert.deepEqual(corrected, [{ on: false, baseOn: undefined }]);
  cap.close();
});

// With a real table set on the box: OMW_TEST_TABLES, or OMW_PHASE_TABLES, as the harness and the image set it.
const TABLES = process.env.OMW_TEST_TABLES ?? process.env.OMW_PHASE_TABLES;
// Only a set scanned from retail Morrowind (it has the rats' script); a fixture set is skipped.
const haveTables = !!TABLES && existsSync(join(TABLES, 'phase-ref-effects.json')) && existsSync(join(TABLES, 'script-classes.json'))
  && /"eb_pestscript"\s*:/i.test(readFileSync(join(TABLES, 'script-classes.json'), 'utf8'));
test('retail tables: eb_pestScript and the other self-gating quest scripts are listed for the peer', { skip: haveTables ? false : 'no retail table set in OMW_TEST_TABLES' }, () => {
  const effects = JSON.parse(readFileSync(join(TABLES!, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
  const classes = JSON.parse(readFileSync(join(TABLES!, 'script-classes.json'), 'utf8')) as Record<string, { run?: string }>;
  const table = { world: [] as string[], client: [] as string[], both: [] as string[] };
  for (const [id, row] of Object.entries(classes)) if (row.run === 'world' || row.run === 'client' || row.run === 'both') table[row.run].push(id.toLowerCase());
  const out = peerOnlyScriptClasses(table, ['strong*'], buildEffectTables(effects).selfToggles)!;
  const gates = new Set(out.selfGates);
  assert.ok(gates.has('eb_pestscript'), 'the Underworks rats\' script');
  assert.ok(gates.size >= 100, `expected the 230 self-gating quest scripts, got ${gates.size}`);
  const world = new Set(table.world);
  for (const id of gates) {
    assert.ok(!world.has(id), `${id} is world-class: its toggle is the world's`);
    assert.ok(!id.startsWith('strong'), `${id} is already skipped whole by the peer`);
  }
});

test('OT3-665 retail tables: 73 quest scripts toggle another phase ref by name; none world-class goes to the peer', { skip: haveTables ? false : 'no retail table set in OMW_TEST_TABLES' }, () => {
  const effects = JSON.parse(readFileSync(join(TABLES!, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
  const classes = JSON.parse(readFileSync(join(TABLES!, 'script-classes.json'), 'utf8')) as Record<string, { run?: string }>;
  const table = { world: [] as string[], client: [] as string[], both: [] as string[] };
  for (const [id, row] of Object.entries(classes)) if (row.run === 'world' || row.run === 'client' || row.run === 'both') table[row.run].push(id.toLowerCase());
  const t = buildEffectTables(effects);
  const out = peerOnlyScriptClasses(table, ['strong*'], t.selfToggles, t.refToggles)!;
  const scripts = new Set((out.refGates ?? []).map((k) => k.slice(0, k.indexOf('|'))));
  assert.ok(scripts.size >= 50, `expected about 73 scripts with explicit toggles, got ${scripts.size}`);
  const world = new Set(table.world);
  for (const s of scripts) assert.ok(!world.has(s) && !s.startsWith('strong'), `${s} must not be gated on the peer`);
});

// OT3-741 (s726, sweep of 1d545cd5): the world's new-game scripts are never gated. BMStartUpScript
// is client-class and toggles phase refs by name ("< 85": bm_hircine2 and the three aspects), so
// OT3-665 listed its pairs and the peer's run of it (OT3-543, the world's defaults) disabled
// nothing: the aspects (fight 100) stood in the Huntsman's Hall and killed both players.
test('OT3-741: a world new-game script\'s toggles are never refGates (Startup, MarkTRStartScript, BMStartUpScript)', () => {
  const t = buildEffectTables({ stages: {}, unattributed: [
    { op: 'disable', source: 'script:bmstartupscript', site: 'script:bmstartupscript:60', target: 'bm_hircine2' },
    { op: 'disable', source: 'script:Startup', site: 'script:startup:12', target: 'dagoth gares' },
    { op: 'disable', source: 'script:marktrstartscript', site: 'script:marktrstartscript:3', target: 'shrine cleanse' },
    { op: 'enable', source: 'script:controller', site: 'script:controller:9', target: 'some_npc' },
  ] });
  assert.ok(t.refToggles.has('bmstartupscript|bm_hircine2'), 'the scan still lists the pair');
  const table = { world: [], client: ['BMStartUpScript', 'Startup', 'controller'], both: ['MarkTRStartScript'] };
  assert.deepEqual(peerOnlyScriptClasses(table, [], undefined, t.refToggles)?.refGates, ['controller|some_npc']);
  assert.equal(peerOnlyScriptClasses(table, [], undefined, new Set(['bmstartupscript|bm_hircine2'])), undefined,
    'only setup pairs: nothing to gate, no table');
});

test('OT3-741 retail tables: BMStartUpScript disables Hircine and his aspects on the peer; hircine2Script\'s own toggles stay gated', { skip: haveTables ? false : 'no retail table set in OMW_TEST_TABLES' }, () => {
  const effects = JSON.parse(readFileSync(join(TABLES!, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
  const classes = JSON.parse(readFileSync(join(TABLES!, 'script-classes.json'), 'utf8')) as Record<string, { run?: string }>;
  const table = { world: [] as string[], client: [] as string[], both: [] as string[] };
  for (const [id, row] of Object.entries(classes)) if (row.run === 'world' || row.run === 'client' || row.run === 'both') table[row.run].push(id.toLowerCase());
  const t = buildEffectTables(effects);
  const gates = new Set(peerOnlyScriptClasses(table, ['strong*'], t.selfToggles, t.refToggles)?.refGates ?? []);
  for (const target of ['bm_hircine2', 'bm_hircine_straspect', 'bm_hircine_spdaspect', 'bm_hircine_huntaspect']) {
    if (!t.refToggles.has(`bmstartupscript|${target}`)) continue; // a table without Bloodmoon
    assert.ok(!gates.has(`bmstartupscript|${target}`), `the peer must run BMStartUpScript's ${target}->Disable`);
  }
  for (const k of gates) assert.ok(!/^(startup|marktrstartscript|bmstartupscript)\|/.test(k), `${k}: a world new-game script is gated`);
  if (t.refToggles.has('hircine2script|bm_hircine_straspect')) assert.ok(gates.has('hircine2script|bm_hircine_straspect'), 'the choice\'s Enable stays per character');
});

// OT3-794 (s723): a script whose implicit Disable runs on a fresh journal (skaalwere1Script: "if
// GetJournalIndex BM_SkaalAttack < 10: Disable") hides its object in a new game. As a selfGate the
// peer skipped that Disable, so its one copy of each Skaal werewolf (six of seven Fight 90) stood
// armed in the village for everyone without a fact. Such a script is listed (baseSelfDisablers)
// and is no selfGate: the peer makes the Disable, the server files it as the base (worldstate.ts).
test('OT3-794: an implicit Disable gated only on journal `lt` is a base self-disable, and not a selfGate', () => {
  const t = buildEffectTables({ stages: {}, unattributed: [
    { op: 'disable', source: 'script:skaalwere1script', site: 'script:skaalwere1script:12', when: [{ quest: 'bm_skaalattack', cmp: 'lt', value: 10 }], implicit: true, target: 'bm_werewolf_skaal1a3' },
    { op: 'enable', source: 'script:skaalwere1script', site: 'script:skaalwere1script:18', implicit: true, target: 'bm_werewolf_skaal1a3' },
    // eb_pestScript's Disable carries no gate in the scan: unchanged (OT3-607's case).
    { op: 'disable', source: 'script:eb_pestscript', site: 'script:eb_pestscript:19', implicit: true, target: 'rat_telvanni_unique' },
    // A gate a fresh journal does not meet, a mixed gate, an `lt 0`, a started script, an explicit target: not listed.
    { op: 'disable', source: 'script:late', site: 'script:late:3', when: [{ quest: 'q', cmp: 'ge', value: 50 }], implicit: true, target: 'x1' },
    { op: 'disable', source: 'script:mixed', site: 'script:mixed:3', when: [{ quest: 'q', cmp: 'lt', value: 10 }, { quest: 'r', cmp: 'eq', value: 5 }], implicit: true, target: 'x2' },
    { op: 'disable', source: 'script:never', site: 'script:never:3', when: [{ quest: 'q', cmp: 'lt', value: 0 }], implicit: true, target: 'x3' },
    { op: 'disable', source: 'script:starter', via: ['started'], site: 'script:started:3', when: [{ quest: 'q', cmp: 'lt', value: 10 }], implicit: true, target: 'x4' },
    { op: 'disable', source: 'script:named', site: 'script:named:3', when: [{ quest: 'q', cmp: 'lt', value: 10 }], target: 'x5' },
  ] });
  assert.deepEqual([...t.baseSelfDisablers], ['skaalwere1script']);
  const table = { world: [], client: ['skaalwere1script', 'eb_pestscript', 'late', 'mixed'], both: [] };
  const out = peerOnlyScriptClasses(table, [], t.selfToggles, undefined, t.baseSelfDisablers)!;
  assert.deepEqual(out.selfGates, ['eb_pestscript', 'late', 'mixed'], 'skaalwere1Script is not a gate; the others are as before');
  assert.ok(peerOnlyScriptClasses(table, [], t.selfToggles)!.selfGates!.includes('skaalwere1script'), 'without the list: the old table');
});

test('OT3-794 retail tables: skaalwere1-6Script are base self-disables and not selfGates; eb_pestScript stays a gate', { skip: haveTables ? false : 'no retail table set in OMW_TEST_TABLES' }, () => {
  const effects = JSON.parse(readFileSync(join(TABLES!, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
  const classes = JSON.parse(readFileSync(join(TABLES!, 'script-classes.json'), 'utf8')) as Record<string, { run?: string }>;
  const table = { world: [] as string[], client: [] as string[], both: [] as string[] };
  for (const [id, row] of Object.entries(classes)) if (row.run === 'world' || row.run === 'client' || row.run === 'both') table[row.run].push(id.toLowerCase());
  const t = buildEffectTables(effects);
  const gates = new Set(peerOnlyScriptClasses(table, ['strong*'], t.selfToggles, t.refToggles, t.baseSelfDisablers)?.selfGates ?? []);
  if (classes['skaalwere1script']) {
    for (let i = 1; i <= 6; i++) {
      assert.ok(t.baseSelfDisablers.has(`skaalwere${i}script`), `skaalwere${i}Script hides its wolf on a fresh journal`);
      assert.ok(!gates.has(`skaalwere${i}script`), `skaalwere${i}Script is not a gate`);
    }
  }
  assert.ok(gates.has('eb_pestscript'), 'the Underworks rats keep OT3-607\'s gate');
  // s717: their objects are hidden in the base even before the peer reports it (worldstate.ts baseOnOf).
  if (classes['almascript']) assert.ok(t.baseSelfDisabled.has('almalexia'), 'almaScript hides Almalexia below TR_MazedBand 90');
  if (classes['skaalwere1script']) assert.ok(t.baseSelfDisabled.has('bm_werewolf_skaal1a3'));
  assert.ok(gates.size >= 100, `the other self-gating scripts are still gates (${gates.size})`);
});

// OT3-794 follow-up (s723 on cd895b59: "sv-a does not see bm_werewolf_skaal1a3"): a character who
// first loads the village at BM_SkaalAttack 10 runs skaalwere1Script's doOnce Enable on a wolf its
// engine still shows, so nothing is reported, and the base (disabled since OT3-794) hid the wolf.
// The Enable is filed as a gated enable under the complement of the Disable's gate (ge 10), on the
// target's one placed ref (its phase-refs row lists no stage), so the stage write derives the fact.
test('OT3-794: a base self-disable\'s own Enable is a gated enable under the complement gate, on its one placed ref', () => {
  const t = buildEffectTables({ stages: {}, unattributed: [
    { op: 'disable', source: 'script:skaalwere1script', site: 'script:skaalwere1script:12', when: [{ quest: 'bm_skaalattack', cmp: 'lt', value: 10 }], implicit: true, target: 'bm_werewolf_skaal1a3' },
    { op: 'enable', source: 'script:skaalwere1script', site: 'script:skaalwere1script:18', implicit: true, target: 'bm_werewolf_skaal1a3' },
    // A self-disable with no Enable of its own, and a two-condition gate: nothing derived.
    { op: 'disable', source: 'script:hideonly', site: 'script:hideonly:3', when: [{ quest: 'q', cmp: 'lt', value: 10 }], implicit: true, target: 'x1' },
    { op: 'disable', source: 'script:twogates', site: 'script:twogates:3', when: [{ quest: 'q', cmp: 'lt', value: 10 }, { quest: 'r', cmp: 'lt', value: 5 }], implicit: true, target: 'x2' },
    { op: 'enable', source: 'script:twogates', site: 'script:twogates:9', implicit: true, target: 'x2' },
  ] });
  const g = t.gatedEnables.get('bm_skaalattack') ?? [];
  assert.equal(g.length, 1);
  assert.deepEqual(g[0], { target: 'bm_werewolf_skaal1a3', stage: 'bm_skaalattack:10', script: 'skaalwere1script', when: [{ quest: 'bm_skaalattack', cmp: 'ge', value: 10 }], selfBase: true });
  assert.equal(t.gatedEnables.get('q'), undefined, 'no Enable of its own / two conditions: nothing derived');
  const refs = (id: string) => (id === 'bm_werewolf_skaal1a3' ? [{ cellKey: '-20,25', refKey: 'c:14628:1', stages: [] as string[] }] : []);
  assert.deepEqual(gatedEnableRefs(t, refs, () => true, 'bm_skaalattack', { bm_skaalattack: 10 }).map((r) => r.refKey), ['c:14628:1'], 'stage 10: the wolf is the character\'s');
  assert.deepEqual(gatedEnableRefs(t, refs, () => true, 'bm_skaalattack', { bm_skaalattack: 5 }), [], 'below 10: not');
  assert.deepEqual(missedGatedEnables(t, refs, () => true, { journal: { BM_SkaalAttack: 20 } }).map((r) => r.refKey), ['c:14628:1'],
    'a join past 10 derives it (the script\'s own gated Disable is not a later take-away)');
  assert.deepEqual(missedGatedEnables(t, refs, () => true, { journal: { BM_SkaalAttack: 20 }, facts: { '-20,25': { 'c:14628:1': { t: 'dead' } } } }), [],
    'a fact on it (it died) is kept');
});

test('OT3-794 retail tables: BM_SkaalAttack 10 derives the seven Skaal werewolves, stage 0 none', { skip: haveTables ? false : 'no retail table set in OMW_TEST_TABLES' }, () => {
  const effects = JSON.parse(readFileSync(join(TABLES!, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
  const prefs = JSON.parse(readFileSync(join(TABLES!, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id: string; stages?: string[] }>>;
  const byId = new Map<string, { cellKey: string; refKey: string; stages: string[] }[]>();
  for (const [cellKey, rows] of Object.entries(prefs)) for (const [refKey, r] of Object.entries(rows)) {
    const a = byId.get(r.id.toLowerCase()) ?? [];
    a.push({ cellKey, refKey, stages: r.stages ?? [] });
    byId.set(r.id.toLowerCase(), a);
  }
  const t = buildEffectTables(effects);
  const refs = (id: string) => byId.get(id) ?? [];
  if (!byId.has('bm_werewolf_skaal1a3')) return; // a table without Bloodmoon
  const got = gatedEnableRefs(t, refs, () => true, 'bm_skaalattack', { bm_skaalattack: 10 }).filter((r) => r.target.startsWith('bm_werewolf_skaal1'));
  assert.equal(got.length, 7, `the seven wolves: ${JSON.stringify(got.map((r) => r.target))}`);
  assert.ok(got.every((r) => r.cellKey === '-20,25' && r.stage === 'bm_skaalattack:10'));
  assert.equal(gatedEnableRefs(t, refs, () => true, 'bm_skaalattack', { bm_skaalattack: 0 }).filter((r) => r.target.startsWith('bm_werewolf_skaal1')).length, 0);
});
