// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A ROUTE OF QUEST STEPS PLAYED BY TWO FRIENDS, one of them a step behind, with a reload at every step, on the tables of the
// retail files (OT3-1063 passes 204 and 205; firsthours.test.ts, vivecerrands.test.ts). The one ahead does each step; the
// friend beside them is credited, or does it themselves where credit is not given. Both pages go in turn, the friend's
// sometimes the moment a gift was sent. After every step both have the stage, its topics, every thing it hands over and
// every point it raises exactly once, and each page is told all of it when it comes back.
import type test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import { contentRef, groupWorld, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';
import { Quests } from '../src/core/quests';
import { onLog } from '../src/log';

const MISSED_MS = 300;

export type Route = [string, number[]][];
type Pack = Record<string, number>;
interface Quest { stages: number[]; items?: Record<string, Pack>; handIn?: Record<string, Pack>; topics?: Record<string, string[]>; raises?: Record<string, Pack>;
  standing?: Record<string, { rep?: Pack; raise?: string[]; join?: string[] }> }

/** A THIRD FRIEND ON A BAD LINE (pass 206): one page from the first step to the last, whose line dies at every step. The friend's
 *  gift goes into the dead line, or it lands and the word of it does not, or both do and only the pack is missing. All the
 *  while they play on: they sell and pay with the gold they hold. The page is a model of the game's own rules at a warm resume
 *  (global.lua restoreTick, reconcile.lateGives, identity.lua lateRaises, the outbox).
 *  Pass 207: they are also in the guilds the route works for and earn a point of their own at every step, fall ill and are
 *  cured by a friend, steal, are seen by the simulator, and pay the guard, all of it on that line (1383, 1385, 1440). */
const GUILDS = ['fighters guild', 'mages guild', 'thieves guild', 'temple'];
interface Standing { rank: number; rep: number }
interface Life { fac: Record<string, Standing>; gifts: Record<string, string[]>; book: Set<string>; bounty: number; base: number }
interface BadLine { f: Friend; token: string; pack: Pack; nums: Pack; had: Set<string>; seq: number; unacked: { seq: number; name: string; body: Record<string, unknown> }[]; read: number; gold: number }

/** `scriptClasses`: as the game ships since 2026-12-25 (each script on the page or on the simulator, not on both). */
export async function playRoute(t: test.TestContext, ROUTE: Route, scriptClasses = false): Promise<{ step: number; own: number; handed: number }> {
  const dir = tmpDataDir();
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'scan-quests.mjs'), '--out-dir', dir, join(MW!, 'Morrowind.esm')], { stdio: 'ignore' });
  const tables = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
  const table = tables['phase-quests.json'] as Record<string, Quest>;
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 1000 }, ...(scriptClasses ? { sharing: { scriptClasses } } : {}) }, undefined, tables) /* a reload a second */;
  const was = Quests.MISSED_AFTER_MS; Quests.MISSED_AFTER_MS = MISSED_MS; t.after(() => { Quests.MISSED_AFTER_MS = was; }); // 8 s, at every step
  const logged: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e['event'] === 'quest.party_credit_own_hand_in') logged.push(e as Record<string, unknown>); }));
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId)!;
  const packOf = (f: Friend): Pack => {
    const out: Pack = {};
    for (const i of doc(f).inventory ?? []) if (i.n > 0) out[i.id.toLowerCase()] = (out[i.id.toLowerCase()] ?? 0) + i.n;
    return out;
  };
  const engine = new Map<Friend, Pack>([[a, {}], [b, {}]]); // what each page's pack holds
  const nums = new Map<Friend, Pack>([[a, {}], [b, {}]]); // the reputation and the skills on each page
  const START: Pack = { reputation: 1, 'skills:mercantile': 30, 'skills:axe': 30, 'attributes:strength': 40 };
  const numsOf = (f: Friend): Pack => ({ reputation: doc(f).stats?.reputation ?? -1, 'skills:mercantile': doc(f).stats?.skills?.['mercantile'] ?? -1,
    'skills:axe': doc(f).stats?.skills?.['axe'] ?? -1, 'attributes:strength': doc(f).stats?.attributes?.['strength'] ?? -1 });
  const tell = (f: Friend) => {
    const n = nums.get(f)!;
    f.c.sendEvent('PlayerAttributes', { strength: n['attributes:strength']! });
    f.c.sendEvent('PlayerSkills', { mercantile: n['skills:mercantile']!, axe: n['skills:axe']! });
    f.c.sendEvent('PlayerLevel', { level: 1, reputation: n['reputation']! });
  };
  const standingOf = (row: Quest, stage: number, to: Record<string, Standing>): string[] => {
    const st = row.standing?.[String(stage)];
    if (!st) return [];
    for (const f of st.join ?? []) if (!((to[f]?.rank ?? 0) > 0)) to[f] = { rank: 1, rep: to[f]?.rep ?? 0 };
    for (const [f, n] of Object.entries(st.rep ?? {})) if ((to[f]?.rank ?? 0) > 0) to[f]!.rep += n;
    for (const f of st.raise ?? []) if ((to[f]?.rank ?? 0) > 0) to[f]!.rank++;
    return [...new Set([...(st.join ?? []), ...Object.keys(st.rep ?? {}), ...(st.raise ?? [])])].filter((f) => to[f] !== undefined);
  };
  for (const f of [a, b]) { nums.set(f, { ...START }); tell(f); await until(() => JSON.stringify(numsOf(f)) === JSON.stringify(START), `${f.name}'s numbers`); }
  const wantNums: Pack = { ...START };
  const want = { journal: {} as Record<string, number>, items: {} as Pack, topics: new Set<string>() };
  const add = (p: Pack, more: Pack) => { for (const [id, n] of Object.entries(more)) p[id.toLowerCase()] = (p[id.toLowerCase()] ?? 0) + n; };
  /** What the line hands over, and what it takes for that. */
  const trade = (p: Pack, gives: Pack, takes: Pack) => { add(p, gives); for (const [id, n] of Object.entries(takes)) if (((p[id] ?? 0) - n) > 0) p[id]! -= n; else delete p[id]; };
  const questItems = (p: Pack): Pack => Object.fromEntries(Object.entries(p).filter(([id]) => id !== 'gold_001').sort());
  const declare = (f: Friend) => f.c.sendEvent('PlayerInventory', { items: Object.entries(engine.get(f)!).map(([id, n]) => ({ id, n })) });
  const reload = async (f: Friend): Promise<void> => {
    f.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), `${f.name} is gone`);
    f.c = await TestClient.connect(w.server.port);
    t.after(() => f.c.close());
    await f.c.joinExisting(f.name);
    f.c.sendEvent('ChargenComplete', {}); // as every page does at each login (finding 1586: somebody still in creation is credited nothing)
    f.c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await until(() => w.server.roster.inWorld().some((p) => p.name === f.name && p.cellKey === GROUP_CELL), `${f.name} is back`);
    f.me = w.server.roster.inWorld().find((p) => p.name === f.name)!;
    f.id = f.me.id;
    const sync = (await f.c.waitEvent('JournalSync')).value as { quests: Record<string, number>; topics: string[] };
    for (const [q, i] of Object.entries(want.journal)) assert.equal(sync.quests[q], i, `${f.name} is told ${q} ${i} at the join`);
    for (const topic of doc(f).topics ?? []) assert.ok(sync.topics.includes(topic), `${f.name} is told the topic ${topic}`);
    engine.set(f, packOf(f)); // the page builds the pack of the record
    declare(f);
    nums.set(f, numsOf(f)); // and its numbers
    tell(f);
  };
  // ---- the third friend
  const c: BadLine = { f: await w.join('Cael'), token: '', pack: { gold_001: 300 }, nums: { ...START }, had: new Set(), seq: 0, unacked: [], read: 0, gold: 300 };
  const say = (name: string, body: Record<string, unknown>, heard: boolean): void => {
    const seq = ++c.seq;
    c.unacked.push({ seq, name, body });
    if (heard) c.f.c.sendEvent(name, { ...body, oseq: seq });
  };
  const gain = (id: string, n: number, heard: boolean): void => { add(c.pack, { [id]: n }); say('PlayerItemAcquired', { id, n }, heard); };
  /** The page takes what lies on its line: AdminGive and SelfRaise. */
  const hear = (heard: boolean): void => {
    for (const e of c.f.c.inbox.events.slice(c.read)) {
      const v = e.value as { k: string; recordId: string; count: number; add: Pack };
      if (e.name === 'AdminGive') { c.had.add(v.k); gain(v.recordId.toLowerCase(), v.count, heard); }
      if (e.name === 'SelfRaise') { c.had.add(v.k); add(c.nums, v.add); }
      if (e.name === 'FactionUpdate') guildNews(e.value as GuildNews, heard);
      if (e.name === 'SelfSpells') {
        const b = e.value as { add?: string[]; remove?: string[] };
        for (const s of b.add ?? []) life.book.add(s);
        for (const s of b.remove ?? []) if (life.book.delete(s)) say('PlayerSpellbook', { add: [], remove: [s] }, heard);
      }
      if (e.name === 'PlayerCrime') { // global.lua: the record, and what we have not told yet
        const total = (e.value as { total: number }).total, unsent = life.bounty - life.base;
        life.base = total; life.bounty = total + unsent;
        sayBounty(life.bounty, heard);
      }
      if (e.name === 'CrimeUpdate') life.bounty = life.base = (e.value as { bounty: number }).bounty;
    }
    c.read = c.f.c.inbox.events.length;
  };
  const guilds = (): Record<string, Standing> => Object.fromEntries(GUILDS.map((g) => [g, { rank: 2, rep: 10 }]));
  const life: Life = { fac: guilds(), gifts: {}, book: new Set(['fireball']), bounty: 0, base: 0 };
  const wantFac = guilds(); // what the steps give, and the points of their own
  let law = 0; // what they are wanted for, whoever knows of it
  w.server.playerStore.update(c.f.charId, (d) => { d.factions = Object.fromEntries(GUILDS.map((g) => [g, { rank: 2, reputation: 10 }])); });
  const sayGuild = (f: string, heard: boolean): void => say('FactionUpdate', { factionId: f, rank: life.fac[f]!.rank, reputation: life.fac[f]!.rep, had: life.gifts[f] ?? [] }, heard);
  const sayBounty = (level: number, heard: boolean): void => { life.bounty = level; say('CrimeUpdate', { bounty: level, base: life.base }, heard); life.base = level; };
  type GuildNews = { factionId: string; rank: number; reputation?: number; add?: { k: string; rank?: number; reputation?: number; join?: boolean } };
  /** quests.lua MP_FactionUpdate: a credit once, on what the page has; anything else as it stands. */
  const guildNews = (v: GuildNews, heard: boolean): void => {
    const f = v.factionId, mine = life.fac[f];
    if (v.add) {
      if (c.had.has(v.add.k)) return;
      c.had.add(v.add.k);
      life.gifts[f] = [...(life.gifts[f] ?? []), v.add.k].slice(-8);
      if (mine && (mine.rank > 0 || v.add.join)) {
        life.fac[f] = { rank: Math.max(mine.rank, 1) + (v.add.rank ?? 0), rep: mine.rep + (v.add.reputation ?? 0) };
        if (life.fac[f]!.rank !== v.rank || life.fac[f]!.rep !== (v.reputation ?? 0)) sayGuild(f, heard);
        return;
      }
    }
    life.fac[f] = { rank: v.rank, rep: v.reputation ?? 0 };
  };
  const given = new Set<string>(); // every gold the server ever sent, seen or not
  const goldSent = (): void => {
    for (const e of eventsOf(c.f.c, 'AdminGive') as { k: string; recordId: string; count: number }[])
      if (e.recordId.toLowerCase() === 'gold_001' && !given.has(e.k)) { given.add(e.k); c.gold += e.count; }
  };
  const redial = async (cold = false): Promise<void> => {
    goldSent();
    const conn = await TestClient.connect(w.server.port);
    t.after(() => conn.close());
    conn.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
    await conn.waitJson('SessionHelloOk');
    if (c.token) conn.sendJson({ t: 'SessionResume', token: c.token }); else conn.login('Cael', 'hunter22');
    const hi = await conn.waitJson('SessionWelcome');
    conn.sendJson({ t: 'SessionReady' });
    conn.sendEvent('ChargenComplete', {});
    conn.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await until(() => w.server.roster.inWorld().some((p) => p.id === hi['playerId'] && p.cellKey === GROUP_CELL), 'Cael is back');
    const me = w.server.roster.inWorld().find((p) => p.id === hi['playerId'])!;
    goldSent(); // what came on the old line since
    c.f.c = conn; c.f.id = me.id; c.f.me = me; c.token = hi['sessionToken'] as string; c.read = 0;
    w.awake(c.f);
    const r = (hi['playerRecord'] ?? { invSrv: [] }) as { inventory?: { id: string; n: number }[]; invSrv: string[]; gives?: { k?: string; id: string; n: number; line?: boolean }[]; raises?: { k: string; add: Pack }[];
      factions?: Record<string, { rank: number; reputation?: number }>; standings?: { k: string; factionId: string; add: GuildNews['add'] }[]; spells?: string[]; spellsGone?: string[]; bounty?: number };
    if (cold) { c.pack = Object.fromEntries((r.inventory ?? []).map((i) => [i.id.toLowerCase(), i.n])); c.nums = numsOf(c.f); }
    for (const id of r.invSrv) c.pack[id] = r.inventory?.find((i) => i.id.toLowerCase() === id)?.n ?? 0;
    const applied = (hi['serverFlags'] as { oseq?: number } | undefined)?.oseq ?? me.oseqApplied ?? 0;
    c.unacked = c.unacked.filter((e) => e.seq > applied);
    // quests.lua restoreStanding: the record's, but for what is still waiting here; then the credits this page has not had.
    const waits = (name: string, f?: string) => c.unacked.filter((e) => e.name === name && (f === undefined || e.body['factionId'] === f)).at(-1)?.body;
    for (const [f, st] of Object.entries(r.factions ?? {})) if (!waits('FactionUpdate', f)) life.fac[f] = { rank: st.rank, rep: st.reputation ?? 0 };
    if (r.bounty !== undefined && !waits('CrimeUpdate')) life.bounty = life.base = r.bounty;
    for (const e of c.unacked) conn.sendEvent(e.name, { ...e.body, oseq: e.seq });
    for (const g of r.standings ?? []) {
      const st = r.factions?.[g.factionId], mine = waits('FactionUpdate', g.factionId);
      if (!st || c.had.has(g.k)) continue;
      if (!mine || (mine['had'] as string[]).includes(g.k)) { c.had.add(g.k); life.gifts[g.factionId] = [...(life.gifts[g.factionId] ?? []), g.k].slice(-8); continue; }
      guildNews({ factionId: g.factionId, rank: st.rank, ...(st.reputation !== undefined ? { reputation: st.reputation } : {}), add: g.add! }, true);
      const now = life.fac[g.factionId]!;
      if (now.rank !== mine['rank'] || now.rep !== mine['reputation']) sayGuild(g.factionId, true);
    }
    // identity.lua keepLiveSheet: the page's own book, less what the server took out, and what the record has more.
    for (const s of r.spellsGone ?? []) if (!(r.spells ?? []).includes(s) && life.book.delete(s)) say('PlayerSpellbook', { add: [], remove: [s] }, true);
    for (const s of r.spells ?? []) if (!waits('PlayerSpellbook') || !c.unacked.some((e) => e.name === 'PlayerSpellbook' && (e.body['remove'] as string[]).includes(s))) life.book.add(s);
    for (const g of r.gives ?? []) if (g.k && !c.had.has(g.k)) { c.had.add(g.k); if (!cold && !r.invSrv.includes(g.id.toLowerCase())) gain(g.id.toLowerCase(), g.n, true); }
    for (const u of r.raises ?? []) if (!c.had.has(u.k)) { c.had.add(u.k); if (!cold) add(c.nums, u.add); }
  };
  const declareC = async (what: string): Promise<void> => {
    c.f.c.sendEvent('PlayerInventory', { items: Object.entries(c.pack).filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })) });
    const n = c.nums;
    c.f.c.sendEvent('PlayerAttributes', { strength: n['attributes:strength']! });
    c.f.c.sendEvent('PlayerSkills', { mercantile: n['skills:mercantile']!, axe: n['skills:axe']! });
    c.f.c.sendEvent('PlayerLevel', { level: 1, reputation: n['reputation']! });
    const mine = JSON.stringify(Object.entries(c.pack).filter(([, k]) => k > 0).sort());
    await until(() => JSON.stringify(Object.entries(packOf(c.f)).sort()) === mine, `${what}: Cael's pack is told`)
      .catch(() => assert.deepEqual(packOf(c.f), c.pack, `${what}: Cael's pack is told`));
  };
  c.f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Cael'), 'the first page is gone');
  await redial();
  w.party(a, c.f);
  await declareC('the start');
  say('PlayerSpellbook', { add: ['fireball'], remove: [] }, true);
  let step = 0, own = 0, handed = 0;
  for (const [quest, route] of ROUTE) for (const stage of route) {
    const what = `${quest} ${stage}`, row = table[quest]!;
    assert.ok(row.stages.includes(stage), `${what} is a stage of the game`);
    const gives = row.items?.[String(stage)] ?? {}, ups = row.raises?.[String(stage)] ?? {};
    // Finding 1620: this line takes a thing for its reward and stays open to whoever still has theirs. Such a friend is credited with the stage
    // and not with the reward: they hand their own in and are paid by the line, once (friendhandsin1620.test.ts plays that talk).
    const takes = row.handIn?.[String(stage)] ?? {}, open = Object.keys(takes).length > 0;
    if (open) assert.deepEqual([ups, row.standing?.[String(stage)]], [{}, undefined], `${what}: a hand-in that pays in things only`);
    const theirsStill = async (f: Friend): Promise<void> => {
      await until(() => logged.some((e) => e['event'] === 'quest.party_credit_own_hand_in' && e['questId'] === quest && e['index'] === stage && e['to'] === f.name), `${what}: ${f.name} keeps theirs`);
      for (const id of Object.keys(gives)) assert.equal(packOf(f)[id.toLowerCase()] ?? 0, want.items[id.toLowerCase()]! - gives[id]!, `${what}: ${f.name} is not paid ${id} with the credit`);
    };
    if (open) handed += 2; // each friend below does so once, credited before or not
    add(wantNums, ups);
    w.awake(a); w.awake(b);
    trade(engine.get(a)!, gives, takes); add(nums.get(a)!, ups); // the line's own result, on the page that talks
    // Cael, the line still good: ill at every other step, and stopped by a guard at every fourth, wanted since the ones before.
    const way = step % 4, ill = step % 2 === 0, fine = step % 5 === 3 && law > 0;
    if (ill) { life.book.add('ataxia'); say('PlayerSpellbook', { add: ['ataxia'], remove: [] }, true); await until(() => doc(c.f).spells?.includes('ataxia') === true, `${what}: Cael is ill`); }
    if (fine) { w.peer.sendEvent('PlayerArrest', { id: c.f.id, guard: contentRef(300) }); await c.f.c.waitEvent('PlayerArrest'); }
    a.c.sendEvent('JournalEntry', { questId: quest, index: stage });
    declare(a); tell(a);
    want.journal[quest] = stage;
    trade(want.items, gives, takes);
    await until(() => doc(a).journal?.[quest] === stage, `${what}: Avis`);
    // Finding 1560: a step taken in a friend's first seconds back waits until their page is up.
    await until(() => doc(b).journal?.[quest] === stage, `${what}: Brannoc's credit`, MISSED_MS + 250).catch(() => {});
    if (doc(b).journal?.[quest] !== stage) { // not given with the friend's step: it is there to be done
      own++;
      trade(engine.get(b)!, gives, takes); add(nums.get(b)!, ups);
      b.c.sendEvent('JournalEntry', { questId: quest, index: stage });
      declare(b); tell(b);
      await until(() => doc(b).journal?.[quest] === stage, `${what}: Brannoc, by themselves`);
    } else {
      await until(() => eventsOf(b.c, 'JournalEntry').some((e) => e['questId'] === quest && e['index'] === stage), `${what}: Brannoc is told`);
      if (open) {
        await theirsStill(b);
        trade(engine.get(b)!, gives, takes);
        declare(b);
        await until(() => JSON.stringify(questItems(packOf(b))) === JSON.stringify(questItems(want.items)), `${what}: Brannoc hands theirs in`);
      } else if (step % 2 === 1) { // the gift lands and is declared; else the page goes with it still on its way
        for (const [id, n] of Object.entries(gives)) await until(() => eventsOf(b.c, 'AdminGive').some((e) => e['recordId'] === id && e['count'] === n), `${what}: ${id}`);
        add(engine.get(b)!, gives); add(nums.get(b)!, ups);
        declare(b); tell(b);
      }
    }
    if (Object.keys(gives).length > 0) await until(() => JSON.stringify(questItems(packOf(a))) === JSON.stringify(questItems(want.items)), `${what}: Avis's pack`).catch(() => assert.deepEqual(questItems(packOf(a)), questItems(want.items), `${what}: Avis's pack`));
    // Cael: credited beside them, or does it later; the line dies in one of four ways, and the gold moves meanwhile.
    if (doc(c.f).journal?.[quest] === stage) {
      await until(() => eventsOf(c.f.c, 'JournalEntry').some((e) => e['questId'] === quest && e['index'] === stage), `${what}: Cael is told`);
      if (open) {
        await theirsStill(c.f);
        trade(c.pack, {}, takes);
        for (const [id, n] of Object.entries(gives)) gain(id.toLowerCase(), n, way > 1);
      } else for (const [id, n] of Object.entries(gives)) await until(() => eventsOf(c.f.c, 'AdminGive').some((e) => e['recordId'] === id && e['count'] === n), `${what}: Cael's ${id}`);
    } else {
      add(c.nums, ups);
      say('JournalEntry', { questId: quest, index: stage }, way > 1);
      trade(c.pack, {}, takes);
      for (const [id, n] of Object.entries(gives)) gain(id.toLowerCase(), n, way > 1);
      for (const f of standingOf(row, stage, life.fac)) sayGuild(f, way > 1);
    }
    standingOf(row, stage, wantFac);
    if (ill) { w.peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: c.f.id, spellsRemove: ['ataxia'] }] }); await until(() => doc(c.f).spells?.includes('ataxia') === false, `${what}: a friend cures Cael`); }
    if (step % 3 === 2) { const was = doc(c.f).bounty ?? 0; w.peer.sendEvent('PlayerCrime', { id: c.f.id, bounty: 40, kind: 'assault' }); law += 40; await until(() => doc(c.f).bounty === was + 40, `${what}: Cael is seen`); }
    if (way > 0) hear(way > 1); // 1: it landed, and the word of it is lost. 0: it never landed.
    const paid = step % 3 === 0 ? Math.min(35, c.pack['gold_001'] ?? 0) : 0;
    if (paid) { c.pack['gold_001']! -= paid; c.gold -= paid; } // a trainer: the server hears of it with the pack
    if (step % 3 === 1) { gain('gold_001', 25, way > 1); c.gold += 25; }
    const guild = GUILDS[step % GUILDS.length]!; // a point of their own
    life.fac[guild]!.rep++; wantFac[guild]!.rep++; sayGuild(guild, way > 1);
    if (step % 3 === 1) { law += 5; sayBounty(life.bounty + 5, way > 1); } // a theft
    if (fine) { law -= life.bounty; sayBounty(0, way > 1); }
    if (way === 3) await declareC(what);
    await redial();
    if (step % 5 === 4) await redial(); // and once more before the pack
    await until(() => doc(c.f).journal?.[quest] === stage, `${what}: Cael's stage`);
    hear(true);
    await declareC(what);
    goldSent();
    await until(() => { hear(true); return (doc(c.f).bounty ?? 0) === law && life.bounty === law; }, `${what}: wanted for ${law}`)
      .catch(() => assert.deepEqual([doc(c.f).bounty ?? 0, life.bounty], [law, law], `${what}: what Cael is wanted for, on the record and on the page`));
    const facOf = (): Record<string, Standing> => Object.fromEntries(Object.entries(doc(c.f).factions ?? {}).map(([f, st]) => [f, { rank: st.rank, rep: st.reputation ?? 0 }]));
    const same = (x: object, y: object): boolean => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y).sort());
    await until(() => { hear(true); return same(facOf(), wantFac) && same(life.fac, wantFac); }, `${what}: Cael's guilds`)
      .catch(() => { assert.deepEqual(facOf(), wantFac, `${what}: Cael's guilds, on the record`); assert.deepEqual(life.fac, wantFac, `${what}: Cael's guilds, on the page`); });
    await until(() => { hear(true); return doc(c.f).spells?.includes('ataxia') !== true && !life.book.has('ataxia'); }, `${what}: Cael is well again`);
    assert.deepEqual(questItems(packOf(c.f)), questItems(want.items), `${what}: Cael has each thing once`);
    assert.equal(packOf(c.f)['gold_001'] ?? 0, c.gold, `${what}: Cael's gold`);
    await until(() => JSON.stringify(numsOf(c.f)) === JSON.stringify(wantNums), `${what}: Cael's points`).catch(() => assert.deepEqual(numsOf(c.f), wantNums, `${what}: Cael has each point once`));
    await reload(b);
    if (step % 3 === 0) await reload(a);
    for (const f of [a, b]) {
      assert.equal(doc(f).journal?.[quest], stage, `${what}: ${f.name}'s journal`);
      assert.deepEqual(questItems(packOf(f)), questItems(want.items), `${what}: ${f.name} has each thing once`);
      assert.deepEqual(numsOf(f), wantNums, `${what}: ${f.name} has each point once`);
    }
    step++;
  }
  t.diagnostic(`${step} steps, ${own} done by the friend themselves, ${handed} times a friend handed their own in`);
  return { step, own, handed };
}
