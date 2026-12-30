// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2481: THE FIRST BLOW AT SOMEBODY PEACEFUL, AND THREE SECONDS WITHOUT A LINE (finding 2786, OT3-3773; fighting-table.md, section 7). Three parts, two strangers each; B looks on and strikes nobody.
//   278601. A strikes Bolyn Elval, an archer at peace, with a sword held full. The blow opens a fight with a copy of A's own. WANTED: his armour counts for it as for the next ones: of the N points the simulator
//           says (its "hit on peer" line) the copy loses the same share the first time as later, and never less than 1. RED: the first takes the whole N.
//   278602. The same with bare hands. WANTED: the first punch lands on the copy, once, by the simulator's word; it costs fatigue and no health; one assault on A's head (40), not two. RED: no such line.
//   Both: the Bolyn Elval that B sees has lost nothing.
//   278603. A, on the run from a guard in Seyda Neen with a bow drawn, hears and says nothing for three seconds; the connection stays open and everything arrives afterwards, in order. WANTED: A's body on the
//           simulator (B's picture of it) stands still after a second and is struck; no arrow leaves; afterwards the page's bar is the simulator's within 3 s, both count the same arrows, and the next shot
//           takes one arrow on both. No mend belongs to it: the table was made by reading. A RED says which of its sentences is not true.
// NOT JUDGED: no blow landed, or none after the first; the armour took nothing of the later ones; B's page did not show the one looked at. 278603: A died; the body's way or the simulator's arrows were not seen (whether the bar
//           fell may stay unseen: the last line says so).
// HOOKED (SEAM): skills, health, the way to the places, a price of 6,000 on A's head (guards fight at once), the arrows; the silence itself is made in A's page (heldLine).
// THE SLOW LINE (findings 1919, 1926) is s2367: S2367_RTT=250 plays it at a quarter of a second.
// Pinned by server/test/s2481plan.test.ts. RETAIL DATA, phase tables, managed peer, TEST_HOOKS. A guess: 6, 5 and 6 minutes. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, countOf, poseOf } from './_journey.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { ARROW, parseHit, readyBow } from './_sides.mjs';
import { setStat } from './_contract.mjs';
import { bountyOf } from './_systems.mjs';
import { inDialogue, seam } from './_trib.mjs';
import { closeAll, goodbye } from './_dialogue.mjs';
import { Unjudged, inTree, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  278601: 'the first blow at somebody peaceful goes through no armour',
  278602: 'the first punch at somebody peaceful is not struck for nothing',
  278603: 'three seconds without a line in the middle of a fight, with a bow drawn, end as they should',
};
export const NEEDS = {
  278601: ['openmw/files/data/scripts/mp/companion.lua', 'local function healthTaken('],
  278602: ['openmw/files/data/scripts/mp/combat.lua', 'had, punch = c, true'],
};
export const { ORDER, EXTRA } = inTree([278601, 278602, 278603], NEEDS);
export const LIMIT_MS = { 278601: 12 * 60_000, 278602: 12 * 60_000, 278603: 12 * 60_000 };
export const timeoutMs = 38 * 60_000;

// Whoever is to be struck must get a copy of A's own: an Ordinator stands up again by himself (the Respawn flag), is one for everybody, and on 28 December took the first blow as any other.
export const WHO = 'bolyn elval', CELL = 'Ald-ruhn, Arobar Guard Quarters', ASSAULT = 40;
export const TOWN = '-2,-9', GUARD = 'imperial guard', POST = { x: -11290, y: -70635, z: 300 }; // POST: as in s2228, between two of the guards
export const CLEAR = { x: -11385, y: -69900, z: 240 }; // 700 units up the road from POST: A ran there on 28 December
export const SILENT_MS = 3_000, STOPS_MS = 1_500, STILL = 40;

/** first, later: { n, lost }: the damage of the blow before armour, and what the health went down by. ['ok' | 'bad' | 'skip', why]. */
export function judgeShare(first, later) {
  const share = (b) => b.lost / b.n, say = (b) => `${Math.round(b.lost)} of ${Math.round(b.n)}`, through = later.filter((b) => b.n >= 5 && b.lost > 0); // a blocked one costs him nothing
  if (!first || first.n < 5) return ['skip', 'the first blow was too weak to tell'];
  if (!through.length) return ['skip', `no later blow to hold it against (the first took ${say(first)})`];
  const next = Math.max(...through.map(share)), all = `the first took ${say(first)}, later ones ${through.map(say).join(', ')}`;
  if (next > 0.85) return ['skip', `his armour takes next to nothing: ${all}`];
  if (first.lost < 1) return ['bad', `the first blow cost him nothing: ${all}`];
  return Math.abs(share(first) - next) <= 0.25 ? ['ok', all] : ['bad', `${share(first) > next ? 'the first blow went through the armour' : 'the first blow was weakened twice'}: ${all}`];
}
/** The first punch. landed: how often the simulator said that it lands on the copy; took: the fatigue in its line about the copy; hp: his health before and after. A list of what is wrong. */
export function judgePunch({ landed, took, hp, bounty }) {
  return [landed === 1 ? null : `the simulator let the first punch land ${landed} times, not once`, took > 0 ? null : 'it cost the copy no fatigue',
    hp[1] >= hp[0] - 1 ? null : `it cost him health (${hp.join(' -> ')})`, bounty === ASSAULT ? null : `the price on A's head is ${bounty}, not ${ASSAULT} for one assault`].filter(Boolean);
}
/** The three seconds. path: { t, x, y } of A's body as B sees it, t from the first moment of silence; arrows: { page, sim } before, back and after the shot. { bad, unseen }: lists; enough: the body and the simulator's
 *  arrows were both seen, without which nothing is proved. */
export function judgeSilence({ path, hp, bar, arrows }) {
  const bad = [], unseen = [], went = (from, to) => { const p = path.filter((q) => q.t >= from && q.t <= to); return p.length > 1 ? Math.hypot(p.at(-1).x - p[0].x, p.at(-1).y - p[0].y) : null; };
  const before = went(-1_200, 0), then = went(STOPS_MS, SILENT_MS - 100);
  if (before === null || before < 60 || then === null) unseen.push(`whether the body stands still (it had gone ${before === null ? '?' : Math.round(before)} units in the second before)`);
  else if (then > STILL) bad.push(`the body went on for ${Math.round(then)} units after ${STOPS_MS / 1000} s of silence`);
  if (hp[1] < hp[0]) { if (bar.page === null || Math.abs(bar.page - bar.sim) > 2) bad.push(`3 s after the line is back the page's bar says ${bar.page} and the simulator ${bar.sim}`); } else unseen.push('whether the bar falls: nobody struck A meanwhile');
  if (arrows.sim[0] === null || arrows.sim[1] === null) unseen.push("the simulator's arrows");
  else {
    if (arrows.sim[1] !== arrows.sim[0]) bad.push(`${arrows.sim[0] - arrows.sim[1]} arrow(s) left the simulator's bow during the silence`);
    if (arrows.sim[1] !== arrows.page[1]) bad.push(`the page counts ${arrows.page[1]} arrows and the simulator ${arrows.sim[1]}`);
    if (arrows.sim[2] !== null && arrows.sim[1] - arrows.sim[2] !== 1) bad.push(`the next shot took ${arrows.sim[1] - arrows.sim[2]} arrows on the simulator, not one`);
    if (arrows.sim[2] === null) unseen.push('the next shot on the simulator');
  }
  if (arrows.page[1] - arrows.page[2] !== 1) bad.push(`the next shot took ${arrows.page[1] - arrows.page[2]} arrows on the page, not one`);
  return { bad, unseen, enough: before !== null && before >= 60 && then !== null && arrows.sim.every((n) => n !== null) };
}
/** Runs in the page: for `ms` nothing goes out and nothing comes in; then everything does, in its order. The socket stays open. 'ok', or why not. window.__held tells. */
export function heldLine(w, ms) {
  const s = w.__omwSock;
  if (!s || s.readyState !== 1) return 'the page has no open socket in __omwSock';
  const hear = s.onmessage, own = Object.prototype.hasOwnProperty.call(s, 'send') ? s.send : null, say = s.send, out = [], came = [];
  if (typeof hear !== 'function') return `the socket has no onmessage handler (${typeof hear})`;
  w.__held = { over: false, out: 0, came: 0 };
  s.send = (d) => { out.push(typeof d === 'string' ? d : (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)).slice()); }; // a copy: the engine writes over its buffer
  s.onmessage = (e) => { came.push(e); };
  w.setTimeout(() => {
    if (own) s.send = own; else delete s.send;
    s.onmessage = hear;
    for (const d of out) say.call(s, d);
    for (const e of came) hear.call(s, e);
    w.__held = { over: true, out: out.length, came: came.length };
  }, ms);
  return 'ok';
}
/** Arrows in A's pack by the last line the simulator wrote about a press, "ammo=iron arrow x19 of 19"; null without one. */
export const arrowsIn = (lines) => { const m = lines.map((l) => /\[mp\] avatar use \S.*? ammo=.*? x\d+ of (\d+)/.exec(l)).filter(Boolean).at(-1); return m ? Number(m[1]) : null; };

/** The simulator's lines since `mark`. */
const said = (ctx, mark) => ctx.serverLogSince(mark).text.split('\n').flatMap((l) => {
  if (!l.includes('"event":"simpeer.output"')) return [];
  try { const e = JSON.parse(l.slice(l.indexOf('{'))); return Array(e.times ?? 1).fill(String(e.text ?? '')); } catch { return []; }
});
const markNow = (ctx) => ctx.serverLogSince(Infinity).mark;
const landedOn = (ctx, mark, who) => said(ctx, mark).map(parseHit).filter((h) => h && h.victim === who && h.ok);
const healthOf = async (c, who) => { const r = await rowOf(c, who); return r && r.hp !== undefined ? Number(r.hp) : null; };

/** A, strong, and B, a stranger, with him at peace; his health on both screens. */
async function beforeHim(ctx, P, tag) {
  const { cs: [a, b] } = await players(ctx, P, tag, CELL, 2);
  await strong(ctx, P, [a, b], 4);
  for (const c of [a, b]) await c.waitFor(standingExpr(WHO), LONG, `${c.name} sees him`);
  if (await bountyOf(a)) throw new Unjudged('there is a price on A\'s head already');
  const whole = await healthOf(b, WHO);
  if (whole === null) throw new Unjudged("B's page says nothing of his health");
  return { a, b, whole };
}
/** A swings until one more blow lands: its damage by the simulator's line, and his health on A's screen before and after. null: none landed. */
async function oneBlow(ctx, a, how = {}) {
  const hp0 = await healthOf(a, WHO), mark = markNow(ctx);
  await swingUntil(ctx, a, () => rowOf(a, WHO), async () => landedOn(ctx, mark, WHO).length > 0, { budgetMs: 90_000, maxSwings: 25, holdMs: 500, ...how }); // 500: a button held for longer strikes twice
  await ctx.sleep(3_000); // the copy stands up, and the pages hear of it
  const hits = landedOn(ctx, mark, WHO), hp1 = await healthOf(a, WHO);
  if (!hits.length || hp0 === null || hp1 === null) return null;
  const r = { n: hits.reduce((s, h) => s + h.health, 0), lost: hp0 - hp1, blows: hits.length };
  ctx.log(`   ${r.blows} blow(s) landed, ${JSON.stringify(hits)}; his health on A's screen ${hp0} -> ${hp1}`);
  return r;
}
async function unhurtForB(ctx, P, b, whole) {
  const now = await healthOf(b, WHO);
  ctx.log(`   the one B sees: ${whole} -> ${now}`);
  if (now === null || now < whole - 1) P.fault(`the one everybody shares has ${now} health of ${whole} on B's screen`);
}

export const PARTS = {
  async 278601(ctx, P) {
    const { a, b, whole } = await P.setup('A with a sword before him, B beside', async () => {
      const r = await beforeHim(ctx, P, 's81blow');
      await setStat(ctx, r.a, 'attribute', 'strength', 100, 'so that a blow is heavy enough to tell');
      await armMelee(r.a);
      await focus(r.a);
      return r;
    });
    const first = await oneBlow(ctx, a), later = [];
    if (!first) throw new Unjudged('no blow of A landed on him');
    // Two, when the button was held into a second stroke (28 December: 39 before armour, 18 off): the share still tells a first one that went through the armour.
    if (first.blows > 2) throw new Unjudged(`${first.blows} blows landed before the copy was looked at`);
    await unhurtForB(ctx, P, b, whole);
    for (let i = 0; i < 4 && later.filter((x) => x.lost > 0).length < 2; i++) { const r = await oneBlow(ctx, a); if (r) later.push(r); }
    const [how, why] = judgeShare(first, later);
    ctx.log(`   ${why}`);
    if (how === 'skip') throw new Unjudged(why);
    if (how === 'bad') P.fault(why);
    await unhurtForB(ctx, P, b, whole);
  },
  async 278602(ctx, P) {
    const { a, b, whole } = await P.setup('A with bare hands before him, B beside', async () => {
      const r = await beforeHim(ctx, P, 's81fist');
      seam(ctx, r.a, 'setskill:handtohand:100, bare hands');
      await r.a.cmd('unequip:16');
      await r.a.cmd('setskill:handtohand:100');
      await r.a.cmd('stance:weapon');
      await r.a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the fists are up');
      await focus(r.a);
      return r;
    });
    const mark = markNow(ctx), hp0 = await healthOf(a, WHO);
    await swingUntil(ctx, a, () => rowOf(a, WHO), async () => landedOn(ctx, mark, WHO).some((h) => h.fatigue > 0), { budgetMs: 90_000, maxSwings: 25 });
    await until(ctx, () => said(ctx, mark).some((l) => l.includes('the blow that opened the fight lands on the copy')), 5_000);
    await ctx.sleep(1_000);
    const hits = landedOn(ctx, mark, WHO), row = await rowOf(a, WHO);
    if (!hits.length || !row) throw new Unjudged('no punch of A landed on him');
    // The simulator tells of the copy's landing punch by a second line of its own; what it cost is in that line and on nobody's screen.
    const landed = said(ctx, mark).filter((l) => l.includes(`${WHO}: the blow that opened the fight lands on the copy`)).length, onCopy = hits.slice(1).filter((h) => h.fatigue > 0);
    await until(ctx, async () => await bountyOf(a) > 0, 15_000);
    await ctx.sleep(8_000); // a second assault would be told by now
    const got = { landed, took: onCopy[0]?.fatigue ?? 0, hp: [hp0, Number(row.hp)], bounty: await bountyOf(a) };
    ctx.log(`   ${JSON.stringify(got)}; the simulator's lines ${JSON.stringify(hits)}`);
    for (const f of judgePunch(got)) P.fault(f);
    await unhurtForB(ctx, P, b, whole);
  },
  async 278603(ctx, P) {
    const { a, b, id } = await P.setup('A with a bow and a guard after them, B looks on', async () => {
      const { cs: [c, d] } = await players(ctx, P, 's81line', TOWN, 2), [stop] = await strong(ctx, P, [c, d], 10);
      await stop(); // A's health is to fall, and must last: on 28 December two guards took 335 in 17 s, a moment before the last look
      seam(ctx, c, `both beside the guards' post at ${POST.x} ${POST.y}; bounty:6000`);
      await d.cmd(`snapto:${POST.x + 500},${POST.y + 300},${POST.z}`);
      await c.cmd(`snapto:${POST.x},${POST.y},${POST.z}`);
      await ctx.sleep(3_000);
      await readyBow(ctx, c);
      await focus(c);
      const who = String(await c.eval('window.omw.state.playerId'));
      await d.waitFor(`!!JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(who)}]`, 60_000, 'B sees A');
      await c.cmd('bounty:6000');
      return { a: c, b: d, id: who };
    });
    const bars = async () => String(await a.eval('window.omw.state.selfStats||""')).split('/').map(Number)[0], own = async () => { const h = parseFloat(await a.eval('String(window.omw.state.hp||"")')); return Number.isFinite(h) ? h : null; };
    await P.setup('a guard strikes A', async () => {
      const h = await bars();
      if (!await until(ctx, async () => await bars() < h - 1, 90_000)) throw new Unjudged('no guard struck A in 90 s');
      // He says his word first, and nobody draws a bow with that window open (28 December: no arrow left it).
      if (await inDialogue(a)) await goodbye(a).catch(() => {});
      if (await inDialogue(a)) await closeAll(a);
      if (await inDialogue(a)) throw new Unjudged("the guard's conversation does not close");
      // Out from between the two of them: on 28 December they struck A twelve times in nine seconds, who neither ran nor drew the bow.
      await a.cmd(`snapto:${CLEAR.x},${CLEAR.y},${CLEAR.z}`);
      await ctx.sleep(700);
    });
    const arrows = { page: [await countOf(a, ARROW), null, null], sim: [null, null, null] }, path = [], me = await poseOf(a), mark = markNow(ctx);
    // Away from the nearest guard, the bow drawn all the while: 2 s before the silence, the silence, 1 s after it.
    const g = await rowOf(a, GUARD), away = g ? Math.atan2(me.y - g.y, me.x - g.x) : 0;
    await a.cmd(`face:${Math.round(me.x + Math.cos(away) * 3000)},${Math.round(me.y + Math.sin(away) * 3000)},${Math.round(me.z)}`);
    let watching = true;
    const seen = [], watch = (async () => { while (watching) { const r = JSON.parse(await b.eval(`JSON.stringify(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}]||null)`)); if (r) seen.push({ at: Date.now(), x: r.x, y: r.y }); await ctx.sleep(150); } })().catch(() => {});
    const hold = a.mouseHold(2_000 + SILENT_MS + 1_000);
    await a.cmd(`walk:0,1,${2_000 + SILENT_MS + 1_000}:run`);
    await ctx.sleep(2_000);
    const hp0 = await bars();
    const from = Date.now();
    const how = await a.eval(`(${heldLine})(window, ${SILENT_MS})`);
    if (how !== 'ok') { watching = false; await hold; throw new Unjudged(how); }
    await a.waitFor('window.__held.over', 30_000, 'the line is back');
    ctx.log(`   the silence was ${Date.now() - from} ms long for the harness, ${await a.eval('JSON.stringify(window.__held)')}`);
    await hold;
    watching = false;
    await watch;
    for (const s of seen) path.push({ t: s.at - from, x: s.x, y: s.y });
    const pressed = arrowsIn(said(ctx, mark).filter((l) => l.includes('avatar use press')).slice(0, 1)); // the first: a second one may come after the silence
    await ctx.sleep(2_000);
    const sim = await bars(), page = await own(), there = JSON.parse(await b.eval(`JSON.stringify(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}]||null)`)), here = await poseOf(a);
    ctx.log(`   2 s after the button was let go the page has A at ${here && [here.x, here.y, here.z].map(Math.round)}, the simulator (as B sees it) at ${there && [there.x, there.y, there.z].map(Math.round)}`);
    // The bow is let go after the silence: that is one arrow, on both or on neither. Two more presses tell what each has.
    arrows.sim[0] = pressed;
    const shot = async () => { const m = markNow(ctx); await a.mouseHold(1_500); await ctx.sleep(2_500); return arrowsIn(said(ctx, m).filter((l) => l.includes('avatar use press'))); };
    const let0 = said(ctx, mark).filter((l) => l.includes('avatar use release')).length;
    arrows.page[1] = await countOf(a, ARROW);
    arrows.sim[1] = await shot(); // the number at the press, before this arrow
    arrows.page[2] = await countOf(a, ARROW);
    arrows.sim[2] = await shot();
    // The draw that outlived the silence may end in a shot of its own: then both are one arrow short, and that is right.
    const spent = arrows.page[0] - arrows.page[1];
    ctx.log(`   ${JSON.stringify({ hp: [hp0, sim], bar: { page, sim }, arrows, spent, releases: let0, path: path.map((p) => [p.t, Math.round(p.x), Math.round(p.y)]) })}`);
    const died = srvEvents(ctx, 'player.death', 1e9).filter((e) => e.name === a.name).length;
    if (died) throw new Unjudged(`A died ${died} time(s): a dead body stands still too`);
    if (spent < 0 || spent > 1) P.fault(`the draw that went through the silence took ${spent} arrows on the page`);
    if (arrows.sim[0] !== null) arrows.sim[0] -= spent;
    const { bad, unseen, enough } = judgeSilence({ path, hp: [hp0, sim], bar: { page, sim }, arrows });
    for (const f of bad) P.fault(f);
    if (!enough && !bad.length) throw new Unjudged(`too little was seen: ${unseen.join('; ')}`);
    if (unseen.length) ctx.log(`   NOT SEEN, whatever the verdict says: ${unseen.join('; ')}`);
  },
};
const SAID = /hit on peer|opened the fight|fight forks|avatar use|avatar arrow/;
export const LOOKS = { 278601: [[], [WHO], SAID], 278602: [[], [WHO], SAID], 278603: [[], [GUARD], SAID] };

export default async function run(ctx) {
  await runParts(ctx, TOWN, { id: 's2481', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2481_ONLY);
}
