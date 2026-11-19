// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s716: TRIBUNAL, BARILZAR'S MAZED BAND FOR TWO PLAYERS (OT3-646, beat "Barilzar's Mazed Band: a
// bound quest item", OT3-410, OT3-388). From Tribunal.esm:
//   - barilzarScript on lich_barilzar (Old Mournhold: Abandoned Crypt): within 512 u of a player
//     with TR_MazedBand >= 20, ForceGreeting once; his greeting INFO 1842725074327928094 writes
//     Journal TR_MazedBand 60 and StartCombat Player.
//   - mazed_band is in his inventory (a quest item: content-table questCarriers, never depletes
//     from his corpse) and carries mazedbandScript: Journal 70 while the player holds it.
//   - the hand-in chain, all dialogue: Fedris Hler "barilzar's mazed band" (INFO
//     200419903282923223, 80), Gavas Drin (INFO 94403376266721707, 90), Gavas's "speak with her
//     directly" (INFO 640775832622819308: `almalexia->enable`, the goddess is disabled by her own
//     almaScript below TR_MazedBand 90), Almalexia (INFO 429323921202362942: a choice; choice 2,
//     INFO 100447372526118390: the band removed, the spell "almalexia's light", Journal 100).
// THE TELEPORT the ticket names is NOT in this data: mazed_band has no enchantment in Tribunal.esm
// (CLOT with SCRI only); the band's dimension travel is only told in TR_SothaSil's journal. So
// the "bound quest item" half is what is proven: the item is each character's own.
// What it proves:
//   1. A (stage 20 by hook) walks up to Barilzar: the greeting opens on A's screen and writes 60;
//      B beside A without the quest: no greeting, journal unchanged.
//   2. A kills him with real blows and takes the band from the body: 70. B: no band, no 70.
//   3. A's real hand-in chain to Almalexia: 80, 90, her enable, 100, the band gone, the spell.
//      B, moved into the High Chapel with A, still sees Almalexia DISABLED (A's enable is A's).
//   4. B (stage 20 by hook) plays the same: Barilzar greets B (FINDING if A's kill took him from
//      B's world; B still loots its own band from the body either way), the same chain to 100.
//   5. Both relog; the stored records: stage 100, no band, the spell.
// THE HOOKS: quest: (stages 10-55, the questions about the band), jump() (PositionCell between the
// crypt, the Temple's rooms and the chapel: the walk is not played), toughen, hitn:, loot:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Old Mournhold: Abandoned Crypt" is a valid ?start= cell
// held by the peer; the anchor statics of _trib.mjs exist in each room; two level-1 characters
// with +240 health survive the lich long enough; the topics are taught by teachTopic when needed.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { disabledExpr, killUntil, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, countUntil, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, converse, findings, inDialogue, jumpFrom, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const CRYPT = 'Old Mournhold: Abandoned Crypt';
const LICH = { rec: 'lich_barilzar', at: { x: -5030, y: 1703, z: 471 } };
const BAND = 'mazed_band', QUEST = 'tr_mazedband', TOPIC = "barilzar's mazed band", SPELL = "almalexia's light";
const RECEPTION = { cell: 'Mournhold Temple: Reception Area', npc: 'fedris hler', at: { x: -116, y: 383, z: -684 } };
const OFFICE = { cell: 'Mournhold Temple: Office of the Lord Archcanon', npc: 'gavas drin', at: { x: -1120, y: 0, z: -229 } };
const CHAPEL = { cell: 'Mournhold Temple: High Chapel', npc: 'almalexia', at: { x: 1, y: -51, z: -659 } };
const INFO = { greet: '1842725074327928094', fedris: '200419903282923223', gavas: '94403376266721707', enable: '640775832622819308', offer: '429323921202362942', give: '100447372526118390' };
const WATCH = { quests: [QUEST], globals: [], actors: [] };
const beside = (p, dx = 0) => ({ x: p.at.x + 150 + dx, y: p.at.y, z: p.at.z + 20 });
// cd895b59 rerun (diag/s716.md, both tries): OT3-785 held (one band by A's own take, stage 70),
// then a hostile `lich` (Tribunal.esm ref 0x30eb at (-4739,2015), 170-310 u from where A and B
// stood; the crypt holds 7) kept casting at the two 275-health avatars after Barilzar fell: both
// died, respawned in Seyda Neen, and handIn failed on "no anchor record known for -2,-9". Now B
// stands on the far side of Barilzar, the striker is refilled and kills the nearest lich after
// its band (counted by the server's world.kill, since the probe row of 7 same-record liches is
// first-wins), and a death fails by name after band() and at handIn's start.
const maxHp = {}; // client name -> its toughened maximum
// 846a5381 rerun (diag/s716.md): with OT3-802 Barilzar is fought on the SHARED path, a storied
// death, so B sees his corpse until the OT3-270 reset (2 game hours, applied at a cell entry).
// "Barilzar is not standing for B (dead:true)" right after A's beat was the design, not a leak.
// B goes down to the crypt only once the game hour passes A's kill + 2.25, as s713 does.
const RESET_HOURS = 2;
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
const refill = async (c) => { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`); };
// a8e57a07 rerun (diag/s716.md, try 2): A (275 health, never refilled, 60-point blows) died in the
// Barilzar fight to his melee and the lich 0x20030eb. The s726 pattern: toughen 8, refill every
// 1.5 s through the fight, 900-point blows every 1 s, killUntil (a striker's death is no kill).
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { await refill(c).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  assert.equal(d.length, 0, `${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)})`);
};
const lichKills = (ctx) => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId ?? '').toLowerCase() === 'lich').length;
async function killNearLich(ctx, c) {
  await refill(c);
  const k0 = lichKills(ctx);
  const none0 = c.logMatches(/mpTestHit: no victim for .*"lich"/).length;
  let done = false, empty = false;
  for (const until = Date.now() + 90_000; !done && !empty && Date.now() < until; await ctx.sleep(1_500)) {
    await c.cmd('hitn:lich:100');
    await ctx.sleep(300);
    done = lichKills(ctx) > k0;
    empty = c.logMatches(/mpTestHit: no victim for .*"lich"/).length > none0;
  }
  noDeath(ctx, c.name, 'fighting the crypt lich');
  if (empty && !done) ctx.log(`  ${c.name}: no live lich near (mpTestHit: no victim)`);
  else assert.ok(done, `${c.name}: the crypt lich still stands after 90 s of blows (bars ${JSON.stringify(await barsOf(c))})`);
  await refill(c);
}

async function band(ctx, c, f) {
  await snapTo(ctx, c, { x: LICH.at.x + 300, y: LICH.at.y, z: LICH.at.z }, { cell: CRYPT, within: 500, what: 'before Barilzar' });
  if (await c.waitFor(standingExpr(LICH.rec), 20_000, 'x').then(() => true, () => false)) {
    // 780a3d98 (diag/s716-780a3d98.md): try 1's greeting opened and was shut by the lock's
    // busy_combat refusal (OT3-827) while the revived Barilzar still fought (OT3-828). Try 2
    // left no trace on the server, and the client tail was too short to show whether B's
    // engine still held the greeting. A timeout now names the client's own lines for this actor.
    const stopGreetFull = keepFull(ctx, c);
    try {
      await c.waitFor('window.omw.state.uiMode==="Dialogue"', LONG, `${c.name}: Barilzar's forced greeting (barilzarScript, within 512 u at TR_MazedBand >= 20)`);
    } catch (e) {
      const why = c.logMatches(/forced greeting|ForceGreeting refused|local script held|busy_combat|is fighting|0x200546d barilzar|lich_barilzar (?:alive|swings)|revive (?:applied|locals reset)[^\n]*lich_barilzar/i).slice(-12);
      throw new Error(`${e.message}\n  ${c.name}'s greeting lines:\n    ${why.join('\n    ') || '(none)'}`);
    } finally { await stopGreetFull(); }
    await reaches(c, QUEST, 60, `Barilzar's greeting (INFO ${INFO.greet})`);
    await goodbye(c).catch(() => {});
    const stopFull = keepFull(ctx, c);
    const k = await killUntil(ctx, c, LICH.rec, { dmg: 900, every: 1_000, budgetMs: 120_000 }).finally(stopFull);
    noDeath(ctx, c.name, 'fighting Barilzar');
    assert.ok(k.n >= 0, `Barilzar never died from ${c.name}'s blows (${k.why ?? k.how}; bars ${JSON.stringify(await barsOf(c))})`);
    assert.equal(String(await c.eval('window.omw.state.cell||""')).toLowerCase(), CRYPT.toLowerCase(), `${c.name} is not in the crypt after killing Barilzar`);
  } else f.add(`Barilzar is not standing for ${c.name} (${await c.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(LICH.rec)}]||null)`)}): another character's kill took him`);
  // THE BAND REACHES THE PACK ONE WAY OR THE OTHER. Barilzar dies in the SHARED world (sweeps of
  // 468af73c and d28601ee: the blows land on the peer's base copy, world.kill by simpeer-world, no
  // fork), a storied death: the credited killer holds `dead` at once (fork.ts sharedDeath), and
  // with another phase in the crypt that put the corpse out of A's phase, so the take was refused
  // absent_in_phase and the local move undone. OT3-785: the credited killer loots the shared
  // corpse while it lies there, so the loot: hook's take lands (questCarriers keeps mazed_band on
  // the unique's corpse) and the grace payment (questCorpseLootSeconds) then finds it taken. A
  // private kill (a fork) is paid straight to the pack instead (OT3-337, OT3-758). What the beat
  // needs is exactly one band in the pack.
  if (await countOf(c, BAND) === 0) {
    await c.eval('window.omw.state.lootTest = ""; 1');
    await c.cmd(`loot:${LICH.rec}:${BAND}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook answered for ${LICH.rec}`).catch(() => {});
  }
  const bands = await countUntil(ctx, c, BAND, (x) => x >= 1, 30_000);
  await ctx.sleep(3_000); // a refused take's undo and a payment can cross: settle, then count
  assert.equal(await countOf(c, BAND), 1, `${c.name} holds ${await countOf(c, BAND)} Mazed Bands after Barilzar's death (seen ${bands}; loot: said ${await c.eval('window.omw.state.lootTest')}; neither the body nor the quest-loot payment gave exactly one)`);
  await reaches(c, QUEST, 70, 'holding the band (mazedbandScript)');
  noDeath(ctx, c.name, "taking Barilzar's band");
  await killNearLich(ctx, c);
}

async function handIn(ctx, c, side, bystander, f) {
  noDeath(ctx, c.name, 'before the hand-in');
  if (bystander) noDeath(ctx, bystander.name, 'before the hand-in');
  await jumpFrom(ctx, c, RECEPTION.cell, beside(RECEPTION), 'the walk up to the Temple');
  await converse(ctx, c, RECEPTION.npc, [{ topic: TOPIC, expectInfo: INFO.fedris }], { side });
  await reaches(c, QUEST, 80, `Fedris Hler (INFO ${INFO.fedris})`);
  await jumpFrom(ctx, c, OFFICE.cell, beside(OFFICE), "the Lord Archcanon's office");
  await converse(ctx, c, OFFICE.npc, [{ topic: TOPIC, expectInfo: INFO.gavas }, { topic: 'speak with her directly', expectInfo: INFO.enable }], { side });
  await reaches(c, QUEST, 90, `Gavas Drin (INFO ${INFO.gavas})`);
  await jumpFrom(ctx, c, CHAPEL.cell, beside(CHAPEL), 'the High Chapel');
  if (bystander) {
    await jumpFrom(ctx, bystander, CHAPEL.cell, beside(CHAPEL, 200), 'B follows A into the chapel');
    await ctx.sleep(6_000);
    if (!(await bystander.eval(disabledExpr(CHAPEL.npc)))) f.add(`B sees Almalexia in the High Chapel after A's enable (B's probe: ${await bystander.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}").almalexia||null)`)})`);
  }
  await c.waitFor(standingExpr(CHAPEL.npc), LONG, `${c.name} does not see Almalexia after Gavas's enable (INFO ${INFO.enable})`);
  await converse(ctx, c, CHAPEL.npc, [{ topic: TOPIC, expectInfo: INFO.offer }, { choice: 2, expectInfo: INFO.give }], { side });
  await reaches(c, QUEST, 100, `Almalexia (INFO ${INFO.give})`);
  assert.equal(await countOf(c, BAND), 0, `${c.name} still holds the Mazed Band after giving it`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mzb', CRYPT);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);

  // --- 1-2. A's greeting, kill and band; B beside A.
  await stageByHook(ctx, a, QUEST, 20, "Fedris's errand and the questions about the band");
  const b0 = await snapshotOf(b, WATCH);
  await snapTo(ctx, b, { x: LICH.at.x + 200, y: LICH.at.y - 300, z: LICH.at.z }, { cell: CRYPT, within: 500, what: "on the far side of Barilzar from the crypt's lich" });
  await band(ctx, a, f);
  const killedAtH = await gameHours(a);
  await ctx.sleep(6_000);
  if (await inDialogue(b)) { f.add("Barilzar's greeting opened on B's screen (B has no TR_MazedBand)"); await goodbye(b).catch(() => {}); }
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A met Barilzar and took the band'));
  if ((await countOf(b, BAND)) !== 0) f.add("B holds a Mazed Band after A's loot");

  // --- 3. A's hand-in; B looks into the chapel with A.
  await handIn(ctx, a, 0, b, f);

  // --- 4. B, the same beat, once the shared corpse has reset (2 game hours after A's kill).
  const due = killedAtH + RESET_HOURS + 0.25;
  for (const until = Date.now() + 10 * 60_000; Date.now() < until;) {
    const now = await gameHours(b);
    if (Number.isFinite(now) && now >= due) break;
    await ctx.sleep(5_000);
  }
  ctx.log(`  ${b.name}: game hour ${await gameHours(b)} (A killed Barilzar at ${killedAtH}; the shared corpse resets after ${RESET_HOURS} h)`);
  noDeath(ctx, b.name, "before B's own turn");
  await stageByHook(ctx, b, QUEST, 20, 'B takes the same errand');
  await jumpFrom(ctx, b, CRYPT, { x: LICH.at.x + 900, y: LICH.at.y, z: LICH.at.z + 20 }, 'down to the crypt');
  await band(ctx, b, f);
  await handIn(ctx, b, Math.PI, null, f);

  // --- 5. relog and the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'mzb', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    assert.equal(await stageNow(c, QUEST), 100, `${c.name}'s journal after the relog: ${await stageNow(c, QUEST)}`);
    const d = await stored(ctx, m);
    assert.equal(storedStage(d, QUEST), 100, `${c.name}'s stored ${QUEST}: ${storedStage(d, QUEST)}`);
    if (storedHas(d, BAND)) f.add(`${c.name}'s stored inventory still holds the Mazed Band`);
    if (!(d.spells ?? []).map((s) => String(s).toLowerCase()).includes(SPELL)) f.add(`${c.name}'s stored spellbook lacks "${SPELL}"`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Barilzar's Mazed Band for two players");
  ctx.log("PASS: each character met Barilzar, took its own Mazed Band and gave it to Almalexia; the other's journal, pack and view of the goddess never moved");
}
