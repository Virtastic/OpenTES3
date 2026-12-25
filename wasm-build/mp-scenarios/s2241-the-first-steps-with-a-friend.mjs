// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2241: THREE WAYS TO LOSE THE MAIN QUEST IN ITS FIRST STEPS (findings 2067, 2412, 1602: OT3-3212, OT3-3363, OT3-2902). Three parts, each with two friends,
// a time limit and a verdict line of its own; one that fails or hangs is closed and the next begins. S2241_ONLY=2412 (or 2067,1602) plays only those.
//   2067. South Wall Cornerclub. B asks Bacola the way to Caius (stage 10) and lays the package for him down; A picks it up. B logs in anew: the package
//         is in the pack, and Caius takes it (14). Page log: "[mp] chargen repair: re-granting the package for Caius".
//         Red: the pack has none after the login, or Caius does not take B on.
//   2412. Arkngthand. A and B click the puzzle box before anybody sent them: nothing happens. 15 s later each gets a torch (a click is written down for good
//         with the first list of the pack 10 s after it, finding 915) and A's page is loaded anew: the box is there. B, now in A's party and not on the quest,
//         clicks it once more on its shelf: B has none, and it is there for A, who is sent for it and takes it, one, with stage 7. A lays it down: the server
//         refuses that for a quest thing (OT3-178, world.bound_drop_refused), and A has it still, one, at 7, in the pack and in the server's record. Then B's own
//         later game: B leaves the party, the page is loaded anew, Caius sends B too, and B gets one with stage 7. Server log: nothing for the early clicks, by
//         design ("world.kept_clicks_returned" would mean that one had been written down and was given back at the door; that is printed).
//         Red: the box is not there after a reload, or not to be had once sent; a click before that gives one; a refused drop loses or doubles it.
//         Not judged any more: a box on the floor and a friend's click on it. No player can lay one down (keptclicks2411.test.ts has that rule).
//   1602. Ilunibi, Soul's Rattle. A is sent to Dagoth Gares (A2_2_6thHouse 5), B in A's party is not, sees him all the same. He speaks first to whoever comes
//         within 1000 units, and B asks him about Dagoth Ur (40) in that window: closed and asked anew he is in a fight and talks to nobody (the run of 12-25).
//         That is not B's yet, nor is his death by A's hand. Then B brings Caius the package and asks for "orders": the first of the five (stage 18).
//         Server log: quest.talk_journal_corrected with refused 40. Red: B's A2_2_6thHouse is set, or Caius gives another answer.
//         He may strike B during the talk: a fight goes before a hold, and a menu protects nobody (DECISIONS-V2 OT3-535, decision 4). Logged, not judged.
// PLAYED as a player does: the talks (Bacola, Gares, Caius) through the dialogue window, the clicks on the box and the package by the hand's own activation
// (takeref:, takenet:), the book's Take button, the reload, the new login, the party.
// HOOKED (logged as SEAM): the stages before each scene (quest:), Gares switched on for A as the line that writes 5 does (setenabled:), the package and a torch given,
// more health, blows by hitn: (Boss Crito beside the box, Gares), the trips, and the laying down: the package by drop:, the box by the script command
// Player->Drop (drop: refuses a thing that came off a shelf). A topic that is not offered yet is taught and logged; Gares's before B comes near him.
// NOT JUDGED: a setup that did not come about, a click that never left the page (its ObjectTakeRequest is counted), a drop the server never heard of, Gares not
// speaking first, a line of his that did not write, a page that is gone, or the time limit; it says at what. After anything but a PASS it prints the journal, the places and the server's lines.
// NOT PLAYED: the box picked up with a window open, characters of the build before, the restart of the server (keptclicks2411.test.ts); Gares's later lines.
// Pinned to the retail files by server/test/s2241plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS.
// 5 minutes on 98b03052f, where 2067 passed and the other two asked for what no player can do; about 8 since, a guess, 15 at the most. The mended parts are unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, deadOrGoneExpr, hitUntil, killUntil, partyUp, realTables, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, countUntil, docByGlobal, give, hasExpr, pick, relogFresh, reloadPage, toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { bot, goodbye, pickTopic, teachTopic } from './_dialogue.mjs';
import { cellOf, closeWindows, poseOf, snapTo, srvLines } from './_dayone.mjs';
import { BLADES_JOIN, CAIUS, CAIUS_HOUSE, PACKAGE, goTo } from './_mq.mjs';
import { engineHas } from './_story.mjs';
import { invCount } from './_systems.mjs';
import { MARK, MARKS, converse, reaches, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  2067: 'the package for Caius, lost after asking the way, is back at the next login and he takes it',
  2412: 'the puzzle box clicked too early is still there when you are sent for it, and a friend who is not on the quest does not make yours vanish',
  1602: 'a friend nobody has sent yet, taken along to Dagoth Gares, still gets the first orders from Caius',
};
/** In the order they are played. */
export const ORDER = [2067, 2412, 1602];
/** The most a part may take, starts included; the scenario's own limit is above their sum. */
export const LIMIT_MS = { 2067: 4 * 60_000, 2412: 6 * 60_000, 1602: 5 * 60_000 };
export const timeoutMs = 18 * 60_000;
export const wantedOf = (only) => {
  const some = String(only ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  assert.ok(some.every((n) => ORDER.includes(n)), `S2241_ONLY=${only}: one or more of ${ORDER.join(', ')}`);
  return some.length ? ORDER.filter((n) => some.includes(n)) : ORDER;
};

export const FIRST = { quest: 'a1_1_findspymaster', given: 1, asked: 10, joined: 14, ordered: 18, orders: '2090431221919117613' };
export const WAY = { cell: 'Balmora, South Wall Cornerclub', via: 'in_hlaalu_room_door1', who: 'bacola closcius', topic: 'caius cosades', info: '3186332121516221787' };
export const CUBE = { quest: 'a1_2_antabolisinformant', sent: 1, took: 7, cell: 'Arkngthand, Cells of Hollow Hand', via: 'furn_dwrv_stool10', rec: 'misc_dwrv_ark_cube00', at: { x: 3519, y: 2779, z: 14726 },
  guard: 'boss crito', guardAt: { x: 3352, y: 2706, z: 14694 }, other: 'torch', FINAL_MS: 15_000 };
export const GARES = { quest: 'a2_2_6thhouse', sent: 5, says: 40, topic: 'dagoth ur', info: '14148643117627102', cell: "Ilunibi, Soul's Rattle", via: 'furn_6th_bells', rec: 'dagoth gares', at: { x: 4159, y: 4786, z: 12223 },
  far: { x: 2388, y: 3032, z: 12420 } }; // out of his sight's 2000 units, within the 4096 in which the simulator holds him for a talk
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2241');
const at = (p) => (p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?');
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const low = (s) => String(s).toLowerCase();

/** The part could not be put to the test: neither a pass nor a fail. */
class Unjudged extends Error {}
const gone = (e) => e?.mainThreadBlocked === true || /tab killed|main thread blocked|target closed|websocket is not open|not connected/i.test(String(e?.message ?? e));

/** Runs in the page: counts by name the events it sends from now on, and lets them all through. An event's frame: type 2 (u16), number (u32), length of the name, name. */
export function countSends(w) {
  const names = w.__s2241 = {}, send = w.WebSocket.prototype.send;
  w.WebSocket.prototype.send = function (d) {
    if (typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      if (u.length > 7 && u[0] === 2 && u[1] === 0) { const n = String.fromCharCode(...u.slice(7, 7 + u[6])); names[n] = (names[n] ?? 0) + 1; }
    }
    return send.call(this, d);
  };
  return 1;
}
const watch = (c) => c.eval(`(${countSends.toString()})(window)`);
const asked = async (c) => Number(await c.eval('(window.__s2241||{}).ObjectTakeRequest||0'));

/** Marks of its own for each part: the parts share one server and one store, and docByGlobal gives a record only when exactly one has the mark (12-25: the
 *  second part found the first part's as well, and read "-1 boxes" though A had the box). */
const TAGS = ['s41way', 's41box', 's41gar'];
export const marksOf = (tag) => { const k = TAGS.indexOf(tag); assert.ok(k >= 0, `no marks for "${tag}"`); return { a: MARKS.a + 10 * k, b: MARKS.b + 10 * k }; };

/** Two characters in `cell` at the same time, their stored records marked. */
async function two(ctx, P, tag, cell) {
  const boot = { ...BOOT, startCell: cell };
  const cs = await Promise.all(['a', 'b'].map((x) => ctx.launchClient(`${tag}-${x}`, '', boot).then((c) => { P.on(c); return c; })));
  await Promise.all(cs.map(async (c, i) => {
    const m = i ? marksOf(tag).b : marksOf(tag).a;
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: the journal is there`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(cell))}`, 120_000, `${c.name} starts in "${cell}"`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${c.name} sees the people of "${cell}"`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: the marker is set`);
  }));
  return { a: cs[0], b: cs[1], boot };
}
const full = (ctx, P, c) => { const stop = keepFull(ctx, c); P.stops.push(stop); return stop; };
const strong = (ctx, P, cs, steps) => Promise.all(cs.map(async (c) => { maxHp[c.name] = await toughen(ctx, c, steps); return full(ctx, P, c); }));
/** The numbers under which things of this record that somebody laid down lie on `c`'s page. */
const lying = async (c, rec) => Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(([, r]) => low(r) === rec).map(([net]) => net);
async function until(ctx, fn, ms, every = 500) {
  for (const end = Date.now() + ms; ; await ctx.sleep(every)) { const r = await fn(); if (r || Date.now() > end) return r; }
}
/** The hand on the box in its place. The hook's answer: what it took hold of, or { none }. */
async function reach(c, rec) {
  await c.eval("window.omw.state.takeRef = ''; 1");
  await c.cmd(`takeref:${rec}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name} reaches for ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.takeRef'));
}
/** The simulator's lines about this from `since` on (the server's time stamps). */
const peerSaid = (ctx, re, since) => srvEvents(ctx, 'simpeer.output').filter((e) => e.ts >= since && re.test(String(e.text)));
/** Clicks the box where it stands. It has to be there, and the click has to leave the page. */
async function clickBox(ctx, c, what) {
  await watch(c);
  const r = await reach(c, CUBE.rec);
  assert.ok(r.id && !r.none, `${c.name} finds no box to click (${what}): ${JSON.stringify(r)}`);
  assert.ok(await until(ctx, () => asked(c), 8_000), `${c.name}'s click never left the page (${what})`);
}
/** Sent for the box: one in the pack, and the stage its script writes with it. */
async function fetchBox(ctx, c, who) {
  const r = await reach(c, CUBE.rec);
  assert.ok(r.id && !r.none, `${who} was sent for the box and finds none: ${JSON.stringify(r)}`);
  assert.equal(await countUntil(ctx, c, CUBE.rec, (n) => n >= 1, 20_000), 1, `boxes in ${who}'s pack after the click`);
  assert.ok(await stageWithin(c, CUBE.quest, CUBE.took, STEP), `${who} took the box and the journal is not at ${CUBE.took} (${await stageNow(c, CUBE.quest)})`);
  ctx.log(`   ${who} has the box, one, and stage ${CUBE.took}`);
}
const stored = async (ctx, c, mark, quest) => Number(pick((await docByGlobal(ctx, MARK, mark))?.journal ?? {}, quest) ?? 0);

export const PARTS = {
  async 2067(ctx, P) {
    const M = FIRST;
    const { a, b, boot } = await P.setup('two friends in the cornerclub, B asks the way', async () => {
      const p = await two(ctx, P, 's41way', WAY.cell);
      await stageByHook(ctx, p.b, M.quest, M.given, "the captain's words and the tutorial are not played");
      seam(ctx, p.b, `${PACKAGE} given with give: (the captain hands it over)`);
      await give(ctx, p.b, PACKAGE);
      await partyUp(ctx, p.a, [[p.b, 's41way-b']]);
      await converse(ctx, p.b, WAY.who, [{ topic: WAY.topic, expectInfo: WAY.info }]);
      await reaches(p.b, M.quest, M.asked, "Bacola's answer");
      return p;
    });
    await P.setup('the package is lost', async () => {
      await snapTo(ctx, a, await poseOf(b), { cell: WAY.cell, within: 250, what: 'A beside B' });
      const before = await lying(a, PACKAGE);
      seam(ctx, b, `${PACKAGE} laid down with drop:`);
      await b.cmd(`drop:${PACKAGE}`);
      const net = await until(ctx, async () => (await lying(a, PACKAGE)).find((n) => !before.includes(n)), 15_000);
      assert.ok(net, 'A never saw the package on the floor');
      await a.cmd(`takenet:${net}`);
      await a.waitFor('/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||""))', STEP, 'A opens the package to read').catch(() => {});
      await bot(a, 'take', { allowFail: true, what: 'the Take button' });
      const has = await countUntil(ctx, a, PACKAGE, (n) => n >= 1, 15_000);
      ctx.log(`   A has ${has} of B's package${has ? '' : ': it lies on the floor, as good as lost'}`);
      await closeWindows(ctx, a).catch(() => {});
      assert.equal(await countOf(b, PACKAGE), 0, 'B still has one');
      const written = await until(ctx, async () => { const d = await docByGlobal(ctx, MARK, marksOf('s41way').b); return !!d && invCount(d, PACKAGE) === 0; }, 20_000, 1_000); // written in batches
      assert.ok(written, "the server's record of B still has one after 20 s");
      assert.equal(await stageNow(b, M.quest), M.asked, "B's stage");
    });
    const b2 = await P.setup('B logs in anew', async () => { P.off(b); const c = await relogFresh(ctx, b, 's41way-b', boot); P.on(c); return c; });
    const n = await countUntil(ctx, b2, PACKAGE, (x) => x >= 1, 20_000), line = b2.logMatches(/chargen repair: re-granting the package/).length;
    const stage = await stageNow(b2, M.quest);
    if (stage !== M.asked) throw new Unjudged(`B came back at stage ${stage}, not ${M.asked}`);
    assert.ok(n >= 1, `B, at stage ${stage}, has no package after the login (the page ${line ? 'said it gave one back' : 'gave none back'}): Caius has only his goodbye`);
    if (!line) throw new Unjudged(`B has ${n} after the login, but the page did not say that it gave one back: it came another way`);
    ctx.log(`   B has ${n} again, by the page's own repair`);
    await P.setup("B goes to Caius's house", () => goTo(ctx, b2, CAIUS_HOUSE, 'the walk is not played', { via: WAY.via }));
    await converse(ctx, b2, CAIUS, BLADES_JOIN.steps);
    await reaches(b2, M.quest, M.joined, 'Caius takes the package');
    assert.equal(await countUntil(ctx, b2, PACKAGE, (x) => x === n - 1, 15_000), n - 1, 'the package is still in the pack after Caius took it');
  },
  async 2412(ctx, P) {
    const M = CUBE;
    const { a, b, stop } = await P.setup('two friends in Arkngthand, nobody sent for the box', async () => {
      const p = await two(ctx, P, 's41box', M.cell);
      const stop = await strong(ctx, P, [p.a, p.b], 2);
      await snapTo(ctx, p.a, { ...M.guardAt, x: M.guardAt.x + 100, z: M.guardAt.z + 20 }, { cell: M.cell, within: 400, what: 'A beside the box' });
      seam(ctx, p.a, `${M.guard} killed by hitn: blows (he stands beside the box)`);
      assert.ok(await hitUntil(ctx, p.a, M.guard, deadOrGoneExpr(M.guard), { dmg: 900, every: 1_000, budgetMs: 45_000 }) >= 0, `${M.guard} never died`);
      return { ...p, stop };
    });
    const none = async (c, who, when) => {
      assert.equal(await countOf(c, M.rec), 0, `${who} has the box ${when}`);
      const n = await stageNow(c, M.quest);
      assert.ok(!n, `${who}'s click wrote ${M.quest} ${n} (${when})`);
    };
    const anew = async (c, i) => { noDeath(ctx, c.name, 'before the reload'); await stop[i](); await reloadPage(c); await strong(ctx, P, [c], 2); }; // a login gives a level 1 character its own health back (OT3-848)
    const there = async (c, who) => {
      const at0 = await until(ctx, () => engineHas(c, M.rec), 30_000, 1_000), back = srvEvents(ctx, 'world.kept_clicks_returned');
      if (back.length) ctx.log(`   NOTE: an early click had been written down and was given back at the entry: ${JSON.stringify(back.slice(-1))}`);
      assert.ok(at0, `the box is not there any more for ${who}, who clicked it too early (in "${await cellOf(c)}")`);
      ctx.log(`   the box is where it was for ${who}: ${at(at0)}`);
    };
    await P.setup('A and B click the box too early', async () => { await clickBox(ctx, a, 'too early'); await clickBox(ctx, b, 'too early'); });
    await ctx.sleep(M.FINAL_MS);
    await P.setup('each picks something up', async () => { // a click is final with the first list of the pack that comes 10 s after it; without one the reload would undo it
      for (const c of [a, b]) { seam(ctx, c, `a ${M.other} given: the page sends its list of the pack`); await give(ctx, c, M.other); }
      await ctx.sleep(3_000);
    });
    await none(a, 'A', 'before anybody sent them for it');
    await none(b, 'B', 'before anybody sent them for it');
    await P.setup("A's page is loaded anew", () => anew(a, 0));
    await there(a, 'A');

    await P.setup("B comes into A's party", async () => {
      await partyUp(ctx, a, [[b, 's41box-b']]);
      await ctx.sleep(3_000); // B sees A's world from here on
    });
    await P.setup("B, who is not on the quest, clicks A's box on its shelf", () => clickBox(ctx, b, "in A's party"));
    await ctx.sleep(5_000);
    await none(b, 'B', "after the click in A's party");
    await P.setup('Caius sends A for it', () => stageByHook(ctx, a, M.quest, M.sent, "Caius's orders are played in s2057"));
    await ctx.sleep(2_000);
    await fetchBox(ctx, a, 'A');

    const mine = () => srvEvents(ctx, 'world.bound_drop_refused').filter((e) => e.player === a.name && low(e.recordId) === M.rec).length, before = mine();
    await P.setup('A tries to lay the box down', async () => {
      seam(ctx, a, 'the box laid down with Player->Drop');
      await a.cmd(`mwscript:${M.via}:Player->Drop "${M.rec}" 1`);
      if (await until(ctx, () => mine() > before, 15_000)) return;
      assert.fail(`the server never refused it (on the floor for A ${(await lying(a, M.rec)).length}, for B ${(await lying(b, M.rec)).length}; A has ${await countOf(a, M.rec)})`);
    });
    await ctx.sleep(3_000); // the refusal has to come back to the page, and the thing into the pack
    assert.equal(await countUntil(ctx, a, M.rec, (n) => n === 1, 15_000), 1, 'boxes in A\'s pack after the refused drop');
    await ctx.sleep(5_000);
    assert.equal(await countOf(a, M.rec), 1, 'boxes in A\'s pack 5 s later');
    assert.equal(await stageNow(a, M.quest), M.took, "A's stage after the refused drop");
    assert.deepEqual([(await lying(a, M.rec)).length, (await lying(b, M.rec)).length], [0, 0], 'boxes on the floor for A and for B');
    const one = async () => { const d = await docByGlobal(ctx, MARK, marksOf('s41box').a); return d ? invCount(d, M.rec) : 'no record found, so no number of'; };
    assert.ok(await until(ctx, async () => await one() === 1, 20_000, 1_000), `the server's record of A has ${await one()} boxes, not one`);
    await none(b, 'B', "after A's drop");
    ctx.log('   the drop was refused and A has the box still, one, at 7, in the server\'s record too');

    await P.setup("B leaves A's party", async () => {
      await b.cmd('social:PartyLeave:');
      await b.waitFor("(JSON.parse(window.omw.state.party||'{}').members||[]).length === 0", STEP, `${b.name} is out of the party`);
    });
    await P.setup("B's page is loaded anew", () => anew(b, 1));
    await there(b, 'B');
    await P.setup('Caius sends B for it, later', () => stageByHook(ctx, b, M.quest, M.sent, "Caius's orders are played in s2057"));
    await ctx.sleep(2_000);
    await fetchBox(ctx, b, 'B');
    assert.equal(await countOf(a, M.rec), 1, 'boxes in A\'s pack after B took one');
  },
  async 1602(ctx, P) {
    const M = GARES, F = FIRST;
    const { a, b } = await P.setup('A is sent to Gares, B comes along', async () => {
      const p = await two(ctx, P, 's41gar', M.cell);
      await stageByHook(ctx, p.b, F.quest, F.given, 'B has the package and has not been to Caius');
      seam(ctx, p.b, `${PACKAGE} given with give:`);
      await give(ctx, p.b, PACKAGE);
      await stageByHook(ctx, p.a, M.quest, M.sent, "Caius's orders are played in s2057");
      seam(ctx, p.a, `${M.rec} switched on with setenabled: (the same line does it)`);
      await p.a.cmd(`setenabled:${M.rec}:1`);
      await p.a.waitFor(standingExpr(M.rec), 120_000, 'A sees Gares after the orders');
      await strong(ctx, P, [p.a, p.b], 3);
      await partyUp(ctx, p.a, [[p.b, 's41gar-b']]);
      assert.ok(!(await stageNow(p.b, M.quest)), `B was sent as well (${await stageNow(p.b, M.quest)})`);
      return p;
    });
    const set = async () => Math.max(Number(await stageNow(b, M.quest)) || 0, await stored(ctx, b, marksOf('s41gar').b, M.quest));
    await P.setup('Gares speaks to B, who asks him about Dagoth Ur', async () => {
      seam(ctx, b, `the topic "${M.topic}" is known before (topic:)`);
      await teachTopic(b, M.topic);
      // Two steps: he speaks the moment B is near, and the simulator holds him only for somebody whose body it already has within 4096 units of him.
      await snapTo(ctx, b, M.far, { cell: M.cell, within: 300, what: 'some way off Gares' });
      await b.waitFor(standingExpr(M.rec), LONG, 'B sees Gares, who stands there for A');
      await ctx.sleep(4_000);
      const mode = await b.eval('window.omw.state.uiMode||"none"');
      if (mode !== 'none') { ctx.log(`   a ${mode} window is open before B is near Gares: closed`); await closeWindows(ctx, b); }
      const since = srvEvents(ctx, 'simpeer.output').at(-1)?.ts ?? '';
      await snapTo(ctx, b, { x: M.at.x - 250, y: M.at.y, z: M.at.z + 10 }, { cell: M.cell, within: 700, what: 'before Gares' });
      await b.waitFor(`(function(){var l=JSON.parse(window.omw.state.dialogueLock||"{}");return window.omw.state.uiMode==="Dialogue"&&l.granted===true&&String(l.ref||"").toLowerCase()===${JSON.stringify(M.rec)};})()`,
        30_000, 'Gares speaks to B first');
      await bot(b, 'topics', { what: "Gares's window" });
      await pickTopic(b, M.topic, { expectInfo: M.info });
      const held = peerSaid(ctx, /dialogue hold ON on dagoth gares/i, since).at(-1), blows = held ? peerSaid(ctx, /hit on peer: .* by dagoth gares ok=true/i, held.ts) : [];
      ctx.log(`   he answered in the window he opened himself; the simulator ${held ? 'held him' : 'did not hold him'} for the talk`);
      if (blows.length) ctx.log(`   he hit B ${blows.length} time(s) during the talk: a fight goes before a hold, and a menu protects nobody (DECISIONS-V2 OT3-535, decision 4)`);
      await goodbye(b).catch(() => {});
    });
    await ctx.sleep(4_000);
    const refused = srvEvents(ctx, 'quest.talk_journal_corrected').filter((e) => low(e.questId) === M.quest && Number(e.refused) === M.says && e.from === b.name);
    const heard = await set();
    if (heard) P.fault(`Gares's line counted for B, whom nobody had sent: ${M.quest} ${heard}`);
    else if (!refused.length) throw new Unjudged(`B heard Gares, and neither the journal nor the server's log has his ${M.says}: his line did not write`);
    else ctx.log(`   the server put Gares's ${M.says} aside for B`);
    await P.setup('A kills Gares, B beside them', async () => {
      await snapTo(ctx, a, { x: M.at.x - 250, y: M.at.y + 100, z: M.at.z + 10 }, { cell: M.cell, within: 700, what: 'before Gares' });
      await a.waitFor(standingExpr(M.rec), LONG, 'A sees Gares');
      await ctx.sleep(1_500);
      for (const c of [a, b]) await closeWindows(ctx, c).catch((e) => ctx.log(`  (${first(e)})`));
      assert.ok((await killUntil(ctx, a, M.rec, { dmg: 120, budgetMs: 60_000 })).n >= 0, 'Gares never died');
      await reaches(a, M.quest, 50, "Gares's death");
      for (const c of [a, b]) noDeath(ctx, c.name, 'at Gares');
    });
    await ctx.sleep(8_000);
    const after = await set();
    if (after && after !== heard) P.fault(`Gares's death by A's hand counted for B: ${M.quest} ${after}`);
    await closeWindows(ctx, b).catch(() => {});
    await P.setup('B brings Caius the package', async () => {
      await goTo(ctx, b, CAIUS_HOUSE, 'the walk is not played', { via: M.via });
      await converse(ctx, b, CAIUS, BLADES_JOIN.steps);
      await reaches(b, F.quest, F.joined, 'Caius takes the package');
    });
    await converse(ctx, b, CAIUS, [{ topic: 'orders', expectInfo: F.orders }]);
    await reaches(b, F.quest, F.ordered, "Caius's first orders");
    ctx.log(`   B has the first orders; ${M.quest} ${await stageNow(b, M.quest) ?? 'not begun'}`);
  },
};
const LOOKS = {
  2067: [[FIRST.quest], [CAIUS], /unexplained_increase|a1_1_findspymaster|player\.death/i],
  2412: [[CUBE.quest], [CUBE.guard], /kept_click|dwrv_ark_cube|antabolis|player\.death/i],
  1602: [[GARES.quest, FIRST.quest], [GARES.rec, CAIUS], /talk_journal_corrected|a2_2_6thhouse|a1_1_findspymaster|player\.death/i],
};

/** One finding: its own players, its own limit; what goes wrong in it stays in it. */
async function part(ctx, v, n) {
  const clients = [], stops = [], faults = [], t0 = Date.now(), within = (p, ms) => Promise.race([p, ctx.sleep(ms).then(() => null)]).catch(() => null);
  let step = 'the start', timer, ended = false; // ended: a start or a login still under way at the limit brings its page only now; it is closed at once
  /** fault: a check that failed and does not end the part. Whatever comes later, the verdict is FAIL. */
  const P = { stops: { push: (s) => { if (ended) s().catch(() => {}); else stops.push(s); } }, fault: (msg) => { faults.push(msg); ctx.log(`   FAULT ${n}: ${msg}`); }, on: (...cs) => { if (ended) for (const c of cs) within(c.close(), 20_000); else clients.push(...cs); }, off: (c) => { const i = clients.indexOf(c); if (i >= 0) clients.splice(i, 1); },
    setup: async (what, fn) => { step = what; try { const r = await fn(); step = `after "${what}"`; return r; } catch (e) { throw e instanceof Unjudged ? e : new Unjudged(`${what}: ${first(e)}`, { cause: e }); } } };
  ctx.log(`--- ${n}: ${CLAIMS[n]}`);
  try {
    const work = PARTS[n](ctx, P);
    work.catch(() => {}); // after the limit nobody waits for it
    await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Unjudged(`not done in ${LIMIT_MS[n] / 60_000} min, at: ${step}`)), LIMIT_MS[n]); })]);
    if (faults.length) throw new Error('the rest of it held');
    v.ok(n, `in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    const [quests, recs, re] = LOOKS[n];
    for (const c of clients) {
      const said = await within((async () => {
        const rows = [], js = [];
        for (const q of quests) js.push(`${q} ${await stageNow(c, q)}`);
        for (const r of recs) rows.push(`${r} ${JSON.stringify(await rowOf(c, r))}`);
        return `${js.join(', ')}, in "${await cellOf(c)}" at ${at(await poseOf(c))}; ${rows.join('; ')}`;
      })(), 25_000);
      ctx.log(`   ${c.name}: ${said ?? 'the page does not answer'}`);
      await within(c.screenshot(join(OUT, `${n}-${c.name.split('-')[1]}.png`)), 15_000);
    }
    ctx.log(`the server's lines:\n${srvLines(ctx, re, 25) || '  (none)'}`);
    if (faults.length) v.fail(n, `${faults.join(' | ')}; then: ${first(e)}`); else if (e instanceof Unjudged || gone(e)) v.skip(n, first(e)); else v.fail(n, first(e));
  } finally {
    clearTimeout(timer);
    ended = true;
    await within(Promise.all(stops.map((s) => s())), 10_000);
    for (const c of clients) {
      if (c.luaErrors().length) ctx.log(`Lua errors of ${c.name} (printed, not judged): ${c.luaErrors().slice(0, 3).join(' | ')}`);
      await within(c.close(), 20_000);
    }
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const wanted = wantedOf(process.env.S2241_ONLY), v = verdicts(ctx, Object.fromEntries(wanted.map((n) => [n, CLAIMS[n]])));
  await v.play(async () => { for (const n of wanted) await part(ctx, v, n); });
}
