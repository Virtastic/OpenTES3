// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO HAS TO BE LED SOMEWHERE, WALKED BY A PARTY, IN ANY ORDER. Three friends and a stranger, one lost pilgrim; whoever is asked to
// lead him, walks on, travels away (a strider, a Recall), comes back, drops out, logs in again, leaves the party, joins it. After
// every step the same few rules must hold, and at the end each of them, alone, must still be able to finish.
// ESCMIX_WORLDS=1: each of them has killed other people in these places, so their worlds differ from the start. Red until finding 2069
// (OT3-3416) is mended: a party that ends beside him leaves him on one screen only.
//   ESCMIX_SEEDS=1-40 ESCMIX_STEPS=14 ESCMIX_LOG=1 OMW_FAST=6
import './fasttime';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as HOME, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', Q = 'pilgrimage', FAR = '20,20';
const PLACES = [HOME, '0,1', '0,2', 'Old Shrine', '5,5'] as const;
const GOAL = '5,5';
const OTHERS = process.env.ESCMIX_WORLDS === '1' ? PLACES.map((c, i) => [c, `c:${60 + i}:0`, `c:${60 + i}:1`] as const) : [];
const REFS: Record<string, Record<string, { id: string; stages?: string[] }>> = { ...Object.fromEntries(OTHERS.map(([c, k], i) => [c, { [k]: { id: `townsman${i}` } }])), [HOME]: {
  ...(OTHERS[0] ? { [OTHERS[0][1]]: { id: 'townsman0' } } : {}), 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } };
const [from, to] = (process.env.ESCMIX_SEEDS ?? '1').split('-').map(Number) as [number, number | undefined];
const STEPS = Number(process.env.ESCMIX_STEPS ?? 10);

function rng(seed: number): () => number {
  let s = seed * 2654435761 >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const middle = (cell: string): [number, number] => /^-?\d+,-?\d+$/.test(cell) ? cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number] : [0, 0];
const sees = (a: string | undefined, b: string): boolean => {
  if (a === b) return true;
  const e = (c?: string) => /^-?\d+,-?\d+$/.test(c ?? '') ? c!.split(',').map(Number) as [number, number] : undefined;
  const p = e(a), q = e(b);
  return !!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1;
};

class Mix {
  on = new Set<Friend>();
  asked = new Set<Friend>();
  log: string[] = [];
  deaths = 0;
  held = new Set<string>([HOME]);
  constructor(readonly t: TestContext, public w: GroupWorld, readonly all: Friend[], readonly party: Friend[], readonly r: () => number) { for (const f of all) this.on.add(f); }
  pick<T>(l: readonly T[]): T { return l[Math.floor(this.r() * l.length)]!; }
  doc(f: Friend) { return this.w.server.playerStore.getCached(f.charId); }
  stage(f: Friend): number { return this.doc(f)?.journal?.[Q] ?? 0; }
  async write(f: Friend, index: number): Promise<void> {
    f.c.sendEvent('JournalEntry', { questId: Q, index });
    await until(() => this.stage(f) >= index, `stage ${index}`, 30_000);
  }
  fact(f: Friend) { return this.doc(f)?.facts?.[HOME]?.[X]; }
  copies(): { cell: string; phase: string; follow?: number }[] {
    return [...PLACES, FAR].flatMap((cell) => this.w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live')
      .map((v) => ({ cell, phase: v.phase, ...(v.follow === undefined ? {} : { follow: v.follow }) })));
  }
  /** The copies `f` has on the screen. */
  seen(f: Friend) { return this.copies().filter((v) => sees(f.me.cellKey, v.cell) && v.phase === this.w.server.world.avatarPhaseKey(f.me, v.cell)); }
  /** Has the world `f` stands in a place for theirs (finding 747: a friend's with a walk or a death of its own has none)? */
  room(f: Friend, cell: string): boolean {
    const deps = (this.w.server.escorts as unknown as { deps: { worldOf(c: string, cell: string): string } }).deps;
    const host = this.all.find((o) => o.charId === deps.worldOf(f.charId, cell));
    return !host || host === f || JSON.stringify({ ...this.fact(host), under: 0 }) === JSON.stringify({ ...this.fact(f), under: 0 });
  }
  who(id?: number): string { return this.all.find((f) => f.id === id)?.name ?? `?${String(id)}`; }
  state(): string {
    return this.all.map((f) => { const x = this.fact(f), d = this.doc(f);
      return `${f.name}${this.on.has(f) ? '' : '(off)'}@${f.me.cellKey} q${this.stage(f)} ${x ? `${x.t}${x.t === 'moved' ? `:${x.cell}` : ''}${'id' in x && x.id ? '*' : ''}` : '-'}${d?.escortWaits?.[X] ? ` w${JSON.stringify(d.escortWaits[X].at?.cell ?? 'home')}${d.escortWaits[X].aside ? 'aside' : ''}` : ''}${d?.escortGuests?.[X] ? ' guest' : ''}`; }).join(' | ')
      + ' || ' + this.copies().map((v) => `${v.cell}->${this.who(v.follow)}`).join(' ');
  }
  async hold(cell: string): Promise<number> {
    if (!this.held.has(cell) || this.w.server.world.holderOf(cell) === undefined) {
      const [x, y] = middle(cell);
      this.w.peer.sendCellChange(cell, x, y, 0);
      await until(() => this.w.server.world.holderOf(cell) !== undefined, `the peer holds ${cell}`, 60_000);
      this.held.add(cell);
    }
    return this.w.server.world['authority'].currentEpoch(cell) as number;
  }
  /** `f` goes; the one who follows them comes along, as through a door or on a strider. */
  async go(f: Friend, cell: string, led = true): Promise<void> {
    const before = f.me.cellKey!, mine = this.copies().filter((v) => v.follow === f.id && sees(before, v.cell));
    await this.w.walk(f, cell);
    if (!led) return;
    for (const v of mine) if (v.cell !== cell) await this.cross(v, cell);
  }
  async cross(v: { cell: string; phase: string }, cell: string): Promise<void> {
    const epoch = await this.hold(v.cell), [x, y] = middle(cell);
    this.w.peer.sendEvent('ActorCellChange', { cellKey: v.cell, epoch, ref: contentRef(50), vphase: v.phase, toCellKey: cell, x: x + 60, y, z: 0, rotZ: 0 });
    await settle(400);
  }
  async back(f: Friend): Promise<void> {
    const cell = f.me.cellKey!, c = await TestClient.connect(this.w.server.port), [x, y] = middle(cell);
    this.t.after(() => c.close());
    await c.joinExisting(f.name);
    c.sendCellChange(cell, x, y, 0);
    await until(() => this.w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`, 60_000);
    f.c = c; f.me = this.w.server.roster.inWorld().find((p) => p.charId === f.charId)!; f.id = f.me.id;
    this.on.add(f); this.w.awake(f);
  }
  async off(f: Friend): Promise<void> {
    f.c.close(); this.on.delete(f);
    await until(() => !this.w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`, 90_000);
  }
  grouped(): Friend[] { return this.party.filter((f) => this.w.server.social.partyMembers?.(f.me.accountKey) ?? false); }
  /** The quest's first line: the journal, then AiFollow. */
  canAsk(f: Friend): boolean {
    if (!this.on.has(f) || this.stage(f) >= 10) return false;
    return this.seen(f).some((v) => v.cell === f.me.cellKey) || (f.me.cellKey === HOME && this.fact(f) === undefined && this.w.server.world.refPresentFor(f.me, HOME, X));
  }
  async ask(f: Friend, too: Friend[] = []): Promise<string> {
    const at = this.seen(f).find((v) => v.cell === f.me.cellKey)?.cell ?? HOME;
    for (const p of [...too, f]) await this.write(p, 10);
    const out = this.w.server.world.onEscortOrder?.(f.me, HOME, at, X);
    this.asked.add(f);
    await settle(400);
    return String(out);
  }
  /** The script at the goal: Journal 70, AiWander. */
  async arrive(f: Friend): Promise<void> {
    await this.write(f, 70);
    this.w.server.world.onEscortOrderEnd?.(f.me, X);
    await settle(400);
  }
  async dies(): Promise<boolean> {
    const v = this.pick(this.copies().filter((c) => c.follow !== undefined));
    if (!v) return false;
    const epoch = await this.hold(v.cell);
    this.w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: v.cell, epoch, vphase: v.phase, deathNo: ++this.deaths, killedRecordId: 'lost pilgrim' });
    await settle(600);
    return true;
  }
  async restart(): Promise<void> {
    const on = [...this.on];
    for (const f of on) f.c.close();
    for (const f of this.all) f.id = -1;
    this.w.peer.close();
    await this.w.stop();
    this.w = await groupWorld(this.t, {}, REFS, {}, this.w.dataDir);
    this.held = new Set([HOME]);
    for (const f of on.sort(() => this.r() - 0.5)) await this.back(f);
  }
  rules(): string[] {
    const bad: string[] = [];
    const cs = this.copies();
    for (const f of this.all) {
      if (!this.on.has(f)) continue;
      const seen = this.seen(f), wait = this.doc(f)?.escortWaits?.[X], x = this.fact(f), stage = this.stage(f);
      if (seen.length > 1) bad.push(`${f.name} sees ${seen.length} of him`);
      if (stage === 10 && wait && !wait.aside) { // aside: the friend whose world this is has him dead or elsewhere (finding 747)
        const at = wait.at?.cell ?? HOME;
        if (sees(f.me.cellKey, at) && !seen.length && this.room(f, at)) bad.push(`${f.name} stands beside where he waits (${at}) and he is not walking`);
      }
      if (stage === 10 && this.asked.has(f) && !wait && x?.t !== 'dead') bad.push(`${f.name} was asked, is not at the end, and he follows them no more`);
      if (stage === 70 && wait) bad.push(`${f.name} is done and he still waits for them`);
      if (stage < 10 && x && !seen.length && !(x.t !== 'forked' && sees(f.me.cellKey, (x.t === 'moved' ? x.cell : this.doc(f)?.escortGuests?.[X]?.died) ?? '')) && !cs.some((v) => v.cell === (x.t === 'moved' ? x.cell : HOME))) bad.push(`${f.name} never had the quest and has ${JSON.stringify(x)}`);
    }
    for (const v of cs) {
      const lead = this.all.find((f) => f.id === v.follow);
      if (v.follow === undefined && !this.w.server.escorts.all().some((e) => e.cellKey === v.cell && e.phase === v.phase)) continue; // he stands where a walk ended
      const beside = [...this.on].filter((f) => this.seen(f).some((s) => s.cell === v.cell && s.phase === v.phase)
        && this.w.server.escorts.all().some((e) => e.cellKey === v.cell && e.phase === v.phase && e.members.includes(f.charId) && !e.joined?.has(f.charId))); // (whose world is only lent does not walk him on: finding 683)
      if (beside.length === 0) continue; // left behind by all of them: two minutes
      if (!lead || !this.on.has(lead)) bad.push(`the copy in ${v.cell} follows nobody (${this.who(v.follow)}), with ${beside.map((f) => f.name).join(', ')} beside it`);
      else if (!sees(lead.me.cellKey, v.cell)) bad.push(`the copy in ${v.cell} follows ${lead.name}, who is away, with ${beside.map((f) => f.name).join(', ')} beside it`);
    }
    return bad;
  }
  /** Quiet: every window (somebody away, somebody parted) has run out, or the rules hold. */
  async check(): Promise<void> {
    const end = Date.now() + 45_000;
    let bad = this.rules();
    await settle(2_500);
    while ((bad = this.rules()).length && Date.now() < end) await settle(500);
    if (process.env.ESCMIX_LOG) console.log(`   ${this.state()}`);
    assert.deepEqual(bad, [], `${this.log.join('\n')}\n${this.state()}`);
  }
}

const inParty = (m: Mix, f: Friend): boolean => m.party.some((o) => o !== f && m.w.server.partyPhase['deps'] !== undefined && (m.w.server.escorts as unknown as { deps: { together(a: string, b: string): boolean } }).deps.together(o.charId, f.charId));

async function step(m: Mix): Promise<void> {
  const say = (s: string): void => { m.log.push(s); if (process.env.ESCMIX_LOG) console.log(s); };
  const on = [...m.on], f = m.pick(on), roll = m.r();
  const led = on.filter((p) => m.copies().some((v) => v.follow === p.id && sees(p.me.cellKey, v.cell)));
  const askers = on.filter((p) => m.canAsk(p));
  if (askers.length && roll < (m.asked.size ? 0.12 : 0.7)) {
    const a = m.pick(askers), too = askers.filter((p) => p !== a && inParty(m, p) && inParty(m, a) && p.me.cellKey === a.me.cellKey && m.r() < 0.5);
    say(`${a.name} is asked to lead him${too.length ? `; ${too.map((p) => p.name).join(', ')} had the quest from the same talk` : ''}`); say(`  -> ${await m.ask(a, too)}`); return;
  }
  if (led.length && roll < 0.40) { // on the way, with some of those beside him
    const a = m.pick(led), cell = m.pick(PLACES), with_ = on.filter((p) => p !== a && p.me.cellKey === a.me.cellKey && m.r() < 0.6);
    say(`${a.name} leads him to ${cell}, with ${with_.map((p) => p.name).join(', ') || 'nobody'}`);
    if (m.r() < 0.5) for (const p of with_) await m.go(p, cell);
    await m.go(a, cell);
    for (const p of with_) if (p.me.cellKey !== cell) await m.go(p, cell);
    return;
  }
  if (roll < 0.52) { const cell = m.pick([FAR, ...PLACES]); say(`${f.name} goes to ${cell} without him`); await m.go(f, cell, false); return; }
  if (roll < 0.64) { // to where he is
    const x = m.fact(f), cell = x?.t === 'moved' ? x.cell : HOME;
    say(`${f.name} goes to him (${cell})`); await m.go(f, cell); return;
  }
  if (roll < 0.76 && on.length > 1) { say(`${f.name} drops out`); await m.off(f); return; }
  if (roll > 0.97) { say('the server starts again'); await m.restart(); return; }
  if (roll > 0.94) { if (await m.dies()) { say('he dies'); return; } }
  const gone = m.all.filter((p) => !m.on.has(p));
  if (roll < 0.90 && gone.length) { const g = m.pick(gone); say(`${g.name} logs in again`); await m.back(g); return; }
  const p = m.pick(m.party);
  if (!m.on.has(p)) { await m.go(f, HOME); say(`${f.name} goes home`); return; }
  const lead = m.party.find((o) => o !== p && m.on.has(o) && m.w.server.social.partySync(o.me, p.me.accountKey) === 'ok');
  if (lead) { if (m.r() < 0.4) { say(`${lead.name} lines the party up on ${p.name}`); await settle(400); return; } m.w.server.social.partySync(lead.me, lead.me.accountKey); }
  if (inParty(m, p)) { say(`${p.name} leaves the party`); m.w.server.social.partyLeave(p.me.accountKey); await settle(400); return; }
  const host = m.party.find((o) => o !== p && m.on.has(o) && (inParty(m, o) || m.party.every((z) => !inParty(m, z))));
  if (host) { say(`${p.name} joins ${host.name}`); try { m.w.party(host, p); } catch { try { m.w.party(p, host); } catch (e) { say(`  ${String(e)}`); } } await settle(400); }
}

/** Alone: goes to where he is, leads him to the goal, done. */
async function finish(m: Mix, f: Friend): Promise<void> {
  if (!m.on.has(f)) await m.back(f);
  m.w.server.social.partyLeave(f.me.accountKey);
  await settle(1_000);
  if (m.stage(f) === 70) return;
  if (m.fact(f)?.t === 'dead') {
    if (m.stage(f) === 10) return; // on the walk he died on
    await m.go(f, m.pick(['30,30', '-30,30']), false);
    await until(() => m.fact(f) === undefined, `${f.name} only came along: he is at home again\n${m.log.join('\n')}\n${m.state()}`, 60_000);
  }
  await m.go(f, m.doc(f)?.escortWaits?.[X]?.at?.cell ?? HOME);
  await m.check();
  if (m.canAsk(f)) m.log.push(`${f.name} asks: ${await m.ask(f)}`);
  await m.check();
  const his = (): boolean => m.copies().some((v) => v.follow === f.id && m.seen(f).some((s) => s.cell === v.cell));
  const end = Date.now() + 160_000; // a walk its people left behind goes on for two minutes, and its guest has him back then
  while (!his() && Date.now() < end) {
    await settle(300);
    if (his() || Date.now() < end - 120_000 || m.log.some((l) => l === `  he follows somebody else: ${f.name} away and back`)) continue;
    m.log.push(`  he follows somebody else: ${f.name} away and back`);
    if (process.env.ESCMIX_LOG) console.log(`NOTE ${f.name} away and back ${m.state()}`);
    await m.go(f, FAR, false); await settle(12_000);
    await m.go(f, m.doc(f)?.escortWaits?.[X]?.at?.cell ?? HOME, false);
    await settle(3_000);
    if (m.canAsk(f)) m.log.push(`  ${f.name} asks: ${await m.ask(f)}`);
  }
  assert.ok(his(), `${f.name} cannot lead him any more\n${m.log.join('\n')}\n${m.state()}`);
  await m.go(f, GOAL);
  await m.check();
  await m.arrive(f);
  await m.check();
}

for (let seed = from; seed <= (to ?? from); seed++) {
  test(`led by a party, in any order (seed ${seed})`, async (t) => {
    const r = rng(seed);
    const w = await groupWorld(t, {}, REFS);
    const all: Friend[] = [];
    for (const n of ['Avis', 'Brannoc', 'Cyra', 'Dorn']) all.push(await w.join(n));
    const party = all.slice(0, 3);
    w.party(party[0]!, party[1]!, party[2]!);
    await settle(600);
    for (const f of all) for (const [c, , k] of OTHERS) if (r() < 0.45) assert.ok(w.server.phaseFacts.set(f.charId, c, k, { t: 'dead' }), 'a townsman of theirs is dead');
    await settle(600);
    const m = new Mix(t, w, all, party, r);
    for (let i = 0; i < STEPS; i++) { await step(m); await m.check(); }
    for (const f of [...all].sort(() => r() - 0.5)) { m.log.push(`${f.name} finishes alone`); await finish(m, f); await m.go(f, FAR, false); }
  });
}
