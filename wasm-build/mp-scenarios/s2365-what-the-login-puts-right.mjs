// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2365: WHAT THE LOGIN PUTS RIGHT. Five quests that stood still or went wrong for whoever came back, and two rooms whose scripts remember something, one player each, a limit and a verdict of its own for each part.
// S2365_ONLY=254501,228201 plays only those.
//   254001. Finding 2540 (OT3-3458). BM_WildHunt 20: the page was closed as Hircine was about to begin, so the script that carried A off knows that it told him (`waking` 8) and he
//           does not (`speech` 0). A logs in before him: he speaks, and 30 comes. RED WITHOUT THE MEND: he stands there silent, 20 for good.
//   254501. Finding 2545 (OT3-3413). CO_13 40, written on a build that kept no fight of a line: Carnius should be fighting A. A logs in beside him: he attacks, unasked.
//           RED: he stands calm, and no line begins the fight again.
//   228201. Finding 2282 (OT3-3399). CO_6a 10: A has been in Uryn Maren's house, so the ore lies in the chest; A leaves, logs in again and walks in. The journal stays at 10 and the five ore
//           are there. RED: CO_6a 20, "I've taken all the ore", with the ore still in it. (Ten in it is finding 1390.)
//   246901. Finding 2469 (OT3-3465). BM_SkaalAttack 30, as a friend has it who was credited with the end of the siege and saw none of it: A comes into the village. None of the seven
//           werewolves stands there. RED: up to seven, level 50, beside the one A must talk to. NOT THE LOGIN, whatever the file is called: this part takes the mend where the stage is
//           written (server.ts, standingPastEnd for one quest); the same look at a login has only its unit test (stageenable).
//   137701. Finding 1377 (OT3-2555). EB_Invisible 100: Fevyn Ralen has taken the curse off Cassius Olcinius. After a login A's page has him without it. RED: with it: nobody to be seen.
//   254101. Finding 2541 (OT3-3359), and 1390 at a reload. The same chest, the page loaded anew IN the room, twice. WANTED: five ore each time, CO_6a 10; then A takes the ore, and 20 comes.
//           RED: ten ore or none, 20 with the ore still in it, or no 20 when it is taken: the quest stands still. USUALLY GREEN ON THE CHRISTMAS IMAGES: the old order let a script begin
//           from nothing in 11 of 256 joins only. So green proves that nothing broke, not the mend.
//   254201. Finding 2542 (OT3-2726). Solstheim's Water Stone, the ritual done (BM_Water 100): it rings once as A comes to it. Then the page is loaded anew beside it, and A logs in anew beside it.
//           WANTED: it does not ring again. RED: "rang again". MUST BE RED ON THE CHRISTMAS IMAGES, at the login for certain. The page itself notes each sound that begins (hearStarts), and
//           which one is the stone's is learned before: played three times by its own name. NOT JUDGED: that sound cannot be told from the others, the stone never rang the first time, or a new page plays nothing that can be heard.
// THE BROKEN RECORD is made by the quest: hook, which writes the step and nothing else, and for 254001 by starting that script and setting its number: what the old build left.
// The last two need no broken record: they stand on what the scripts themselves have done. (254101 and 254201 need engine and server image, 254201 the tables too.)
// HOOKED besides (logged as SEAM): the lock of the chest (its key is a line's gift), the ore taken by loot: as the window takes it, the trips (PositionCell, Position), more health. THE CONTROL of each part comes before its login and ends it NOT JUDGED when it fails: he is silent, he is
// calm, the ore is in and the journal says 10, he has the curse; 246901: somebody of the village is seen, so the place is there.
// THE MENDS ARE ON ot3-jan-quest AND NOT YET HERE: until a mend is in this tree its part is red, and played only when it is named (NEEDS below, inTree of _parts.mjs).
// NOT PLAYED: Toralf and Mastrius (the same row of the same table, questattacks1379.test.ts), the thief of 2546 (he speaks in the frame he comes in: no time to load the page anew),
// 2464's two (they need a walk lost by an old build; stuckrepair942.test.ts).
// Pinned to the retail files by server/test/s2365plan.test.ts. RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. About 32 minutes for all seven, a guess from s2363; the last two 5 each.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, probeAll, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, reloadPage, relogFresh, toughen } from './_journey.mjs';
import { localsOf, mwRead } from './_mwread.mjs';
import { goInto, goOut, seamGlobal } from './_solstheim.mjs';
import { runLine, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { ask } from './_pack.mjs';
import { poseOf, snapTo } from './_dayone.mjs';
import { scriptNow } from './s2363-the-step-is-there-and-nothing-follows.mjs';
import { Unjudged, hurtWithin, inTree, low, players, recordOf, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  254001: 'Hircine speaks to whoever was sent to him and closed the page',
  254501: "Carnius's last fight goes on after a login, though no build had kept it",
  228201: "after a login the ore in Maryn's chest is not said to be taken",
  246901: 'the siege is over: its werewolves are not in the village any more',
  137701: 'Cassius Olcinius can still be seen after a login',
  254101: "the page loaded anew in Maryn's house: her chest is not filled twice, and the quest goes on",
  254201: 'a standing stone that has rung does not ring again on a new page',
};
const REPAIR = 'server/src/core/stuckrepair.ts';
export const NEEDS = {
  254001: [REPAIR, 'finding: 2540'], 254501: [REPAIR, 'finding: 2545'], 228201: ['openmw/files/data/scripts/mp/objects.lua', 'objects.takeBackLaid'],
  246901: ['server/src/phase/stageenable.ts', 'standingPastEnd'], 137701: ['openmw/files/data/scripts/mp/stageanims.lua', 'FREED'],
  254101: ['openmw/files/data/scripts/mp/objects.lua', 'objects.viewMembersNear'], 254201: ['server/src/core/content-table.ts', 'analysed?.heardFromZero'],
};
export const { ORDER, EXTRA } = inTree([254001, 254501, 228201, 246901, 137701, 254101, 254201], NEEDS);
export const LIMIT_MS = { 254001: 9 * 60_000, 254501: 7 * 60_000, 228201: 8 * 60_000, 246901: 7 * 60_000, 137701: 8 * 60_000, 254101: 9 * 60_000, 254201: 9 * 60_000 };
export const timeoutMs = 60 * 60_000;

export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', CARNIUS = 'carnius magius', SHRINE_AT = { x: 3411, y: 4300, z: 16407 };
export const HUNT = { cell: 'Solstheim, Mortrag Glacier: Entry', at: { x: -11, y: -135, z: -107 }, who: 'bm_hircine', quest: 'bm_wildhunt', sent: 20, spoken: 30, script: 'wildhuntstartscript', local: 'waking', told: 8, silentMs: 20_000, speechMs: 180_000 };
/** `by`: in his room upstairs (s1418). The door of the shrine is a floor below him, his own door is shut and no path joins the two: from there he never came in 60 s (26 December). */
export const FIGHT = { quest: 'co_13', at: 40, side: 1, by: { x: 3564, y: 4653, z: 16417 }, floor: 150, calmMs: 10_000, fightMs: 60_000 };
export const CHEST = { cell: "Raven Rock, Uryn Maren's House", at: { x: 60, y: 150, z: 20 }, rec: 'com_chest_02_maryn', ore: 'ingred_raw_ebony_01', n: 5, quest: 'co_6a', asked: 10, taken: 20, local: 'doonce' };
export const SIEGE = { quest: 'bm_skaalattack', over: 30, cell: '-20,25', at: { x: -159017, y: 212262, z: 2960 }, wolves: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `bm_werewolf_skaal1${x}3`) };
export const CURSE = { cell: 'Vivec, St. Delyn Plaza', who: 'cassius olcinius', spell: 'chameleon_100_unique', quest: 'eb_invisible', paid: 100 };
/** The stone and the thing above it that rings (s729 has the place). `key`: the server's name for it in A's record. */
export const STONE = { cell: '-26,23', at: { x: -207890, y: 192528, z: 1900 }, stone: 'act_bm_stone_water_01', rec: 'active_bm_stonesound5', key: 'c:32807:3', quest: 'bm_water', done: 100, local: 'doonce', sound: 'StoneSound', listenMs: 30_000 };

/** Runs in the page before its own scripts: every sound as it begins, w.__s2365heard = [{ at, id }]. The id is made of the sound's own samples, so it is the same on every page. */
export function hearStarts(w) {
  const P = w.AudioBufferSourceNode && w.AudioBufferSourceNode.prototype;
  if (!P || w.__s2365heard) return 0;
  const heard = w.__s2365heard = [], ids = new w.WeakMap(), start = P.start;
  P.start = function (when, offset) {
    try {
      const b = this.buffer;
      if (b && !(offset > 0.1)) { // further in: the same sound going on, at another pitch
        let id = ids.get(b);
        if (!id) {
          const d = b.getChannelData(0);
          let h = 0;
          for (let i = 0; i < d.length; i += Math.max(1, d.length >> 9)) h = (Math.imul(h, 31) + Math.round(d[i] * 32768)) | 0;
          ids.set(b, id = `${b.numberOfChannels}x${b.length}@${b.sampleRate}:${h}`);
        }
        heard.push({ at: Date.now(), id });
        if (heard.length > 5_000) heard.splice(0, 1_000);
      }
    } catch { /* the sound plays, whatever we make of it */ }
    return start.apply(this, arguments);
  };
  return 1;
}
/** Which sound began in each of `spans` ([from, to]) and at no other time; null when that is none, or more than one. */
export function soundOf(heard, spans) {
  const inside = (at, [from, to]) => at >= from && at <= to;
  const ids = [...new Set(heard.map((h) => h.id))].filter((id) => {
    const at = heard.filter((h) => h.id === id).map((h) => h.at);
    return spans.every((s) => at.some((t) => inside(t, s))) && at.every((t) => spans.some((s) => inside(t, s)));
  });
  return ids.length === 1 ? ids[0] : null;
}
/** How often the sound `id` began since `since`; twice within a second is once (two sources, or begun again at another pitch). */
export function ringsOf(heard, id, since = 0) {
  let n = 0, last = -Infinity;
  for (const h of heard) if (h.id === id && h.at >= since) { if (h.at - last > 1_000) n++; last = h.at; }
  return n;
}
const heardOn = async (c) => JSON.parse(await c.eval('JSON.stringify(window.__s2365heard||[])'));

const told = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', LONG, 'the server has all that was said');
const again = async (ctx, P, c, tag, boot) => { P.off(c); const n = await relogFresh(ctx, c, `${tag}-a`, boot); P.on(n); return n; };
const repairs = (ctx) => JSON.stringify(srvEvents(ctx, 'players.stuck_repair').at(-1) ?? null);
/** One character in the shrine of Fort Frostmoth, with `steps` in the journal. */
async function inTheShrine(ctx, P, tag, steps, why) {
  const { cs: [c], boot } = await players(ctx, P, tag, SHRINE, 1);
  await c.waitFor(standingExpr(CARNIUS), LONG, `A sees ${CARNIUS}`);
  for (const [q, i] of [['tr_dbattack', 50], ...steps]) await stageByHook(ctx, c, q, i, q === 'tr_dbattack' ? 'no ambush in these nights' : why);
  return [c, boot];
}
/** A in Carnius's room, on his floor. */
async function besideHim(ctx, c) {
  await snapTo(ctx, c, FIGHT.by, { cell: SHRINE, within: 150, what: "Carnius's room, upstairs" });
  await ctx.sleep(2_000);
  const p = await poseOf(c);
  if (Math.abs(p.z - FIGHT.by.z) > FIGHT.floor) throw new Unjudged(`A stands at z ${Math.round(p.z)}, not on his floor (${FIGHT.by.z})`);
}
const spot = (p) => (p ? [p.x, p.y, p.z].map((v) => Math.round(v)).join(',') : 'nowhere');
/** Where he and A are, a line whenever it changes, until the returned function is called; that gives his last row. `hz`: his height on the simulator. */
function watchHim(ctx, c) {
  let on = true, last = '', row = null;
  const run = (async () => {
    for (; on; await ctx.sleep(1_000)) {
      const [r, p] = await Promise.all([rowOf(c, CARNIUS), poseOf(c)]).catch(() => [null, null]);
      row = r ?? row;
      const now = `he at ${spot(r)} (simulator z ${Math.round(r?.hz ?? NaN)}), A at ${spot(p)}`;
      if (on && now !== last) ctx.log(`   ${last = now}`);
    }
  })();
  return async () => { on = false; await run; return row; };
}
const oreIn = (ctx, c) => mwRead(ctx, c, CHEST.rec, `"${CHEST.rec}"->GetItemCount "${CHEST.ore}"`);
/** A in Uryn Maren's house, asked for the ore by Carnius; the chest's script has put it in. */
async function oreLaid(ctx, P, tag) {
  const C = CHEST, [c, b] = await inTheShrine(ctx, P, tag, [[C.quest, C.asked]], "Carnius's errand (s1417)");
  const doonce = async () => Number(Object.entries((await localsOf(c, C.rec)).vars ?? {}).find(([k]) => low(k) === C.local)?.[1] ?? NaN);
  await seamGlobal(ctx, c, 'colonyside', 2, "Carnius's side");
  await goInto(ctx, c, CARNIUS, C.cell, C.at);
  if (!await until(ctx, async () => (await doonce()) === 1, 30_000, 2_000)) throw new Unjudged(`the chest's script never put the ore in (${C.local} ${await doonce()})`);
  const n = await oreIn(ctx, c), s = await stageNow(c, C.quest);
  if (n !== C.n || s !== C.asked) throw new Unjudged(`before the login: ${n} ore in the chest, ${C.quest} ${s}`);
  await ctx.sleep(8_000);
  await told(c);
  return [c, b];
}
export const PARTS = {
  async 254001(ctx, P) {
    const H = HUNT, tag = 's65hunt';
    const [a0, boot] = await P.setup('A before the silent Hircine', async () => {
      const [c, b] = await inTheShrine(ctx, P, tag, [[H.quest, H.sent]], 'the hunt takes the sleeper there (s725)');
      await strong(ctx, P, [c], 4);
      seam(ctx, c, `${H.script} started, and its ${H.local} ${H.told}: it has told him`);
      await c.cmd(`mwscript:${CARNIUS}:StartScript ${H.script}`);
      await ctx.sleep(2_000);
      await c.cmd(`mwscript:${CARNIUS}:set ${H.script}.${H.local} to ${H.told}`);
      const has = (vars) => Object.entries(vars ?? {}).some(([k, v]) => low(k) === H.local && Number(v) === H.told);
      const s = await until(ctx, async () => { const x = await scriptNow(ctx, c, H.script); return x?.running && has(x.vars) ? x : null; }, 20_000);
      if (!s) throw new Unjudged(`${H.script} does not run with ${H.local} ${H.told}: ${JSON.stringify(await scriptNow(ctx, c, H.script))}`);
      await goInto(ctx, c, CARNIUS, H.cell, H.at);
      if (await stageWithin(c, H.quest, H.spoken, H.silentMs)) throw new Unjudged('he spoke before the login: nothing was lost');
      await told(c);
      if (!await recordOf(ctx, c.name, (d) => has(Object.entries(d.scriptVars ?? {}).find(([k]) => low(k) === H.script)?.[1]), 30_000)) throw new Unjudged(`the server's record has no ${H.local} ${H.told}`);
      return [c, b];
    });
    const a = await P.setup('A logs in again', () => again(ctx, P, a0, tag, boot));
    await P.setup('A is strong again', () => strong(ctx, P, [a], 4));
    ctx.log(`   the server's repair: ${repairs(ctx)}`);
    assert.ok(await stageWithin(a, H.quest, H.spoken, H.speechMs), `${H.speechMs / 1000} s after the login he has not spoken: ${H.quest} ${await stageNow(a, H.quest)}, his own numbers ${JSON.stringify((await localsOf(a, H.who).catch(() => null))?.vars ?? null)}`);
  },
  async 254501(ctx, P) {
    const F = FIGHT, tag = 's65foe';
    const [a0, boot] = await P.setup('A beside the calm Carnius', async () => {
      const [c, b] = await inTheShrine(ctx, P, tag, [[F.quest, F.at]], 'his line was said on a build that kept no fight');
      await seamGlobal(ctx, c, 'colonyside', F.side, "Falco's side");
      await toughen(ctx, c, 5);
      await besideHim(ctx, c);
      const hit = await hurtWithin(ctx, c, F.calmMs);
      if (hit) throw new Unjudged(`somebody struck A before the login (${hit})`);
      await told(c);
      return [c, b];
    });
    const since = Date.now(), blow = () => srvEvents(ctx, 'simpeer.output', 1e9).find((e) => Date.parse(e.ts) >= since && /hit on peer: .* by carnius magius ok=true/i.test(e.text ?? ''));
    const a = await P.setup('A logs in beside him', async () => { const c = await again(ctx, P, a0, tag, boot); await c.waitFor(standingExpr(CARNIUS), LONG, `A sees ${CARNIUS} again`); return c; });
    const seen = watchHim(ctx, a);
    P.stops.push(seen);
    const p = await poseOf(a);
    if (Math.abs(p.z - F.by.z) > F.floor) { ctx.log(`   the login put A at ${spot(p)}, not where A left`); await besideHim(ctx, a); }
    // He begins 4 s after the login, before the page is ready to be asked, and one blow of 108 is death (26 December: "nobody touched A"). So the simulator's word counts as well.
    const hit = blow() ? 'struck before the page was ready' : await hurtWithin(ctx, a, F.fightMs) ?? (blow() ? "struck, by the simulator's log" : null), him = await seen(), orders = srvEvents(ctx, 'quest.fight_again').filter((e) => e.from === a.name);
    ctx.log(`   health ${hit ?? 'untouched'}; the server's repair: ${repairs(ctx)}; its order: ${JSON.stringify(orders.at(-1) ?? null)}`);
    assert.ok(hit || !him || Math.abs((him.hz ?? him.z) - F.by.z) <= F.floor, `${CARNIUS} is not on his own floor any more: ${spot(him)}, on the simulator z ${Math.round(him?.hz ?? NaN)}, and touched nobody`);
    assert.ok(hit, `${CARNIUS} stands calm at ${F.quest} ${F.at}: nobody touched A in ${F.fightMs / 1000} s`);
    if (!orders.length) throw new Unjudged('A was struck, but the server gave no order to fight: it may have been somebody else');
  },
  async 228201(ctx, P) {
    const C = CHEST, tag = 's65ore';
    const [a0, boot] = await P.setup('the ore is in the chest, and A has left', async () => {
      const [c, b] = await oreLaid(ctx, P, tag);
      await goInto(ctx, c, C.rec, SHRINE, SHRINE_AT);
      await ctx.sleep(3_000);
      return [c, b];
    });
    const a = await P.setup('A logs in and walks in again', async () => { const c = await again(ctx, P, a0, tag, boot); await goInto(ctx, c, CARNIUS, C.cell, C.at); return c; });
    await ctx.sleep(15_000);
    const s = await stageNow(a, C.quest), n = await oreIn(ctx, a);
    assert.equal(s, C.asked, `${C.quest} ${s} with ${n} ore still in the chest: the journal says that A has taken them`);
    assert.equal(n, C.n, `${n} ore in the chest after the login`);
  },
  async 246901(ctx, P) {
    const S = SIEGE;
    const a = await P.setup('A in the village after the siege', async () => {
      const [c] = await inTheShrine(ctx, P, 's65wolf', [[S.quest, S.over]], 'the end of the siege, credited beside the leader');
      await strong(ctx, P, [c], 6);
      await ctx.sleep(3_000);
      await goOut(ctx, c, CARNIUS, S.at, S.cell);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', LONG, 'A sees the people of the village');
      return c;
    });
    const seen = new Set();
    for (const end = Date.now() + 40_000; Date.now() < end; await ctx.sleep(2_000)) for (const [k, r] of Object.entries(await probeAll(a))) if (S.wolves.includes(k) && r && r.dead !== true) seen.add(k);
    const others = Object.entries(await probeAll(a)).filter(([k, r]) => !/werewolf/.test(k) && r && r.dead !== true).map(([k]) => k);
    ctx.log(`   standing in the village: ${others.join(', ') || 'nobody'}`);
    assert.equal(seen.size, 0, `at ${S.quest} ${S.over} ${seen.size} werewolves of the siege stand in the village: ${[...seen].join(', ')}`);
    if (!others.length) throw new Unjudged('A sees nobody at all there, so the missing werewolves prove nothing');
  },
  async 137701(ctx, P) {
    const C = CURSE, tag = 's65cass', cursed = (c) => mwRead(ctx, c, C.who, `"${C.who}"->GetSpell "${C.spell}"`);
    const [a0, boot] = await P.setup('A in the plaza, and he is free of it', async () => {
      const { cs: [c], boot: b } = await players(ctx, P, tag, C.cell, 1);
      const n = await cursed(c);
      if (n !== 1) throw new Unjudged(`he has not got the curse to begin with (GetSpell ${n})`);
      await stageByHook(ctx, c, C.quest, C.paid, "Fevyn Ralen's 400 gold");
      await told(c);
      return [c, b];
    });
    const a = await P.setup('A logs in again', () => again(ctx, P, a0, tag, boot));
    await ctx.sleep(5_000);
    assert.equal(await cursed(a), 0, `after the login he has the curse again at ${C.quest} ${C.paid}: A sees nobody`);
  },
  async 254101(ctx, P) {
    const C = CHEST, [a] = await P.setup('the ore is in the chest, and A stands before it', () => oreLaid(ctx, P, 's65room'));
    for (const time of ['first', 'second']) {
      await P.setup(`the page is loaded anew in the room, the ${time} time`, async () => {
        await reloadPage(a);
        await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(C.cell))}`, LONG, 'A is in the house again');
      });
      await ctx.sleep(12_000);
      const s = await stageNow(a, C.quest), n = await oreIn(ctx, a);
      if (s !== C.asked) P.fault(`after the ${time} reload ${C.quest} is ${s} with ${n} ore still in the chest: the journal says that A has taken them`);
      if (n !== C.n) P.fault(`after the ${time} reload ${n} ore in the chest, not ${C.n}`);
      await told(a);
    }
    await P.setup('A takes the ore', async () => {
      seam(ctx, a, "the chest is opened by hand and the ore taken as the window takes it (chest:pick, loot:): Carnius's key is not played");
      if (!/^o:/.test(await ask(a, `chest:adopt:${C.rec}`, 'chestAdopted'))) throw new Unjudged('no chest to open');
      await a.cmd('chest:open');
      await ctx.sleep(2_000);
      await ask(a, 'chest:pick', 'chestPicked');
      await ctx.sleep(1_000);
      const took = await ask(a, `loot:${C.rec}:${C.ore}`, 'lootTest');
      if (took !== `moved:${C.n}`) throw new Unjudged(`not all ${C.n} were taken (${took})`);
      ctx.log(`   taken: ${took}`);
    });
    assert.ok(await stageWithin(a, C.quest, C.taken, 45_000), `the ore is taken, and ${C.quest} stays at ${await stageNow(a, C.quest)}: the chest's script has lost what it was waiting for`);
  },
  async 254201(ctx, P) {
    const S = STONE, tag = 's65ring', fact = (d) => Object.entries(Object.entries(d.memberVars ?? {}).find(([k]) => k === S.cell)?.[1]?.[S.key] ?? {}).find(([k]) => low(k) === S.local)?.[1];
    const { c, boot, id } = await P.setup('the stone rings for the first time', async () => {
      const { cs: [c], boot: b } = await players(ctx, P, tag, SHRINE, 1, { newDocScript: `(${hearStarts})(window);` });
      await c.waitFor(standingExpr(CARNIUS), LONG, `A sees ${CARNIUS}`);
      await toughen(ctx, c, 4);
      const spans = [];
      seam(ctx, c, `${S.sound} played three times by its name, to know it again`);
      for (let i = 0; i < 3; i++) {
        const from = Date.now();
        await runLine(ctx, c, CARNIUS, `PlaySound "${S.sound}"`);
        await ctx.sleep(700);
        spans.push([from, Date.now()]);
        await ctx.sleep(6_000);
      }
      const heard = await heardOn(c), known = soundOf(heard, spans);
      if (!known) throw new Unjudged(`the stone's sound cannot be told from the others (${heard.length} sounds heard)`);
      await stageByHook(ctx, c, S.quest, S.done, 'the ritual: s729 plays it');
      const t0 = Date.now();
      await goOut(ctx, c, CARNIUS, S.at, S.cell);
      if (!await until(ctx, async () => ringsOf(await heardOn(c), known, t0) > 0, 60_000, 1_000)) throw new Unjudged('the stone did not ring as A came to it');
      if (!await recordOf(ctx, c.name, (d) => Number(fact(d)) === 1, 40_000)) throw new Unjudged("the server's record does not say that the stone has rung");
      await ctx.sleep(8_000);
      const n = ringsOf(await heardOn(c), known, t0);
      if (n !== 1) P.fault(`the stone rang ${n} times as A came to it`);
      await told(c);
      return { c, boot: b, id: known };
    });
    const silent = async (p, how) => {
      await p.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(S.cell)}`, LONG, `A is beside the stone after the ${how}`);
      await ctx.sleep(S.listenMs);
      const heard = await heardOn(p), n = ringsOf(heard, id);
      ctx.log(`   after the ${how}: ${heard.length} sounds, the stone ${n} times`);
      if (n) P.fault(`after the ${how} the stone rang again (${n})`);
    };
    // A page that plays nothing, or notes nothing, is silent too: each new page has to be heard before its silence counts.
    const canBeHeard = (p, how) => P.setup(`the page after the ${how} can be heard`, async () => {
      const t0 = Date.now();
      await runLine(ctx, p, S.stone, `PlaySound "${S.sound}"`);
      await ctx.sleep(1_500);
      if (!ringsOf(await heardOn(p), id, t0)) throw new Unjudged(`the page after the ${how} plays no sound that could be heard: its silence proves nothing`);
    });
    await P.setup('the page is loaded anew beside the stone', () => reloadPage(c));
    await silent(c, 'reload');
    await canBeHeard(c, 'reload');
    await told(c);
    const a = await P.setup('A logs in anew beside the stone', () => again(ctx, P, c, tag, boot));
    await silent(a, 'login');
    await canBeHeard(a, 'login');
  },
};
export const LOOKS = {
  254001: [[HUNT.quest], [HUNT.who], /stuck_repair|wildhunt|player\.death/i],
  254501: [[FIGHT.quest], [CARNIUS], /stuck_repair|fight_again|player\.death/i],
  228201: [[CHEST.quest], [], /maryn|co_6a|quest\.refused/i],
  246901: [[SIEGE.quest], ['korst wind-eye', ...SIEGE.wolves], /skaal|player\.death/i],
  137701: [[CURSE.quest], [CURSE.who], /cassius|invisible/i],
  254101: [[CHEST.quest], [], /maryn|co_6a|quest\.refused/i],
  254201: [[STONE.quest], [], /stone|bm_water|player\.death/i],
};

export default (ctx) => runParts(ctx, SIEGE.cell, { id: 's2365', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2365_ONLY);
