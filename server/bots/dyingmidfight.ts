// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (docs/sp-with-friends/dying-in-a-story-fight.md): YOU DIE IN THE MIDDLE OF A STORY FIGHT. The REAL server with the
// retail tables, model pages and the model simulator of questmodel.ts; the player dies, waits, wakes where the server says,
// walks back, and somebody wins. What no model has: walking, scripts, blows (a kill is one report).
//   npx tsx bots/dyingmidfight.ts --data-dir <Data Files> --tables <build-tables.sh output> [--only <regex>]
import { parseArgs } from 'node:util';
import { loadLibs, openWorld, ModelClient, type World } from './questmodel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type How = 'ordered' | 'struck' | 'hostile';
/** Who, the quest and the stages around the fight, and what begins it. `shows`: a script of the page brings them first. */
interface Fight { who: string; quest: string; at: number; won?: number; how: How; script?: string; shows?: string; cell?: string }
const F = (who: string, quest: string, at: number, how: How, o: Partial<Fight> = {}): Fight => ({ who, quest, at, how, ...o });
export const FIGHTS: Fight[] = [
  F('dagoth gares', 'a2_2_6thhouse', 10, 'hostile', { won: 50 }),
  ...['gilvoth', 'odros', 'vemyn', 'endus', 'uthol', 'araynys', 'tureynul'].map((n) => F(`dagoth ${n}`, 'c3_destroydagoth', 10, 'hostile')),
  F('dagoth_ur_1', 'c3_destroydagoth', 10, 'hostile'), F('dagoth_ur_2', 'c3_destroydagoth', 10, 'hostile'),
  F('gaenor_b', 'ms_natural', 25, 'ordered', { script: 'gaenor_bscript', shows: 'gaenor_bscript', won: 100 }),
  F('imperfect', 'tr_sothasil', 50, 'hostile'), F('almalexia_warrior', 'tr_sothasil', 60, 'ordered', { script: 'sotha_alma', shows: 'sotha_alma', won: 100 }),
  F('karrod', 'tr_champion', 70, 'ordered', { script: 'karrodmovement' }),
  F('hels_assassin1', 'tr_assassins', 80, 'ordered', { script: 'helsassscript', shows: 'barassscript' }),
  F('lich_barilzar', 'tr_mazedband', 50, 'ordered', { script: 'barilzarscript' }), F('lich_relvel', 'tr_blight', 40, 'ordered', { script: 'plague_gedna' }),
  F('bm_ice_troll_kar', 'bm_ceremony', 1, 'hostile'), F('karstaag', 'bm_wildhunt', 60, 'hostile'), F('bm_udyrfrykte', 'bm_ceremony', 50, 'hostile'),
  F('draugr_aesliip', 'bm_draugr', 75, 'ordered', { script: 'aeslipscript' }),
  F('falx carius2', 'bm_wildhunt', 42, 'ordered', { script: 'falxhuntscript' }), F('tharsten heart-fang2', 'bm_wildhunt', 62, 'ordered', { script: 'heartfanghuntscript' }),
  F('graring', 'co_8', 30, 'ordered', { script: 'colonygraring' }), F('hidar', 'co_8', 30, 'ordered', { script: 'colonyhidar' }),
  F('toralf', 'co_13a', 30, 'ordered', { script: 'colonytoralf', shows: 'colonytoralf' }), F('wolfgiver_f_nord', 'bm_wolfgiver', 80, 'ordered', { script: 'ritualtransform' }),
  F('bolvyn venim', 'b5_redoranhort', 40, 'struck'), F('orvas dren druglord', 'b7_hlaaluhort', 10, 'struck'), F('umbra', 'ms_umbra', 40, 'struck'),
  F('trebonius artorius', 'mg_guildmaster', 50, 'struck'), F('varus vatinius', 'il_grandmaster', 10, 'struck'), F('sjoring hard-heart', 'fg_bigbosses', 90, 'struck'),
];
/** Who struck besides the last one: refKey -> player ids; put into the model simulator's death report. */
const hitters = new Map<string, number[]>();
const nap = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const lc = (s: unknown): string => String(s ?? '').toLowerCase();

class Fighter {
  private readonly up: Any[] = [];
  private deaths = 0;
  private constructor(readonly c: ModelClient, private readonly w: World) { this.listen(); }
  private listen(): void {
    const box = this.c.tc.inbox.events, on = box.push.bind(box);
    box.push = (...evs): number => { for (const e of evs) if (e.name === 'PlayerResurrect') this.up.push(e.value); return on(...evs); };
  }
  static async join(w: World, name: string, f: Fight, again?: ModelClient): Promise<Fighter> {
    const x = new Fighter(await ModelClient.join(w, name, again !== undefined), w);
    if (again) await x.c.cameBack(again);
    else { await x.c.cmd(`quest:${f.quest}:${f.at}`); await x.c.cmd('give:iron dagger'); await x.c.cmd('give:p_restore_health_s'); }
    return x;
  }
  get ref(): Any { const p = this.w.server.roster.get(this.c.playerId); return p; }
  awake(): void { if (this.ref) this.ref.lastInputAt = this.ref.lastActivityAt = Date.now(); }
  async there(place: { cell: string }): Promise<void> { this.awake(); await this.c.go(place.cell, this.w.data.inCell.get(place.cell)?.find((b) => b.pos)?.pos ?? spot(place.cell)); await nap(150); this.awake(); }
  /** Lies down; true once the server's respawn has come and the character stands where it says. */
  die(): void { this.awake(); this.c.tc.sendEvent('PlayerDeath', { n: ++this.deaths }); }
  async wakes(ms = 9000): Promise<string> {
    for (const until = Date.now() + ms; this.up.length === 0 && Date.now() < until;) await nap(20);
    const v = this.up.shift();
    if (!v) return 'NEVER';
    const d = v.dest ?? v;
    if (d.cellKey) await this.c.go(String(d.cellKey), [Number(d.x), Number(d.y), Number(d.z)]);
    return String(d.cellKey ?? 'where they fell');
  }
  async sees(who: string): Promise<'stands' | 'dead' | 'gone'> { const r = JSON.parse(String(await this.c.eval('window.omw.state.actorProbe')))[lc(who)]; return !r ? 'gone' : r.dead ? 'dead' : 'stands'; }
  kills(who: string): number { return this.c.me.dead[lc(who)] ?? 0; }
  pack(): string { const d = this.w.server.playerStore.getCached(this.c.charId) as Any; return JSON.stringify((d?.inventory ?? []).map((i: Any) => `${i.id}*${i.n}`).sort()); }
}
const spot = (cell: string): number[] => { const m = /^(-?\d+),(-?\d+)$/.exec(cell); return m ? [Number(m[1]) * 8192 + 4000, Number(m[2]) * 8192 + 4000, 100] : [0, 0, 0]; };

async function begin(w: World, x: Fighter, f: Fight, at: { cell: string; refKey: string }): Promise<string> {
  const m = /^c:(\d+):(\d+)$/.exec(at.refKey)!, ref = { __refnum: { index: Number(m[1]), contentFile: Number(m[2]) } };
  if (f.shows) { x.c.tc.sendEvent('ObjectEnabled', { ref, cellKey: at.cell, enabled: true, script: f.shows }); await nap(200); }
  if (f.how === 'ordered') x.c.tc.sendEvent('ScriptEffect', { ref, cellKey: at.cell, kind: 'combat', args: { on: true, target: 'player', order: true }, script: f.script! });
  else if (f.how === 'struck') w.peer.tc.sendEvent('ActorForkRequest', { cellKey: at.cell, epoch: await w.peer.holds(at.cell), ref, recordId: f.who, playerId: x.c.playerId, hp: { c: 70, b: 100 }, token: 900_000 + x.c.playerId });
  await nap(250);
  return copies(w, at);
}
const copies = (w: World, at: { cell: string; refKey: string }): string => String((w.server.world as Any).variants.inCell(at.cell).filter((v: Any) => v.refKey === at.refKey && v.state === 'live').length);
/** `x` strikes last; `too` struck him as well. Whoever has a copy of him strikes that, however fierce he is. */
async function wins(w: World, x: Fighter, f: Fight, at: { cell: string; refKey: string }, ...too: Fighter[]): Promise<string> {
  const had = x.kills(f.who);
  const own = (w.server.world as Any).variantRouteFor(x.ref, at.cell, at.refKey) !== undefined;
  hitters.set(at.refKey, too.map((o) => o.c.playerId));
  const got = await w.peer.kill(x.c, { rec: f.who, refKey: at.refKey, cell: at.cell, pos: null }, own ? 30 : w.data.fights.get(f.who) ?? 30);
  for (const until = Date.now() + 3000; x.kills(f.who) <= had && got === 'struck' && Date.now() < until;) await nap(20);
  await nap(250);
  return got === 'struck' ? (x.kills(f.who) > had ? 'counts' : 'DOES NOT COUNT') : `NO BLOW LANDS (${got})`;
}

/** One row: what each of them had at the end, and every step that was not as it should be. */
async function play(w: World, f: Fight, n: number, only: string | undefined, log: (s: string) => void): Promise<string[]> {
  const places = w.data.at.get(f.who);
  const at = places?.find((p) => !f.cell || lc(p.cell) === lc(f.cell));
  if (!at) { log(`${f.who} | not placed in the data: a script brings them`); return []; }
  let k = 0;
  const names: string[] = [];
  const join = (): Promise<Fighter> => Fighter.join(w, `D${n}x${k++}`, f);
  const row = async (name: string, fn: () => Promise<string>): Promise<void> => {
    names.push(name);
    if (name !== only) return;
    try { log(`${f.who} | ${name} | ${await fn()}`); } catch (e) { log(`${f.who} | ${name} | ERROR ${String((e as Error)?.message ?? e).slice(0, 160)}`); }
  };
  const done = async (...xs: Fighter[]): Promise<void> => { for (const x of xs) x.c.close(); await nap(400); };
  await row('alone', async () => {
    const a = await join(); await a.there(at); const c = await begin(w, a, f, at), pack = a.pack();
    a.die(); const where = await a.wakes(); await nap(300); const left = copies(w, at);
    const same = a.pack() === pack ? 'kept all' : `PACK CHANGED ${pack} -> ${a.pack()}`;
    await a.there(at); await nap(4600); // the pass that gives a quest's fight back looks every 2 s, twice
    const sees = await a.sees(f.who), back = copies(w, at), won = await wins(w, a, f, at);
    await done(a);
    return `copies ${c}, after the death ${left}, back ${back} | wakes ${where} | ${same} | on return ${sees} | win ${won}`;
  });
  await row('friend fights on and wins while they lie there', async () => {
    const a = await join(), b = await join(); w.server.social.partyInvite(a.ref, b.ref.accountKey); w.server.social.partyAccept(b.ref, a.ref.accountKey);
    await a.there(at); await b.there(at); await nap(300); await begin(w, a, f, at);
    a.die(); const won = await wins(w, b, f, at), mine = a.kills(f.who); const where = await a.wakes(); await a.there(at); const sees = await a.sees(f.who);
    const later = a.kills(f.who) > 0 ? '' : ` | own win later ${await wins(w, a, f, at)}`;
    await done(a, b);
    return `friend ${won} | for the dead one ${mine > 0 ? 'counts' : 'not'} | wakes ${where} | on return ${sees}${later}`;
  });
  await row('friend wins while they are away', async () => {
    const a = await join(), b = await join(); w.server.social.partyInvite(a.ref, b.ref.accountKey); w.server.social.partyAccept(b.ref, a.ref.accountKey);
    await a.there(at); await b.there(at); await nap(300); await begin(w, a, f, at);
    a.die(); await a.wakes(); await nap(300); b.awake(); const won = await wins(w, b, f, at), mine = a.kills(f.who);
    await a.there(at); await nap(4600); const sees = await a.sees(f.who);
    const later = a.kills(f.who) > 0 ? '' : ` | own win later ${await wins(w, a, f, at)}`;
    await done(a, b);
    return `friend ${won} | for the one away ${mine > 0 ? 'counts' : 'not'} | on return ${sees}${later}`;
  });
  await row('both die', async () => {
    const a = await join(), b = await join(); w.server.social.partyInvite(a.ref, b.ref.accountKey); w.server.social.partyAccept(b.ref, a.ref.accountKey);
    await a.there(at); await b.there(at); await nap(300); await begin(w, a, f, at);
    a.die(); await nap(100); b.die(); await a.wakes(); await b.wakes(); await nap(400); const left = copies(w, at);
    await a.there(at); await b.there(at); await nap(4600); const sees = `${await a.sees(f.who)}/${await b.sees(f.who)}`, won = await wins(w, a, f, at, b);
    const his = b.kills(f.who) > 0 ? 'counts' : 'not'; await done(a, b);
    return `after both deaths ${left} copies | on return ${sees} | win ${won} | for the friend ${his}`;
  });
  await row('the friend began it, they struck too, died, and he wins while they lie there', async () => {
    const a = await join(), b = await join(); w.server.social.partyInvite(b.ref, a.ref.accountKey); w.server.social.partyAccept(a.ref, b.ref.accountKey);
    await a.there(at); await b.there(at); await nap(300); await begin(w, b, f, at);
    a.die(); const won = await wins(w, b, f, at, a), mine = a.kills(f.who); await a.wakes(); await a.there(at); const sees = await a.sees(f.who);
    const later = a.kills(f.who) > 0 ? '' : ` | own win later ${await wins(w, a, f, at)}`; await done(a, b);
    return `friend ${won} | for the dead one ${mine > 0 ? 'counts' : 'not'} | on return ${sees}${later}`;
  });
  await row('leaves the game while dead', async () => {
    const a = await join(); await a.there(at); await begin(w, a, f, at); const pack = a.pack();
    a.die(); await nap(60); a.c.close(); await nap(500);
    const b = await Fighter.join(w, a.c.name, f, a.c); const where = await b.wakes(12_000); const same = b.pack() === pack ? 'kept all' : `PACK CHANGED ${pack} -> ${b.pack()}`;
    await b.there(at); await nap(4600); const sees = await b.sees(f.who), won = await wins(w, b, f, at); await done(b);
    return `wakes ${where} | ${same} | on return ${sees} | win ${won}`;
  });
  await row('a stranger beside', async () => {
    const a = await join(), s = await join(); await a.there(at); await s.there(at); await begin(w, a, f, at);
    a.die(); await a.wakes(); await nap(300); const before = await s.sees(f.who), his = await wins(w, s, f, at), mine = a.kills(f.who);
    await nap(500); await a.there(at); await nap(4600); const sees = await a.sees(f.who), own = mine > 0 ? 'had it' : await wins(w, a, f, at); await done(a, s);
    return `the stranger sees him: ${before}, win ${his} | the dead one ${mine > 0 ? 'was given it' : 'not'}, on return ${sees}, own win ${own}`;
  });
  return names;
}

const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, only: { type: 'string' }, lanes: { type: 'string' } } });
const libs = await loadLibs();
const todo = FIGHTS.filter((f) => !v.only || new RegExp(v.only, 'i').test(f.who)).map((f, i) => ({ f, i }));
const print = (s: string): void => { process.stdout.write(`@@ ${s}\n`); };
// A world for each row: whoever attacks on sight has one body for everybody, and lies there for the next ones.
let rows: string[] = ['alone'];
for (let r = 0; r < rows.length; r++) {
  const w = await openWorld([], v['data-dir']!, v.tables!, { libs, rules: { respawnDelaySeconds: 1, respawnCellKey: '-2,-9', respawnX: -11000, respawnY: -71000, respawnZ: 100 }, scale: 30 });
  const send = w.peer.tc.sendEvent.bind(w.peer.tc);
  w.peer.tc.sendEvent = ((name: string, body: Any) => { const more = name === 'ActorDeath' ? hitters.get(`c:${body.ref.__refnum.index}:${body.ref.__refnum.contentFile}`) : undefined;
    send(name, more ? { ...body, hitters: [...body.hitters, ...more] } : body); }) as never;
  const left = [...todo];
  await Promise.all(Array.from({ length: Number(v.lanes ?? 6) }, async () => { for (let t = left.shift(); t; t = left.shift()) { const names = await play(w, t.f, t.i, rows[r], print); if (names.length > rows.length) rows = names; } }));
  await w.close();
}
process.exit(0);
