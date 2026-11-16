// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s222: A LOOK CHANGE MID-SESSION KEEPS THE BODY (OT3-300, OT3-278, OT3-609). After character
// creation the look is fixed (OT3-278 freezeAppearance: race / sex / birthsign / class / head /
// hair / name are the stored ones; vanilla has no path that changes them later). A client that
// claims another head and hair anyway is put back and counted (server: state.appearance_frozen),
// the peer is never told of a new look, so it never rebuilds the avatar (global.lua rebuildPuppet
// is destroy-and-respawn), and the body keeps everything it had: the bars (a wound must not be
// healed by a haircut), the attribute damage (owner and record), the inventory (owner, record,
// and no shed on the peer) and the position.
// Until OT3-609 this scenario expected the peer to REBUILD the avatar (carrying its state across,
// avatars.lua carryBodyState) -- written the same morning as OT3-278's freeze, it never passed after
// it: every sweep logged state.appearance_frozen and no "avatar #n rebuilt" line. The carry itself
// is covered by the Lua runner (carryBodyState); no honest client reaches the rebuild any more.
// (Werewolf / vampire transforms change the body IN PLACE since backlog 152/154 -- no rebuild.)
//
// The attribute damage is put on the record BEFORE the peer starts, so the peer's join seed (the
// only doc that carries <attr>_damage) gives the avatar a real damage to keep.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { avatarRules } from './_probe.mjs';
import { serverEvents } from './_downed.mjs';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const ITEM = 'iron arrow', GIVE = 6, DMG = 7;
const NL = String.fromCharCode(10);

const parseBars = (s) => { const m = /^(\d+)\/(\d+)$/.exec(String(s ?? '')); return m ? { c: Number(m[1]), b: Number(m[2]) } : null; };
const bars = async (c) => parseBars(await c.eval('window.omw.state.selfStats'));
const record = (ctx) => {
  try {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
    const rows = db.prepare('SELECT doc FROM players').all();
    db.close();
    const d = rows.map((r) => JSON.parse(r.doc)).find((x) => x?.stats?.attributes) || {};
    const n = (d.inventory || []).filter((i) => i.id === ITEM).reduce((a, i) => a + (i.n || 0), 0);
    return { dmg: d.stats?.attributes?.strength_damage, n, look: d.appearance || {} };
  } catch { return { dmg: undefined, n: -1, look: {} }; }
};
const countOf = async (c, rec) => {
  await c.eval("if (window.omw.state) window.omw.state.countOf = null; 'cleared';");
  await c.cmd(`countof:${rec}`);
  await c.waitFor(`String(window.omw.state.countOf||"").indexOf(${JSON.stringify(rec + '=')}) === 0`, 10_000, `counted ${rec}`);
  return Number(String(await c.eval('window.omw.state.countOf')).split('=').pop());
};
const attrOf = async (c, id) => {
  await c.eval("if (window.omw.state) window.omw.state.attrOf = null; 'cleared';");
  await c.cmd(`attrof:${id}`);
  await c.waitFor('typeof window.omw.state.attrOf === "string"', 10_000, `read ${id}`);
  const [base, damage] = String(await c.eval('window.omw.state.attrOf')).split('/').map(Number);
  return { base, damage };
};

export default async function run(ctx) {
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'the character is settled');
  // Damage first, while nothing simulates us: it goes on the record as <attr>_damage.
  await a.cmd(`damageattr:strength:${DMG}`);
  assert.equal((await attrOf(a, 'strength')).damage, DMG, 'the damage did not take on the owner');
  {
    const by = Date.now() + 60_000;
    while (record(ctx).dmg !== DMG && Date.now() < by) await ctx.sleep(2_000);
    assert.equal(record(ctx).dmg, DMG, `the record never got strength_damage ${DMG} (${record(ctx).dmg})`);
  }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports our bars');

  // A wound, the honest way (s150): the max rises a legal step and current stays put.
  const start = await bars(a);
  await a.cmd(`sethpbase:${start.b + 60}`);
  await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${start.b + 58}`, STEP, 'the max rose');
  const wounded = await bars(a);
  assert.ok(wounded.c < wounded.b - 20, `no wound to keep (${wounded.c}/${wounded.b})`);

  // Something in the pack the body must still carry.
  const n0 = await countOf(a, ITEM);
  await a.evalAsync(`Promise.all(Array.from({ length: ${GIVE} }, () => window.omw.send('give:${ITEM}')))`);
  await ctx.sleep(1_000);
  const nGiven = await countOf(a, ITEM);
  assert.ok(nGiven >= n0 + GIVE, `the gift did not land (${n0} -> ${nGiven})`);
  await ctx.sleep(4_000); // the 2 s inventory diff, then the AvatarState to the peer
  const pose0 = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));

  // THE LOOK CHANGE: same race, another head and hair (an ESM head the race has), one that is
  // not the stored head (an identical look is no change at all).
  const stored = record(ctx).look;
  const race = String(stored.race || 'dark elf').toLowerCase();
  const v = ['02', '03', '01'].find((x) => String(stored.head || '').toLowerCase() !== `b_n_${race}_m_head_${x}`);
  const peerLines = () => String(ctx.peerLogTail ? ctx.peerLogTail(1e9) : '').split(NL);
  const rebuilds = () => peerLines().filter((l) => /avatar #\d+ rebuilt: carried/.test(l));
  const frozen = () => serverEvents(ctx, 'state.appearance_frozen');
  const linesBefore = peerLines().length, rebuildsBefore = rebuilds().length, frozenBefore = frozen().length;
  ctx.log(`stored look ${stored.race}/${stored.head}/${stored.hair}; claiming head/hair ${v}`);
  await a.cmd(`applyrace:${race}:b_n_${race}_m_head_${v}:b_n_${race}_m_hair_${v}`);
  {
    // Clients run at a fraction of a frame per second in a loaded sweep: the claim goes out a
    // frame or two after the command.
    const by = Date.now() + 90_000;
    while (frozen().length === frozenBefore && Date.now() < by) await ctx.sleep(1_000);
    const got = frozen().slice(frozenBefore);
    assert.ok(got.length > 0, 'the server never put the changed look back (no state.appearance_frozen)');
    assert.ok(got.some((e) => /head/.test(String(e.fields))), `the put-back did not name the head (${got.map((e) => e.fields).join(' | ')})`);
    ctx.log(`server: appearance_frozen fields=${got[0].fields}`);
  }
  const look1 = record(ctx).look;
  assert.equal(look1.head, stored.head, `the record's head moved (${stored.head} -> ${look1.head})`);
  assert.equal(look1.hair, stored.hair, `the record's hair moved (${stored.hair} -> ${look1.hair})`);
  await ctx.sleep(10_000); // a relay of the new look would rebuild within this
  if (!ctx.peerLogTail) { ctx.log('SKIP: no peer log to look for a rebuild in'); return; }
  const rebuilt = rebuilds().slice(rebuildsBefore);
  assert.equal(rebuilt.length, 0, `the peer rebuilt the avatar for a look the server put back: ${rebuilt.slice(-1).join('')}`);

  // After: still wounded (not the template's full bar), damage on the owner and the record,
  // the pack whole on owner and record and not shed on the peer, and the body where we stood.
  await ctx.sleep(4_000);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 12; i++) { const b = await bars(a); if (b) { low = Math.min(low, b.c); high = Math.max(high, b.c); } await ctx.sleep(250); }
  ctx.log(`after the claim the peer reports hp ${low}..${high} (wounded at ${wounded.c}/${wounded.b})`);
  assert.ok(high <= wounded.c + 10, `the look change healed the avatar (${wounded.c} -> ${high} of ${wounded.b})`);
  assert.ok(low >= wounded.c - 10, `the look change hurt the avatar (${wounded.c} -> ${low})`);
  assert.equal((await attrOf(a, 'strength')).damage, DMG, "the owner's Damage Strength moved");
  assert.equal(record(ctx).dmg, DMG, "the record's strength_damage moved");
  const nAfter = await countOf(a, ITEM);
  assert.equal(nAfter, nGiven, `the owner's pack changed across the look claim (${nGiven} -> ${nAfter})`);
  {
    const by = Date.now() + 40_000;
    while (record(ctx).n !== nAfter && Date.now() < by) await ctx.sleep(2_000);
    assert.equal(record(ctx).n, nAfter, `the record's ${ITEM} (${record(ctx).n}) is not the owner's (${nAfter})`);
  }
  const shed = peerLines().slice(linesBefore).filter((l) => new RegExp(`sheds \\d+ x ${ITEM}`).test(l));
  assert.equal(shed.length, 0, `the peer shed the body's ${ITEM}: ${shed.slice(-2).join(' | ')}`);
  const pose1 = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));
  const moved = Math.hypot((pose1.x ?? 0) - (pose0.x ?? 0), (pose1.y ?? 0) - (pose0.y ?? 0));
  assert.ok(moved < 150, `we moved ${moved.toFixed(0)} u across the look claim (the body was respawned elsewhere and pulled us)`);
  await avatarRules(ctx, a, STEP, 'the avatar rules our pose again'); // _probe.mjs: WoW model aware
  ctx.log(`PASS: a look change was put back and the avatar kept the wound (${wounded.c}), Damage Strength ${DMG}, ${nAfter} x ${ITEM} and its place intact`);
}
