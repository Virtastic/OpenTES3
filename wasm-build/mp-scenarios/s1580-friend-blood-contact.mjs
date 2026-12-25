// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1580: A FRIEND'S BLOW BLEEDS ON MY SCREEN, WHERE IT LANDED (OT3-1220, OT3-1202). In the
// single-player game every landed blow sprays blood: yours, a companion's, an NPC's. Before
// 5ad255233 a watcher saw blood only from their own blows; 5ad255233 sprays at a body point and
// 21b579166 (OT3-1220b) at the holder's contact point, carried on the bar report (`hit` on
// ActorStatsDynamic -> MP_Stats). Plan: docs/graphics-overhaul/look-OT3-1220-plan.md (pass 167).
//
// Two clients in one party (an unpartied watcher keeps its own copy of the creature: the fight
// forks to the attacker's phase, OT3-1220 proof 13). A strikes a wild creature (a guar when the spot has one) three times with REAL
// swings (_realfight.mjs: the peer's avatar swings, so the peer's onHit has a native hitPos) from
// its EAST flank, then three times from its WEST flank. B stands 300 u south of it facing north,
// so east is the right half of B's frame and west the left half.
//   1. Per landed blow (B's probe health drops), the reddest of B's frames while A swings against a control
//      frame right before (the spray is gone in under a second: one frame after the blow missed it): the blood-red pixels in a box around the creature rise, and the rise is on
//      the struck side (east blows: right half > left half; west blows: the mirror).
//   2. The contact point: when the peer logs `[mp] OT3-1220 hitpos x,y,z` and B logs
//      `[mp] OT3-1220 spray x,y,z` (one-line @testhook logs in actors.lua/puppet.lua, test builds only; need a rebake and a peer rebuild),
//      every spray is within 30 u of a peer contact point. Without the lines this is a SEAM
//      (logged, not failed): the frames still prove side and presence.
//   3. Negatives: (a) A's damage spell (castat:) drops the bar with no spray on B (vanilla puts
//      no blood on spell damage; puppet.lua's magicFxAt window); (b) a third client C joining
//      after the blows, whose first MP_Stats lowers the template health (a resync, not a blow),
//      sees no spray in its first frames.
// Renderer: the run's own (HARNESS_RENDERER), or S1580_RENDERER. The proof is both runs.
// Frames: harness-out/s1580/<renderer>-*.png, kept for OT3-1202's before/after.
// Needs an engine rebake (puppet.lua) and a peer rebuild (companion.lua, worldstate.ts boundHitPos)
// of 21b579166 or later. RETAIL DATA + managed peer + TEST_HOOKS (snapto:, face:, equip:, castat:).
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '../image-diff.mjs';
import { focus, swingUntil, actorTapOf, bodyTarget, bodyInBoth, netBodiesInBoth } from './_realfight.mjs';
import { toughen } from './_journey.mjs';
import { partyUp, peerLines } from './_phase.mjs';

export const managedPeer = true;
// The run's own renderer (HARNESS_RENDERER, which the container sees as SMOKE_GL) unless S1580_RENDERER names one.
export const RENDERER = (process.env.S1580_RENDERER || process.env.SMOKE_GL || '').startsWith('webgpu') ? 'webgpu' : 'webgl2';
const QUERY = RENDERER === 'webgpu' ? 'renderer=webgpu' : '';
const BOOT = { retail: true, joinTimeoutMs: 420_000, renderer: RENDERER };
const STEP = 30_000;
// -1,-8: Morrowind.esm places a wild "guar" (FRMR in cell -1,-8) at -3514,-61923,408 on open
// ground south of Pelagiad; A stands 173 u north of it, B 300 u further south (past the guar).
export const SPOT = process.env.S1580_SPOT || '-3514,-61750,520';
export const PREFER = ['guar', 'guar_feral', 'kwama forager', 'scrib', 'mudcrab'];
// 3 or 4 points a blow: the guar has 38 health and must outlive six blows (an iron longsword killed it with the
// fourth, proof 13), and it is still there for the spell.
export const WEAPON = 'chitin dagger';
export const BLOWS = 3; // per side
export const FLANK = 90; // A's distance from the mark's centre, east or west
export const WATCH = 300; // B south of the mark
export const NEAR = 30; // spray to contact point, units
export const SPELL_MAG = 5;
const OUT = join(process.cwd(), 'harness-out', 's1580');

/** Blood red: red clearly above both green and blue, and not dark. */
export function isBlood(r, g, b) { return r >= 70 && r - Math.max(g, b) >= 45; }

/** Blood-red pixel counts in the left and right halves of the centred box (fractions of the frame). */
export function redHalves(img, box = { x0: 0.3, x1: 0.7, y0: 0.25, y1: 0.75 }) {
  const { width: w, height: h, data } = img;
  const x0 = Math.floor(box.x0 * w), x1 = Math.ceil(box.x1 * w), y0 = Math.floor(box.y0 * h), y1 = Math.ceil(box.y1 * h);
  const mid = (x0 + x1) >> 1;
  let left = 0, right = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    if (isBlood(data[i], data[i + 1], data[i + 2])) { if (x < mid) left++; else right++; }
  }
  return { left, right };
}

/** A blow's verdict: the rise over its control frame, and whether it is on `side` ('east' = right). */
export function blowVerdict(pre, post, side, minRise = 25) {
  const dl = post.left - pre.left, dr = post.right - pre.right, rise = dl + dr;
  const struck = side === 'east' ? dr : dl, far = side === 'east' ? dl : dr;
  return { rise, struck, far, sprayed: rise >= minRise, onSide: struck > far };
}

/** The sum over a side's blows: sprayed on at least 2 of 3, and the struck half wins overall. */
export function sideVerdict(blows) {
  const sprayed = blows.filter((b) => b.sprayed).length;
  const struck = blows.reduce((s, b) => s + b.struck, 0), far = blows.reduce((s, b) => s + b.far, 0);
  return { sprayed, ok: sprayed >= Math.min(2, blows.length) && struck > far, struck, far };
}

const VEC = /(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/;
/** Points from log lines matching `tag` ("x,y,z" after it). */
export function pointsIn(text, tag) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const at = line.indexOf(tag);
    if (at < 0) continue;
    const m = line.slice(at + tag.length).match(VEC);
    if (m) out.push({ x: +m[1], y: +m[2], z: +m[3] });
  }
  return out;
}

/** Each spray's distance to the nearest contact point; ok when all are within `near`. */
export function contactVerdict(sprays, contacts, near = NEAR) {
  const d = sprays.map((s) => Math.min(...contacts.map((c) => Math.hypot(s.x - c.x, s.y - c.y, s.z - c.z)), Infinity));
  return { d, ok: sprays.length > 0 && d.every((v) => v <= near) };
}

/** The marks, best first: the peer's netted bodies both clients show as one (s164) AND the placed
 *  bodies of a PREFER record both probes name by one content key, within `near` of A. Proof
 *  16cdd7c5 (OT3-1220): the spot's guar is a PLACED ref of -1,-8 (c:..., no net id), and the old
 *  pick took netted bodies only, so it found nothing at the spot in 60 s on both tries. */
export function pickMarks(netsA, netsB, probeA, probeB, me, near = 2_000) {
  const out = netBodiesInBoth(netsA, netsB, probeA, probeB, me);
  for (const rec of PREFER) {
    if (out.some((m) => m.rec === rec)) continue;
    const m = bodyInBoth(probeA, probeB, rec);
    if (!m || m.key.startsWith('n')) continue;
    const d = me ? Math.hypot(m.a.x - me.x, m.a.y - me.y) : 0;
    if (d <= near) out.push({ id: null, rec, key: m.key, alone: m.alone, a: m.a, d });
  }
  return out.sort((x, y) => ((PREFER.indexOf(x.rec) + 1 || 99) - (PREFER.indexOf(y.rec) + 1 || 99)) || (x.d - y.d));
}

const pose = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const probe = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
const netObjs = async (c) => JSON.parse(String(await c.eval('window.omw.state.netObjects||"{}"')) || '{}');
const at = (p) => `snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
const face = (p) => `face:${p.x.toFixed(1)},${p.y.toFixed(1)},${(p.z + 60).toFixed(1)}`;

export default async function run(ctx) {
  mkdirSync(OUT, { recursive: true });
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', QUERY, BOOT), ctx.launchClient('bot-b', QUERY, BOOT)]);
  // THE FIRST-JOIN TOUR covers the middle of a fresh character's screen, the very box the blood is counted in
  // (s1545/s1546 on f694ab05). focus() closes A's only; B is the watcher: proof 13 read 'struck 0 vs far 0' on
  // every blow, not one red pixel more or less, which is what a still card gives.
  for (const c of [a, b]) await c.dismissTour();
  // OT3-1220 proof 13 (and live): unpartied, A's first blow forked the guar into A's own phase
  // ("blow ... withheld, fight forks", phase.fork members 1) and B kept the untouched original at
  // 38 hp: per-character fights by design (fork.ts defaultForkSharers: the attacker and its party).
  // Friends who fight together are a party; B then shares the fork and sees the blows.
  await partyUp(ctx, a, [[b, 'bot-b']]);
  await toughen(ctx, a, 3); // the guar bites back (1 to 9) for some minutes
  const [sx, sy, sz] = SPOT.split(',').map(Number);
  await a.cmd(`snapto:${sx},${sy},${sz}`);
  await b.cmd(`snapto:${sx},${sy - WATCH},${sz}`);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the cell is puppeted (the peer holds it)');

  // The mark: a living netted body both clients show as one (s164), a guar first.
  let marks = [];
  for (const until = Date.now() + 2 * STEP; ; await ctx.sleep(1_000)) {
    marks = pickMarks(await netObjs(a), await netObjs(b), await probe(a), await probe(b), await pose(a));
    if (marks.length || Date.now() > until) break;
  }
  assert.ok(marks.length, 'no living creature both clients show as one body near ' + SPOT);
  const { rec: victim, key } = marks[0];
  ctx.log(`the mark: "${victim}"${victim.startsWith('guar') ? '' : ' (no guar at the spot: SEAM, the nearest creature)'}`);

  await a.cmd(`equip:${WEAPON}:16`);
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(WEAPON)}) >= 0`, 15_000, 'the dagger is in hand');
  await a.cmd('setskill:shortblade:100');
  await a.cmd('stance:weapon');
  await a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the dagger is drawn');

  const hpOnB = async () => { const r = (await probe(b))[victim]; return r && !r.dead ? Number(r.hp) : null; };
  const markOnA = async () => { const [pr, tap] = [await probe(a), await actorTapOf(a)]; return bodyTarget(pr, tap.last, victim, key, { now: tap.now }); };
  const shot = async (name) => { const f = join(OUT, `${RENDERER}-${name}.png`); await b.screenshot(f); return redHalves(decodePng(readFileSync(f))); };
  /** Frames of B, facing the mark, until stop(): `best` is the reddest one's halves (kept as <name>-post.png). */
  const watchBlood = (name, pre) => {
    let on = true;
    const best = (async () => {
      let top = pre;
      while (on) {
        try {
          const row = (await probe(b))[victim];
          if (row) await b.cmd(face(row));
          const h = await shot(`${name}-live`);
          if (top === pre || h.left + h.right > top.left + top.right) { top = h; copyFileSync(join(OUT, `${RENDERER}-${name}-live.png`), join(OUT, `${RENDERER}-${name}-post.png`)); }
        } catch (e) { ctx.log(`  (a frame of B was missed: ${String(e.message || e).split('\n')[0]})`); await ctx.sleep(300); }
      }
      return top;
    })();
    return { best, stop: () => { on = false; } };
  };
  const peerLog0 = peerLines(ctx).length; // the server-managed peer's lines (ctx.peerLogTail is empty with managedPeer)
  const bLog0 = b.logMatches(/./).length;

  const sides = {};
  for (const side of ['east', 'west']) {
    const blows = [];
    for (let i = 1; i <= BLOWS; i++) {
      const m = (await probe(b))[victim];
      assert.ok(m && !m.dead, `the ${victim} is gone or dead before ${side} blow ${i}`);
      await b.cmd(at({ x: m.x, y: m.y - WATCH, z: m.z }));
      await b.cmd(face(m));
      await a.cmd(at({ x: m.x + (side === 'east' ? FLANK : -FLANK), y: m.y, z: m.z }));
      await a.cmd(face(m));
      await ctx.sleep(1_500);
      const pre = await shot(`${side}-${i}-pre`);
      const hp0 = await hpOnB();
      await focus(a);
      // One landed blow: swing until B's bar for the mark drops (the watcher's MP_Stats).
      const live = watchBlood(`${side}-${i}`, pre);
      let landed;
      try {
        landed = await swingUntil(ctx, a, markOnA, async () => { const hp = await hpOnB(); return hp !== null && hp0 !== null && hp < hp0; },
          { reach: 110, budgetMs: 60_000 });
        await ctx.sleep(500);
      } finally { live.stop(); }
      const post = await live.best;
      assert.ok(landed.done, `${side} blow ${i} never landed: the ${victim}'s health on B stayed ${hp0}${landed.died ? ' (A died)' : ''}`);
      const v = blowVerdict(pre, post, side);
      ctx.log(`${RENDERER} ${side} blow ${i}: hp ${hp0} -> ${await hpOnB()}; red pre L${pre.left}/R${pre.right} post L${post.left}/R${post.right}; rise ${v.rise}, struck ${v.struck}, far ${v.far}`);
      blows.push(v);
      await ctx.sleep(2_000);
    }
    sides[side] = sideVerdict(blows);
    ctx.log(`${RENDERER} ${side}: ${JSON.stringify(sides[side])}`);
  }

  // The contact point, when the one-line logs are baked in.
  const contacts = pointsIn(peerLines(ctx).slice(peerLog0).join('\n'), '[mp] OT3-1220 hitpos');
  const sprays = pointsIn(b.logMatches(/OT3-1220 spray/).slice(0).join('\n'), '[mp] OT3-1220 spray');
  const contact = sprays.length && contacts.length ? contactVerdict(sprays, contacts) : null;
  if (contact) ctx.log(`contact: ${sprays.length} spray(s), ${contacts.length} peer point(s), distances ${contact.d.map((d) => d.toFixed(1)).join(',')}`);
  else ctx.log(`SEAM: no OT3-1220 hitpos/spray log lines (peer ${contacts.length}, B ${sprays.length}, B lines since start ${b.logMatches(/./).length - bLog0}): the ${NEAR} u check needs the one-line test-hook logs`);

  // Negative (a): spell damage bleeds nothing.
  await a.cmd('stance:none');
  const m = (await probe(b))[victim];
  const spPre = await shot('spell-pre');
  const spHp0 = await hpOnB();
  await a.cmd(`castat:${victim}:${SPELL_MAG}`);
  const spLive = watchBlood('spell', spPre);
  const spHit = await b.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}];return !!r&&Number(r.hp)<${spHp0};})()`, 20_000, 'the spell dropped the bar on B').then(() => true, () => false);
  await ctx.sleep(1_000);
  spLive.stop();
  const spPost = await spLive.best;
  const spell = blowVerdict(spPre, spPost, 'east');
  ctx.log(`${RENDERER} spell: hp ${spHp0} -> ${await hpOnB()}; rise ${spell.rise}`);

  // Negative (b): a client joining after the blows: its first MP_Stats is a resync.
  const c = await ctx.launchClient('bot-c', QUERY, BOOT);
  // OT3-1220 (pass 151 follow-up): C joins the party (three members) so it shares A's fight copy;
  // unpartied it would watch the untouched original and the negative would prove nothing.
  await partyUp(ctx, a, [[c, 'bot-c']], 3);
  await c.dismissTour(); // as above: C's frames are judged too
  await c.cmd(at({ x: m.x - 40, y: m.y - WATCH, z: m.z }));
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]`, 60_000, 'C sees the mark');
  await c.cmd(face(m));
  const joins = [];
  for (let i = 0; i < 5; i++) {
    const f = join(OUT, `${RENDERER}-join-${i}.png`);
    await c.screenshot(f);
    const h = redHalves(decodePng(readFileSync(f)));
    joins.push(h.left + h.right);
    await ctx.sleep(600);
  }
  const joinSpread = Math.max(...joins) - Math.min(...joins);
  ctx.log(`${RENDERER} join: red per frame ${joins.join(',')} (spread ${joinSpread})`);

  assert.ok(sides.east.ok, `east blows: blood on B ${sides.east.sprayed}/${BLOWS}, struck half ${sides.east.struck} vs far ${sides.east.far}`);
  assert.ok(sides.west.ok, `west blows: blood on B ${sides.west.sprayed}/${BLOWS}, struck half ${sides.west.struck} vs far ${sides.west.far}`);
  if (contact) assert.ok(contact.ok, `a spray is over ${NEAR} u from the peer's contact point: ${contact.d.join(',')}`);
  assert.ok(spHit, `A's spell never took health from the ${victim} (castAt ${await a.eval('String(window.omw.state.castAt||"")')}): the spell check tested nothing`);
  assert.ok(!spell.sprayed, `spell damage sprayed blood on B (rise ${spell.rise})`);
  assert.ok(joinSpread < 25, `C's first frames after joining show a spray (resync drop bled): ${joins.join(',')}`);
  ctx.log(`PASS ${RENDERER}: friend's blows bleed on the struck side; no blood on spell damage or a resync${contact ? '; sprays at the contact point' : ''}`);
}
