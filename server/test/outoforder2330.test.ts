// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2330 on: OUT OF ORDER, TOGETHER. One friend has done a part of a quest before anybody asked for it (killed the target, picked
// up the thing, searched the place), the other has not. Then the quest is given to one of them, to both, or to the friend first, and the two go on
// side by side. On the real server with the retail tables; who answers is asked of the retail dialogue, and nobody follows a plan's lines: each
// says whatever the people of the quest have for them at that moment, also the lines only for somebody who comes out of turn.
// Judged against the same person who does it out of turn ALONE: whoever can end the quest alone can end it here; nobody has a thing, a rank or
// standing twice, and nobody less than alone (gold is not credited, a friend is paid for helping: only counted).
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<built set> OMW_PLANS=<plans>] [OMW_ORDER=all|<ids, a pattern>] ~/room.sh 4 -- npx tsx --test test/outoforder2330.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';
import { HelperRewards } from '../src/core/helperrewards';
import { tmpDir } from './tmpdirs';
import { fetched, fresh, meet, run, stateOf, talk, type Body, type Did, type HPlan, type PlanStep, type Seam, type Tools } from './hostile';
import { HostileWorld, Soul, fence } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail data (OMW_MWDATA)';
const PICK = process.env.OMW_ORDER === 'all' ? /./ : new RegExp(process.env.OMW_ORDER ?? '^(a1_2|a2_1|b1_u|c0_|fg_(rat|egg|telv|orc|verethi)|mg_(flowers|fake|sharn|staff)|tg_(diamond|manor)|hh_|hr_founder|ht_muck|ht_slave)', 'i');
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const helped = new Map<string, number>(), payHelper = HelperRewards.prototype.reward;
HelperRewards.prototype.reward = function (w, h, q, i) { const g = payHelper.call(this, w, h, q, i); helped.set(h.charId, (helped.get(h.charId) ?? 0) + g); return g; };

/** With OMW_ORDER=all: differences looked at and right, or this model's own. */
const KNOWN: Record<string, string> = {
  hr_calderadisrupt: 'Garisa ends HR_CalderaCorrupt and gives this quest in one line, with 5 reputation: a friend beside gets the end credited, and the 5 again for the book they hand in themselves',
  tg_ss_generosity1: 'Stacey wants the gloves worn (TGglove): this model puts them on only where the plan says so',
  bm_frostgiant1: "the trolls' own count (OnDeath) is not played by this model: findings 1552, 1553",
  co_8a: 'one ordinary pick more',
  co_13: "the attackers' own count (ColonyNord, OnDeath) is not played by this model",
};
/** Two rewards for one forged deed (HH_ReplaceDocs, findings 789, 1620): who has the one goes without the other, and who
 *  still holds the deed is not without: Curio and Arvel buy it at any time, also after the end (their lines ask for the deed only). */
const EITHER: Record<string, string> = { 'murdrum ring': 'amulet of domination', 'amulet of domination': 'murdrum ring' };
/** Two endings with one stage: Edryno pays 1000 and 10 reputation instead of 500 and 5 when Vedelea was saved, and two friends saved her. */
const BETTER = { quest: 'hh_odirniran', gold: 1000, rep: 10 };
/** Whom a script sets on each other (the duel of HR_CowardDisgrace): the player strikes no blow, and a friend who looks on has no part in the death. */
const DUEL = new Set(['brethas deras', 'rothis nethan']);
/** A page that also takes the numbers a credited stage raises (SelfRaise, finding 736). */
class Page extends Soul {
  private seen = 0;
  override hear(): void {
    super.hear();
    const ev = this.c.inbox.events;
    if (this.seen > ev.length) this.seen = 0;
    for (; this.seen < ev.length; this.seen++) if (ev[this.seen]!.name === 'SelfRaise') { const n = ((ev[this.seen]!.value as { add?: Record<string, number> }).add ?? {})['reputation'] ?? 0; for (const b of [this.body, this.said]) b.stats.set('reputation', (b.stats.get('reputation') ?? 0) + n); }
  }
}

type Row = { items?: Record<string, Record<string, number>>; raises?: Record<string, Record<string, number>>; standing?: Record<string, { rep?: Record<string, number> }>; branches?: number[] };
let quests: Record<string, Row> = {};
let world: HostileWorld, tools: Tools, table: ContentTable, plans: HPlan[] = [];
before(async () => {
  if (!MW) return;
  const tool = (name: string, out: string): void => { const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../tools/${name}`, import.meta.url)), '--out-dir', out, '--data-dir', MW], { encoding: 'utf8', maxBuffer: 64 << 20 }); assert.equal(r.status, 0, r.stderr.slice(0, 500)); };
  const tables = process.env.OMW_TABLES || tmpDir('order-tables-'), out = process.env.OMW_PLANS || tmpDir('order-plans-');
  if (!process.env.OMW_TABLES) tool('scan-quests.mjs', tables);
  if (!process.env.OMW_PLANS) tool('quest-plans.mjs', out);
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (dir: string) => string[] };
  tools = { db: loadDialogue(defaultContentList(MW)), answer };
  const raw = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')) as HPlan[] | { plans: HPlan[] };
  plans = (Array.isArray(raw) ? raw : raw.plans).filter((p) => p.steps?.length && PICK.test(p.id)).map(fetched);
  for (const [topic, d] of (tools.db as unknown as { dials: Map<string, { infos: Map<string, { actor?: string; result?: string }> }> }).dials) for (const i of d.infos.values()) {
    if (i.actor) for (const m of lc(i.result).replace(/;.*$/gm, '').matchAll(/^\s*journal[\s,]+"?([^",\r\n]+?)"?[\s,]+\d+/gm)) { const k = `${m[1]!.trim()}|${lc(i.actor)}`, l = more.get(k) ?? []; if (!l.includes(topic)) l.push(topic); more.set(k, l); }
  }
  const json = (f: string): never => JSON.parse(readFileSync(join(tables, f), 'utf8')) as never;
  table = ContentTable.defaults(); quests = json('phase-quests.json');
  table.effectTables = buildEffectTables(json('phase-ref-effects.json'), json('phase-quests.json')); table.setStoryKills(json('story-kills.json')); table.setStoryTalk(json('story-talk.json'));
  world = new HostileWorld(tools, tables, { rules: { respawnDelaySeconds: 0 } });
  await world.start();
});
after(async () => { await world?.stop(); });

/** What somebody does in the world, not in a talk: done once, and it can be done before anybody asks. */
const HARD = new Set(['item', 'dead', 'journal', 'worn', 'put', 'local', 'global', 'led', 'soul', 'spell']);
const soft = (s: PlanStep): Seam[] => (s.seams ?? []).filter((m) => !HARD.has(m.k));
const thing = (m: Seam): boolean => m.k === 'item' || m.k === 'dead';
const at = (b: Body, p: HPlan): number => b.journal.get(p.id) ?? -1;
const restore = (b: Body, from: Body): void => { Object.assign(b, from.clone()); };

/** Whether the script that writes a step's stage would write it for `b`: the journal tests around its line. `later` = it was not there when it happened. */
function scriptSays(p: HPlan, s: PlanStep, b: Body, prev: number, later = false): boolean {
  const text = tools.db.scripts.get(lc(s.script)) ?? tools.db.scripts.get(tools.db.scriptOf.get(lc(s.npc)) ?? '');
  if (!text) return at(b, p) >= prev && !later;
  const ifs: { arms: string[]; now: string }[] = [];
  let seen = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = lc(raw.replace(/;.*$/, '')).trim(), k = /^(if|elseif|else|endif)\b(.*)$/.exec(l);
    if (k) { const top = ifs[ifs.length - 1]; if (k[1] === 'if') ifs.push({ arms: [], now: k[2]! }); else if (k[1] === 'endif') ifs.pop(); else if (top) { top.arms.push(top.now); top.now = k[2] ?? ''; } continue; }
    const j = /^journal[\s,]+"?([^",]+?)"?[\s,]+(\d+)/.exec(l);
    if (!j || j[1]!.trim() !== p.id || Number(j[2]) !== s.stage) continue;
    seen = true;
    const once = ifs.some((f) => /on(death|murder|activate|pcadd|pcequip|knockout)/.test(f.now)), tests = ifs.flatMap((f) => [{ t: f.now, want: true }]);
    if (later && once) continue;
    const ok = tests.every(({ t }) => { const m = /getjournalindex[\s,]+"?([\w' -]+?)"?\s*\)?\s*(==|!=|>=|<=|>|<)\s*(\d+)/.exec(t); if (!m) return true; const x = b.journal.get(m[1]!.trim()) ?? 0, y = Number(m[3]); return m[2] === '==' ? x === y : m[2] === '!=' ? x !== y : m[2] === '>=' ? x >= y : m[2] === '<=' ? x <= y : m[2] === '>' ? x > y : x < y; });
    if (ok) return true;
  }
  return seen ? false : at(b, p) >= prev && !later;
}

type Move = { what: string; did: Did[]; npc: string; kills?: [string, number][] };
type Way = { back?: boolean };
const writes = (r: string | undefined, quest: string): number => Math.max(-1, ...[...lc(r).replace(/;.*$/gm, '').matchAll(/^\s*journal[\s,]+"?([^",\r\n]+?)"?[\s,]+(\d+)/gm)].filter((m) => m[1]!.trim() === quest).map((m) => Number(m[2])));
/** `quest|speaker` -> the topics under which that speaker has a line that writes the quest. */
const more = new Map<string, string[]>();
/** One talk that brings `b` on in the quest, or undefined: the plan's lines, then whatever else its people say to somebody who stands where `b` stands. */
function say(b: Body, p: HPlan, way: Way): Move | undefined {
  const talks = p.steps.filter((s) => s.act === 'talk' && s.npc), was = b.clone(), have = at(b, p);
  for (const s of way.back ? [...talks].reverse() : talks) {
    if (s.stage !== undefined && s.stage <= have) continue;
    for (const liked of [undefined, 100, 40, 0]) {
      restore(b, was); meet(b, liked === undefined ? soft(s) : soft(s).filter((m) => m.k !== 'disposition'));
      if (liked !== undefined) b.disp.set(lc(s.npc), liked);
      const t = talk(tools, b, s);
      if (t.ok && at(b, p) > have) return { what: `says ${s.stage} to ${s.npc}`, did: t.did, npc: lc(s.npc) };
    }
  }
  // A question left open is answered first.
  for (const [npc, menu] of b.menus) if (menu.quest === p.id && menu.stage === have) for (const c of [1, 2, 3, 4, 5]) {
    const a = tools.answer(tools.db, { npc, topic: menu.topic, cell: talks.find((s) => lc(s.npc) === npc)?.cell ?? '', state: stateOf(tools, b, npc, c) });
    if (!a.info || writes(a.result, p.id) <= have) continue;
    const did = run(tools, b, a.result, npc).did;
    b.menus.delete(npc);
    return { what: `answers ${c} to ${npc}`, did, npc };
  }
  const asked = new Set<string>();
  for (const s of talks) for (const topic of [s.topic ?? 'greeting', 'greeting', ...(more.get(`${p.id}|${lc(s.npc)}`) ?? [])]) {
    const npc = lc(s.npc), key = `${npc}|${topic}`;
    if (asked.has(key)) continue;
    asked.add(key);
    restore(b, was); meet(b, soft(s));
    const one = (choice?: number) => tools.answer(tools.db, { npc, topic, cell: s.cell ?? '', state: stateOf(tools, b, npc, choice) });
    const raises = (r: string | undefined): number => writes(r, p.id);
    const asks = (r: string | undefined): boolean => /^\s*choice[\s,"]/im.test((r ?? '').replace(/;.*$/gm, ''));
    let a = one(), did: Did[] = [], path = '';
    for (let depth = 0; a.info && depth < 5; depth++) {
      const up = raises(a.result) > at(b, p), more = asks(a.result);
      if (!up && !more) break;
      did = [...did, ...run(tools, b, a.result, npc).did]; path += ` ${a.info}`;
      if (!more) break;
      const next = [1, 2, 3, 4, 5].map((c) => one(c)).filter((x) => x.info && x.info !== a.info), best = next.find((x) => raises(x.result) > at(b, p)) ?? next.find((x) => asks(x.result));
      if (!best) break;
      a = best;
    }
    if (at(b, p) > have) return { what: `hears${path} (${at(b, p)}) from ${npc} on "${topic}"`, did, npc };
  }
  restore(b, was);
  return undefined;
}
/** The next thing to do in the world for `b`: what the first step ahead of them needs. `done`: what was done before anybody asked. */
function act(b: Body, p: HPlan, done: ReadonlySet<PlanStep>): Move | undefined {
  const have = at(b, p);
  let prev = -1;
  for (const s of p.steps) {
    const was = prev; prev = Math.max(prev, s.stage ?? -1);
    if ((s.stage ?? -1) <= have) continue;
    const c = b.clone(), stats = JSON.stringify([...b.stats]), m = meet(b, (s.seams ?? []).filter((x) => HARD.has(x.k) && !(x.k === 'journal' && (b.journal.get(lc(x.quest)) ?? -1) >= x.value!) && !(x.k === 'item' && (b.items.get(lc(x.id)) ?? 0) >= (x.n ?? 1)) && !(x.k === 'dead' && (b.dead.get(lc(x.npc)) ?? 0) >= (x.n ?? 1))));
    const did: Did[] = m.stages.map(([quest, stage]) => ({ op: 'journal', quest, stage, raised: true }));
    const kills = [...m.kills];
    if (s.act !== 'talk' && scriptSays(p, s, b, was, done.has(s))) {
      if (s.act === 'kill' && s.npc && !b.dead.get(lc(s.npc))) { b.dead.set(lc(s.npc), 1); kills.push([lc(s.npc), 1]); }
      b.journal.set(p.id, s.stage);
      for (const x of s.also ?? []) if (x.npc) b.locals.set(`${lc(x.npc)}|${lc(x.name)}`, x.value); else b.globals.set(lc(x.name), x.value);
      did.push({ op: 'journal', quest: p.id, stage: s.stage, raised: true });
      return { what: `does ${s.stage}`, did, npc: '', kills };
    }
    if (m.items.length || m.kills.length || m.stages.length || [...b.locals].length !== [...c.locals].length || JSON.stringify([...b.globals]) !== JSON.stringify([...c.globals]) || JSON.stringify([...b.stats]) !== stats) return { what: `gets ready for ${s.stage}`, did, npc: '', kills };
    restore(b, c);
    if (s.act === 'talk') return undefined;
  }
  return undefined;
}
/** Before anybody asked: the deaths and things of these steps, and what their scripts write then. */
function early(b: Body, p: HPlan, steps: readonly PlanStep[]): void {
  for (const s of steps) {
    meet(b, (s.seams ?? []).filter(thing));
    if (s.act === 'kill' && s.npc) b.dead.set(lc(s.npc), Math.max(1, b.dead.get(lc(s.npc)) ?? 0));
    if (s.act !== 'talk' && scriptSays(p, s, b, Infinity)) b.journal.set(p.id, s.stage);
  }
}
const does = (s: PlanStep): boolean => (s.seams ?? []).some(thing) || s.act === 'kill';
/** In every guild and House the quest asks for, at the rank it asks for, from the start: only what the quest itself gives is compared. */
const member = (b: Body, p: HPlan): Body => { for (const s of p.steps) meet(b, s.seams?.filter((m) => m.k === 'faction')); return b; };
/** Alone, from `b` on, until nothing brings them further. */
function alone(b: Body, p: HPlan, done: ReadonlySet<PlanStep>, way: Way, stood?: Set<number>): string[] {
  const told: string[] = [];
  for (let i = 0; i < 60; i++) { const m = say(b, p, way) ?? act(b, p, done); if (!m) break; told.push(m.what); stood?.add(at(b, p)); }
  return told;
}

test('finding 2330: who has done a part of a quest before anybody asked ends it beside a friend as alone, and is paid once', { skip, timeout: 7_200_000 }, async () => {
  const q = [...plans], wrong: string[] = [], shut: string[] = [];
  let runs = 0, moves = 0;
  await Promise.all(Array.from({ length: 8 }, async (_, lane) => {
    const w = new Page(world, `W${lane}o`), f = new Page(world, `F${lane}o`), us = [w, f];
    for (const u of us) await u.create('balmora, guild of fighters');
    world.server.social.partyInvite(w.me, f.me.accountKey); world.server.social.partyAccept(f.me, w.me.accountKey);
    const killed = (u: Page, kills: readonly [string, number][]): void => { if (kills.length) world.server.playerStore.update(u.charId, (doc) => { const d = doc as unknown as { kills?: Record<string, number> }; for (const [id, n] of kills) (d.kills ??= {})[id] = Math.max(n, d.kills[id] ?? 0); }); };
    for (let p = q.shift(); p; p = q.shift()) {
      const doing = p.steps.filter(does), ends = new Set(p.finished ?? []);
      const plain = member(fresh(), p); alone(plain, p, new Set(), {});
      if (at(plain, p) < p.steps[p.steps.length - 1]!.stage) { shut.push(`${p.id}: ${at(plain, p)}`); continue; }
      for (const D of [...(doing.length > 1 ? [doing] : []), ...doing.map((s) => [s])]) for (const back of [false, true]) for (const both of [false, true]) {
        const done = new Set(D), way = { back }, start = member(fresh(), p); early(start, p, D);
        const single = start.clone(), road = alone(single, p, done, way), n = p.steps.length, ahead = both ? done : new Set<PlanStep>(), first = member(fresh(), p);
        if (both) early(first, p, D);
        const firstAlone = first.clone(); alone(firstAlone, p, ahead, {});
        // k: how far the first is when the friend speaks up; -1: turn by turn.
        for (let k = -1; k <= n; k++) {
          runs++;
          const tell: string[] = [`${p.id}: done before: ${D.map((s) => s.stage).join('+')}${back ? ', last one first' : ''}; ${both ? 'by both; ' : ''}${k < 0 ? 'turn by turn' : `the friend speaks up after ${k}`}`];
          for (const [u, b] of [[w, first], [f, start]] as [Page, Body][]) {
            await u.settle(); u.become(b, p.steps[0]!.cell ?? u.cell);
            world.server.playerStore.update(u.charId, (doc) => { (doc as unknown as { kills: Record<string, number> }).kills = Object.fromEntries(b.dead); });
          }
          await Promise.all(us.map((u) => fence(u.c)));
          const paid = new Map(us.map((u) => [u, helped.get(u.charId) ?? 0]));
          const move = async (u: Page, other: Page | undefined, m: Move | undefined, who: string): Promise<boolean> => {
            if (!m) return false;
            moves++; tell.push(`${who} ${m.what}`);
            killed(u, m.kills ?? []);
            // Whether the friend beside the killer has the death too: the server's own rule (keepsForStory, findings 1180, 472).
            const lower = (b: Body): Record<string, number> => Object.fromEntries(b.journal);
            if (other) for (const [id, c] of m.kills ?? []) if (!DUEL.has(id) && table.effectTables?.ownDeaths?.has(id) !== true && !table.storyGoesOnWith(id, lower(other.body), [lower(u.body)], table.isKillEffect(id, 'faction'))) { killed(other, [[id, c]]); other.body.dead.set(id, Math.max(c, other.body.dead.get(id) ?? 0)); }
            for (const d of m.did) u.did(d, m.npc);
            u.tick(); await fence(u.c); if (other) await other.settle(); await u.settle();
            return true;
          };
          let spoke = k < 0;
          const friendSpeaks = async (): Promise<void> => { spoke = true; for (let i = 0; i < 30 && await move(f, w, say(f.body, p!, way), 'friend'); i++); };
          for (let i = 0; i < 60; i++) {
            for (const u of us) u.awake();
            if (i === k) await friendSpeaks();
            const went = await move(w, f, say(w.body, p, {}) ?? act(w.body, p, ahead), 'first');
            if (!(k < 0 && await move(f, w, say(f.body, p, way) ?? act(f.body, p, done), 'friend')) && !went) break;
          }
          if (!spoke) await friendSpeaks();
          // The first goes home; the friend goes on alone.
          tell.push('--');
          const left = f.body.clone(), stoodAt = (u: Page): Set<number> => new Set((world.server.playerStore.getCached(u.charId)?.journalLog ?? []).filter((e) => lc(e.q) === p!.id).map((e) => e.i)), alsoAt = stoodAt(f);
          tell.push(...alone(left, p, done, way, alsoAt).map((x) => `friend ${x}`));
          const bad: string[] = [], over = (s: string): void => { bad.push(s); };
          // Another road than alone, or a step passed over with the friend: right as long as they have what the stages they stood at give, and one ending's pay.
          const row = quests[p.id] ?? {}, right = (stood: ReadonlySet<number>, has: number, most: number, gives: (i: number) => number | undefined): boolean => {
            const all = [...stood].map((i) => [i, gives(i) ?? 0] as const), sum = all.reduce((n, [, g]) => n + g, 0);
            return has > most ? has <= sum && all.filter(([i, g]) => g > 0 && row.branches?.includes(i)).length <= 1 : has >= sum;
          };
          const judge = (who: string, what: string, has: number, a: number, c: number, stood: ReadonlySet<number>, gives: (i: number) => number | undefined): void => {
            if ((has > Math.max(a, c) || has < Math.min(a, c)) && !right(stood, has, Math.max(a, c), gives)) over(`the ${who}'s ${what}: ${has}, alone ${a}, in order ${c}`);
          };
          const endOf = (b: Body): string => (at(b, p!) < 0 ? 'none' : ends.has(at(b, p!)) || at(b, p!) >= p!.steps[n - 1]!.stage ? 'over' : `${at(b, p!)}`);
          for (const [who, b, mine, u, stood] of [['friend', left, single, f, alsoAt], ['first', w.body, firstAlone, w, stoodAt(w)]] as [string, Body, Body, Page, Set<number>][]) {
            if (endOf(mine) === 'over' && endOf(b) !== 'over') over(`the ${who} is stuck at ${at(b, p)}, alone ${at(mine, p)}`);
            const gold = b.got.get('gold_001') ?? 0;
            if (!(p.id === BETTER.quest && gold === BETTER.gold) && gold > Math.max(mine.got.get('gold_001') ?? 0, plain.got.get('gold_001') ?? 0) + (helped.get(u.charId) ?? 0) - paid.get(u)!) over(`the ${who} has ${gold} gold of it, alone ${mine.got.get('gold_001') ?? 0}`);
            for (const id of new Set([...b.got.keys(), ...mine.got.keys()])) if (id !== 'gold_001' && !(EITHER[id] && !b.got.get(id) && (b.got.get(EITHER[id]) || b.items.get('bk_landdeedfake_hhrd')))) judge(who, id, b.got.get(id) ?? 0, mine.got.get(id) ?? 0, plain.got.get(id) ?? 0, stood, (i) => row.items?.[i]?.[id]);
            for (const id of new Set([...b.factions.keys(), ...mine.factions.keys()])) if (!(p.id === BETTER.quest && b.factions.get(id)?.rep === BETTER.rep)) judge(who, `rep in ${id}`, b.factions.get(id)?.rep ?? 0, mine.factions.get(id)?.rep ?? 0, plain.factions.get(id)?.rep ?? 0, stood, (i) => row.standing?.[i]?.rep?.[id]);
            judge(who, 'reputation', b.stats.get('reputation') ?? 0, mine.stats.get('reputation') ?? 0, plain.stats.get('reputation') ?? 0, stood, (i) => row.raises?.[i]?.['reputation']);
          }
          if (bad.length && !(p.id in KNOWN)) wrong.push(`${bad.join('; ')}\n    ${tell.join('\n    ')}\n    (alone: ${road.join(', ')})`);
        }
      }
    }
    for (const u of us) u.c.close();
  }));
  console.log(`# plans ${plans.length}, not played by this model ${shut.length}, runs ${runs}, moves ${moves}, wrong ${wrong.length}`);
  if (process.env.OMW_ORDER_OUT) writeFileSync(process.env.OMW_ORDER_OUT, [`plans ${plans.length}, runs ${runs}, moves ${moves}, wrong ${wrong.length}`, ...shut.map((s) => `not played: ${s}`), ...wrong].join('\n'));
  assert.ok(runs > 20, `${runs} runs`);
  assert.equal(wrong.length, 0, `${wrong.length} of ${runs}: ${wrong.slice(0, 4).join('\n')}`);
});
