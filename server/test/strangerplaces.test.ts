// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: STRANGERS IN THE BUSIEST PLACES of a new player's first ten hours, of Mournhold and of Solstheim, and at the
// Temple's shrines, on a real server with the retail tables
// (hostileworld.ts). In each place ten strangers, each at another step of its quests, talk to the same people, take the
// same things and kill the same enemies at once, half of them losing their link between steps, while an eleventh, on no
// quest, has killed everybody there first. Judged for each: is the one they need there and free to talk, is the thing
// there for them, does the kill count, does it end as it does for somebody alone in the world, and how long they wait.
// No engine runs here: where people stand, what a script does by itself and how a fight goes are not judged.
//   OMW_MWDATA=<Data Files> [OMW_PLACES_OUT=<file>] ../ci/capped.sh 4 -- node --import tsx --test test/strangerplaces.test.ts
// Needs the retail files (OMW_MWDATA, or the repo's play/mwdata); skipped without.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import { metrics } from '../src/metrics';
import { isChargenCell } from '../src/core/movement';
import { fetched, fresh, meet, play, type Body, type Did, type HPlan, type Played, type PlanStep, type Seam, type Tools } from './hostile';
import { HostileWorld, Soul, differ, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail data (OMW_MWDATA)';
/** How many at once (firsthourfifty.test.ts plays fifty). */
const N = (globalThis as { strangerCount?: number }).strangerCount ?? 10, HOME = 'balmora, guild of fighters';
type J = Record<string, unknown>;
type Ref = { index: number; file: number; key: string; cell: string };
const lc = (s: string | undefined): string => (s ?? '').toLowerCase();

/** The places, and the quests that lead a new player there. */
/** strangercareers.test.ts plays its own list here: then only that, without the shrines and Raven Rock's Carnius. */
const OTHER = (globalThis as { strangerPlaces?: [string, string][] }).strangerPlaces;
const PLACES: [string, string][] = OTHER ?? [
  ['Seyda Neen: Fargoth and his ring', 'ms_fargothring ms_lookout'], ['Seyda Neen: the dead tax man', 'mv_deadtaxman'],
  ['Arrille\'s tradehouse', 'ms_lookout a1_1_findspymaster'], ['Balmora: Caius Cosades', 'a1_1_findspymaster a1_2_antabolisinformant a1_4_muzgobinformant a1_v_vivecinformants'],
  ['Balmora: South Wall, the Thieves Guild', 'tg_diamonds tg_manorkey tg_overduepayments tg_balmoradefenses tg_vintagebrandy'], ['Balmora: Drarayne\'s rats', 'fg_rathunt'],
  ['Shulk egg mine: the poachers', 'fg_egg_poachers'], ['Balmora: the Fighters Guild', 'fg_rathunt fg_egg_poachers fg_telvanni_agents fg_orcbounty'],
  ['Caldera mine: the Telvanni agents', 'fg_telvanni_agents'], ['Balmora: the Mages Guild', 'mg_bcshrooms mg_sabotage mg_flowers mg_bowl mg_stolenreport mg_escortscholar2'],
  ['Arkngthand and Hasphat', 'a1_2_antabolisinformant'], ['Andrano tomb and Sharn gra-Muzgob', 'a1_4_muzgobinformant mg_sharn_necro'],
  ['Vivec: Addhiranirr', 'a1_6_addhiranirrinformant'], ['Vivec: Huleeya', 'a1_7huleeyainformant'], ['Vivec: Mehra Milo', 'a1_10_mehramilo'],
  ['Vivec: the guilds', 'fg_debtstoine fg_khajiitbounty mg_dwarves tg_brotherthief tg_ss_enamor'], ['Ald\'ruhn: Hassour Zainsubani', 'a1_11_zainsubaniinformant ms_hannat'],
  ['Ald\'ruhn: the guilds and the Temple', 'fg_beneranbounty tg_badgandosa tg_aldruhndefenses mg_nchuleftbook tt_hassour tt_falseincarnate'],
  ['Sadrith Mora: Wolverine Hall and Muriel\'s', 'fg_engaerbounty fg_dissaplamine mg_escortscholar1 tg_redorancookbook tg_grandmasterretort tg_sadrithmoradefenses'],
  ['The pilgrimages: from the steward to the seven shrines and back', 'tt_sevengraces tt_puzzlecanal'],
  ['The Temple\'s jobs', 'tt_curingtouch tt_diseasecarrier tt_hairshirt tt_compassion'], ['Ebonheart: the Imperial Cult', 'ic1_marshmerrow ic2_muck ic5_corkbulb ic_8_nord_alms ic15_missing_limeware ic16_haunting'],
  ['Hla Oad: the slave mule', 'mv_slavemule'], ['The road: people who ask for help', 'mv_strayedpilgrim mv_wanderingpilgrim mv_traderabandoned mv_thieftrader mv_recoverwidowmaker mv_paralyzedbarbarian'],
  ['Maar Gan and Urshilaku', 'a2_1_meetsulmatuul a2_1_kurapli_zallay tt_maargan'],
  ['Mournhold: the Royal Palace, the King and his people', 'tr08_hlaalu tr05_people tr06_temple tr07_guard tr09_journalist'],
  ['Mournhold: the Royal Palace, Barenziah', 'tr_assassins tr_champion tr_blade merc_calvus'],
  ['Mournhold: the Temple', 'tr_killgoblins tr_shrinedead tr_mazedband tr_bamz ms_crimsonplague'],
  ['Mournhold: the Temple courtyard', 'ms_natural tr08_hlaalu_berano tr09_gee-pop tr09_granny'],
  ['Mournhold: the Great Bazaar', 'ms_matchmaker ms_performers tr_showpower ms_summoner ms_badpets'],
  ['Fort Frostmoth', 'bm_smugglers bm_morale bm_cariusgone bm_missionary bm_moonsugar'],
  ['Raven Rock: the first houses', 'co_1 co_choice co_2 co_3 co_4'], ['Raven Rock: the mine', 'co_5 co_6 co_7 co_8 co_9'],
  ['Raven Rock: the town', 'co_10 co_11 co_12 co_13 co_estate'],
];

/** What a step is besides the plan's own: an offering at a shrine, a speaker who comes along, or who is told to stop;
 *  `quest`: whose stage it writes, when not the plan's; `loot`: whom they kill for what he carries (the server hands it
 *  to each who killed him); `raises`: the reputation a script gives along with its stage. */
type Step = PlanStep & { shrine?: string; follow?: true; leave?: string; quest?: string; loot?: [string, string]; raises?: number };
/** The shrines: their own scripts run on the page of whoever touches them (shrineKummu, ...). `gift`: what they take. */
const SHRINES: Record<string, { name: string; quest: string; rec: string; cell: string; spell: string; gift?: [string, number]; pos?: [number, number, number] }> = {
  kummu: { name: 'the Fields of Kummu', quest: 'tt_fieldskummu', rec: 'furn_shrine_vivec_cure_02', cell: '1,-5', spell: 'shrine_kummu_sp', gift: ['ingred_muck_01', 10] },
  ghostgate: { name: 'the Ghostgate', quest: 'tt_ghostgate', rec: 'furn_shrine_vivec_cure_03', cell: '2,5', spell: 'shrine_ghostgate_sp', gift: ['misc_soulgem_petty', 1] },
  gnisis: { name: 'the Mask of Vivec in Gnisis', quest: 'tt_maskvivec', rec: 'ac_shrine_gnisis', cell: 'gnisis, temple', spell: 'shrine_gnisis_sp', gift: ['p_cure_common_s', 1] },
  ruddyman: { name: 'the Ruddy Man in Koal Cave', quest: 'tt_ruddyman', rec: 'ac_shrine_koalcave', cell: 'koal cave', spell: 'shrine_koalcave_sp', gift: ['ingred_dreugh_wax_01', 1] },
  palace: { name: 'the Palace of Vivec', quest: 'tt_palacevivec', rec: 'ac_shrine_palace', cell: '4,-14', spell: 'shrine_palace_sp', gift: ['gold_001', 100] },
  stopmoon: { name: 'the Stopped Moon', quest: 'tt_stopmoon', rec: 'ac_shrine_stopmoon', cell: '3,-13', spell: 'shrine_stopmoon_sp', gift: ['p_levitation_s', 1] },
  // It asks for nothing: it reads the 50 that the dremora writes who was given a silver longsword.
  puzzlecanal: { name: 'the Puzzle Canal', quest: 'tt_puzzlecanal', rec: 'ac_shrine_puzzlecanal', cell: 'vivec, puzzle canal, center', spell: 'shrine_puzzle_sp', pos: [5470, 7650, 848] },
};
const KEEPER: Step = { act: 'talk', quest: 'tt_puzzlecanal', stage: 50, npc: 'dremora_ttpc', cell: 'vivec, puzzle canal, center', topic: 'silver longsword', expectInfo: '177882818415072153',
  choices: [{ n: 1, expectInfo: '1123312651276024537' }], seams: [{ k: 'item', id: 'silver longsword', n: 1 }] };
const at = (shrine: string): Step => ({ act: 'shrine', stage: 0, shrine, cell: SHRINES[shrine]!.cell });
/** Quests whose generated plan stops at what only a script or an answer can do: written out by hand, from the dialogue. */
const HAND: Record<string, (steps: Step[]) => Step[]> = {
  tt_sevengraces: ([ask, done]) => [ask!, at('kummu'), at('ghostgate'), at('gnisis'), at('ruddyman'), at('palace'), at('stopmoon'), KEEPER, at('puzzlecanal'), done!],
  tt_puzzlecanal: () => [KEEPER, at('puzzlecanal')],
  ms_summoner: (all) => all.map((s) => (s.stage === 30 ? { ...s, loot: ['gavis velas', 'flamemirror robe'] } : s)), // a robe another quest asks for
  a1_7huleeyainformant: (all) => all.map((s) => (s.stage === 20 ? { ...s, raises: 1 } : s)),
  // The friendly way: rid him of the kagouti and bring him back.
  mv_strayedpilgrim: () => {
    const thoronor = { act: 'talk', npc: 'thoronor', cell: '2,-4', topic: 'my friend' }, edras = { act: 'talk', npc: 'edras oril', cell: '3,-4' };
    return [{ ...thoronor, stage: 20, expectInfo: '16937111981711427434', choices: [{ n: 1, expectInfo: '289536152443426838' }] },
      { ...edras, stage: 25, topic: 'my friend', expectInfo: '288441615265463765', choices: [{ n: 3, expectInfo: '535518496471122057' }] },
      { ...edras, stage: 48, topic: null, expectInfo: '18541253042796410003', seams: [{ k: 'dead', npc: 'kagouti_mating', n: 2 }], follow: true },
      { act: 'script', stage: 90, script: 'edras_oril', npc: 'edras oril', cell: '3,-4', leave: 'thoronor' }, { ...thoronor, stage: 100, expectInfo: '1209127929138019572' }];
  },
  // Both trainers killed: the line about both.
  tr_killgoblins: (all) => [...all.filter((s) => s.stage < 50), { ...all.find((s) => s.stage === 50)!, seams: [{ k: 'dead', npc: 'goblin_warchief1', n: 1 }, { k: 'dead', npc: 'goblin_warchief2', n: 1 }] },
    ...all.filter((s) => s.stage === 57 || s.stage === 58), { ...all.find((s) => s.stage === 100)!, expectInfo: '487528561775030244' }],
};

const forked = new Set<string>(); // the peaceful ones with the Respawn flag a quest speaks to
let world: HostileWorld, tools: Tools, plans: HPlan[] = [], fights = new Map<string, number>(), respawns = new Set<string>();
const placed = new Map<string, Ref[]>();
const carried = new Map<string, string[]>(); // who has a quest's things on them: whoever kills them gets those
const ahead = (b: Body, seams: readonly Seam[] | undefined): Seam[] => (seams ?? []).filter((m) => m.k !== 'journal' || (b.journal.get(lc(m.quest)) ?? -1) < m.value!);
/** The undisturbed character: how they stand before each step, and at the end. A step that does not play after the ones
 *  before it (the other answer to one question, a stage passed already) is left out and named in `out`. */
const path = (p: HPlan, out: string[]): { p: HPlan; at: Body[] } | undefined => {
  let b = fresh();
  const at: Body[] = [], steps: Step[] = [];
  for (const s of p.steps) meet(b, s.seams?.filter((m) => m.k === 'faction' && m.rank === 1));
  for (const s of p.steps as Step[]) {
    const was = b.clone(), done = step(b, p, s);
    if (!done.ok) { out.push(`${p.id} ${s.stage} (${done.why})`); b = was; continue; }
    at.push(was); steps.push(s);
  }
  at.push(b);
  const end = b.journal.get(p.id) ?? -1;
  return steps.length && (!p.finished?.length || end >= Math.min(...p.finished)) ? { p: { ...p, steps }, at } : undefined;
};
/** The shrine's script after a Yes, on `b`: the gift, the stage. Undefined = it only says its inscription. */
const pray = (b: Body, name: string): Did | undefined => {
  const s = SHRINES[name]!, had = b.journal.get(s.quest) ?? 0;
  if (s.gift ? (b.items.get(s.gift[0]) ?? 0) < 1 : had < 50) return undefined;
  if (s.gift) b.give(s.gift[0], -Math.min(s.gift[1], b.items.get(s.gift[0])!));
  if (had < 100) b.journal.set(s.quest, 100);
  return { op: 'journal', quest: s.quest, stage: 100, raised: had < 100 };
};
/** One step on `b`: as the plan has it, or an offering (the pilgrim brings the gift). */
const step = (b: Body, p: HPlan, s: Step, server = false): Played => {
  if (s.loot) { b.dead.set(s.loot[0], Math.max(1, b.dead.get(s.loot[0]) ?? 0)); if (!server) b.item(s.loot[1], 1); }
  if (s.raises) b.stats.set('reputation', (b.stats.get('reputation') ?? 0) + s.raises);
  if (s.shrine === undefined) return play(tools, b, s.quest ? { ...p, id: s.quest } : p, s);
  const gift = SHRINES[s.shrine]!.gift;
  if (gift) b.item(gift[0], gift[1]);
  const did = pray(b, s.shrine);
  return { ok: did !== undefined, ...(did ? {} : { why: 'the shrine takes nothing' }), infos: [], did: did ? [did] : [] };
};
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const evs = (u: Soul, name: string): J[] => u.c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
/** `ms` of this process's own running time: server, simulator and players share it, and while it stands still (the shared test memory is full: 4.5 s at a
 *  time were seen) nobody could have answered. By the wall clock an answer already on its way read as none: "the kill did not count". */
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = Date.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = Date.now(); left -= Math.min(n - t, 100); t = n; } return true; };

before(async () => {
  if (!MW) return;
  const tables = tmpDir('places-tables-'), out = tmpDir('places-plans-');
  // The whole table set, as the live server's image has it.
  for (const [cmd, args] of [['bash', ['../tools/build-tables.sh', MW, tables]], [process.execPath, ['../tools/quest-plans.mjs', '--out-dir', out, '--data-dir', MW]]] as const) {
    const done: SpawnSyncReturns<string> = spawnSync(cmd, [fileURLToPath(new URL(args[0], import.meta.url)), ...args.slice(1)], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  tools = { db: loadDialogue(files), answer };
  fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase(), flags = sub(r, 'FLAG')?.readUInt32LE(0) ?? 0;
    if (flags & (r.type === 'NPC_' ? 4 : 2)) respawns.add(id); else respawns.delete(id);
  }
  const db = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]> } }>('scan-quests')).load(files);
  for (const [id, refs] of db.refsById) placed.set(id, refs.map((r) => {
    const [, index, file] = r.refKey.split(':');
    return { index: Number(index), file: Number(file) + 1, key: `c:${index}:${Number(file) + 1}`, cell: r.cell };
  }));
  const raw = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')) as HPlan[] | { plans: HPlan[] };
  plans = (Array.isArray(raw) ? raw : raw.plans).filter((p) => p.steps?.length).map(fetched)
    // One talk the plan names twice, without its answers and with them.
    .map((p) => ({ ...p, steps: p.steps.reduce<PlanStep[]>((out, s) => {
      const was = out[out.length - 1];
      if (was?.act === 'talk' && s.act === 'talk' && was.npc === s.npc && was.topic === s.topic && was.expectInfo === s.expectInfo && !was.choices?.length) out.pop(); else return [...out, s];
      return [...out, { ...s, seams: [...was.seams ?? [], ...s.seams ?? []] }];
    }, []) }))
    .map((p) => (HAND[p.id] ? { ...p, steps: HAND[p.id]!(p.steps) } : p))
    // A step that is a kill is one here too.
    .map((p) => ({ ...p, steps: p.steps.map((s, i) => (s.act === 'kill' && s.npc && !(s as Step).loot && !s.seams?.some((m) => m.k === 'dead')
      && !p.steps.slice(0, i).some((q) => q.act === 'kill' && q.npc === s.npc) ? { ...s, seams: [...s.seams ?? [], { k: 'dead', npc: s.npc, n: 1 }] } : s)) }));
  const content = JSON.parse(readFileSync(join(tables, 'content-table.json'), 'utf8')) as { respawnQuestActors?: string[]; questCarriers?: Record<string, string[]> };
  for (const id of content.respawnQuestActors ?? []) forked.add(lc(id));
  for (const [id, items] of Object.entries(content.questCarriers ?? {})) carried.set(lc(id), items.map(lc));
  world = new HostileWorld(tools, tables, { sharing: { scriptClasses: true } });
  await world.start();
});
after(async () => { await world?.stop(); });

/** The peer holds one cell at a time here, so it goes where it is needed, one after the other. */
let turn: Promise<unknown> = Promise.resolve();
const alone = <T>(f: () => Promise<T>): Promise<T> => { const n = turn.then(f); turn = n.catch(() => undefined); return n; };
async function epochAt(cell: string): Promise<number> {
  const s = world.server, m = /^(-?\d+),(-?\d+)$/.exec(cell);
  if (s.world.holderOf(cell) !== world.peer.playerId) {
    world.peer.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
    assert.ok(await until(() => s.world.holderOf(cell) === world.peer.playerId), `the peer holds ${cell}`);
    await fence(world.peer);
  }
  return ([...world.peer.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
}
let deaths = 0;
const factOf = (u: Soul, r: Ref): string | undefined => (world.server.world.viewerFacts?.(u.charId, r.cell) as Record<string, { t: string }> | undefined)?.[r.key]?.t;
/** Is this one dead in the world everybody shares? */
const lies = (r: Ref): boolean => (world.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: J } | undefined } }).cells.getCached(r.cell)?.actorDeaths?.[r.key] !== undefined;

/** `u` waits beside the body that somebody else's kill left lying there, until it stands again: how many game hours. */
const standsAgain = async (u: Soul, r: Ref): Promise<number> => {
  let waited = 0;
  while (lies(r) && waited < 80) {
    world.server.api.world.advanceTime(1); waited++;
    u.c.sendEvent('ResyncRequest', { cellKey: r.cell });
    await fence(u.c);
    if (waited >= 2) await until(() => !lies(r), 10_000); // two game hours are over: the server's next pass stands it up
  }
  return waited;
};

/** `u` strikes `id` down as the engine has it: an own fight for the peaceful, the shared one for who attacks on sight.
 *  Returns the game hours `u` had to wait for a body that somebody else's kill had left lying there. */
const strike = (u: Soul, id: string, r: Ref): Promise<{ waited: number; counted: boolean; how: string }> => alone(async () => {
  if (isChargenCell(r.cell)) return { waited: 0, counted: true, how: 'own room' }; // the census office is each player's own: the sim peer never has it
  if (u.cell !== r.cell) u.go(r.cell);
  await fence(u.c);
  const epoch = await epochAt(r.cell), before = evs(u, 'WorldKillCount').filter((e) => lc(String(e['refId'])) === id).length;
  const own = (fights.get(id) ?? 30) < 80 && (!respawns.has(id) || forked.has(id)); // (forkrule.lua, finding 497)
  let waited = 0, vphase: string | undefined, how = own ? 'own' : 'shared';
  if (own) {
    world.peer.sendEvent('ActorForkRequest', { cellKey: r.cell, epoch, ref: wire(r), recordId: id, playerId: u.id, hp: { c: 50, b: 100 } });
    // Whom only a quest brings in is one body for all who have that quest (fork.ts `not_forkable`): a shared death.
    if (await until(() => factOf(u, r) === 'forked', factOf(u, r) === 'enabled' ? 300 : 5000)) vphase = world.server.phases.keyOf(u.charId, r.cell);
    else how = factOf(u, r) === 'enabled' ? 'shared by the quest' : `refused (${factOf(u, r) ?? 'no fact'})`;
  }
  if (how.startsWith('shared')) waited = await standsAgain(u, r);
  world.peer.sendEvent('ActorDeath', { ref: wire(r), cellKey: r.cell, epoch, deathNo: ++deaths, killedRecordId: id, killerPlayerId: u.id, hitters: [u.id],
    ...(vphase !== undefined ? { vphase } : {}), ...(respawns.has(id) && !own ? { respawns: true } : {}) });
  const counted = await until(() => evs(u, 'WorldKillCount').filter((e) => lc(String(e['refId'])) === id).length > before, 5000);
  return { waited, counted, how };
});

const placedAt = (id: string, cell: string): Ref => placed.get(id)!.find((q) => q.cell === cell)!;
/** `u` speaks to `r`: the server's answer. */
const speak = async (u: Soul, r: Ref): Promise<J | undefined> => {
  const had = evs(u, 'DialogueLockResult').length, c = u.c;
  c.sendEvent('DialogueLock', { ref: wire(r), cellKey: r.cell, want: true });
  await until(() => evs(u, 'DialogueLockResult').length > had);
  return evs(u, 'DialogueLockResult')[had];
};
const strange = (): number => metrics.implausibleGains.get({ kind: 'active_spell_unknown' }) ?? 0;
let casts = 5000;
/** `u` touches the shrine: its script starts on their page. */
const touch = async (u: Soul, name: string): Promise<void> => {
  const s = SHRINES[name]!;
  if (u.cell !== s.cell) u.go(s.cell);
  if (s.pos) u.c.sendCellChange(s.cell, ...s.pos);
  u.c.sendEvent('ObjectActivated', { ref: wire(placedAt(s.rec, s.cell)), cellKey: s.cell, rid: s.rec });
  await fence(u.c);
};
/** ...and blesses them. */
const bless = async (u: Soul, name: string): Promise<void> => {
  u.c.sendEvent('PlayerActiveSpells', { add: [{ key: String(++casts), id: SHRINES[name]!.spell, effects: [0] }], remove: [] });
  await fence(u.c);
};

type Verdict = { place: string; quests: string[]; left: string[]; steps: number; talks: number; kills: number; takes: number; wait: number; slowest: number; wrong: string[] };
const report: Verdict[] = [];

for (const [place, ids] of PLACES) test(`${place}: ${N === 10 ? 'ten' : N} strangers at once, each at another step, and everybody there killed by somebody else first`, { skip }, async () => {
  const on: { p: HPlan; at: Body[] }[] = [], left: string[] = [];
  for (const id of ids.split(' ')) { const p = plans.find((x) => x.id === id), x = p && path(p, left); if (x) on.push(x); else left.push(id); }
  assert.ok(on.length, `${ids}: no plan plays`);
  const v: Verdict = { place, quests: on.map((x) => x.p.id), left, steps: 0, talks: 0, kills: 0, takes: 0, wait: 0, slowest: 0, wrong: [] };
  report.push(v);
  const no = report.length - 1, letter = String.fromCharCode(65 + Math.floor(no / 26), 65 + no % 26);
  const butcher = new Soul(world, `Butcher${letter}`);
  const us = Array.from({ length: N }, (_, i) => {
    const x = on[i % on.length]!, k = Math.floor(i / on.length) % x.p.steps.length;
    return { u: new Soul(world, `Guest${letter}${N > 26 ? String.fromCharCode(65 + Math.floor(i / 26)) : ''}${String.fromCharCode(65 + i % 26)}`), ...x, k, v: x.at[k]!.clone(), took: new Set<string>(), robbed: new Set<string>() };
  });
  await butcher.create(HOME);
  for (const x of us) {
    await x.u.create(HOME); x.u.become(x.at[x.k]!, HOME);
    // Their journal names every stage they have been through, not only the last one: the server reads it (what somebody gave them already).
    world.server.playerStore.update(x.u.charId, (doc) => {
      const d = doc as unknown as { journalLog: J[] }, been = x.p.steps.slice(0, x.k).filter((s) => !(s as Step).shrine).map((s) => ({ q: (s as Step).quest ?? x.p.id, i: s.stage, d: 1, m: 7, dm: 16 }));
      d.journalLog = [...been, ...d.journalLog.filter((e) => !been.some((b) => b.q === e['q'] && b.i === e['i']))];
    });
  }
  // The eleventh, first: everybody a step here speaks to or asks to have killed, who stands in one place.
  const there = (id: string, cell?: string): Ref | undefined => { const r = placed.get(id) ?? []; return r.find((q) => q.cell === lc(cell)) ?? (r.length === 1 ? r[0] : undefined); };
  const victims = new Map<string, Ref>();
  for (const { p } of on) for (const s of p.steps) {
    const giver = s.act === 'talk' ? there(lc(s.npc), s.cell) : undefined;
    if (giver) victims.set(lc(s.npc), giver);
    for (const m of s.seams ?? []) if (m.k === 'dead') { const r = placed.get(lc(m.npc))?.[0]; if (r) victims.set(lc(m.npc), r); }
  }
  for (const [id, r] of victims) await strike(butcher, id, r);
  butcher.hear();
  const was = butcher.body.clone();

  for (let round = 0; ; round++) {
    const live = us.filter((x) => x.k < x.p.steps.length);
    if (!live.length) break;
    await Promise.all(live.map(async (x) => {
      const s = x.p.steps[x.k]! as Step, say = (w: string): void => { v.wrong.push(`${x.p.id} ${s.stage}, ${x.u.name}: ${w}`); };
      // What the step asks for first: the kill, then the things that lie about somewhere.
      for (const m of [...ahead(x.u.body, s.seams), ...(s.loot ? [{ k: 'dead', npc: s.loot[0], n: 1 }] : [])] as Seam[]) {
        const id = lc(m.k === 'dead' ? m.npc : m.id);
        if (m.k === 'dead') {
          for (const r of (placed.get(id) ?? []).slice(0, m.n ?? 1)) {
            const k = await strike(x.u, id, r);
            v.kills++; v.wait = Math.max(v.wait, k.waited);
            for (const i of carried.get(id) ?? []) x.robbed.add(i);
            if (!k.counted) say(`the kill of ${id} did not count (${k.how}${lies(r) ? ', a body lay there' : ''})`);
          }
        } else if (m.k === 'item') {
          const r = id === 'gold_001' ? undefined : placed.get(id)?.[0]; // money is the player's own
          if (!r || x.took.has(r.key)) continue; // (a plan that plays both endings asks for the one thing twice)
          x.took.add(r.key);
          x.u.go(r.cell); await fence(x.u.c);
          const opId = 9000 + v.takes++;
          x.u.c.sendEvent('ObjectTakeRequest', { opId, ref: wire(r), cellKey: r.cell });
          const got = (): J | undefined => evs(x.u, 'ObjectTakeResult').find((e) => e['opId'] === opId);
          await until(() => got() !== undefined);
          if (got()?.['ok'] !== true) say(`${id} in ${r.cell} was not there to take: ${JSON.stringify(got() ?? 'no answer')}`);
        }
      }
      // (Where a script would have moved the speaker, Carnius Magius in CO_9, is the last test's: here they are spoken to at their own place.)
      const where = (s.act === 'talk' ? there(lc(s.npc), s.cell)?.cell : undefined) ?? lc(s.cell);
      if (where && where !== x.u.cell) { x.u.go(where); await fence(x.u.c); }
      if (s.loot) await x.u.settle(); // what lay on the body
      // The other quests this one waits for were done long ago.
      const done = ahead(x.u.body, s.seams).filter((m) => m.k === 'journal');
      if (done.length) { meet(x.v, done); meet(x.u.body, done); x.u.tick(); await x.u.settle(); }
      if (s.act === 'talk') {
        const r = there(lc(s.npc), s.cell), at = Date.now();
        if (r) {
          // Who attacks on sight dies in the world everybody shares, a quest's speaker too (Volrina Quarra).
          if ((fights.get(lc(s.npc)) ?? 30) >= 80 && factOf(x.u, r) === undefined) v.wait = Math.max(v.wait, await alone(async () => { if (!lies(r)) return 0; await epochAt(r.cell); return standsAgain(x.u, r); }));
          const a = await speak(x.u, r);
          v.talks++; v.slowest = Math.max(v.slowest, Date.now() - at);
          if (a?.['granted'] !== true) say(`${s.npc} does not talk: ${String(a?.['reason'] ?? 'no answer')}`);
          const f = factOf(x.u, r);
          if (f === 'dead' || (f === undefined && lies(r))) say(`${s.npc} lies dead in front of them`);
        }
      }
      if (s.shrine) { // the touch, the question, the blessing; the stage and the gift go out below
        const before = strange();
        await touch(x.u, s.shrine);
        await bless(x.u, s.shrine);
        if (strange() !== before) say('the blessing is refused');
      }
    }));
    // The step itself, everybody at once, as the page tells it.
    await Promise.all(live.map(async (x) => {
      const s = x.p.steps[x.k]! as Step, bare: Step = { ...s, seams: [] };
      x.u.awake();
      meet(x.v, ahead(x.v, s.seams)); meet(x.u.body, ahead(x.u.body, s.seams)); x.u.tick();
      const a = step(x.v, x.p, bare), b = step(x.u.body, x.p, bare, true);
      if (a.ok !== b.ok || String(a.infos) !== String(b.infos)) v.wrong.push(`${x.p.id} ${s.stage}, ${x.u.name}: alone ${a.why ?? a.infos}, here ${b.why ?? b.infos}`);
      for (const d of b.did) x.u.did(d, s.npc ?? '');
      x.u.tick(); v.steps++; x.k++;
      const r = s.act === 'talk' ? there(lc(s.npc), s.cell) : undefined;
      if (s.follow && r) { // `AiFollow Player` in the line, with the speaker still in front of them
        const mine = await alone(async () => { await epochAt(r.cell); x.u.c.sendEvent('ActorAI', { cellKey: r.cell, epoch: 0, ref: wire(r), follow: x.u.id }); return until(() => factOf(x.u, r) === 'forked', 8000); });
        if (!mine) v.wrong.push(`${x.p.id} ${s.stage}, ${x.u.name}: ${s.npc} does not come along (${factOf(x.u, r) ?? 'no fact'})`);
      }
      if (s.leave) { // their script sends the companion to somebody else
        const w = there(lc(s.npc), s.cell)!;
        await alone(async () => { await epochAt(w.cell); x.u.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: w.cell, ref: wire(w), script: s.script!, args: { package: 'follow', target: s.leave!, order: true } }); await fence(x.u.c); });
      }
      if ((us.indexOf(x) + round) % 2 === 0) { await fence(x.u.c); await x.u.gone(); await x.u.back(true); x.u.resend(); } // in the middle of the talk
      else if (r) x.u.c.sendEvent('DialogueLock', { ref: wire(r), cellKey: r.cell, want: false });
      await x.u.settle();
      for (const d of differ(x.v, x.u.body, tools)) if (!d.startsWith('dead') && !/^spell .*: only second$/.test(d) && !x.robbed.has(/^item (.*): - \/ 1$/.exec(d)?.[1] ?? '')) v.wrong.push(`after ${x.p.id} ${s.stage}, ${x.u.name}: ${d}`);
    }));
  }
  await butcher.settle();
  for (const d of differ(was, butcher.body, tools)) if (!d.startsWith('dead')) v.wrong.push(`the one on no quest: ${d}`);
  for (const x of us) { const end = x.at[x.p.steps.length]!.journal.get(x.p.id)!; if ((x.u.body.journal.get(x.p.id) ?? -1) < end) v.wrong.push(`${x.p.id}, ${x.u.name}: ends at ${x.u.body.journal.get(x.p.id) ?? '-'}, not ${end}`); }
  const fine = (globalThis as { strangerFine?: RegExp }).strangerFine; // what another list of places knows to be this test's own doing
  if (fine) v.wrong = v.wrong.filter((w) => !fine.test(w));
  for (const u of [butcher, ...us.map((x) => x.u)]) u.c.close();
  if (process.env.OMW_PLACES_OUT) writeFileSync(process.env.OMW_PLACES_OUT, JSON.stringify(report, null, 1));
  const pulled = world.peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as J)['follow'] !== undefined && (e.value as J)['vphase'] === undefined);
  assert.equal(pulled.length, 0, `the one everybody shares walks off with somebody: ${JSON.stringify(pulled[0]?.value)}`);
  assert.equal(v.wrong.length, 0, `${v.wrong.length} of ${v.steps} steps: ${v.wrong.slice(0, 8).join('\n')}`);
  assert.ok(v.wait <= 3, `a wait of ${v.wait} game hours for a body to stand again`);
});

/** Two of each at one shrine at once: 0 loses the link with the question open, 1 gives and prays, 2 has prayed before and
 *  prays again, 3 has nothing to give, 4 says No. Then 0 prays a second time, 3 has got the gift and 4 changes their mind. */
for (const [name, sh] of OTHER ? [] : Object.entries(SHRINES)) test(`${sh.name}: ten strangers at one shrine, each at another step of the prayer`, { skip }, async () => {
  const no = Object.keys(SHRINES).indexOf(name), wrong: string[] = [];
  const plan = plans.find((p) => p.id === 'tt_puzzlecanal')!, keeper = sh.gift ? undefined : KEEPER, keeps = keeper && placedAt('dremora_ttpc', sh.cell);
  const us = await Promise.all(Array.from({ length: N }, async (_, i) => {
    const role = i % 5, u = new Soul(world, `Pilgrim${String.fromCharCode(65 + no)}${String.fromCharCode(65 + i)}`), b = fresh();
    if (sh.gift && role !== 3) b.item(sh.gift[0], 2 * sh.gift[1]);
    if (keeper && role !== 3 && role !== 2) b.item('silver longsword', 1);
    if (role === 2) b.journal.set(sh.quest, 100);
    await u.create(HOME);
    u.become(b, sh.cell);
    await fence(u.c);
    return { u, role, v: b.clone(), blessed: 0 };
  }));
  await alone(() => epochAt(sh.cell));
  const seen = (u: Soul): number => world.peer.inbox.events.filter((e) => e.name === 'AvatarActiveSpells' && (e.value as J)['id'] === u.id && (e.value as J)['resync'] !== true
    && ((e.value as J)['add'] as { id: string }[] ?? []).some((a) => a.id === sh.spell)).length;
  /** A talk with the dremora of the Puzzle Canal; `n` is the answer. */
  const give = async (x: typeof us[number], n: 1 | 2): Promise<void> => {
    if ((await speak(x.u, keeps!))?.['granted'] !== true) wrong.push(`${x.u.name}: the keeper does not talk`);
    const s: Step = { ...keeper!, seams: [], stage: n === 1 ? 50 : 0, choices: n === 1 ? keeper!.choices! : [{ n: 2, expectInfo: '25600147066227241' }] };
    x.v.journal.set(sh.quest, x.v.journal.get(sh.quest) ?? 0); x.u.body.journal.set(sh.quest, x.u.body.journal.get(sh.quest) ?? 0); // (a stage of 0 is none)
    x.u.said.journal.set(sh.quest, x.u.said.journal.get(sh.quest) ?? 0);
    const a = play(tools, x.v, plan, s), b = play(tools, x.u.body, plan, s);
    if (!a.ok || !b.ok) wrong.push(`${x.u.name}: the keeper: ${a.why ?? b.why}`);
    for (const d of b.did) x.u.did(d, 'dremora_ttpc');
    x.u.tick();
    x.u.c.sendEvent('DialogueLock', { ref: wire(keeps!), cellKey: keeps!.cell, want: false });
    await fence(x.u.c);
  };
  /** Yes: the script takes the gift, blesses and writes the stage. */
  const yes = async (x: typeof us[number]): Promise<void> => {
    const before = seen(x.u), a = pray(x.v, name), b = pray(x.u.body, name);
    if (!a || !b) { wrong.push(`${x.u.name}: the shrine takes nothing`); return; }
    await bless(x.u, name);
    x.u.did(b, ''); x.u.tick();
    if (!await until(() => seen(x.u) > before, 5000)) wrong.push(`${x.u.name}: nobody else sees the blessing`);
    x.blessed++;
  };
  const look = async (when: string): Promise<void> => {
    for (const x of us) {
      await x.u.settle();
      for (const d of differ(x.v, x.u.body, tools)) wrong.push(`${when}, ${x.u.name} (${x.role}): ${d}`);
      if (seen(x.u) !== x.blessed) wrong.push(`${when}, ${x.u.name} (${x.role}): blessed ${seen(x.u)} times, not ${x.blessed}`);
    }
  };
  const refused = strange();
  await Promise.all(us.map(async (x) => {
    x.u.awake();
    if (keeper && x.role !== 3 && x.role !== 2) await give(x, x.role === 4 ? 2 : 1);
    await touch(x.u, name);
    if (x.role === 0) { await x.u.gone(); await x.u.back(true); x.u.resend(); await touch(x.u, name); }
    if (x.role < 3) await yes(x);
  }));
  await look('the first prayer');
  assert.equal(strange(), refused, 'a blessing is refused');
  await Promise.all(us.map(async (x) => {
    x.u.awake();
    if (x.role === 1 || x.role === 2) return;
    if (x.role === 3 && sh.gift) { x.v.item(sh.gift[0], sh.gift[1]); x.u.body.item(sh.gift[0], sh.gift[1]); x.u.tick(); }
    if (x.role === 3 && keeper) { x.v.item('silver longsword', 1); x.u.body.item('silver longsword', 1); x.u.tick(); }
    if (keeper && x.role >= 3) await give(x, 1);
    await touch(x.u, name);
    await yes(x);
  }));
  await look('the second prayer');
  assert.equal(strange(), refused, 'a blessing is refused');
  // Another one's touch blesses nobody else, and a new page finds everything as it was, no question open.
  const idle = new Soul(world, `Idler${String.fromCharCode(65 + no)}`);
  await idle.create(HOME); idle.go(sh.cell); if (sh.pos) idle.c.sendCellChange(sh.cell, ...sh.pos);
  await touch(us[1]!.u, name); await bless(idle, name);
  assert.equal(strange(), refused + 1, 'the blessing of somebody who never touched the shrine');
  await Promise.all(us.map(async (x) => { await x.u.gone(); await x.u.back(false); x.u.resend(); }));
  const key = placedAt(sh.rec, sh.cell).key;
  for (const x of us) {
    await x.u.settle();
    for (const d of differ(x.v, x.u.body, tools)) wrong.push(`a new page, ${x.u.name} (${x.role}): ${d}`);
    if (x.u.body.journal.get(sh.quest) !== 100) wrong.push(`${x.u.name} (${x.role}): the pilgrimage stands at ${x.u.body.journal.get(sh.quest) ?? '-'}`);
    if (evs(x.u, 'WorldCellState').some((e) => (e['memberVars'] as J | undefined)?.[key] !== undefined)) wrong.push(`${x.u.name}: the shrine asks a question nobody here was asked`);
  }
  for (const u of [idle, ...us.map((x) => x.u)]) u.c.close();
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 8).join('\n')}`);
});

/** CO_9: the page's ColonyReportTimer rolls one of three places and sets Carnius Magius down there, and home again at 60. */
const ROLLS: [string, number, number, number][] = [['-23,20', -182810.047, 170592.203, 999.986], ['-27,21', -215704.859, 178240.875, 455.276], ['-19,20', -151707.906, 164880.609, 205.601]];
test('Raven Rock: Carnius Magius is away for some and at the fort for the others: strangers on CO_9, each with a roll of their own, beside strangers who need him at his desk', { skip: skip || !!OTHER }, async () => {
  const id = 'carnius magius', fort = 'fort frostmoth, imperial cult shrine', home = placedAt(id, fort), wrong: string[] = [];
  const us = await Promise.all(Array.from({ length: N }, async (_, i) => {
    const u = new Soul(world, `Colonist${String.fromCharCode(65 + i)}`), b = fresh(), roll = i < 6 ? ROLLS[i % 3] : undefined; // 6 to 8 are on other jobs, 9 on none
    if (roll) { b.journal.set('co_9', 10); b.globals.set('colonyside', 1); } else if (i < 9) { b.journal.set(['co_5', 'co_7', 'co_12a'][i - 6]!, 10); b.globals.set('colonyside', 2); }
    await u.create(HOME); u.become(b, HOME); await fence(u.c);
    return { u, roll };
  }));
  const place = (u: Soul): string => { const f = (world.server.world.viewerFacts?.(u.charId, fort) as Record<string, { t: string; cell?: string }> | undefined)?.[home.key]; return f === undefined ? 'home' : f.t === 'moved' ? f.cell! : f.t; };
  /** The script on `u`'s page sets him down. */
  const put = async (u: Soul, [cell, x, y, z]: typeof ROLLS[number]): Promise<void> => { u.awake(); u.c.sendEvent('ScriptEffect', { ref: wire(home), cellKey: fort, kind: 'move', script: 'ColonyReportTimer', args: { x, y, z, rotZ: 0, destCellKey: cell } }); await fence(u.c); };
  const talks = async (u: Soul, cell: string): Promise<boolean> => {
    if (u.cell !== cell) { u.go(cell); await fence(u.c); }
    const a = await speak(u, { ...home, cell });
    if (a?.['granted'] === true) { u.c.sendEvent('DialogueLock', { ref: wire(home), cellKey: cell, want: false }); await fence(u.c); }
    return a?.['granted'] === true;
  };
  const look = async (when: string, away: boolean): Promise<void> => {
    await Promise.all(us.map(async ({ u, roll }) => {
      const at = away && roll ? roll[0] : 'home', cell = at === 'home' ? fort : at, say = (w: string): void => { wrong.push(`${when}, ${u.name}: ${w}`); };
      if (place(u) !== at && !(at === 'home' && place(u) === fort)) say(`he is at ${place(u)}, not ${at}`);
      if (!await talks(u, cell)) say(`he does not talk at ${cell}`);
      // What the page is told when it comes into the fort.
      u.go('-18,17'); await fence(u.c);
      const n = u.c.inbox.events.length;
      u.go(fort); await fence(u.c);
      const told = u.c.inbox.events.slice(n).find((e) => e.name === 'WorldCellState')?.value as { disabled?: string[] } | undefined;
      if (!told) say('no state of the fort'); else if ((told.disabled ?? []).includes(home.key) !== (at !== 'home')) say(`the page ${at === 'home' ? 'hides' : 'still shows'} him at his desk`);
    }));
  };
  await look('before', false);
  for (const { u, roll } of us) if (roll) await put(u, roll);
  await look('sent away', true);
  for (const { u } of us) { await u.gone(); await u.back(true); }
  await look('after a lost link', true);
  for (const { u, roll } of us) if (roll) { u.c.sendEvent('JournalEntry', { questId: 'co_9', index: 60 }); await put(u, [fort, 3514.625, 4643.781, 16470.652]); }
  await look('the report is handed in', false);
  for (const { u } of us) u.c.close();
  assert.equal(wrong.length, 0, wrong.slice(0, 12).join('\n'));
});
