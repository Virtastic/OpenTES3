// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: STRANGERS IN THE BUSIEST PLACES of a new player's first ten hours, on a real server with the retail tables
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
import { isChargenCell } from '../src/core/movement';
import { fresh, meet, play, type Body, type HPlan, type PlanStep, type Seam, type Tools } from './hostile';
import { HostileWorld, Soul, differ, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail data (OMW_MWDATA)';
const N = 10, HOME = 'balmora, guild of fighters';
type J = Record<string, unknown>;
type Ref = { index: number; file: number; key: string; cell: string };
const lc = (s: string | undefined): string => (s ?? '').toLowerCase();

/** The places, and the quests that lead a new player there. */
const PLACES: [string, string][] = [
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
  ['The pilgrimages', 'tt_pilgrimspath tt_fieldskummu tt_stopmoon tt_palacevivec tt_puzzlecanal tt_maskvivec tt_ruddyman tt_ghostgate'],
  ['The Temple\'s jobs', 'tt_curingtouch tt_diseasecarrier tt_hairshirt tt_compassion'], ['Ebonheart: the Imperial Cult', 'ic1_marshmerrow ic2_muck ic5_corkbulb ic_8_nord_alms ic15_missing_limeware ic16_haunting'],
  ['Hla Oad: the slave mule', 'mv_slavemule'], ['The road: people who ask for help', 'mv_strayedpilgrim mv_wanderingpilgrim mv_traderabandoned mv_thieftrader mv_recoverwidowmaker mv_paralyzedbarbarian'],
  ['Maar Gan and Urshilaku', 'a2_1_meetsulmatuul a2_1_kurapli_zallay tt_maargan'],
];

let world: HostileWorld, tools: Tools, plans: HPlan[] = [], fights = new Map<string, number>(), respawns = new Set<string>();
const placed = new Map<string, Ref[]>();
const ahead = (b: Body, seams: readonly Seam[] | undefined): Seam[] => (seams ?? []).filter((m) => m.k !== 'journal' || (b.journal.get(lc(m.quest)) ?? -1) < m.value!);
/** The undisturbed character: how they stand before each step, and at the end. */
const path = (p: HPlan): Body[] | undefined => {
  const b = fresh(), at = [];
  for (const s of p.steps) meet(b, s.seams?.filter((m) => m.k === 'faction' && m.rank === 1));
  at.push(b.clone());
  for (const s of p.steps) { if (!play(tools, b, p, s).ok) return undefined; at.push(b.clone()); }
  return at;
};
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const evs = (u: Soul, name: string): J[] => u.c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) return false; await nap(10); } return true; };

before(async () => {
  if (!MW) return;
  const tables = tmpDir('places-tables-'), out = tmpDir('places-plans-');
  for (const [name, dir] of [['scan-quests.mjs', tables], ['quest-plans.mjs', out]] as const) {
    const done: SpawnSyncReturns<string> = spawnSync(process.execPath, [fileURLToPath(new URL(`../tools/${name}`, import.meta.url)), '--out-dir', dir, '--data-dir', MW], { encoding: 'utf8', maxBuffer: 64 << 20 });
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
  plans = (Array.isArray(raw) ? raw : raw.plans).filter((p) => p.steps?.length);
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

/** `u` strikes `id` down as the engine has it: an own fight for the peaceful, the shared one for who attacks on sight.
 *  Returns the game hours `u` had to wait for a body that somebody else's kill had left lying there. */
const strike = (u: Soul, id: string, r: Ref): Promise<{ waited: number; counted: boolean; how: string }> => alone(async () => {
  if (isChargenCell(r.cell)) return { waited: 0, counted: true, how: 'own room' }; // the census office is each player's own: the sim peer never has it
  if (u.cell !== r.cell) u.go(r.cell);
  await fence(u.c);
  const epoch = await epochAt(r.cell), before = evs(u, 'WorldKillCount').filter((e) => lc(String(e['refId'])) === id).length;
  const own = (fights.get(id) ?? 30) < 80 && !respawns.has(id);
  let waited = 0, vphase: string | undefined, how = own ? 'own' : 'shared';
  if (own) {
    world.peer.sendEvent('ActorForkRequest', { cellKey: r.cell, epoch, ref: wire(r), recordId: id, playerId: u.id, hp: { c: 50, b: 100 } });
    if (!await until(() => factOf(u, r) === 'forked', 5000)) how = `refused (${factOf(u, r) ?? 'no fact'})`;
    vphase = world.server.phases.keyOf(u.charId, r.cell);
  } else while (lies(r) && waited < 80) {
    world.server.api.world.advanceTime(1); waited++;
    u.c.sendEvent('ResyncRequest', { cellKey: r.cell });
    await fence(u.c);
    if (waited >= 2) await until(() => !lies(r), 10_000); // two game hours are over: the server's next pass stands it up
  }
  world.peer.sendEvent('ActorDeath', { ref: wire(r), cellKey: r.cell, epoch, deathNo: ++deaths, killedRecordId: id, killerPlayerId: u.id, hitters: [u.id],
    ...(vphase !== undefined ? { vphase } : {}), ...(respawns.has(id) ? { respawns: true } : {}) });
  const counted = await until(() => evs(u, 'WorldKillCount').filter((e) => lc(String(e['refId'])) === id).length > before, 5000);
  return { waited, counted, how };
});

type Verdict = { place: string; quests: string[]; left: string[]; steps: number; talks: number; kills: number; takes: number; wait: number; slowest: number; wrong: string[] };
const report: Verdict[] = [];

for (const [place, ids] of PLACES) test(`${place}: ten strangers at once, each at another step, and everybody there killed by somebody else first`, { skip }, async () => {
  const on: { p: HPlan; at: Body[] }[] = [], left: string[] = [];
  for (const id of ids.split(' ')) { const p = plans.find((x) => x.id === id), at = p && path(p); if (p && at) on.push({ p, at }); else left.push(id); }
  assert.ok(on.length, `${ids}: no plan plays`);
  const v: Verdict = { place, quests: on.map((x) => x.p.id), left, steps: 0, talks: 0, kills: 0, takes: 0, wait: 0, slowest: 0, wrong: [] };
  report.push(v);
  const no = report.length, letter = String.fromCharCode(64 + no);
  const butcher = new Soul(world, `Butcher${letter}`);
  const us = Array.from({ length: N }, (_, i) => {
    const x = on[i % on.length]!, k = Math.floor(i / on.length) % x.p.steps.length;
    return { u: new Soul(world, `Guest${letter}${String.fromCharCode(65 + i)}`), ...x, k, v: x.at[k]!.clone() };
  });
  await butcher.create(HOME);
  for (const x of us) { await x.u.create(HOME); x.u.become(x.at[x.k]!, HOME); }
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
      const s = x.p.steps[x.k]!, say = (w: string): void => { v.wrong.push(`${x.p.id} ${s.stage}, ${x.u.name}: ${w}`); };
      // What the step asks for first: the kill, then the things that lie about somewhere.
      for (const m of ahead(x.u.body, s.seams)) {
        const id = lc(m.k === 'dead' ? m.npc : m.id);
        if (m.k === 'dead') {
          for (const r of (placed.get(id) ?? []).slice(0, m.n ?? 1)) {
            const k = await strike(x.u, id, r);
            v.kills++; v.wait = Math.max(v.wait, k.waited);
            if (!k.counted) say(`the kill of ${id} did not count (${k.how}${lies(r) ? ', a body lay there' : ''})`);
          }
        } else if (m.k === 'item') {
          const r = placed.get(id)?.[0];
          if (!r) continue;
          x.u.go(r.cell); await fence(x.u.c);
          const opId = 9000 + v.takes++;
          x.u.c.sendEvent('ObjectTakeRequest', { opId, ref: wire(r), cellKey: r.cell });
          const got = (): J | undefined => evs(x.u, 'ObjectTakeResult').find((e) => e['opId'] === opId);
          await until(() => got() !== undefined);
          if (got()?.['ok'] !== true) say(`${id} in ${r.cell} was not there to take: ${JSON.stringify(got() ?? 'no answer')}`);
        }
      }
      if (s.cell && lc(s.cell) !== x.u.cell) { x.u.go(lc(s.cell)); await fence(x.u.c); }
      if (s.act === 'talk') {
        const r = there(lc(s.npc), s.cell), at = Date.now();
        if (r) {
          x.u.c.inbox.events = x.u.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult'); (x.u as unknown as { read: number }).read = 0;
          x.u.c.sendEvent('DialogueLock', { ref: wire(r), cellKey: r.cell, want: true });
          await until(() => evs(x.u, 'DialogueLockResult').length > 0);
          const a = evs(x.u, 'DialogueLockResult')[0];
          v.talks++; v.slowest = Math.max(v.slowest, Date.now() - at);
          if (a?.['granted'] !== true) say(`${s.npc} does not talk: ${String(a?.['reason'] ?? 'no answer')}`);
          const f = factOf(x.u, r);
          if (f === 'dead' || (f === undefined && lies(r))) say(`${s.npc} lies dead in front of them`);
        }
      }
    }));
    // The step itself, everybody at once, as the page tells it.
    await Promise.all(live.map(async (x) => {
      const s = x.p.steps[x.k]!, bare: PlanStep = { ...s, seams: [] };
      x.u.awake();
      meet(x.v, ahead(x.v, s.seams)); meet(x.u.body, ahead(x.u.body, s.seams)); x.u.tick();
      const a = play(tools, x.v, x.p, bare), b = play(tools, x.u.body, x.p, bare);
      if (a.ok !== b.ok || String(a.infos) !== String(b.infos)) v.wrong.push(`${x.p.id} ${s.stage}, ${x.u.name}: alone ${a.why ?? a.infos}, here ${b.why ?? b.infos}`);
      for (const d of b.did) x.u.did(d, s.npc ?? '');
      x.u.tick(); v.steps++; x.k++;
      const r = s.act === 'talk' ? there(lc(s.npc), s.cell) : undefined;
      if ((us.indexOf(x) + round) % 2 === 0) { await fence(x.u.c); await x.u.gone(); await x.u.back(true); x.u.resend(); } // in the middle of the talk
      else if (r) x.u.c.sendEvent('DialogueLock', { ref: wire(r), cellKey: r.cell, want: false });
      await x.u.settle();
      for (const d of differ(x.v, x.u.body, tools)) if (!d.startsWith('dead') && !/^spell .*: only second$/.test(d)) v.wrong.push(`after ${x.p.id} ${s.stage}, ${x.u.name}: ${d}`);
    }));
  }
  await butcher.settle();
  for (const d of differ(was, butcher.body, tools)) if (!d.startsWith('dead')) v.wrong.push(`the one on no quest: ${d}`);
  for (const x of us) { const end = x.at[x.p.steps.length]!.journal.get(x.p.id)!; if ((x.u.body.journal.get(x.p.id) ?? -1) < end) v.wrong.push(`${x.p.id}, ${x.u.name}: ends at ${x.u.body.journal.get(x.p.id) ?? '-'}, not ${end}`); }
  for (const u of [butcher, ...us.map((x) => x.u)]) u.c.close();
  if (process.env.OMW_PLACES_OUT) writeFileSync(process.env.OMW_PLACES_OUT, JSON.stringify(report, null, 1));
  assert.equal(v.wrong.length, 0, `${v.wrong.length} of ${v.steps} steps: ${v.wrong.slice(0, 8).join('\n')}`);
  assert.ok(v.wait <= 3, `a wait of ${v.wait} game hours for a body to stand again`);
});
