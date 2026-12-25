// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1481: AN ENEMY YOU AGGRO, LEAVE AND COME BACK TO IS STILL THERE (OT3-1453, finding 070).
//
// Player report, live hotfix 3 (engine 2f28e4c288b1): "if they go into a cell or somewhere that
// will load and they aggro an enemy and then leave and come back the enemy is invisible".
//
// Every variant ends with the same check, on every client in the cell: the enemy is VISIBLE --
// its probe row exists (it is in the engine's active actors, so enabled and drawn), it is not in
// actorProbeOff (disabled), it is not "far", and the holder's newest pose for that body
// (__omwActorTap, the stream from the peer) is fresh and within 400 u of where the client draws
// it. A dead enemy must show as a corpse (row dead), never vanish. And (OT3-1453) the row carries
// no Invisibility (and, outside a private fight, no Chameleon) magnitude: a relayed effect the
// copy kept after a remove it missed while away was drawn at alpha 0.05 while it still fought.
//   1. INTERIOR, ALONE (B far outside): A walks into Addamasartus, pulls tanisie verethi (Fight 90)
//      with one 1 hp blow (the peer names A), leaves through the door and comes straight back.
//   2. INTERIOR, ALONE, AFTER THE RESET: the same, but A waits outside until the peer says the
//      slaver forgave ("aggro reset", [aggro] forget = 6 s) before coming back.
//   3. INTERIOR, WITH A FRIEND INSIDE: B walks in and stays; A pulls, leaves, comes back quickly.
//      Both must see her.
//   4. INTERIOR, KILLED THEN LEFT: A kills mulvisie othril, leaves and comes back: her body lies.
//   5. EXTERIOR: Seyda Neen's placed mudcrab (341046): A pulls it, snaps out of the cell (-1,-9),
//      comes back quickly; then once more after its reset.
//   1c. A REAL CHASE (as a player plays it): A stands 300 u from tanisie verethi and lets her come
//      (no hitn:): she attacks on sight (Fight 90) until A has lost health; A flees through the door
//      with her on its heels and comes back in at once, then again after 30 s. B away, then B inside.
//   5b. A LEVELLED SPAWN (a runtime actor every client builds from the server's net object): A
//      pulls a mudcrab spawn near Seyda Neen by its net id (hitnet:), leaves the cell and comes
//      back quickly, then again after 30 s; the row nearest A must be that net id, standing.
//   6. A PRIVATE FIGHT (the fork, OT3-269/644: a non-hostile NPC forks on the first blow; the
//      attacker fights a per-character copy). Two new characters start in Seyda Neen's lighthouse
//      (C fights, D is the friend who stays): C strikes Thavere Vedrano until the server forks her
//      (phase.fork), walks out of the door and straight back in; then out again until the fork is
//      dropped (phase.fork_end / fork_disengaged), and back. C and D must both see her each time.
//   6c. (OT3-1453) THE SAME FORK KEPT ALIVE BY A PARTY MEMBER: C and E in a party, E forks with C;
//      C takes the door and comes back (at once, after 10 s) into the live private fight. D (base)
//      is checked for the GHOST of the fight (ghostDump 'g<n>=obj/75') while it runs, its end when
//      C leaves, and nothing left over. Every check of C's copy is now strict (it follows the
//      variant's poses), and every frame is first person facing the enemy.
//   7. (OT3-1578) A SPELL THE PEER PUTS ON THE ENEMY, MISSED WHILE AWAY: A and B in Addamasartus, A
//      pulls tanisie verethi and orders her (mwscriptas:, a client-class script's ExplodeSpell on a
//      puppet = a cast ORDER for the holder) to cast Invisibility (retail "invisibility", self, 30 s)
//      on herself. The peer applies it and relays her effects: both clients must show it (inv > 0).
//      A leaves at once and stays out 45 s (the effect ends, or breaks on her next blow, while A's
//      copy is away); A comes back: neither A nor B may still draw her invisible. This is the relay
//      path OT3-1453 fixed (full ActorEffects sets; spells dropped on detach) driven by a real
//      peer-side effect, not one the client made. Needs a TEST_HOOKS engine with OT3-1578.
// All findings are collected and reported at once. RETAIL DATA + the managed sim peer required.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, SCRIPT_CLASSES_RULES, partyUp, peerLines, seydaPair, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { setupCamera } from './_fixedpose.mjs';
import { CAVE, barsOf, enterCave, poseOf, toughen } from './_journey.mjs';
import { besideInCell, spawnsNear, tapKeyOf } from './_realfight.mjs';
import { realTables } from './_phase.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
// Leg 7's cast is a client-class script's ORDER (matchmakefons: ordersPuppet needs the class table on
// the client, and the server's acceptScriptOrders): both need [sharing] scriptClasses, which defaults
// off. Same cause as s1581 (proof 16cdd7c5, OT3-1538): off, the ExplodeSpell ran on A's own puppet,
// no ScriptOrder reached the server and the slaver never turned invisible (finding 184).
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n\n[aggro]\nforget = 6\n' + SCRIPT_CLASSES_RULES;
export const timeoutMs = 40 * 60_000; // 1,697 and 1,727 s on 1152f3dc (WebGPU): 30 left two minutes

const LABELS = ['inv-a', 'inv-b'];
const SLAVER = CAVE.slavers[0];
const VICTIM = CAVE.slavers[1];
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 };
const AWAY = { x: 30000, y: -60000, z: 2000 }; // far from both places (3,-8): B's "absent" spot
const SEE_MS = 30_000;
// S1481_ONLY=cave,chase,crab,spawn,fork,forkparty,spell (forkparty runs inside fork) (HARNESS_DOCKER_ARGS="-e S1481_ONLY=spawn"): a subset; unset = all.
const ONLY = process.env.S1481_ONLY ? process.env.S1481_ONLY.split(',') : null;
const part = (k) => !ONLY || ONLY.includes(k);
const LIGHTHOUSE = 'Seyda Neen, Lighthouse';
// Leg 7: a client-class retail script with no server-side special case (the order's `script`), and
// the retail self-cast Invisibility spell (30 s).
const ORDER_SCRIPT = 'matchmakefons';
const INVIS_SPELL = 'invisibility';
const THAVERE = 'thavere vedrano';

const aggroLines = (ctx, rec) => peerLines(ctx).filter((l) => l.includes(`[mp] aggro `) && l.includes(`: ${rec} ref=`));
const cellOf = async (c) => String(await c.eval('String(window.omw.state.cell||"")'));
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`);

/** What `c` shows of `rec`: its probe row, the disabled list, and the holder's newest pose. */
async function viewOf(c, rec) {
  return JSON.parse(await c.eval(`JSON.stringify((function(){var s=window.omw.state;
    return { row: JSON.parse(s.actorProbe||"{}")[${JSON.stringify(rec)}]||null,
      off: JSON.parse(s.actorProbeOff||"{}")[${JSON.stringify(rec)}]||null,
      last: (window.__omwActorTap||{}).last||{}, now: Date.now(), cell: String(s.cell||""),
      puppeted: Number(s.puppetedActors||0) };})())`));
}
/** null when `rec` is visible on `c` (alive, or dead when `dead`), else why not. */
function whyHidden(v, rec, { dead = false, loose = false } = {}) {
  const r = v.row;
  if (!r) return `no probe row for ${rec} (not an active actor${v.off ? '; DISABLED on this client (actorProbeOff)' : ''})`;
  if (r.enabled === false) return 'row disabled';
  if (r.far) return 'row is "far" (past the processing range)';
  // OT3-1453: the STATE that draws it see-through (CharacterController::setVisibility: an
  // Invisibility modifier = alpha 0.05 on a non-player), read from the engine and not the frame,
  // so a stale relayed effect fails whatever the renderer draws. Rows from an engine without the
  // probe field (inv/cham undefined) pass as before. A private fight's copy may be a ghost (75).
  if (Number(r.inv) > 0) return `Invisibility magnitude ${r.inv} on this client's copy (drawn at alpha 0.05)`;
  if (!loose && Number(r.cham) > 0) return `Chameleon magnitude ${r.cham} on this client's copy (drawn faded)`;
  if (dead) return r.dead ? null : 'alive, expected its corpse';
  if (r.dead) return 'dead';
  if (loose) return null; // a private fight's copy streams under its phase: the row is the proof
  const k = tapKeyOf(r);
  const t = k && v.last[k];
  if (!t) return `no pose from the holder for its body (tap key ${k})`;
  if (v.now - t.t > 5_000) return `the holder's newest pose is ${Math.round((v.now - t.t) / 1000)} s old`;
  const d = Math.hypot(t.x - r.x, t.y - r.y);
  if (d > 400) return `drawn ${Math.round(d)} u from the holder's pose (client ${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z)}; holder ${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z)})`;
  return null;
}
// THE PICTURE TOO. Every check faces the enemy and saves a frame (harness-out/s1481/), with the
// centre region's colour count: the probe above is the ENGINE's word (in the scene, enabled, where
// the holder has it), and a renderer that does not draw a body it holds (WebGPU is the default for
// Chrome desktop and Edge since 2026-12-01) shows only in the frame. Run it with
// HARNESS_RENDERER=both on an OMW_WEBGPU=1 TEST_HOOKS=1 engine to compare the two renderers.
const SHOTS = join(ROOT, 'wasm-build', 'harness-out', 's1481');
let shotN = 0;
async function shoot(ctx, c, r, what) {
  if (!r) return;
  try {
    mkdirSync(SHOTS, { recursive: true });
    if (!c.s1481Toured) { c.s1481Toured = true; await c.dismissTour(3000).catch(() => {}); } // the first-join tour covers the view
    // OT3-1453: FIRST PERSON. The third-person camera put the player's own body in the middle of
    // every frame (runs 6-7: the enemy stood beside or behind it); in first person `face:` puts the
    // enemy itself in the centre region frameStats measures.
    if (!c.s1481Cam) { c.s1481Cam = true; ctx.log(`    ${c.name}: camera ${await setupCamera(ctx, c).catch((e) => 'NOT first person: ' + String(e.message || e).split('\n')[0])}`); }
    await c.cmd(`face:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z + 60)}`);
    await ctx.sleep(600);
    const file = join(SHOTS, `${String(++shotN).padStart(2, '0')}-${(/webgpu/i.test(String(process.env.SMOKE_GL || '')) ? 'webgpu' : 'webgl2')}-${c.name.split('-').slice(0, 2).join('-')}-${what.replace(/[^a-z0-9]+/gi, '_').slice(0, 48)}.png`);
    const st = await c.frameStats({ x: 0.4, y: 0.3, w: 0.2, h: 0.4 }, file);
    ctx.log(`    frame ${file.split('/').pop()}: centre ${JSON.stringify(st)}`);
  } catch (e) { ctx.log(`    (no frame: ${String(e.message || e).split('\n')[0]})`); }
}
async function expectVisible(ctx, c, rec, what, findings, opts) {
  let v = null, why = 'never read';
  for (const until = Date.now() + SEE_MS; Date.now() < until; await ctx.sleep(1_000)) {
    v = await viewOf(c, rec);
    why = whyHidden(v, rec, opts);
    if (!why) break;
  }
  const r = v?.row;
  const line = `${what}: ${c.name} sees ${rec}: ${why ? 'NO -- ' + why : 'yes'}`
    + (r ? ` (row ${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z)} dead=${r.dead} puppet=${r.puppet} net=${r.net ?? '-'} hp=${r.hp})` : '')
    + ` [cell ${v?.cell}, puppeted ${v?.puppeted}]`;
  ctx.log('  ' + line);
  await shoot(ctx, c, r, what);
  if (why) {
    findings.push(line);
    const lua = c.logMatches(new RegExp(rec.split(' ')[0], 'i')).slice(-12);
    if (lua.length) ctx.log('    client lines on it:\n      ' + lua.join('\n      '));
    const peer = peerLines(ctx).filter((l) => l.includes(rec)).slice(-12);
    if (peer.length) ctx.log('    peer lines on it:\n      ' + peer.join('\n      '));
  }
}
// OT3-1453: THE GHOST SIDE (OT3-274). A base-phase friend watching another player's private fight is
// shown a ghost body of the copy being fought (ghosts.lua: 'g<n>=obj/75' in window.omw.state.ghostDump)
// beside its own solid copy; the ghost must end when the fight leaves with its fighter (the copy is
// retired 2 s after the last member takes a door) and come back if it is still going.
const ghostDumpOf = async (c) => String(await c.eval('String(window.omw.state.ghostDump||"")'));
async function expectGhost(ctx, c, want, what, findings, ms = 20_000) {
  let d = '';
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    d = await ghostDumpOf(c);
    const has = /g\d+=obj\/75/.test(d);
    const any = /g\d+=/.test(d);
    if (want ? has : !any) break;
  }
  const ok = want ? /g\d+=obj\/75/.test(d) : !/g\d+=/.test(d);
  const line = `${what}: ${c.name} ghostDump "${d}" -- ${ok ? 'ok' : want ? 'NO ghost body of the copy being fought' : 'a ghost target is LEFT OVER'}`;
  ctx.log('  ' + line);
  if (!ok) findings.push(line);
}
/** A strikes `rec` once (1 hp) from beside it until the peer names A as its target. */
async function pull(ctx, a, rec, pa) {
  const m = aggroLines(ctx, rec).length;
  for (let i = 0; i < 4; i++) {
    const v = await viewOf(a, rec);
    if (v.row) await snap(a, { x: v.row.x + 70, y: v.row.y, z: v.row.z + 16 });
    await ctx.sleep(1_500);
    await a.cmd(`hitn:${rec}:1`);
    for (const until = Date.now() + 8_000; Date.now() < until; await ctx.sleep(500)) {
      const hit = aggroLines(ctx, rec).slice(m).find((l) => new RegExp(`target: .*-> pid=${pa}\\b`).test(l));
      if (hit) { ctx.log(`  pulled: ${hit.replace(/^.*\[mp\] /, '')}`); return true; }
    }
  }
  ctx.log(`  (${rec}: no "aggro target ... pid=${pa}" from the peer after 4 blows; going on, it may be in combat natively)`);
  return false;
}
async function leaveDoor(ctx, c) { return leaveCave(ctx, c); }
async function leaveCave(ctx, c) {
  await c.cmd('door:enter');
  await c.waitFor('/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))', 60_000, `${c.name} left ${CAVE.cell} by its door`);
  await ctx.sleep(1_500);
}
async function waitReset(ctx, rec, from, ms = 90_000) {
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    const l = aggroLines(ctx, rec).slice(from).find((x) => / aggro reset: /.test(x));
    if (l) { ctx.log(`  ${l.replace(/^.*\[mp\] /, '')}`); return true; }
  }
  ctx.log(`  (${rec}: no "aggro reset" within ${ms / 1000} s; returning anyway)`);
  return false;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, LABELS);
  for (const c of [a, b]) ctx.log(`  ${c.name}: ${await waitClasses(c)}`);
  const pa = Number(await a.eval('window.omw.state.playerId||0'));
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  const findings = [];
  await snap(b, AWAY);

  if (part('cave')) {
  // 1. INTERIOR, ALONE, QUICK RETURN.
  await enterCave(ctx, a);
  await expectVisible(ctx, a, SLAVER, 'v1 first entry', findings);
  await pull(ctx, a, SLAVER, pa);
  await leaveCave(ctx, a);
  await enterCave(ctx, a);
  await expectVisible(ctx, a, SLAVER, 'v1 interior alone, quick return', findings);

  // 2. INTERIOR, ALONE, RETURN AFTER THE RESET.
  await pull(ctx, a, SLAVER, pa);
  const m2 = aggroLines(ctx, SLAVER).length;
  await leaveCave(ctx, a);
  await waitReset(ctx, SLAVER, m2);
  await ctx.sleep(5_000);
  await enterCave(ctx, a);
  await expectVisible(ctx, a, SLAVER, 'v2 interior alone, after the reset', findings);

  // 3. INTERIOR, A FRIEND INSIDE.
  await enterCave(ctx, b);
  await expectVisible(ctx, b, SLAVER, 'v3 B walks in', findings);
  await pull(ctx, a, SLAVER, pa);
  await leaveCave(ctx, a);
  await expectVisible(ctx, b, SLAVER, 'v3 friend stays while A is out', findings);
  await enterCave(ctx, a);
  await expectVisible(ctx, a, SLAVER, 'v3 friend present, quick return (A)', findings);
  await expectVisible(ctx, b, SLAVER, 'v3 friend present, quick return (B)', findings);
  await leaveCave(ctx, b);
  await snap(b, AWAY);

  // 4. INTERIOR, KILLED THEN LEFT.
  await pull(ctx, a, VICTIM, pa);
  for (let i = 0; i < 12; i++) {
    const v = await viewOf(a, VICTIM);
    if (!v.row || v.row.dead) break;
    await snap(a, { x: v.row.x + 70, y: v.row.y, z: v.row.z + 16 });
    await a.cmd(`hitn:${VICTIM}:100`);
    await ctx.sleep(1_500);
  }
  await expectVisible(ctx, a, VICTIM, 'v4 killed', findings, { dead: true });
  await leaveCave(ctx, a);
  await enterCave(ctx, a);
  await expectVisible(ctx, a, VICTIM, 'v4 killed, left, back: the body lies', findings, { dead: true });
  await expectVisible(ctx, a, SLAVER, 'v4 the other slaver still stands', findings);
  await leaveCave(ctx, a);
  }

  if (part('chase')) {
    const peerOn = (rec, n = 6) => peerLines(ctx).filter((l) => l.includes(rec)).slice(-n).map((l) => l.replace(/^.*\[mp\] /, '[mp] ')).join('\n      ');
    const chase = async (label, wait, bInside) => {
      if (String(await a.eval('String(window.omw.state.cell||"")')).toLowerCase() !== CAVE.cell.toLowerCase()) await enterCave(ctx, a);
      if (bInside && String(await b.eval('String(window.omw.state.cell||"")')).toLowerCase() !== CAVE.cell.toLowerCase()) await enterCave(ctx, b);
      const door = await poseOf(a);
      const v = await viewOf(a, SLAVER);
      if (v.row && !v.row.dead) await snap(a, { x: v.row.x + 300, y: v.row.y, z: v.row.z + 16 });
      const hp0 = (await barsOf(a))?.c;
      let hit = false;
      for (const until = Date.now() + 40_000; Date.now() < until && !hit; await ctx.sleep(1_000)) {
        const h = (await barsOf(a))?.c;
        hit = typeof h === 'number' && typeof hp0 === 'number' && h < hp0;
      }
      const r = (await viewOf(a, SLAVER)).row;
      const me = await poseOf(a);
      ctx.log(`  ${label}: ${hit ? 'she struck A' : 'she never struck A in 40 s'} (A hp ${hp0} -> ${(await barsOf(a))?.c}); she is ${r && me ? Math.round(Math.hypot(r.x - me.x, r.y - me.y)) + ' u' : '?'} from A\n      peer: ${peerOn(SLAVER)}`);
      if (door) await snap(a, door); // run for the door: she follows
      await ctx.sleep(800);
      await leaveCave(ctx, a);
      await ctx.sleep(wait);
      await a.cmd('door:enter');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CAVE.cell.toLowerCase())}`, 60_000, 'A back in the cave');
      await ctx.sleep(2_000);
      await expectVisible(ctx, a, SLAVER, `v1c chase, ${label} (A)`, findings);
      if (bInside) await expectVisible(ctx, b, SLAVER, `v1c chase, ${label} (B)`, findings);
      ctx.log(`      peer after: ${peerOn(SLAVER)}`);
      await barsOf(a).then(async (bars) => { if (bars && bars.c < bars.b * 0.5) await toughen(ctx, a, 0); });
    };
    await chase('alone, quick return', 0, false);
    await chase('alone, back after 30 s', 30_000, false);
    await chase('friend inside, quick return', 0, true);
    await chase('friend inside, back after 30 s', 30_000, true);
    for (const x of [a, b]) if (String(await x.eval('String(window.omw.state.cell||"")')).toLowerCase() === CAVE.cell.toLowerCase()) await leaveCave(ctx, x);
    await snap(b, AWAY);
  }

  if (part('spell')) {
  // 7. A SPELL THE PEER PUTS ON THE ENEMY, MISSED WHILE AWAY (OT3-1578).
  const inCave = async (c) => (await cellOf(c)).toLowerCase() === CAVE.cell.toLowerCase();
  for (const c of [a, b]) if (!(await inCave(c))) await enterCave(ctx, c);
  await expectVisible(ctx, a, SLAVER, 'v7 before the spell (A)', findings);
  await pull(ctx, a, SLAVER, pa);
  const said = a.logMatches(/\[mp\] mpTestRunScript/).length;
  await a.cmd(`mwscriptas:${ORDER_SCRIPT}:${SLAVER}:ExplodeSpell "${INVIS_SPELL}"`);
  const invOn = async (c) => Number((await viewOf(c, SLAVER)).row?.inv ?? 0);
  let seenA = 0, seenB = 0;
  for (const until = Date.now() + 15_000; Date.now() < until && !(seenA > 0 && seenB > 0); await ctx.sleep(500)) {
    seenA = Math.max(seenA, await invOn(a)); seenB = Math.max(seenB, await invOn(b));
  }
  const ran = a.logMatches(/\[mp\] mpTestRunScript/).slice(said).join(' | ');
  ctx.log(`  v7 ordered ${SLAVER} to cast ${INVIS_SPELL} on herself (A: ${ran || 'no mpTestRunScript line'}): Invisibility magnitude seen A ${seenA}, B ${seenB}`);
  if (!(seenA > 0) || !(seenB > 0)) {
    const peer = peerLines(ctx).filter((l) => /cast|ScriptOrder|script_order/i.test(l)).slice(-8);
    // OT3-1578 (proof 4af9ae17, hotfix 9 too): no ScriptEffect reached the server at all, so the
    // order died on A's engine or in its note queue. A's own lines say which: the line ran or did
    // not compile, the note was refused or dropped.
    const mine = a.logMatches(/mpTestRunResult|Dialogue error|script note|script order|OUTBOUND DROPPED: ScriptEffect|spellcasting failed/i).slice(-8);
    if (mine.length) findings.push(`v7 diagnosis, A's lines: ${mine.join(' | ')}`);
    findings.push(`v7: the peer's Invisibility on ${SLAVER} never showed (A ${seenA}, B ${seenB}): the cast order or the effect relay did not run, so the leg proves nothing`
      + (peer.length ? `; peer: ${peer.join(' | ')}` : ''));
  } else {
    await leaveCave(ctx, a);
    await ctx.sleep(45_000);
    await expectVisible(ctx, b, SLAVER, 'v7 the spell ended while A was out (B, inside)', findings);
    await enterCave(ctx, a);
    await expectVisible(ctx, a, SLAVER, 'v7 the spell ended while A was out (A, back)', findings);
  }
  for (const c of [a, b]) if (await inCave(c)) await leaveCave(ctx, c);
  await snap(b, AWAY);
  }

  if (part('crab')) {
  // 5. EXTERIOR: Seyda Neen's placed mudcrab.
  await snap(a, { x: CRAB_AT.x + 300, y: CRAB_AT.y, z: CRAB_AT.z + 16 });
  await a.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 60_000, 'A back in Seyda Neen');
  await expectVisible(ctx, a, CRAB, 'v5 exterior, first look', findings);
  await pull(ctx, a, CRAB, pa);
  await snap(a, CAVE.outside);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CAVE.outsideCell)}`, 60_000, 'A out of the crab\'s cell');
  await ctx.sleep(3_000);
  await snap(a, { x: CRAB_AT.x + 300, y: CRAB_AT.y, z: CRAB_AT.z + 16 });
  await a.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 60_000, 'A back beside the crab');
  await expectVisible(ctx, a, CRAB, 'v5 exterior, quick return', findings);
  await pull(ctx, a, CRAB, pa);
  const m5 = aggroLines(ctx, CRAB).length;
  await snap(a, CAVE.outside);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CAVE.outsideCell)}`, 60_000, 'A out again');
  await waitReset(ctx, CRAB, m5);
  await snap(a, { x: CRAB_AT.x + 300, y: CRAB_AT.y, z: CRAB_AT.z + 16 });
  await a.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 60_000, 'A back after the reset');
  await expectVisible(ctx, a, CRAB, 'v5 exterior, after the reset', findings);

  }

  // 5b. A LEVELLED SPAWN.
  const tap = async (c) => JSON.parse(await c.eval(`JSON.stringify({ nets: JSON.parse(window.omw.state.netObjects||"{}"),
    last: (window.__omwActorTap||{}).last||{}, now: Date.now() })`));
  const spawnAt = async (c, id) => { const v = await tap(c); const t = v.last['n' + id]; return t && v.now - t.t < 10_000 ? t : null; };
  let sp = null;
  for (const until = Date.now() + 30_000; !sp && Date.now() < until; await ctx.sleep(1_000)) {
    const v = await tap(a);
    sp = spawnsNear(v.nets, v.last, CRAB, CRAB_AT, 8_000, { now: v.now })[0] ?? null;
  }
  const netVisible = async (c, id, what) => {
    let why = 'never read', row = null;
    for (const until = Date.now() + SEE_MS; Date.now() < until; await ctx.sleep(1_000)) {
      const t = await spawnAt(c, id);
      row = (await viewOf(c, CRAB)).row;
      if (!t) why = `no fresh pose from the holder for net ${id}`;
      else if (!row) why = 'no mudcrab row at all (not an active actor)';
      else if (String(row.net) !== String(id)) why = `the nearest mudcrab is another body (net ${row.net ?? '-'}) though the holder has net ${id} ${Math.round(Math.hypot(t.x - row.x, t.y - row.y))} u from that one`;
      else if (row.dead) { why = null; break; }
      else if (Math.hypot(t.x - row.x, t.y - row.y) > 400) why = `drawn ${Math.round(Math.hypot(t.x - row.x, t.y - row.y))} u from the holder's pose`;
      else { why = null; break; }
      if (t) await snap(c, { x: t.x + 90, y: t.y, z: t.z + 16 });
    }
    const line = `${what}: ${c.name} sees spawn net ${id}: ${why ? 'NO -- ' + why : 'yes'}`;
    ctx.log('  ' + line);
    await shoot(ctx, c, row, what);
    if (why) findings.push(line);
  };
  if (!part('spawn')) { /* skipped */ } else if (!sp) ctx.log('  v5b: no mudcrab spawn near Seyda Neen with a fresh pose: skipped');
  else {
    ctx.log(`  v5b spawn net ${sp.id} in ${sp.cell}, ${Math.round(sp.d)} u from the placed crab`);
    await snap(a, besideInCell(sp, 90));
    await a.waitFor(`String(window.omw.state.cell||"") === "${sp.cell}"`, 60_000, 'A beside the spawn');
    for (let i = 0; i < 2; i++) { await a.cmd(`hitnet:${sp.id}:1`); await ctx.sleep(1_500); }
    await netVisible(a, sp.id, 'v5b spawn pulled');
    for (const [label, wait] of [['quick return', 3_000], ['after 30 s', 30_000]]) {
      const at = (await spawnAt(a, sp.id)) ?? sp;
      await snap(a, CAVE.outside);
      await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CAVE.outsideCell)}`, 60_000, 'A out of the spawn\'s cell');
      await ctx.sleep(wait);
      await snap(a, { x: at.x + 90, y: at.y, z: at.z + 16 });
      await ctx.sleep(3_000);
      await netVisible(a, sp.id, `v5b spawn, ${label}`);
      await a.cmd(`hitnet:${sp.id}:1`);
    }
  }

  // 6. A PRIVATE FIGHT (fork), interior, a friend present.
  if (part('fork') || part('forkparty')) {
  for (const x of [a, b]) { const e = x.luaErrors(); if (e.length) findings.push(`${x.name}: Lua errors: ${e.slice(0, 5).join(' | ')}`); }
  a.close(); b.close();
  await ctx.sleep(3_000);
  const boot = { ...BOOT, startCell: LIGHTHOUSE };
  const c = await ctx.launchClient('inv-c', '', boot);
  const d = await ctx.launchClient('inv-d', '', boot);
  for (const x of [c, d]) {
    await x.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${x.name}: the lighthouse is simulated`);
    await x.waitFor(standingExpr(THAVERE), 120_000, `${x.name} sees ${THAVERE}`);
  }
  await Promise.all([toughen(ctx, c), toughen(ctx, d)]);
  const isHer = (e) => String(e.refId ?? '').toLowerCase() === THAVERE;
  const forks0 = srvEvents(ctx, 'phase.fork').filter(isHer).length;
  for (let i = 0; i < 10 && srvEvents(ctx, 'phase.fork').filter(isHer).length === forks0; i++) {
    const v = await viewOf(c, THAVERE);
    if (v.row) await snap(c, { x: v.row.x + 70, y: v.row.y, z: v.row.z + 16 });
    await ctx.sleep(1_000);
    await c.cmd(`hitn:${THAVERE}:3`);
    await ctx.sleep(2_000);
  }
  const forked = srvEvents(ctx, 'phase.fork').filter(isHer).at(-1);
  ctx.log(`  fork: ${forked ? JSON.stringify({ id: forked.id, phase: forked.phase, members: forked.members }) : 'NONE (the blows never forked her)'}`);
  if (!forked) findings.push('v6: C\'s blows never forked Thavere (no phase.fork): the private-fight variants did not run');
  await expectVisible(ctx, c, THAVERE, 'v6 fork running (C)', findings, { loose: true });
  // OT3-1453: the owner's copy must FOLLOW the copy being fought (its poses ride the fork's [K] set
  // under the original's ref), not merely exist: the loose check above passes a body nobody drives.
  if (forked) await expectVisible(ctx, c, THAVERE, 'v6 fork running, C\'s copy follows the variant', findings);
  await expectVisible(ctx, d, THAVERE, 'v6 fork running (D, base)', findings);
  if (forked) await expectGhost(ctx, d, true, 'v6 fork running: D sees the ghost of C\'s fight', findings);
  const outIn = async (x, waitFn) => {
    await leaveDoor(ctx, x);
    if (waitFn) await waitFn();
    await x.cmd('door:enter');
    await x.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(LIGHTHOUSE.toLowerCase())}`, 60_000, `${x.name} back in the lighthouse`);
    await ctx.sleep(2_000);
  };
  const endsQ = srvEvents(ctx, 'phase.fork_end').length + srvEvents(ctx, 'phase.fork_disengaged').length;
  await leaveDoor(ctx, c);
  if (forked) await expectGhost(ctx, d, false, 'v6 C out of the door: D\'s ghost of the fight ends', findings);
  await c.cmd('door:enter');
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(LIGHTHOUSE.toLowerCase())}`, 60_000, `${c.name} back in the lighthouse`);
  await ctx.sleep(2_000);
  await expectVisible(ctx, c, THAVERE, 'v6 fork, quick return (C)', findings);
  await expectVisible(ctx, d, THAVERE, 'v6 fork, quick return (D)', findings);
  if (forked) {
    const dropped = srvEvents(ctx, 'phase.fork_end').length + srvEvents(ctx, 'phase.fork_disengaged').length > endsQ;
    ctx.log(`  v6 quick return: the fork was ${dropped ? 'dropped while C was out' : 'STILL RUNNING when C came back'}`);
    await expectGhost(ctx, d, !dropped, `v6 C back (${dropped ? 'fork dropped: no ghost left on D' : 'fork running: D sees its ghost again'})`, findings, dropped ? 5_000 : 20_000);
  }
  const ends0 = srvEvents(ctx, 'phase.fork_end').length;
  await outIn(c, async () => {
    for (const until = Date.now() + 90_000; Date.now() < until && srvEvents(ctx, 'phase.fork_end').length === ends0; ) await ctx.sleep(1_000);
    const e = srvEvents(ctx, 'phase.fork_end').slice(ends0);
    ctx.log(`  while C was out: ${e.length ? e.map((x) => JSON.stringify(x)).join(' ') : 'no phase.fork_end within 90 s'}`);
    await ctx.sleep(5_000);
  });
  await expectVisible(ctx, c, THAVERE, 'v6 fork dropped, return (C)', findings);
  await expectVisible(ctx, d, THAVERE, 'v6 fork dropped, return (D)', findings);
  // 6b. the same with D gone (C alone in the world's lighthouse).
  d.close();
  for (let i = 0; i < 10; i++) {
    const n = srvEvents(ctx, 'phase.fork').filter(isHer).length;
    const v = await viewOf(c, THAVERE);
    if (v.row) await snap(c, { x: v.row.x + 70, y: v.row.y, z: v.row.z + 16 });
    await ctx.sleep(1_000);
    await c.cmd(`hitn:${THAVERE}:3`);
    await ctx.sleep(2_000);
    if (srvEvents(ctx, 'phase.fork').filter(isHer).length > n) break;
  }
  await outIn(c);
  await expectVisible(ctx, c, THAVERE, 'v6b fork alone, quick return (C)', findings, { loose: true });
  const ends1 = srvEvents(ctx, 'phase.fork_end').length;
  await outIn(c, async () => {
    for (const until = Date.now() + 90_000; Date.now() < until && srvEvents(ctx, 'phase.fork_end').length === ends1; ) await ctx.sleep(1_000);
    await ctx.sleep(5_000);
  });
  await expectVisible(ctx, c, THAVERE, 'v6b fork alone dropped, return (C)', findings);
  // 6c (OT3-1453). THE FORK OUTLIVES ITS FIGHTER'S LOAD SCREEN: a party member fights on. C and E
  // are a party in the lighthouse; C's blow forks Thavere and E forks with C (fork.ts sharers), so
  // the copy is NOT retired when C takes the door: C comes back into a live private fight, behind a
  // load screen, while E has fought it the whole time. Both must see her and C's copy must follow
  // the variant again (its [K] stream, the peer's ack of C's phase, the client puppet re-attach).
  if (part('forkparty')) {
    const e = await ctx.launchClient('inv-e', '', boot);
    await e.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${e.name}: the lighthouse is simulated`);
    await e.waitFor(standingExpr(THAVERE), 120_000, `${e.name} sees ${THAVERE}`);
    await toughen(ctx, e);
    await partyUp(ctx, c, [[e, 'inv-e']]);
    const n0 = srvEvents(ctx, 'phase.fork').filter(isHer).length;
    for (let i = 0; i < 10 && srvEvents(ctx, 'phase.fork').filter(isHer).length === n0; i++) {
      const v = await viewOf(c, THAVERE);
      if (v.row) await snap(c, { x: v.row.x + 70, y: v.row.y, z: v.row.z + 16 });
      await ctx.sleep(1_000);
      await c.cmd(`hitn:${THAVERE}:3`);
      await ctx.sleep(2_000);
    }
    const f = srvEvents(ctx, 'phase.fork').filter(isHer).slice(n0).at(-1);
    const members = Array.isArray(f?.members) ? f.members.length : Number(f?.members ?? 0);
    ctx.log(`  v6c fork: ${f ? JSON.stringify({ id: f.id, phase: f.phase, members: f.members }) : 'NONE'}`);
    if (!f) findings.push('v6c: C\'s blows never forked Thavere with E in the party');
    else if (members < 2) ctx.log('  v6c: E did not fork with C (not a sharer here): the copy dies with C\'s door; checks still run');
    for (const [label, wait] of [['quick', 0], ['after 10 s', 10_000]]) {
      const ends = srvEvents(ctx, 'phase.fork_end').length;
      if (f) await e.cmd(`hitn:${THAVERE}:1`).catch(() => {}); // E keeps the fight going
      await leaveDoor(ctx, c);
      await ctx.sleep(wait);
      await c.cmd('door:enter');
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(LIGHTHOUSE.toLowerCase())}`, 60_000, `${c.name} back in the lighthouse`);
      await ctx.sleep(2_000);
      const live = srvEvents(ctx, 'phase.fork_end').length === ends;
      ctx.log(`  v6c ${label}: the fork is ${live ? 'still running' : 'over'} on C's return`);
      await expectVisible(ctx, c, THAVERE, `v6c party fork, C back ${label} (fork ${live ? 'live' : 'over'})`, findings);
      await expectVisible(ctx, e, THAVERE, `v6c party fork, E fought on (${label})`, findings);
    }
    const ee = e.luaErrors();
    if (ee.length) findings.push(`${e.name}: Lua errors: ${ee.slice(0, 5).join(' | ')}`);
    e.close();
  }
  const errs = c.luaErrors();
  if (errs.length) findings.push(`${c.name}: Lua errors: ${errs.slice(0, 5).join(' | ')}`);
  } else {
    for (const x of [a, b]) { const e = x.luaErrors(); if (e.length) findings.push(`${x.name}: Lua errors: ${e.slice(0, 5).join(' | ')}`); }
  }
  assert.deepEqual(findings, [], `the enemy was not visible:\n  ${findings.join('\n  ')}`);
  ctx.log('PASS: every enemy aggroed, left and returned to is visible and where the holder has it');
}
