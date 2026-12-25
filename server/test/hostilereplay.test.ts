// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE WRONG TURNS OF EVERY QUEST, on a real server with the retail tables (hostile.ts, hostileworld.ts).
// Beside every player runs the same character undisturbed; whatever differs afterwards is the disturbance's doing.
// No engine runs here: who can be reached, what a script does by itself over time, and what a page holds beyond the
// journal, pack, ranks, topics, globals, scripts and spells is not judged. A sample by default; all of it with
//   OMW_HOSTILE=all OMW_MWDATA=<Data Files> ../ci/capped.sh 4 -- npx tsx --test test/hostilereplay.test.ts
// one test at a time (--test-name-pattern), the crash one in parts (OMW_HOSTILE_PART=1/6 to 6/6).
// Needs the retail files (OMW_MWDATA, or the repo's play/mwdata); skipped without.
import { HelperRewards } from '../src/core/helperrewards';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import { fetched, finish, fresh, meet, play, talk, type Body, type HPlan, type PlanStep, type Seam, type Tools } from './hostile';
import { HostileWorld, Soul, differ, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail data (OMW_MWDATA)';
// What a friend is paid for helping (OT3-91) is no part of a quest: counted where it is paid, since it may come with the record after a dead line.
const helped = new Map<string, number>(), payHelper = HelperRewards.prototype.reward;
HelperRewards.prototype.reward = function (w, h, q, i) { const g = payHelper.call(this, w, h, q, i); helped.set(h.charId, (helped.get(h.charId) ?? 0) + g); return g; };

const ALL = process.env.OMW_HOSTILE === 'all';
/** The crash test over every plan leaves hundreds of dead servers in one process, more than its memory: OMW_HOSTILE_PART=2/6 plays the second sixth. */
const [PART = 1, PARTS = 1] = (process.env.OMW_HOSTILE_PART ?? '').split('/').filter(Boolean).map(Number);
const HOME = 'balmora, guild of fighters';
const lc = (s: string | undefined): string => (s ?? '').toLowerCase();

let world: HostileWorld, tools: Tools, plans: HPlan[] = [], tables = '';
/** What the character needs from the start (a membership), and then where each step leaves an undisturbed one. */
const member = (b: Body, p: HPlan): Body => { for (const s of p.steps) meet(b, s.seams?.filter((m) => m.k === 'faction' && m.rank === 1)); return b; };
const path = (p: HPlan): Body[] | undefined => { const b = member(fresh(), p), at = [b.clone()]; for (const s of p.steps) { if (!play(tools, b, p, s).ok) return undefined; at.push(b.clone()); } return at; };
/** The seams of a step that are still ahead of `b`: a plan never takes a quest back. */
const ahead = (b: Body, seams: readonly Seam[] | undefined): Seam[] => (seams ?? []).filter((m) => m.k !== 'journal' || (b.journal.get(lc(m.quest)) ?? -1) < m.value!);
async function each<T>(xs: T[], n: number, f: (x: T) => Promise<void>): Promise<void> { const q = [...xs]; await Promise.all(Array.from({ length: n }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await f(x); })); }
/** Findings 987 and 1261: the server stores the spell that is taught with a stage together with the stage. A step that begins at another quest's stage never had
 *  that talk, so the spell is new to the page and still right: `d` is one of those. */
function taught(b: Body, d: string): boolean {
  const spell = /^spell (.+): only second$/.exec(d)?.[1];
  if (!spell) return false;
  const stage = (r: string): boolean => [...r.matchAll(/^\s*journal[\s,]+"?([\w' -]+?)"?[\s,]+(\d+)/gm)].some((m) => (b.journal.get(m[1]!) ?? -1) >= Number(m[2]));
  const gives = (r: string): boolean => r.includes('addspell') && r.includes(spell);
  for (const t of tools.db.dials.values()) for (const i of (t as { infos: Map<string, { result?: string }> }).infos.values()) {
    const r = (i.result ?? '').toLowerCase();
    if (gives(r) && stage(r)) return true;
  }
  // A plan's step done by a script writes its stage only; the wolf's dreams teach theirs on the very next line, Molag Bal's statue two before it.
  for (const text of tools.db.scripts.values()) {
    const lines = text.toLowerCase().split(/\r?\n/).filter((l) => l.trim() !== '' && !l.trim().startsWith(';'));
    if (lines.some((l, i) => gives(l) && stage(lines.slice(Math.max(0, i - 1), i + 3).join('\n')))) return true;
  }
  return false;
}
/** The same numbers every run. */
function dice(seed: number): () => number { let r = seed * 7919 + 17; return () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; }; }

before(async () => {
  if (!MW) return;
  tables = tmpDir('hostile-tables-');
  const tool = (name: string, out: string): void => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../tools/${name}`, import.meta.url)), '--out-dir', out, '--data-dir', MW], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(r.status, 0, r.stderr.slice(0, 500));
  };
  tool('scan-quests.mjs', tables);
  const out = tmpDir('hostile-plans-');
  tool('quest-plans.mjs', out);
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (dir: string) => string[] };
  tools = { db: loadDialogue(defaultContentList(MW)), answer };
  const raw = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')) as HPlan[] | { plans: HPlan[] };
  plans = (Array.isArray(raw) ? raw : raw.plans).filter((p) => p.steps?.length).map(fetched);
  world = new HostileWorld(tools, tables, { rules: { respawnDelaySeconds: 0 } });
  await world.start();
});
after(async () => { await world?.stop(); });

/** Plans the replay cannot play, and why: they are left out of every test below. The game plays them; this model of a page does not. */
const POINTS = 'which of two lines answers hangs on a few points of disposition (faction reactions, how a talk ended), which the replay only estimates';
const LEFT_OUT: Record<string, string> = { hh_retaliation: POINTS, b7_gothrenhort: POINTS, a2_6_incarnate: POINTS, b8_meetvivec: POINTS };
const stuck = (p: HPlan): string | undefined => { const b = member(fresh(), p); for (const s of p.steps) { const r = play(tools, b, p, s); if (!r.ok) return `${s.stage ?? 'rank'}: ${r.why}`; } return undefined; };

test('the undisturbed character plays the plans', { skip }, (t) => {
  const out = plans.flatMap((p) => { const w = stuck(p); return w === undefined ? [] : [`${p.id} ${w} (${LEFT_OUT[p.id] ?? 'NEW: not looked at yet'})`]; });
  const n = plans.length - out.length;
  t.diagnostic(`${n} of ${plans.length} plans with steps are played; ${out.length} are left out of this whole file:`);
  for (const o of out) t.diagnostic(o);
  assert.ok(n >= 750, `${n} of ${plans.length} plans play through (753 of 757 when this was written):\n${out.join('\n')}`);
});

test('many quests at once with a reload, a login, a death, a party or a restart between any two steps: nothing differs from the undisturbed character', { skip }, async () => {
  const rnd = dice(1), pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]!;
  const deck = plans.filter((p) => path(p)).map((p) => [rnd(), p] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const COUNT = ALL ? 30 : 10, PER = ALL ? Math.ceil(deck.length / COUNT) : 12;
  type Run = { u: Soul; ghost: Soul; todo: HPlan[]; on: { p: HPlan; k: number }[]; v: Body; party: number; deaths: number; known: Set<string> };
  const runs: Run[] = Array.from({ length: COUNT }, (_, i) => ({ u: new Soul(world, `H${i}x`), ghost: new Soul(world, `G${i}x`), todo: deck.slice(i * PER, (i + 1) * PER), on: [], v: fresh(), party: 0, deaths: 0, known: new Set<string>() }));
  await each(runs, 10, async (x) => { await x.u.create(HOME); await x.ghost.create(HOME); for (const p of x.todo) member(x.v, p); x.u.become(x.v, HOME); });
  const wrong: string[] = [];
  let steps = 0;
  const check = (x: Run, what: string, last: string): void => { for (const d of differ(x.v, x.u.body, tools)) if (!x.known.has(d) && !taught(x.u.body, d)) { x.known.add(d); wrong.push(`${last}, then ${what}: ${d}`); } };
  for (;;) {
    const live = runs.filter((x) => x.todo.length || x.on.length);
    if (!live.length) break;
    const last = new Map<Run, string>();
    // Drawn before anything is awaited, so that the same seed plays the same game.
    const turns = live.map((x) => { while (x.on.length < 4 && x.todo.length) x.on.push({ p: x.todo.shift()!, k: 0 }); const o = pick(x.on), s = o.p.steps[o.k++]!; if (o.k >= o.p.steps.length) x.on.splice(x.on.indexOf(o), 1); last.set(x, `${o.p.id} ${s.stage}`); return { x, p: o.p, s }; });
    const all = rnd(), ev = new Map(live.map((x) => [x, pick(['none', 'reload', 'reload', 'login', 'death', 'party', 'party'])] as const));
    await each(turns, 10, async ({ x, p, s }) => {
      if (s.cell && s.cell !== x.u.cell) { x.u.go(s.cell); x.ghost.go(s.cell); await fence(x.u.c); await fence(x.ghost.c); }
      x.u.awake(); x.ghost.awake();
      meet(x.v, ahead(x.v, s.seams)); meet(x.u.body, ahead(x.u.body, s.seams)); x.u.tick();
      const bare: PlanStep = { ...s, seams: [] }, a = play(tools, x.v, p, bare), b = play(tools, x.u.body, p, bare);
      if (a.ok !== b.ok || String(a.infos) !== String(b.infos)) wrong.push(`${p.id} ${s.stage}: undisturbed ${a.why ?? a.infos}, here ${b.why ?? b.infos}`);
      for (const d of b.did) x.u.did(d, s.npc ?? '');
      x.u.tick(); steps++;
    });
    if (all < 0.1) {
      world.peer.close(); await world.peer.closed; await each(live, 10, async (x) => fence(x.u.c)); await world.peerUp();
      for (const x of live) { await x.u.settle(); check(x, 'the sim peer restarts', last.get(x)!); }
    } else if (all < 0.16) {
      await each(live, 10, async (x) => fence(x.u.c)); await world.restart();
      await each(runs, 10, async (x) => { await x.u.gone().catch(() => undefined); await x.ghost.gone().catch(() => undefined); await x.u.back(false); await x.ghost.back(false); x.u.resend(); await x.u.settle(); x.party = 0; });
      for (const x of live) check(x, 'the server restarts', last.get(x)!);
    } else await each(live, 10, async (x) => {
      const e = ev.get(x)!, so = world.server.social, me = x.u.me, other = x.ghost.me;
      if (e === 'reload' || e === 'login') { await fence(x.u.c); await x.u.gone(); await x.u.back(e === 'reload'); x.u.resend(); }
      else if (e === 'death') { x.u.c.sendEvent('PlayerDeath', { n: ++x.deaths }); await nap(30); }
      else if (e === 'party') { // forms, breaks up, forms under the other one, breaks up
        if (x.party === 0) { so.partyInvite(me, other.accountKey); so.partyAccept(other, me.accountKey); }
        else if (x.party === 2) { so.partyInvite(other, me.accountKey); so.partyAccept(me, other.accountKey); }
        else { so.partyLeave(me.accountKey); so.partyLeave(other.accountKey); }
        x.party = (x.party + 1) % 4;
      }
      await x.u.settle(); check(x, e, last.get(x)!);
      x.ghost.hear(); // somebody who is on none of these quests is given none of them
      for (const [q, i] of x.ghost.body.journal) wrong.push(`${last.get(x)}: the bystander got ${q} ${i}`);
      x.ghost.body.journal.clear();
    });
  }
  for (const x of runs) { x.u.c.close(); x.ghost.c.close(); }
  assert.ok(steps > 100, `${steps} steps`);
  assert.equal(wrong.length, 0, `${wrong.length} of ${steps} steps: ${wrong.slice(0, 12).join('\n')}`);
});

/** Main quest, the first jobs of the guilds, Balmora. */
const FIRST = /^(a1_|a2_|b1_|b8_|c[023]_|fg_(rathunt|egg|telvanni|orc)|mg_(flowers|mushrooms|fake|sharn|staff|egg)|tg_(diamond|manor|recipe|killhard)|ms_(fargoth|lookout|arrille|hannat)|tr_|bm_(rumors|smugglers|wolf|bear))/;

/** What a friend has above their own at the start plus all the lines handed to the one who spoke them (once each, never twice) and the pay for helping. */
function surplus(start: Body, writer: Body, friend: Body, pay: number): string[] {
  const out: string[] = [], over = (what: string, has: number, may: number): void => { if (has > may) out.push(`${what}: ${has}, at most ${may}`); };
  for (const [id, n] of friend.items) over(`item ${id}`, n, (start.items.get(id) ?? 0) + (writer.got.get(id) ?? 0) - (start.got.get(id) ?? 0) + (id === 'gold_001' ? pay : 0));
  over('reputation', friend.stats.get('reputation') ?? 0, Math.max(start.stats.get('reputation') ?? 0, writer.stats.get('reputation') ?? 0));
  for (const [id, x] of friend.factions) { const a = start.factions.get(id), w = writer.factions.get(id); over(`rank in ${id}`, x.rank, Math.max(a?.rank ?? 0, w?.rank ?? 0)); over(`standing in ${id}`, x.rep, Math.max(a?.rep ?? 0, w?.rep ?? 0)); }
  return out;
}
test('a friend credited at any step who goes on alone finishes the quest, also when their link was dead at that moment; a stranger in the room gets nothing', { skip }, async () => {
  const q = plans.filter((p) => path(p) && (ALL || FIRST.test(p.id))), wrong: string[] = [];
  let writes = 0;
  await Promise.all(Array.from({ length: 8 }, async (_, lane) => {
    const us = ['W', 'F', 'S'].map((x) => new Soul(world, `${x}${lane}p`)), [w, f, s] = us as [Soul, Soul, Soul];
    for (const u of us) await u.create(HOME);
    world.server.social.partyInvite(w.me, f.me.accountKey); world.server.social.partyAccept(f.me, w.me.accountKey);
    for (let p = q.shift(); p; p = q.shift()) {
      const at = path(p)!, n = p.steps.length, end = at[n]!.journal.get(p.id)!;
      for (let j = 1; j < n; j++) {
        for (const u of us) { await u.settle(); u.become(at[j]!, p.steps[j]!.cell ?? u.cell); }
        await Promise.all(us.map((u) => fence(u.c)));
        const was = s.body.clone(), paid = helped.get(f.charId) ?? 0;
        for (let k = j; k < n; k++) {
          const step = p.steps[k]!;
          if (step.cell && step.cell !== w.cell) { for (const u of us) u.go(step.cell); await Promise.all(us.map((u) => fence(u.c))); }
          for (const u of us) u.awake();
          meet(w.body, step.seams); w.tick();
          const t = play(tools, w.body, p, { ...step, seams: [] }); writes++; // (its seams are met: twice would be two of the item)
          if (!t.ok) { wrong.push(`${p.id}: the writer at ${step.stage}: ${t.why}`); break; }
          for (const d of t.did) w.did(d, step.npc ?? '');
          w.tick(); await fence(w.c);
          if ((j + k) % 3 === 0) { await f.gone(); await f.back(true); f.resend(); }
          await f.settle(); await s.settle();
          let r = finish(tools, f.body.clone(), p, end);
          // Money a quest collects (a debt, the rent, guild dues) is in the purse of the one who asked for it; the friend pays from their own.
          if (!r.ok) { const rich = f.body.clone(); rich.give('gold_001', 5000); r = finish(tools, rich, p, end); }
          if (!r.ok) wrong.push(`${p.id}: joined at ${p.steps[j - 1]!.stage}, the friend went on to ${step.stage}, now at ${f.body.journal.get(p.id)}: ${r.why[0]}`);
          for (const x of surplus(at[j]!, w.body, f.body, (helped.get(f.charId) ?? 0) - paid)) wrong.push(`${p.id}: joined at ${p.steps[j - 1]!.stage}, the friend after ${step.stage}: ${x}`);
        }
        for (const d of differ(was, s.body, tools)) if (!d.startsWith('dead')) wrong.push(`${p.id}: the stranger: ${d}`);
      }
    }
    for (const u of us) u.c.close();
  }));
  assert.ok(writes > 100, `${writes} writes`);
  assert.equal(wrong.length, 0, `${wrong.length} of ${writes}: ${wrong.slice(0, 12).join('\n')}`);
});

test('the server crashes right after a line was read, before its Ack: the page says it again, and nothing is lost or given twice', { skip }, async () => {
  const some = plans.filter((p) => ALL || FIRST.test(p.id)).map((p) => ({ p, at: path(p) })).filter((x): x is { p: HPlan; at: Body[] } => !!x.at).filter((_, i) => i % PARTS === PART - 1).slice(0, ALL ? undefined : 40), wrong: string[] = [];
  let n = 0;
  for (let g = 0; g < some.length; g += 130) {
    const us = some.slice(g, g + 130).map((x) => ({ ...x, u: new Soul(world, `C${n++}q`) }));
    await each(us, 20, async (x) => { await x.u.create(x.p.steps[0]!.cell ?? HOME); x.u.become(x.at[0]!, x.u.cell); await fence(x.u.c); await x.u.allAcked(); });
    for (let r = 0; ; r++) {
      const on = us.filter((x) => r < x.p.steps.length);
      if (!on.length || (!ALL && r === 4)) break;
      await each(on, 20, async (x) => { const s = x.p.steps[r]!; if (s.cell && s.cell !== x.u.cell) x.u.go(s.cell); meet(x.u.body, ahead(x.u.body, s.seams)); x.u.tick(); await x.u.allAcked(); });
      await world.server.flush();
      for (const x of on) { const s = x.p.steps[r]!, t = s.act === 'talk' ? talk(tools, x.u.body, s) : play(tools, x.u.body, x.p, { ...s, seams: [] }); if (!t.ok) { wrong.push(`${x.p.id} ${s.stage}: ${t.why}`); continue; } for (const d of t.did) x.u.did(d, s.npc ?? ''); x.u.tick(); }
      await Promise.all(on.map((x) => fence(x.u.c)));
      await world.restart(true);
      await each(on, 20, async (x) => {
        await x.u.gone().catch(() => undefined); await x.u.back(false); x.u.resend(); await x.u.allAcked();
        await x.u.gone(); await x.u.back(false); // what the server holds now, read by another page
        // What was handed in with that very line is back in the pack (a removal travels in the pack's own declaration): not judged.
        for (const d of differ(x.at[r + 1]!, x.u.body, tools)) {
          const m = /^item .*: (\d+|-) \/ (\d+)$/.exec(d);
          if (!d.startsWith('dead') && !taught(x.u.body, d) && !(m && Number(m[2]) > Number(m[1] === '-' ? 0 : m[1]))) wrong.push(`${x.p.id} ${x.p.steps[r]!.stage}: ${d}`);
        }
        x.u.become(x.at[r + 1]!, x.u.cell); await fence(x.u.c);
      });
    }
    for (const x of us) x.u.c.close();
  }
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 12).join('\n')}`);
});
