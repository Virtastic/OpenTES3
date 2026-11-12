// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s222: A LOOK CHANGE MID-SESSION KEEPS THE BODY'S STATE (OT3-300). A changed race / head / hair
// rebuilds the avatar on the peer (global.lua rebuildPuppet: records are immutable, so the body
// is destroyed and spawned again from the new look). The peer owns the old body's current bars
// and attribute damage, and the stored doc a rebuild re-applies carries neither, so OT3-278 hands
// them across (avatars.lua carryBodyState). Nothing exercised it: this does, and checks the bars
// (a wound must not be healed by a haircut), the attribute damage (the carried figure on the
// peer), the inventory (owner, record, and no shed on the peer) and the position.
// (Werewolf / vampire transforms change the body IN PLACE since backlog 152/154 -- no rebuild.)
//
// The attribute damage is put on the record BEFORE the peer starts, so the peer's join seed (the
// only doc that carries <attr>_damage) gives the avatar a real damage to carry.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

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
    return { dmg: d.stats?.attributes?.strength_damage, n };
  } catch { return { dmg: undefined, n: -1 }; }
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

  // Something in the pack the rebuilt body must still carry.
  const n0 = await countOf(a, ITEM);
  await a.evalAsync(`Promise.all(Array.from({ length: ${GIVE} }, () => window.omw.send('give:${ITEM}')))`);
  await ctx.sleep(1_000);
  const nGiven = await countOf(a, ITEM);
  assert.ok(nGiven >= n0 + GIVE, `the gift did not land (${n0} -> ${nGiven})`);
  await ctx.sleep(4_000); // the 2 s inventory diff, then the AvatarState to the peer
  const pose0 = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));

  // THE LOOK CHANGE: same race, another head and hair (an ESM head the race has). Tried with two
  // heads in case the first is the one we already wear (an identical look does not rebuild).
  await a.cmd('whoami');
  let who = {};
  try { who = JSON.parse(await a.eval('window.omw.state.whoami || "{}"')); } catch { who = {}; }
  const race = String(who.race || 'dark elf').toLowerCase();
  const peerLines = () => String(ctx.peerLogTail ? ctx.peerLogTail(200_000) : '').split(NL);
  const rebuiltLine = () => peerLines().filter((l) => /avatar #\d+ rebuilt: carried/.test(l)).pop();
  const linesBefore = peerLines().length;
  let rebuilt;
  for (const v of ['02', '01', '03']) {
    await a.cmd(`applyrace:${race}:b_n_${race}_m_head_${v}:b_n_${race}_m_hair_${v}`);
    const by = Date.now() + 20_000;
    while (!rebuilt && Date.now() < by) { await ctx.sleep(1_000); rebuilt = rebuiltLine(); }
    if (rebuilt) break;
    ctx.log(`head/hair ${v} did not rebuild the avatar (maybe the look we wear); trying the next`);
  }
  if (!ctx.peerLogTail) { ctx.log('SKIP: no peer log to see the rebuild in'); return; }
  assert.ok(rebuilt, 'no look change rebuilt the avatar on the peer');
  ctx.log(`peer: ${rebuilt.replace(/^.*\[mp\] /, '')}`);
  const m = /carried hp=(-?\d+) mp=(-?\d+) ft=(-?\d+) damage=(\S+)/.exec(rebuilt);
  assert.ok(m, `unreadable rebuild line: ${rebuilt}`);
  assert.ok(Math.abs(Number(m[1]) - wounded.c) <= 5, `the old body's health (${m[1]}) was not the wound (${wounded.c})`);
  assert.ok(new RegExp(`strength_damage=${DMG}(\\D|$)`).test(m[4]), `the old body's Damage Strength ${DMG} was not carried (${m[4]})`);

  // After: still wounded (not the template's full bar), damage on the owner and the record,
  // the pack whole on owner and record and not shed on the peer, and the body where we stood.
  await ctx.sleep(4_000);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 12; i++) { const b = await bars(a); if (b) { low = Math.min(low, b.c); high = Math.max(high, b.c); } await ctx.sleep(250); }
  ctx.log(`after the rebuild the peer reports hp ${low}..${high} (wounded at ${wounded.c}/${wounded.b})`);
  assert.ok(high <= wounded.c + 10, `the look change healed the avatar (${wounded.c} -> ${high} of ${wounded.b})`);
  assert.ok(low >= wounded.c - 10, `the look change hurt the avatar (${wounded.c} -> ${low})`);
  assert.equal((await attrOf(a, 'strength')).damage, DMG, "the owner's Damage Strength moved");
  assert.equal(record(ctx).dmg, DMG, "the record's strength_damage moved");
  const nAfter = await countOf(a, ITEM);
  assert.equal(nAfter, nGiven, `the owner's pack changed across the rebuild (${nGiven} -> ${nAfter})`);
  {
    const by = Date.now() + 40_000;
    while (record(ctx).n !== nAfter && Date.now() < by) await ctx.sleep(2_000);
    assert.equal(record(ctx).n, nAfter, `the record's ${ITEM} (${record(ctx).n}) is not the owner's (${nAfter})`);
  }
  const shed = peerLines().slice(linesBefore).filter((l) => new RegExp(`sheds \\d+ x ${ITEM}`).test(l));
  assert.equal(shed.length, 0, `the peer shed the rebuilt body's ${ITEM}: ${shed.slice(-2).join(' | ')}`);
  const pose1 = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));
  const moved = Math.hypot((pose1.x ?? 0) - (pose0.x ?? 0), (pose1.y ?? 0) - (pose0.y ?? 0));
  assert.ok(moved < 150, `we moved ${moved.toFixed(0)} u across the rebuild (the body came back elsewhere and pulled us)`);
  const pm = /at (-?\d+),(-?\d+),(-?\d+)/.exec(rebuilt);
  if (pm) {
    const off = Math.hypot(Number(pm[1]) - (pose0.x ?? 0), Number(pm[2]) - (pose0.y ?? 0));
    assert.ok(off < 150, `the new body was spawned ${off.toFixed(0)} u from where we stood`);
  }
  await a.eval("if (window.omw.state) window.omw.state.selfDivergence = null; 'cleared';");
  await a.waitFor('typeof window.omw.state.selfDivergence === "string" && Number(window.omw.state.selfDivergence) < 96', STEP, 'the rebuilt avatar rules our pose again');
  ctx.log(`PASS: a look change rebuilt the avatar with the wound (${wounded.c}), Damage Strength ${DMG}, ${nAfter} x ${ITEM} and its place intact`);
}
