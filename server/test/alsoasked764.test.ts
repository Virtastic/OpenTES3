// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2004 (finding 764): the server makes a script's journal-gated Enable itself (OT3-681), and it
// did so for every script whose enclosing ifs NAME a stage, whatever else the script asks. Both
// smugglers' partners stood at the fort, all three of Carnius's guards, and Gavis Velas's daedra
// before his three seconds were up. Now only when the journal is all the script asks; the rest is
// left to the character's own engine, which reports it (OT3-723).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs, journalHolds } from '../src/phase/stageenable';
import { TestClient, tmpDataDir } from './helpers';

type Cond = { quest?: string; cmp?: string; value?: number; text?: string; global?: string };
type Eff = { op: string; ref: string | null; line: number; when: Cond[]; also?: Cond[]; stages: { quest: string; index: number }[] };
const scanner = await import(new URL('../tools/scan-quests.mjs', import.meta.url).href) as {
  parseScript(text: string): { effects: Eff[] };
  scan(files: string[]): { refEffects: { stages: Record<string, Row[]>; unattributed: Row[] } };
};
type Row = { op: string; target: string; site: string; when?: Cond[]; also?: Cond[] };
const enables = (text: string) => scanner.parseScript(text).effects.filter((e) => e.op === 'enable');
const said = (c: Cond) => (c.text !== undefined ? c.text : `${c.quest ?? `global ${c.global}`} ${c.cmp} ${c.value}`);
const alsoOf = (text: string) => enables(text).map((e) => (e.also ?? []).map(said));

test('the scanner names what a script asks beside its stage', () => {
  // a choice (a global), an hour, a distance; a script's own "only once" and "am I hidden" are no question
  assert.deepEqual(alsoOf(`Begin a
short doOnce
if ( doOnce == 0 )
  if ( GetJournalIndex Q >= 10 )
    if ( GetDistance Player <= 1028 )
      if ( chosen > 0 )
        "ann"->Enable
      elseif ( other > 0 )
        "bob"->Enable
      endif
    endif
  endif
endif
if ( GetJournalIndex Q >= 10 )
  if ( GetDisabled == 1 )
    if ( doOnce == 0 )
      "cid"->Enable
    endif
  endif
endif
End a`), [['GetDistance Player <= 1028', 'global chosen gt 0'], ['GetDistance Player <= 1028', 'global chosen le 0', 'global other gt 0'], []]);
  // a timer of its own, and a state only an activation sets
  assert.deepEqual(alsoOf(`Begin b
float timer
short talk
if ( OnActivate == 1 )
  set talk to 1
endif
if ( GetJournalIndex Q == 20 )
  if ( timer >= 3 )
    "daedra"->Enable
  endif
  if ( talk == 1 )
    "chair"->Enable
  endif
endif
End b`), [['timer ge 3'], ['talk eq 1']]);
});

test('a journal test left by an else, or by an earlier return, belongs to the gate', () => {
  assert.deepEqual(alsoOf(`Begin a
if ( GetJournalIndex Q >= 80 )
  if ( GetJournalIndex Q < 100 )
    Disable
  else
    Enable
  endif
endif
End a`), [['q ge 100']]);
  assert.deepEqual(alsoOf(`Begin b
if ( MenuMode == 1 )
  return
endif
if ( GetJournalIndex Q >= 70 )
  return
endif
if ( GetJournalIndex Q > 0 )
  Enable
endif
End b`), [['q lt 70']]);
});

test('a script that waits on its own first frame asks nothing more', () => {
  assert.deepEqual(alsoOf(`Begin reports
short doOnce
if ( doOnce > 1 )
  return
endif
if ( doOnce == 1 )
  if ( GetJournalIndex Q > 0 )
    set doOnce to 2
    Enable
  endif
  return
endif
if ( doOnce == 0 )
  set doOnce to 1
  Disable
endif
End reports`), [[]]);
});

// ------------------------------------------------------------------ the server's rule

const FORT = '-22,17';
const PARTNERS = `Begin goneScript
short doOnce
if ( doOnce == 0 )
  if ( GetJournalIndex Smug >= 93 )
    if ( chosenA > 0 )
      "gaea"->Enable
    elseif ( chosenB > 0 )
      "saenus"->Enable
    endif
    "wall"->Enable
    set doOnce to 1
  endif
endif
End goneScript`;
const REFS = { [FORT]: { 'c:1:0': { id: 'gaea', ops: ['enable'], stages: ['smug:93'] }, 'c:2:0': { id: 'saenus', ops: ['enable'], stages: ['smug:93'] },
  'c:3:0': { id: 'wall', ops: ['enable'], stages: ['smug:93'] } } };
const tableOf = (script: string, text: string) => ({ stages: { 'smug:93': enables(text).map((e) => ({ op: 'enable', target: e.ref, source: `script:${script}`,
  site: `script:${script}:${e.line}`, when: e.when, ...(e.also ? { also: e.also } : {}) })) } });

test('pure: only what the journal alone decides is derived', () => {
  const t = buildEffectTables(tableOf('gonescript', PARTNERS) as never);
  const refsById = (id: string) => Object.entries(REFS[FORT]!).filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey: FORT, refKey, stages: r.stages }));
  assert.deepEqual(gatedEnableRefs(t, refsById, () => true, 'smug', { smug: 93 }).map((r) => r.target), ['wall']);
});

test('wired: at the stage nobody\'s partner stands; the one the player chose does when their game shows them, for them alone', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(tableOf('gonescript', PARTNERS)));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({ gonescript: { run: 'client', attachedTo: ['marker'] } }));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ smug: { stages: [30, 35, 93, 100] } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { server: { password: 'pw-764' } } as never });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'pw-764');
  t.after(() => peer.close());
  const ref = (index: number) => ({ __refnum: { index, contentFile: 1 } });
  const base = () => (server.world as unknown as { cells: { getCached(k: string): { enabled?: Record<string, boolean> } | undefined } }).cells.getCached(FORT)?.enabled ?? {};
  for (const i of [1, 2, 3]) peer.sendEvent('ObjectEnabled', { ref: ref(i), cellKey: FORT, enabled: false, script: 'Startup' });
  await peer.waitUntil(() => Object.keys(base()).length === 3, 'the world holds them hidden');
  const join1 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name), `${name} arrived`);
    return { c, facts: () => server.world.viewerFacts?.(server.roster.inWorld().find((p) => p.name === name)!.charId, FORT) ?? {} };
  };
  const ann = await join1('Ann'), bob = await join1('Bob');
  for (const p of [ann, bob]) p.c.sendEvent('JournalEntry', { questId: 'Smug', index: 93 });
  const until = async (pred: () => boolean, what: string) => { for (let i = 0; i < 500 && !pred(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(pred(), what); };
  await until(() => ann.facts()['c:3:1'] !== undefined && bob.facts()['c:3:1'] !== undefined, 'the wall is the stage\'s alone');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(Object.keys(ann.facts()), ['c:3:1'], 'neither partner yet');
  ann.c.sendEvent('ObjectEnabled', { ref: ref(1), cellKey: FORT, enabled: true, script: 'gonescript' });
  bob.c.sendEvent('ObjectEnabled', { ref: ref(2), cellKey: FORT, enabled: true, script: 'gonescript' });
  await until(() => ann.facts()['c:1:1'] !== undefined && bob.facts()['c:2:1'] !== undefined, 'each their own partner');
  assert.deepEqual(Object.keys(ann.facts()).sort(), ['c:1:1', 'c:3:1']);
  assert.deepEqual(Object.keys(bob.facts()).sort(), ['c:2:1', 'c:3:1']);
});

// ------------------------------------------------------------------ retail

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d) => d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));

// Every ref a retail script shows at a stage AND at something the journal does not say.
const ASKS_MORE = `baladascenturion>centurion_shock_baladas bonescript>dwarven ghost_jeanne_u cariusgonescript>gaea artoria,saenus lusius
colonyalfbrand>alfbrand colonyassassin>baslod colonyaudmund>audmund colonybryngrim>bryngrim colonyequipbag>com_sack_01_colony,com_sack_02_colony
colonygarnas>garnas uvalen colonygratian>gratian caerellius colonyguards>afer flaccus_guard,garnas uvalen_guard,gratian caerellius_guar
colonyormvard>ormvard colonytoralf>toralf colonyvalgeir>valgeir colonywolf_hroldar>bm_wolf_hroldar
daedramephala>balyn omavel-dead,furn_de_p_chair_02_uni2,ingred_bread_01_uni2,misc_com_metal_plate_07_uni2,misc_com_wood_fork_uni2,misc_com_wood_knife_uni2,misc_com_wood_spoon_01_uni2
fortloreboozecarn1script>bm_imperial guard_carn1 fortloreboozecarn2script>bm_imperial guard_carn2 fortloreboozecarn3script>bm_imperial guard_carn3
gavisscript>chimney_smoke_small_velas1,chimney_smoke_small_velas2,chimney_smoke_small_velas3,chimney_smoke_small_velas4,chimney_smoke_small_velas5,chimney_smoke_small_velas6,gavis velas,golden saint_velas1,golden saint_velas2,ogrim titan_velas
glenmorilwitchcave>glenmoril_witch_cave iciclescript>contain_bm_fakerock_2 jastaloutside>bereditte jastal_out jastalthirsk>bereditte jastal
stonebeastsscript>act_bm_beast_parts stoneearthscript>act_bm_earth_parts stonesunscript>act_bm_sun_parts stonetreesscript>act_bm_tree_parts
stonewaterscript>act_bm_water_parts stonewindscript>act_bm_wind_parts svenjathirsk>svenja snow-song thormooroutside>thormoor_out
thormoorthirsk>thormoor_thirsk werechange2script>bm_ex_karstaag_dooropen werechangescript>bm_ex_karstaag_dooropen`;
const listed = new Set(ASKS_MORE.split(/\s(?=[a-z0-9_]+>)/).flatMap((e) => { const [s, l] = e.trim().split('>'); return l!.split(',').map((x) => `${s}>${x.trim()}`); }));

test('retail: every actor and object a script shows for more than a stage is left to the player\'s own game', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, () => {
  const raw = scanner.scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f))).refEffects;
  // the rule as it was: the marks gone
  const strip = (l: Row[]) => l.map(({ also: _, ...e }) => e);
  const before = buildEffectTables({ stages: Object.fromEntries(Object.entries(raw.stages).map(([k, l]) => [k, strip(l)])), unattributed: strip(raw.unattributed) } as never);
  const now = buildEffectTables(raw as never);
  const names = (t: typeof now) => new Set([...t.gatedEnables.values()].flat().map((g) => `${g.script}>${g.target}`));
  const was = names(before), is = names(now);
  assert.deepEqual([...was].filter((x) => !is.has(x) && !listed.has(x)), [], 'left to the client, but not on the list');
  assert.deepEqual([...listed].filter((x) => !was.has(x)), [], 'on the list, but no script shows it at a stage');
  // Finding 2587: six of them are the server's once the journal is PAST that stage (their script never shows them there); at the stage itself none is.
  const past = ['alfbrand', 'audmund', 'bryngrim', 'ormvard', 'toralf', 'valgeir'];
  assert.deepEqual([...listed].filter((x) => is.has(x)).sort(), past.map((x) => `colony${x}>${x}`), 'still derived from the journal alone');
  for (const x of ['ajirareports>bk_ajira1', 'fortenablescript>act_bm_well_02', 'colonyuryn>uryn maren', 'skaalwere1script>bm_werewolf_skaal1a3', 'barassscript>light_bar1_unique']) {
    assert.ok(is.has(x), `${x} is the journal's alone and stays the server's`);
  }
  // the journal's own half: Alusannah is away from 80 to 99, J'Saddha from 70 on
  const gate = (q: string, target: string, at: number) => (now.gatedEnables.get(q) ?? []).some((g) => g.target === target && journalHolds(g.when, { [q]: at }));
  for (const who of past) assert.deepEqual([0, 5, 10, 20].map((i) => gate('co_13a', who, i)), [false, false, false, true], `${who} waits for the evening`);
  assert.deepEqual([80, 85, 90, 100].map((i) => gate('tr_assassins', 'alusannah', i)), [false, false, false, true]);
  assert.deepEqual([10, 60, 70, 90].map((i) => gate('hh_twinlamps1', 'j_saddha', i)), [true, true, false, false]);
});
