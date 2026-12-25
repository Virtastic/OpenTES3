// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s654: STOLEN GOODS TAKEN AT AN ARREST GO TO THE EVIDENCE CHEST, NOT INTO THIN AIR (OT3-475).
//
// Going to jail (or paying the fine) runs World::confiscateStolenItems: the stolen stacks move
// into the prison's stolen_goods chest. That chest is far away and nobody had it open, so no
// container diff reported it, and the goods were simply gone after the session. Now the engine
// notes each confiscated stack (ScriptNote kind 'confiscate', objects.lua) and the server files
// it under this character's own view of that chest (worldstate confiscated(): only a content
// stolen_goods chest, only an item the character's stolen registry names, OT3-574).
//   1. A starts in Arrille's Tradehouse with Arrille in the room and steals the nearest owned
//      item (takeowned, s125): A is wanted and holds the item;
//   2. A walks out (door:enter) and takes the sentence in a held conversation with an imperial
//      guard (an arrest the guard opens, or dlg: + the `jail` hook as s182 does);
//   3. the item has left A's pack, and the server logged world.confiscated for A and that item
//      (filed in A's view of the evidence chest), with no world.confiscated_refused for it.
// Then, last, so that it cannot spoil what is above (about five minutes more):
//   4. finding 1536 (OT3-2882): A is arrested once more, now with BAG.length (71) different stolen things in the pack: the
//      character's own view of the chest has every one. Before, the server took 64 a minute and the rest was gone for good.
//      SEAMS (logged): the things come by give:, and their stolen marks are written into the character's record while the
//      server is down, as 71 thefts from Arrille would have left them (s2196 writes the world's record the same way). The page takes
//      both from its record at the login; the engine seizes only what those marks name.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine bake).
// OT3-908 (f8a771dc full sweep, first try): "timeout (120000ms) waiting for: a imperial guard is
// near" -- but not a guard's wander. The server log says A never left the shop: the theft at
// 10:11:14 drew Tolvise Othralen and Arrille's summoned skeleton onto A (Arrille shouted "Thief"),
// and the level-1 character (35 health) died at 10:11:27.218, during the 10 s registry wait; the
// door:enter landed at the same instant (cell_change "-2,-9" at .223), the respawn "where they
// fell" put A back in the shop (.619), and the one-reading check "the cell is not the shop" had
// already passed. A then waited 60 s for an arrest and 120 s for a guard inside Arrille's, where
// there is none (the exterior anchors were dropped at 10:12:29, a minute with nobody outside).
// Outside, every Seyda Neen imperial guard stands in -2,-9, inside A's probe. Now: A is kept
// alive from the theft to the sentence (keepAliveHp: sethp back to the maximum, the quest runner's
// OT3-892 rule; any death is logged), and the walk out counts only when A has stood in an exterior
// cell for 5 s straight (walkedOut, _phase.mjs), with door:enter tried again if a respawn put A
// back. What s654 asserts is unchanged.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BOOT, RETAIL, STEP, relog, rowOf, srvEvents, walkedOut } from './_phase.mjs';
import { countOf } from './_journey.mjs';
import { invCount, markAs, recordOf, recordUntil } from './_systems.mjs';
import { verdicts } from './_verdicts.mjs';
import { keepAliveHp, keptAliveNote } from './_qmrun.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const SHOP = "Seyda Neen, Arrille's Tradehouse";
const GUARD = 'imperial guard';
const LABEL = 'ev-a', THIEF = 654;
export const CLAIMS = {
  475: 'the goods taken at an arrest are in the evidence chest',
  1536: 'a thief arrested with more than 64 different stolen things finds all of them in the evidence chest',
};
/** 71 plain things of Morrowind.esm, light and without a script. */
export const BAG = ('dreugh_wax kwama_cuttle marshmerrow saltrice diamond emerald pearl raw_ebony ruby ash_salts corprus_weepings crab_meat'
  + ' daedras_heart daedra_skin resin alit_hide ash_yam bittergreen_petals black_anther black_lichen bloat bonemeal comberry chokeweed'
  + ' corkbulb_root ectoplasm fire_salts frost_salts ghoul_heart gold_kanet gravedust green_lichen guar_hide hackle-lo_leaf heather'
  + ' hound_meat kagouti_hide kresh_fiber moon_sugar muck netch_leather racer_plumes rat_meat raw_glass red_lichen roobrush scales'
  + ' scamp_skin scathecraw scrap_metal scrib_jelly scuttle shalk_resin sload_soap stoneflower_petals trama_root vampire_dust void_salts'
  + ' wickwheat willow_anther scrib_jerky fire_petal bread coprinus russula').split(' ').map((n) => `ingred_${n}_01`)
  .concat(['food_kwama_egg_01', 'food_kwama_egg_02', 'ingred_bc_ampoule_pod', 'ingred_bc_hypha_facia', 'ingred_bc_spore_pod', 'ingred_bc_coda_flower']);
/** What of BAG is not in `items` ([{ id }] or ids). */
export const missingFrom = (items) => {
  const has = new Set((items ?? []).map((i) => String(i.id ?? i).toLowerCase()));
  return BAG.filter((id) => !has.has(id));
};
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
/** OT3-908: refill `c`'s health every second while the scene runs; returns the stop function,
 *  which resolves to the KEPT ALIVE note ('' when no blow landed). */
export function keepAlive(ctx, c) {
  let on = true;
  const seen = { refills: 0, low: Infinity, max: 0 };
  const run = (async () => {
    while (on) {
      try {
        const stats = String(await c.eval('window.omw.state.selfStats||""'));
        const hp = keepAliveHp(stats);
        if (hp) {
          seen.refills++;
          seen.low = Math.min(seen.low, Number(stats.split('/')[0]));
          seen.max = hp;
          await c.cmd(`sethp:${hp}`);
        }
      } catch { /* a reload or a page hiccup: try again next tick */ }
      await ctx.sleep(1_000);
    }
  })();
  return async () => { on = false; await run; return keptAliveNote(seen); };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient(LABEL, '', { ...BOOT, startCell: SHOP });
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets the shop (the managed peer anchors it)');
  const aName = String(await a.eval('window.__omwSelfName || ""'));
  assert.equal(await bountyOf(a), 0, 'A starts clean');
  await ctx.sleep(3_000);

  // 1. The theft. The shop answers it (Arrille's summons, a customer's blows): A is kept alive.
  const deaths = () => srvEvents(ctx, 'player.death').filter((e) => e.name === aName);
  const alive = async (c, what) => {
    const stopKeepAlive = keepAlive(ctx, c);
    try { return await what(); } finally {
      const kept = await stopKeepAlive();
      if (kept) ctx.log(kept);
      if (deaths().length) ctx.log(`(A died ${deaths().length}x along the way, last ${JSON.stringify(deaths().at(-1))})`);
    }
  };
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    await v.need('the first arrest', () => alive(a, () => scene(ctx, a, aName, deaths))
      .catch((e) => { v.fail(475, String(e?.message ?? e).split('\n')[0]); throw e; }));
    v.ok(475);
    const b = await v.need('a bag of stolen things', () => stolenBag(ctx, a));
    await alive(b, () => fullBagSeized(ctx, v, b, aName));
  });
}

/** A's pack holds BAG, every one of them marked as stolen from Arrille, and A is back in the world with it. */
async function stolenBag(ctx, a) {
  await markAs(a, THIEF); // tells the stored record
  ctx.log(`SEAM: ${BAG.length} different things by give:`);
  for (const id of BAG) await a.cmd(`give:${id}`);
  const full = await recordUntil(ctx, THIEF, (d) => missingFrom(d?.inventory).length === 0, 60_000);
  assert.deepEqual(missingFrom(full.inventory), [], 'SETUP: not in the stored pack');
  a.close();
  await ctx.sleep(3_000);
  const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 15_000 });
  for (const end = Date.now() + 60_000; Date.now() < end && srvEvents(ctx, 'server.stop', 1e9).length <= stops;) await ctx.sleep(500);
  await ctx.sleep(6_000); // its last writes
  await markStolen(ctx);
  ctx.log(`SEAM: ${BAG.length} stolen marks (owner arrille) written into the character's record while the server was down`);
  await back;
  return relog(ctx, { close() {} }, LABEL); // the page is closed already
}
async function markStolen(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'));
  try {
    const rows = db.prepare('SELECT key, doc FROM players').all().map((r) => ({ key: r.key, doc: JSON.parse(r.doc) }))
      .filter((r) => missingFrom(r.doc.inventory).length === 0);
    assert.equal(rows.length, 1, `SETUP: ${rows.length} characters hold the bag`);
    const { key, doc } = rows[0];
    doc.stolen = BAG.map((item) => ({ item, owner: 'arrille', count: invCount(doc, item) }));
    db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(doc), key);
  } finally { db.close(); }
}

async function fullBagSeized(ctx, v, a, aName) {
  const from = Date.now();
  const said = (event) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= from && e.player === aName);
  await v.need('the second arrest', async () => {
    assert.deepEqual(missingFrom((await recordOf(ctx, THIEF)).stolen?.map((e) => e.item)), [], 'SETUP: the marks did not survive the login');
    await a.cmd('bounty:100');
    await a.waitFor('window.omw.state.bounty === "100"', STEP, 'A is wanted');
    await ctx.sleep(3_000);
    await sentence(ctx, a);
  });
  await v.beat([1536], `${BAG.length} different stolen things seized at once`, async () => {
    let filed = [];
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      filed = said('world.confiscated');
      if (missingFrom(filed.map((e) => e.itemId)).length === 0) break;
    }
    ctx.log(`  filed ${filed.length} stacks; over the limit: ${said('world.confiscated_rate').length}; refused: ${said('world.confiscated_refused').length}`);
    assert.ok(filed.length, 'nothing was filed: the guard took nothing, or the server never heard of it');
    const lost = missingFrom(filed.map((e) => e.itemId));
    assert.equal(lost.length, 0, `${lost.length} of ${BAG.length} never reached the evidence chest: ${lost.slice(0, 5).join(', ')}`);
    const { cellKey, key } = filed[0];
    await ctx.sleep(5_000); // the world's record is written behind
    const pack = (await recordOf(ctx, THIEF)).inventory;
    assert.equal(missingFrom(pack).length, BAG.length, 'A still carries some of it');
    const short = missingFrom(await ownView(ctx, cellKey, key));
    assert.equal(short.length, 0, `${short.length} are not in A's own view of the chest in ${cellKey}: ${short.slice(0, 5).join(', ')}`);
    assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  });
}
/** The chest as the one character who was arrested sees it, from the world's record. */
async function ownView(ctx, cellKey, key) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try {
    const row = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey);
    const views = Object.values((row ? JSON.parse(row.doc) : {}).containers?.[key]?.views ?? {});
    assert.equal(views.length, 1, `${views.length} characters have a view of their own of ${key} in ${cellKey}`);
    return views[0].items;
  } finally { db.close(); }
}

async function scene(ctx, a, aName, deaths) {
  await a.cmd('takeowned');
  await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
  const what = String(await a.eval('window.omw.state.takeOwned'));
  assert.ok(!what.startsWith('none'), `nothing owned in this shop: ${what}`);
  const item = what.split(' of ')[0];
  ctx.log(`A steals: ${what}`);
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted for the theft');
  const held = await countOf(a, item);
  assert.ok(held >= 1, `A does not hold the stolen ${item} (${held})`);
  await ctx.sleep(10_000); // the stolen registry reaches the server at the progression cadence

  // 2. Out to the guards and into the sentence. Out means an exterior cell for 5 s straight: a
  //    respawn "where they fell" puts A back in the shop (OT3-908), so the door is tried again.
  const shop = SHOP.toLowerCase(); // the cell key (shared.cellKeyOf), not a reading: a respawn can be mid-flight
  let out = false;
  for (let tries = 1; tries <= 3 && !out; tries++) {
    // Only from inside: a try that already put A outside is not walked back in.
    if ((await cellOf(a)).toLowerCase() === shop.toLowerCase()) await a.cmd('door:enter');
    const samples = [];
    for (const until = Date.now() + STEP; Date.now() < until;) {
      samples.push({ t: Date.now(), cell: await cellOf(a) });
      if ((out = walkedOut(samples, shop))) break;
      await ctx.sleep(500);
    }
    if (!out) ctx.log(`door:enter try ${tries}: A is in ${JSON.stringify(samples.at(-1)?.cell)} (deaths so far ${deaths().length})`);
  }
  assert.ok(out, `A did not walk out of ${shop} and stay out (now in ${JSON.stringify(await cellOf(a))}; deaths ${deaths().length})`);
  ctx.log(`A is outside in ${await cellOf(a)}`);
  await sentence(ctx, a);

  // 3. The goods went into A's view of the evidence chest.
  const mine = (ev) => ev.filter((e) => e.player === aName && String(e.itemId || '').toLowerCase() === item.toLowerCase());
  let filed = [];
  for (const until = Date.now() + STEP; Date.now() < until && !filed.length;) {
    filed = mine(srvEvents(ctx, 'world.confiscated'));
    if (!filed.length) await ctx.sleep(1_000);
  }
  const refused = mine(srvEvents(ctx, 'world.confiscated_refused'));
  assert.equal(refused.length, 0, `the server refused the confiscation: ${refused.map((e) => JSON.stringify(e)).join(' | ')}`);
  assert.ok(filed.length, `no world.confiscated for ${aName} / ${item}: the stolen goods vanished instead of reaching the evidence chest`);
  ctx.log(`filed: ${filed.map((e) => `${e.itemId} x${e.n} in ${e.cellKey} (${e.key})`).join(', ')}`);
  const left = await countOf(a, item);
  assert.ok(left < held, `A still holds every stolen ${item} after the arrest (${held} -> ${left})`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log(`PASS: the arrest moved A's stolen ${item} into A's view of the evidence chest`);
}

/** A, outside and wanted, serves the sentence in a conversation with a guard (one who came for A, or the nearest). */
async function sentence(ctx, a) {
  const inTalk = async () => /Dialogue/.test(String(await a.eval('window.omw.state.uiMode||""')));
  for (const until = Date.now() + 60_000; Date.now() < until && !(await inTalk());) await ctx.sleep(1_000);
  if (!(await inTalk())) {
    await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
    const g = await rowOf(a, GUARD);
    await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
    await ctx.sleep(3_000);
    await a.cmd(`dlg:${GUARD}`);
  }
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'the server granted a conversation with a guard');
  await a.cmd('jail');
  await a.waitFor('window.omw.state.bounty === "0"', 150_000, 'A served the sentence (bounty forfeited)');
}
