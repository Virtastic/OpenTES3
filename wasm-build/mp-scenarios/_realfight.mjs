// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A REAL FIGHT from the harness: the pointer taken like a player takes it, W held to walk up,
// the mouse button held to swing. The hitn:/hitp:/attack: hooks put a blow on the wire (or the
// use bit on the stream) without a key or a button, and stayed green while the input path they
// skip could be dead -- which is how a player could press and nothing happened (s171).
// Aim is face: (turning with a mouse under pointer lock has no absolute coordinate to aim at);
// everything the player's HANDS do is real. Library, not a scenario (leading underscore).

export const W = { key: 'w', code: 'KeyW', keyCode: 87 };
export const S = { key: 's', code: 'KeyS', keyCode: 83 };
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const LOCK = "(function(){var c=document.querySelector('canvas'); try { var p=c.requestPointerLock(); return p&&p.then?p.then(function(){return 'locked'},function(e){return 'rejected:'+e}):'requested'; } catch(e){ return 'threw:'+e; }})()";
export const WEAPON = 'iron longsword';

export const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
export const probeOf = async (c, rec) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] || null;
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// A MARK ON A LEASH (OT3-897): a probe row is one actor per record, and a second of the same
// record can wander into the cell (s401 on 358f964e: a shore spawn 1150 u off, while the placed
// mudcrab bit B 200 u away). A fight about one placed actor reads only a row within `leash` of
// where that actor lives; any other row reads as no target (swingUntil waits for it, never
// walking after the stray).
export function leashed(getTarget, home, leash) {
  return async () => {
    const t = await getTarget();
    return t && flat(t, home) <= leash ? t : null;
  };
}

// A UNIQUE CREATURE ELSEWHERE (OT3-905): the actor probe is the player's own cell, one row per
// record with n the count, and a fight that needs THE creature takes only n === 1. The cell's
// levelled lists roll per load, and f8a771dc's s171 first try rolled -2,-7's three
// ex_bittercoast_lev spawns as three scribs (net 29-31): no unique row for 120 s, while -1,-6 held
// one rat and one kwama forager. The relay streams the neighbour cells too, so the page knows
// every named spawn's record (netObjects, net id -> record) and its received pose (the actor
// tap's last, 'n<net>'): this lists the ones alone of their record in their cell, outside the
// player's, freshly posed, of a kind that fights on land (no slaughterfish), scribs last
// (a scrib does not come at you), nearest first. `cell` is the exterior cell key "x,y".
const CELL = 8192;
const cellOf = (p) => `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
export function uniqueElsewhere(nets, last, me, { now = Date.now(), freshMs = 5000, skip = ['slaughterfish', 'slaughterfish_small'] } = {}) {
  const groups = new Map();
  for (const [id, rec] of Object.entries(nets || {})) {
    const t = last && last['n' + id];
    if (!t || !(now - t.t <= freshMs)) continue;
    const k = rec + '@' + cellOf(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ id, rec, cell: cellOf(t), x: t.x, y: t.y, z: t.z, d: Math.hypot(t.x - me.x, t.y - me.y) });
  }
  const mine = cellOf(me);
  return [...groups.values()].filter((g) => g.length === 1).map((g) => g[0])
    .filter((c) => c.cell !== mine && !skip.includes(c.rec))
    .sort((a, b) => (a.rec === 'scrib') - (b.rec === 'scrib') || a.d - b.d);
}
// THE SPAWNS AROUND A PLACED ACTOR (OT3-931): every named runtime actor of `rec` (netObjects, net
// id -> record) whose received pose (the tap's 'n<net>') is fresh and within `radius` u of
// `home`, nearest first, `skip` (net ids) left out. A PLACED actor has no net id, so it is never
// listed: s651 on 53e84629 had a Seyda Neen shore spawn 665 u from the placed mudcrab's home,
// the probe row and hitn: took the spawn, and the placed crab bit B all through the hold.
export function spawnsNear(nets, last, rec, home, radius, { now = Date.now(), freshMs = 10_000, skip = [] } = {}) {
  const out = [];
  for (const [id, r] of Object.entries(nets || {})) {
    if (r !== rec || skip.includes(id)) continue;
    const t = last && last['n' + id];
    if (!t || !(now - t.t <= freshMs)) continue;
    const d = Math.hypot(t.x - home.x, t.y - home.y);
    if (d <= radius) out.push({ id, rec, cell: cellOf(t), x: t.x, y: t.y, z: t.z, d });
  }
  return out.sort((a, b) => a.d - b.d);
}
// The tap key of a placed content ref by its index ('<contentFile>:<index>', index.html tapKey),
// and its received pose when that is fresh: the ONE actor, whatever the probe row is showing.
export function placedPose(last, index, { now = Date.now(), freshMs = 5_000 } = {}) {
  const key = Object.keys(last || {}).find((k) => k.endsWith(':' + index) && !k.startsWith('n'));
  const t = key && last[key];
  return t && now - t.t <= freshMs ? { key, x: t.x, y: t.y, z: t.z } : null;
}
// THE TAP KEY OF A PROBE ROW (index.html tapKey): 'n<net>' for a named runtime actor, else
// '<cf>:<index>' from its FormId string ('0x' + hex of cf << 24 | index). null: no such id.
export function tapKeyOf(row) {
  if (!row) return null;
  if (row.net !== undefined && row.net !== null) return 'n' + row.net;
  if (typeof row.id !== 'string' || !/^0x[0-9a-f]+$/i.test(row.id)) return null;
  const v = parseInt(row.id, 16);
  return Math.floor(v / 16777216) + ':' + (v % 16777216);
}
// THE MARK'S OWN ROW, NOT ITS RECORD'S (OT3-1001). The probe is one row per record in the
// player's cell, the body nearest the player, so the row can change body under a fight that
// read it as "the mark": a second of the record walks nearer, or the player dies and respawns
// in another cell where that record has a body of its own. s171 on 0ed264dd: the mudcrab (net 3,
// -2,-8) bit the player 22 -> 1 hp from 207 u, the player died and respawned in -2,-9
// (player.death, respawn.sent), and from then the 'mudcrab' row was -2,-9's crab while the
// received stream was still net 3's, 10100 u off: "the client's mudcrab strays from the peer's
// while moving: lag-tolerant gap p90 10305 u", two bodies compared, no drift. A row is the
// mark's only when it carries the mark's net id (actors.lua's `net`); a row without one is a
// placed body, never a named spawn. null: the probe shows another body (or none).
export function markRow(row, netId) {
  if (!row || row.net === undefined || row.net === null) return null;
  return String(row.net) === String(netId) ? row : null;
}
// THE PLAYER DOWN BETWEEN TWO SAMPLES (OT3-1001). `selfStats` is 'current/base' health
// (player.lua). Down: the current is at or under 0, or it climbed from at most half to at
// least half of the base more in one step than anything in a fight gives back -- the respawn
// (full health, respawn.sent weakened=false) read 200 ms after a 1 hp sample, the 0 never seen.
// Nothing in s171 heals the player (no potion, no spell, no rest). 0/0 (the peer's body still
// being built, swingUntil's note) is neither a death nor the low side of a jump.
export function selfDown(prevStats, stats) {
  const parse = (s) => { const m = /^\s*(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(String(s ?? '')); return m ? { c: +m[1], b: +m[2] } : null; };
  const cur = parse(stats); if (!cur) return false;
  if (cur.c <= 0) return cur.b > 0; // 0/0 is a body still being built, not a death
  const prev = parse(prevStats); if (!prev || !(prev.b > 0) || !(cur.b > 0)) return false; // 0/0: a body still being built
  return prev.c <= prev.b / 2 && cur.c - prev.c >= cur.b / 2;
}
// ONE MARK FOR TWO PLAYERS (OT3-1003): the net ids both clients name for the same record, whose
// probe row on EACH client is that very body (markRow: the row carries the net id), alone of its
// record (n 1: both aim at, and later loot, the same body), standing, the peer's (puppet), not
// past the processing range; nearest `me` first. s434 on 177300fd took a record both NAMED and
// A's probe never had it; on 0ed264dd -2,-7 rolled three rats (n 3) and nothing qualified for
// 120 s, while a record-only match would take whichever rat stood nearest each player.
export function markInBoth(netsA, netsB, probeA, probeB, me) {
  const ok = (row) => !!row && row.dead !== true && (row.n ?? 1) === 1 && row.puppet === true && !row.far && (row.hp ?? 1) > 0;
  const out = [];
  for (const [id, rec] of Object.entries(netsA || {})) {
    if (!netsB || netsB[id] !== rec) continue;
    const ra = markRow((probeA || {})[rec], id), rb = markRow((probeB || {})[rec], id);
    if (ok(ra) && ok(rb)) out.push({ id, rec, d: me ? flat(ra, me) : 0 });
  }
  return out.sort((x, y) => x.d - y.d);
}
// A creature alone of its record in a neighbour cell that BOTH clients name by the same net id
// (uniqueElsewhere on A's view, B's netObjects agreeing): where two players go when their own
// cell has none (OT3-1003, s171's far-mark path for one).
export function uniqueForBoth(netsA, netsB, last, me, opts = {}) {
  return uniqueElsewhere(netsA, last, me, opts).filter((c) => netsB && netsB[c.id] === c.rec);
}
// WHERE TO AIM AT A PINNED MARK (OT3-1003): its own probe row while the row is that body (the
// probe's hp and dead come with it), else its received pose ('n<net>' in the tap) while fresh --
// a second of the record nearer the player takes the row, never the aim. null: neither.
export function markTarget(probe, last, rec, netId, { now = Date.now(), freshMs = 1500 } = {}) {
  const row = markRow((probe || {})[rec], netId);
  if (row) return row;
  const t = last && last['n' + netId];
  return t && now - t.t <= freshMs ? { x: t.x, y: t.y, z: t.z, tap: true } : null;
}
// ONE BODY OF A RECORD, PLACED OR SPAWNED (OT3-1005). markRow pins a named spawn by its net id;
// a mark that may be a PLACED ref (Seyda Neen's mudcrab has no net id) is pinned by its tap key
// instead (tapKeyOf: 'n<net>' for a spawn, '<cf>:<index>' for a content ref -- the same on every
// client, unlike a runtime object's engine id). s59 on 0ed264dd: the peer named a shore-spawn
// mudcrab (world.spawn net 1, -2,-9) beside the placed one 5 s before the pick, the probe's row
// became n 2, and the one-shot read "n === 1 on both" failed: "need the living, unique mudcrab
// visible to both clients". bodyRow: the row while it is that body, else null.
export function bodyRow(row, key) {
  return row && key && tapKeyOf(row) === key ? row : null;
}
// The body both clients' probes show as their `rec` row (the same tap key), standing, not a
// guard, not past the processing range: { key, a, b, alone } or null. `alone`: n 1 on both, the
// old pick's case. With two of the record about, the rows still name one body when both players
// are nearest it, and every later read pins that key (bodyTarget, bodyDeadExpr).
export function bodyInBoth(probeA, probeB, rec, { netOnly = false } = {}) {
  const a = (probeA || {})[rec], b = (probeB || {})[rec];
  const key = tapKeyOf(a);
  if (!key || key !== tapKeyOf(b) || (netOnly && !key.startsWith('n'))) return null;
  const ok = (r) => r.dead !== true && !r.guard && !r.far;
  if (!ok(a) || !ok(b)) return null;
  return { key, a, b, alone: (a.n ?? 1) === 1 && (b.n ?? 1) === 1 };
}
// THE PEER'S NAMED CREATURES BOTH PROBES SHOW AS THE SAME BODY (OT3-1005): per record both
// clients name by one net id, the body whose row on EACH client carries that net id; alone of
// its record first, then nearest `me`. markInBoth without its n 1 rule, for a fight that pins
// the body (bodyTarget, bodyDeadExpr) rather than needing the record to be unique. s109 took the
// first net id both clients named and fought the RECORD's row: a net id in a neighbour cell
// (s434 on 177300fd: A's probe never had the record) or a second body of the record nearer one
// player (s164: B's row another scrib) is no mark at all.
export function netBodiesInBoth(netsA, netsB, probeA, probeB, me) {
  const out = [], seen = new Set();
  for (const [id, rec] of Object.entries(netsA || {})) {
    if (!netsB || netsB[id] !== rec || seen.has(rec)) continue;
    const m = bodyInBoth(probeA, probeB, rec, { netOnly: true });
    if (!m || m.key !== 'n' + id) continue;
    seen.add(rec);
    out.push({ id, rec, key: m.key, alone: m.alone, a: m.a, d: me ? flat(m.a, me) : 0 });
  }
  return out.sort((x, y) => (y.alone - x.alone) || x.d - y.d);
}
// WHERE A PINNED BODY STANDS: its probe row while the row is that body, else its received pose
// (the tap's `key`) while fresh. markTarget for a key, so a placed ref is covered too.
export function bodyTarget(probe, last, rec, key, { now = Date.now(), freshMs = 1500 } = {}) {
  const row = bodyRow((probe || {})[rec], key);
  if (row) return row;
  const t = last && key && last[key];
  return t && now - t.t <= freshMs ? { x: t.x, y: t.y, z: t.z, tap: true } : null;
}
// In-page JS (a string): true while the `rec` row is the pinned body and dead. The by-record
// dead check read whichever body was nearest -- another crab's corpse, or a living second one.
export function bodyDeadExpr(rec, key) {
  return `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];if(!r)return false;`
    + 'var k=(r.net!==undefined&&r.net!==null)?"n"+r.net:((typeof r.id==="string"&&/^0x[0-9a-f]+$/i.test(r.id))?(function(v){return Math.floor(v/16777216)+":"+(v%16777216);})(parseInt(r.id,16)):null);'
    + `return k===${JSON.stringify(key)}&&r.dead===true;})()`;
}
// THE BODY BOTH SEE, WAITED FOR (OT3-1005): polls both probes until bodyInBoth names one body of
// `rec`; while B's row is another body (or none) past `moveAfterMs`, both stand beside A's row --
// A `offA` u from it, B `offB` u and to the side -- so it is the nearest of its record to both.
// The old picks read once (s59) or wanted n 1 on both and waited (s51), and a second of the
// record in the cell (a shore spawn, a wanderer) failed them for nothing. Throws, with both
// rows, after `timeoutMs`.
const rowBrief = (r) => (r ? { key: tapKeyOf(r), n: r.n, dead: r.dead, guard: r.guard || undefined, far: r.far || undefined, x: Math.round(r.x), y: Math.round(r.y) } : null);
export async function pinForBoth(ctx, a, b, rec, { timeoutMs = 120_000, moveAfterMs = 20_000, netOnly = false, offA = 60, offB = 220 } = {}) {
  const probe = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
  const until = Date.now() + timeoutMs;
  let moveAt = Date.now() + moveAfterMs, moves = 0;
  for (;;) {
    const [pa, pb] = await Promise.all([probe(a), probe(b)]);
    const m = bodyInBoth(pa, pb, rec, { netOnly });
    if (m) {
      ctx.log(`  the mark: "${rec}" ${m.key} (n ${m.a.n ?? 1} on A, ${m.b.n ?? 1} on B; ${moves} move(s))`);
      return { ...m, rec, moves };
    }
    if (Date.now() > until) {
      throw new Error(`no living "${rec}" both clients' probes show as the same body (tap key) after ${Math.round(timeoutMs / 1000)} s and ${moves} move(s): `
        + `A's row ${JSON.stringify(rowBrief(pa[rec]))}; B's row ${JSON.stringify(rowBrief(pb[rec]))}`);
    }
    const ra = pa[rec], ka = tapKeyOf(ra);
    if (Date.now() > moveAt && ra && ka && (!netOnly || ka.startsWith('n')) && ra.dead !== true && !ra.guard && !ra.far) {
      const c = { cell: cellOf(ra), x: ra.x, y: ra.y, z: ra.z };
      const [sa, sb] = [besideInCell(c, offA), besideInCell(c, offB, 120)];
      ctx.log(`  (B's "${rec}" row is ${JSON.stringify(rowBrief(pb[rec]))}, A's ${JSON.stringify(rowBrief(ra))}: both go beside A's)`);
      await a.cmd(`snapto:${sa.x},${sa.y},${sa.z}`);
      await b.cmd(`snapto:${sb.x},${sb.y},${sb.z}`);
      moves++; moveAt = Date.now() + moveAfterMs;
    }
    await ctx.sleep(2_000);
  }
}
// The page's actor tap (index.html): the newest pose the server sent for every streamed actor.
export const actorTapOf = async (c) => JSON.parse(await c.eval('JSON.stringify({ last: (window.__omwActorTap||{}).last||{}, now: Date.now() })'));
// THE LIVING ONE WHILE THE PROBE SHOWS A CORPSE (OT3-159, s995 on 833e1eaf). The probe row is one
// body per record, the one NEAREST the player (OT3-897), and a rat killed at the player's feet
// stays the nearest: the storage's third cave rat lived and bit the party while the leader's row
// read the second one's corpse, so the fight aimed at a placement that rat had long left -- 71
// swings with "its hp ?", the mark never moving, while the peer's avatar found the live rat 7-17 u
// off at angleXY on every press ("avatar swing found nothing") and the leader died. The tap keeps
// the server's pose of every streamed actor of the cell, a corpse's too (the holder streams the
// dead): this is the freshest-posed one that is none of the known `corpses` (tap keys) and stands
// within `leash` of one of `homes` (the record's placements, so an actor of another record across
// the room is not taken for it), nearest `me` (else the first home) first. null: none.
export function livingFromTap(last, { now = Date.now(), corpses = [], homes = [], leash = 1500, me = null, freshMs = 1500 } = {}) {
  const from = me || homes[0];
  let best = null, bestD = Infinity;
  for (const [key, t] of Object.entries(last || {})) {
    if (!t || corpses.includes(key) || !(now - t.t <= freshMs)) continue;
    if (homes.length && !homes.some((h) => flat(t, h) <= leash)) continue;
    const d = from ? flat(t, from) : 0;
    if (d < bestD) { bestD = d; best = { key, x: t.x, y: t.y, z: t.z }; }
  }
  return best;
}

// Where to stand beside such a creature without leaving its cell: `off` u from it, toward the
// middle of its cell (a creature near the edge would otherwise put the player next door).
// `sideways` (OT3-1003): that many u to the left of the line from the creature, so a second player
// does not land in the first one's body.
export function besideInCell(c, off = 200, sideways = 0) {
  const [cx, cy] = c.cell.split(',').map(Number);
  const mx = (cx + 0.5) * CELL, my = (cy + 0.5) * CELL;
  const dx = mx - c.x, dy = my - c.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  return { x: Math.round(c.x + ux * off - uy * sideways), y: Math.round(c.y + uy * off + ux * sideways), z: Math.round(c.z + 16) };
}

// FOCUS LIKE A PLAYER (s64, s171): click into the canvas, close the first-join tour, take the
// pointer lock, keep the keyboard on the canvas.
export async function focus(c) {
  await c.mouseHold(60);
  await c.dismissTour(3000).catch(() => {});
  c.lockHeld = (await c.evalGesture(LOCK)) === 'locked';
  await c.eval("(function(){var c=document.querySelector('canvas'); if(c) c.focus(); return 1;})()");
}

// A MESSAGE BOX THE GAME OPENED, CLOSED THE WAY A PLAYER CLOSES IT. Morrowind's tutorial boxes
// ("You're on your own now. Good luck.", CharGenJournalMessage on the census-office door, within
// 300 u -- Fargoth stands ~250 u from it) are engine windows, not a Lua UI mode: uiMode stays
// 'none', but the engine takes the mouse back (the pointer lock goes) and pauses the local world,
// so playercontrols never sets controls.use and no press ever reaches the avatar. #236 s128: 110
// swings each, 0 presses on the peer, the mark untouched. Space presses the box's focused OK
// (keyboardnavigation.cpp accept). Not Enter: with no UI mode mirrored the page takes Enter as
// open-chat (index.html Enter-to-chat), and the chat's Interface mode then held the mouse instead.
async function closeEngineBox(ctx, c) {
  if (!c.lockHeld || String(await c.eval("document.pointerLockElement ? 'locked' : String(window.omw.state.uiMode)")) !== 'none') return false;
  ctx.log('  (the game opened a message box -- the mouse is free, no UI mode: pressing Space on its OK)');
  await c.key(SPACE);
  await ctx.sleep(500);
  await c.evalGesture(LOCK); // the mouse back to the game, as the player's next click would
  return true;
}

// The sword, the skill to land it (a fresh character misses most swings; the miss is not the
// thing under test), the weapon drawn.
// `skill` middling (40) for a fight that must be STARTED, not ended: it sets the chance to HIT (at
// 5 most swings miss, #158 s166), the weapon sets the damage; stop at the first wound. A kill
// proves nothing about what it does next.
export async function armMelee(c, weapon = WEAPON, skill = 100) {
  await c.cmd(`equip:${weapon}:16`);
  await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(weapon)}) >= 0`, 15_000, 'the weapon is in hand');
  await c.cmd(`setskill:longblade:${skill}`);
  // The engine lets a draw go by while a cast or a blow is under way (actor.cpp setStance): asked again, as a player presses again.
  for (let i = 0; i < 5; i++) {
    await c.cmd('stance:weapon');
    if (await c.waitFor('window.omw.state.stance === "weapon"', 3_000, 'the weapon is drawn').then(() => true, () => false)) break;
    if (i === 4) throw new Error(`${c.name}: the weapon is not drawn after 5 tries (stance=${await c.eval('window.omw.state.stance')})`);
  }
}

// Walk up to a target with W held, re-aiming each stride. A target across water or a wall does
// not get closer: after a few strides without progress the approach snaps beside it and SAYS so
// (counted in the result), so a blocked path cannot pass for a walk.
// `side` (radians): where around the mark a snap lands. Two fighters snapped to one spot put
// each other's avatar first in the swing's arc, and that player took the blow (#159 s128: the
// guest's avatar struck the host's, PvP off, wasted) -- give each its own side.
export async function walkTo(ctx, c, getTarget, reach = 150, budgetMs = 20_000, side = 0) {
  const until = Date.now() + budgetMs;
  let best = Infinity, stuck = 0, strides = 0;
  while (Date.now() < until) {
    const [t, me] = [await getTarget(), await poseOf(c)];
    if (!t || !me) return { ok: false, strides, snapped: false };
    const d = flat(t, me);
    if (d <= reach) return { ok: true, strides, snapped: false };
    if (d < best - 20) { best = d; stuck = 0; } else if (++stuck >= 4) break;
    await c.eval(`window.omw.send('face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 30)}'); 1`);
    await c.keyHold(W, Math.min(900, Math.max(250, (d - reach) * 3)));
    strides++;
  }
  const t = await getTarget();
  if (!t) return { ok: false, strides, snapped: false };
  ctx.log(`  (the walk stalled ${Math.round(best)} u short after ${strides} strides: snapping beside the mark)`);
  const came = await snapBeside(ctx, c, t, side);
  return { ok: true, strides, snapped: true, came };
}

// Put the player 60 u from the mark (on `side`) with jumps the peer's avatar FOLLOWS. A
// same-cell hop under 256 u is walking to the game (player.lua SNAP_DIST, global.lua's
// follow-teleport): the avatar stayed and the client was reconciled back (s128 #158: a snap every
// 4 s from 110-146 u short). Refusing short snaps instead left a fight blocked by the room stuck
// for good (#172 s157: 0 swings). From close by, hop 400 u straight away from the mark first,
// let the avatar follow, then in: two real jumps.
// THE WOW MODEL (OT3-300, [limits] clientAuthority, the default): the avatar is PLACED on our
// accepted poses and the server sends us no self samples (only a refused move's correction), so
// selfDivergence is never written. Waiting on it cost every snap 15 s (30 with the hop out) and
// logged "the avatar did NOT follow" for an avatar that had (OT3-518 s120: A spent its 240 s
// budget on four snaps and timed-out walks, 0 swings). There the hop out is not needed and what
// can go wrong is OUR teleport (a slow frame, a refused move): wait for our own pose at the spot.
export async function snapBeside(ctx, c, t, side = 0) {
  const spot = { x: Math.round(t.x + 60 * Math.cos(side)), y: Math.round(t.y + 60 * Math.sin(side)), z: Math.round(t.z + 8) };
  const wow = String(await c.eval("String(window.omw.state.clientAuthority||'')")) === 'true';
  if (wow) {
    await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
    const atSpot = `(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - (${spot.x}), p.y - (${spot.y})) < 120; })()`;
    const came = await c.waitFor(atSpot, 15_000, 'the snap landed').then(() => true, () => false);
    if (!came) {
      const me = await poseOf(c);
      ctx.log(`  (the snap did NOT land: our pose ${me ? Math.round(flat(spot, me)) : '?'} u from the spot)`);
    }
    return came;
  }
  const me = await poseOf(c);
  if (me && flat(spot, me) < 300) {
    const away = Math.atan2(me.y - t.y, me.x - t.x);
    const out = { x: Math.round(me.x + 400 * Math.cos(away)), y: Math.round(me.y + 400 * Math.sin(away)), z: Math.round(me.z + 40) };
    await c.cmd(`snapto:${out.x},${out.y},${out.z}`);
    await c.eval('window.omw.state.selfDivergence = null; 1');
    await c.waitFor('window.omw.state.selfDivergence != null && Number(window.omw.state.selfDivergence) < 60', 15_000, 'the avatar followed the hop out').catch(() => {});
  }
  await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
  // SAY IT when the avatar stays behind: the client then swings from beside the mark while the
  // body that actually fights -- the peer's avatar -- is wherever the walk stalled (#158 s157).
  await c.eval('window.omw.state.selfDivergence = null; 1'); // a fresh sample, not the pre-snap one
  const came = await c.waitFor('window.omw.state.selfDivergence != null && Number(window.omw.state.selfDivergence) < 60', 15_000, 'the avatar came along').then(() => true, () => false);
  if (!came) ctx.log(`  (the avatar did NOT follow the snap: divergence ${await c.eval('window.omw.state.selfDivergence')} u)`);
  return came;
}

// Swing for real until `done()` says so (the mark died, it fought back, the bar moved) or the
// budget runs out: walk up when out of reach, face it, hold the mouse button.
// REACH 110, centre to centre: a longsword lands inside ~fCombatDistance (128). 170 swung at a
// standing NPC 150 u off for four minutes without one hit (#156 s118); a creature that comes
// at you closes the gap itself, which is why the outdoor fights passed anyway.
// CLOSE IN, DO NOT CHASE: a mark within closeIn is faced and met with a short step, the way a
// player squares up; only a far one gets the walk (and, blocked, the snap). Walking and snapping
// every time a fighting NPC stepped past reach cost s118 four minutes for ten swings (#158).
export async function swingUntil(ctx, c, getTarget, done, { reach = 110, closeIn = 300, holdMs = 1500, budgetMs = 180_000, maxSwings = Infinity, side = 0 } = {}) {
  const until = Date.now() + budgetMs;
  let swings = 0, snaps = 0, near = 0, lastMark = null, turn = 0;
  // IN CONTACT IS IN REACH (OT3-278 s120): `reach` is centre to centre, the engine's is to the
  // mark's BOUNDS (combat.cpp getDistanceToBounds). A wide creature's own body holds a player
  // further off than 110 u -- A's mudcrab at the shore stayed 128 u away for 30 close-in steps,
  // snapped, 217 u, and A never swung once. A close-in that stops gaining inside CONTACT is the
  // mark's body: swing from there, and give it up (back to the snap) if ten such swings do not
  // move its health -- an NPC behind a counter at 150 u is the case the 110 exists for (#156).
  const CONTACT = 170;
  const contact = { best: Infinity, stall: 0, swings: 0, hp: null };
  let lastBars = null;
  while (Date.now() < until && swings < maxSwings) {
    if (await done()) return { done: true, swings, snaps };
    // A RESPAWN BETWEEN TWO READS (OT3-1001/1003): a death whose 0 fell between two reads comes
    // back as full bars in another place (s171 on 0ed264dd: 1/35, then 35/35 in -2,-9), and the
    // zero check below never fires. selfDown reads the jump.
    const bars = String(await c.eval('window.omw.state.selfStats') || '');
    if (lastBars && Number(bars.split('/')[0]) > 0 && selfDown(lastBars, bars)) { // a 0 is the check below's
      ctx.log(`  the swinger died after ${swings} swing(s) and came back (peer bars ${lastBars} -> ${bars}): a respawn, not this fight`);
      return { done: false, swings, snaps, died: true };
    }
    if (bars) lastBars = bars;
    // A DEAD SWINGER SWINGS AT NOTHING: say so and stop (#172 s118: both players died to the mark
    // and its summon, and B went on "swinging" 110 times with its bars frozen).
    // ONE ZERO IS NOT A DEATH (sweep 177300fd: s219 and s313 "died after 0 swing(s)" on their
    // first read and never fought; s219's retry, same build, fought fine, and no player.death was
    // logged). The peer's bars can read 0 for a moment (a body still being built reports 0/0), so
    // a death is a zero with a real base that is still zero 2 s later; anything else is logged
    // and the fight goes on.
    const barsOf = async () => String(await c.eval('window.omw.state.selfStats') || '1/1').split('/').map(Number);
    if ((await barsOf())[0] <= 0) {
      await ctx.sleep(2_000);
      const [hp, base] = await barsOf();
      const own = await c.eval('String(window.omw.state.hp||"?")').catch(() => '?');
      if (hp <= 0 && base > 0) {
        ctx.log(`  the swinger died after ${swings} swing(s) (peer bars ${hp}/${base}, own hp ${own})`);
        return { done: false, swings, snaps, died: true };
      }
      ctx.log(`  (a zero health read was not a death: peer bars now ${hp}/${base}, own hp ${own})`);
    }
    if (await closeEngineBox(ctx, c)) continue;
    const [t, me] = [await getTarget(), await poseOf(c)];
    if (!t || !me) { await ctx.sleep(500); continue; }
    const d = flat(t, me);
    // TOO CLOSE TO HIT: two bodies overlapping put the mark's centre off to the side, and the
    // engine's own arc check refuses it (#159 s66: both players spawned on one spot, the swing
    // reached the hit test nine times, 'angleXY' every time). A player steps back.
    if (d < 40) {
      await c.eval(`window.omw.send('face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 30)}'); 1`);
      await c.keyHold(S, 250);
      continue;
    }
    let touching = false;
    if (d > reach && d <= CONTACT) {
      if (d < contact.best - 10) { contact.best = d; contact.stall = 0; } else contact.stall++;
      if (t.hp !== undefined && contact.hp !== null && t.hp < contact.hp) contact.swings = 0;
      touching = contact.stall >= 3 && contact.swings < 10;
    } else if (d <= reach) contact.best = Infinity;
    if (d > reach && !touching) {
      if (d <= closeIn) {
        await c.eval(`window.omw.send('face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 30)}'); 1`);
        if (++near % 3 === 0) await c.keyHold(W, 300); else await ctx.sleep(400);
        // Squaring up that never gets there is a wall or a counter between: snap in (#172 s157).
        // ANOTHER SIDE EACH TIME (OT3-518 s120 retry): A's shore mudcrab, snapped beside on the
        // same side three times, left A 184-253 u off every time -- that spot is water or rock the
        // snap's onGround trace cannot stand on. A quarter turn round the mark per blocked approach.
        if (near % 30 === 0) { turn++; ctx.log(`  (${Math.round(d)} u off after ${near} close-in steps: snapping beside the mark, side +${turn}/4 turn)`); await snapBeside(ctx, c, t, side + turn * Math.PI / 2); snaps++; contact.best = Infinity; contact.stall = 0; contact.swings = 0; }
        continue;
      }
      const w = await walkTo(ctx, c, getTarget, reach - 30, 20_000, side + turn * Math.PI / 2);
      if (w.snapped) { snaps++; if (snaps > 1) turn++; }
      continue;
    }
    // CATCH BREATH, as a player does: every swing costs fatigue, and nonstop swinging drained it
    // to 0 -- the body staggered and every blow after whiffed (#174 s120: 200 -> 0 over 91 swings,
    // the mark stuck at 47 hp). Below 30% of the bar, wait (up to 20 s) for it to reach 60%.
    const ftOf = async () => String(await c.eval('window.omw.state.selfFt') || '').split('/').map(Number);
    const [ft, ftMax] = await ftOf();
    if (ftMax > 0 && ft < 0.3 * ftMax) {
      ctx.log(`  (fatigue ${Math.round(ft)}/${ftMax}: catching breath)`);
      for (const until = Date.now() + 20_000; Date.now() < until;) {
        const [f] = await ftOf();
        if (f >= 0.6 * ftMax || (await done())) break;
        await ctx.sleep(1_000);
      }
    }
    await c.eval(`window.omw.send('face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 30)}'); 1`);
    if (touching) {
      if (contact.swings === 0) ctx.log(`  (${Math.round(d)} u off and no closer: in contact with the mark's body, swinging from here)`);
      contact.swings++; contact.hp = t.hp ?? null;
    }
    await c.mouseHold(holdMs);
    swings++;
    // The mark's health beside the range: whether real blows LAND is the question when a fight
    // does not end (#158: NPCs outlived 171 swings from 60 u while every creature died).
    // Whether the mark MOVES between samples (a fleeing NPC seen a second late is swung at
    // where it was) and the swinger's own fatigue (the peer's bar: at 0 a body collapses and
    // cannot swing) -- #159 s128: Fargoth 41 -> 22 in ten swings, then 22 for ninety more.
    if (swings === 1 || swings % 10 === 0) {
      const moved = lastMark ? Math.round(flat(t, lastMark)) : 0;
      lastMark = { x: t.x, y: t.y };
      ctx.log(`  swing ${swings}: ${Math.round(flat(t, me))} u from the mark (moved ${moved} u), its hp ${t.hp ?? '?'}, own avatar ${await c.eval('window.omw.state.selfDivergence')} u off, puppetDrift ${await c.eval('window.omw.state.puppetDrift || "-"')}, own fatigue ${await c.eval('window.omw.state.selfFt')}, uiMode ${await c.eval('window.omw.state.uiMode')}, bounty ${await c.eval('window.omw.state.bounty')}`);
    }
    // ARRESTED, NOT FIGHTING (#184 s120: bounty 40, a guard's arrest dialogue open, 5 of 51 swings reached
    // the avatar): a menu holds no use bit, so the rest of the budget is five minutes of nothing. Say what
    // happened and stop -- the target was a crime, not a fight.
    if (swings % 5 === 0 && String(await c.eval('window.omw.state.uiMode')) === 'Dialogue' && Number(await c.eval('window.omw.state.bounty')) > 0) {
      ctx.log(`  ARRESTED after ${swings} swing(s): bounty ${await c.eval('window.omw.state.bounty')}, an arrest dialogue is open -- this mark was a crime (a named NPC in a guarded town), not a fight`);
      return { done: false, swings, snaps, arrested: true };
    }
    await ctx.sleep(400);
  }
  const ended = await done();
  if (!ended && swings > 0) {
    // WHAT THE PEER SAW (companion.lua logs every hit an actor takes on the peer): whether the
    // avatar's blows connected at all, or never reached the mark (#158: NPCs indoors outlived
    // 100+ swings from 51 u while every creature outdoors died).
    // Both places a peer's lines land: the server log (a peer the server spawned) and the harness's
    // own buffer (a peer the scenario started with ctx.startSimPeer).
    // ...and a gateway's (s128: the host world's managed peer narrates through the gateway).
    const tail = [ctx.serverLogTail ? ctx.serverLogTail(20000) : '', ctx.peerLogTail ? ctx.peerLogTail(20000) : '',
      ctx.childLogTail ? ctx.childLogTail('gateway', 20000) : ''].join(String.fromCharCode(10)).split(String.fromCharCode(10));
    const empty = tail.filter((l) => /avatar swing found nothing/.test(l));
    if (empty.length) ctx.log(`  the peer's avatar swung at nothing ${empty.length} time(s) -- last: ${empty.slice(-2).map((l) => l.replace(/^.*found nothing: /, '').slice(0, 300)).join(' | ')}`);
    const presses = tail.filter((l) => /avatar use (press|\+0\.3s):/.test(l));
    if (presses.length) ctx.log(`  the avatar's state at the presses (${presses.length} lines) -- last: ${presses.slice(-4).map((l) => l.replace(/^.*avatar use /, '').replace(/"}?$/, '').slice(0, 200)).join(' | ')}`);
    // COUNTED, NOT TAILED (#178): presses, releases and where each avatar blow ended, over the
    // whole retained log -- 'avatar blow: ... -> applied|out of reach|victim dead|no victim'.
    const count = (re) => tail.filter((l) => re.test(l)).length;
    ctx.log(`  the avatar over the whole fight: ${count(/avatar use press:/)} presses, ${count(/avatar use release:/)} releases, ${count(/avatar use held /)} held-lines; blows: ${count(/avatar blow:.*-> applied/)} applied, ${count(/avatar blow:.*-> out of reach/)} out of reach, ${count(/avatar blow:.*-> victim dead/)} victim dead, ${count(/avatar blow:.*-> no victim/)} no victim`);
    const blows = tail.filter((l) => /avatar blow:/.test(l));
    if (blows.length) ctx.log(`  last avatar blows: ${blows.slice(-3).map((l) => l.replace(/^.*avatar blow: /, '').replace(/"}?$/, '').slice(0, 160)).join(' | ')}`);
    // OT3-278 (s118/s128): the roll at Long Blade 5 after armMelee's setskill:longblade:100. What
    // the roll used (npc.cpp), what the avatar's doc carried (avatar.lua) and what the server
    // pushed (playerstate.ts state.avatar_skills) -- the break is between whichever disagree.
    await c.eval("window.omw.send('skillof:longblade'); 1");
    await ctx.sleep(500);
    const own = String(await c.eval('window.omw.state.skillOf'));
    const lastOf = (re, n = 2) => tail.filter((l) => re.test(l)).slice(-n).map((l) => l.replace(/^.*?(\[mp\] avatar (hit roll|doc stats): |"event":"state\.avatar_skills",)/, '').slice(0, 200)).join(' | ');
    ctx.log(`  long blade: own ${own}; peer rolls ${count(/avatar hit roll:/)} -- ${lastOf(/avatar hit roll:/)}; docs ${count(/avatar doc stats:/)} -- ${lastOf(/avatar doc stats:/)}; server pushes ${count(/state\.avatar_skills/)} -- ${lastOf(/state\.avatar_skills/)}`);
    // A MENU HOLDS THE USE BIT (player.lua inputTick inMenu): an arrest dialogue (global.lua avatarArrestTick -> MP_OpenDialogue) swallows every later swing (#181 s157).
    ctx.log(`  the swinger's window at the end: uiMode ${await c.eval('window.omw.state.uiMode')}, bounty ${await c.eval('window.omw.state.bounty')}; peer arrests: ${count(/\[mp\] arrest: /)}`);
    const hits = tail.filter((l) => /hit on peer:/.test(l)).map((l) => { try { return JSON.parse(l).text.replace(/^.*hit on peer: /, ''); } catch { return l.slice(0, 160); } });
    ctx.log(`  the fight did not end after ${swings} swing(s); hits the peer logged: ${hits.length}` + (hits.length ? ' -- last: ' + hits.slice(-4).join(' | ') : ''));
  }
  return { done: ended, swings, snaps };
}

// START A FIGHT THE WAY A PLAYER DOES: one weak swing, then wait for it to fight back; not yet,
// swing again. One wound is not always enough -- s112 hurt a creature with its first swing,
// stopped, and waited two minutes for a bite that never came (#157). Arm weakly first
// (armMelee skill 5) so the provocation does not kill the mark.
export async function provoke(ctx, c, getTarget, foughtBack, { rounds = 5, waitMs = 20_000 } = {}) {
  let swings = 0;
  for (let r = 0; r < rounds; r++) {
    const t = await getTarget();
    if (!t || t.dead) break;
    const hit = await swingUntil(ctx, c, getTarget, foughtBack, { maxSwings: 1, budgetMs: 45_000 });
    swings += hit.swings;
    const until = Date.now() + waitMs;
    while (Date.now() < until) { if (await foughtBack()) return { ok: true, swings }; await ctx.sleep(1_000); }
  }
  return { ok: await foughtBack(), swings };
}
