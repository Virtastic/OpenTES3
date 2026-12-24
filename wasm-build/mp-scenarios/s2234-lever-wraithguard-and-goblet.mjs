// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2234: THE FIRST DOOR OF THE CLOCKWORK CITY, WRAITHGUARD AND STACEY'S PAY (findings 2281, 2301, 2300). Three faults the release build of
// 24 December would have brought in, each its own part with its own players, party and VERDICT line; one that fails or cannot be put to
// the test does not stop the next. S2234_ONLY=2281 (or 2301, 2300, or a list with commas) plays only those.
//   2281. One player in the Outer Flooded Halls. Lever 1 opens door 1 and they walk through (the measure: shut, that door stopped them).
//         At the end of the Inner Flooded Halls they CLICK ON DOOR 6, which is shut, and pull its lever within the next seconds. Back at the
//         spot where one wakes after a death in the City the page is loaded anew. JUDGED: the FIRST pull of lever 1 opens door 1, and they
//         get through.
//         WHY THE CLICK: a page files the numbers of what was clicked on for six seconds, and else only those of objects whose own script is
//         the character's. The doors' script (LocalState) is the world's, with script classes on as well, so the levers alone never file a
//         door's number: played so on 65b8c54f (24 December, 08:56 UTC) the record held the two levers, both doors read 0, and it passed.
//         BEFORE: door 6's number came back as 1, and lever 1, which asks it, only shut a door that was drawn shut, at every pull: the only way.
//         THE SERVER'S LOG says nothing of its own here; the RECORD line does: what the server keeps of the levers and doors. With the mend that
//         is nothing. A RECORD of door 6 at state 1, and "door 6 at 1" after the reload, is the fault itself.
//   2301. Two friends before Vivec at B8_MeetVivec 30. A has asked how to defeat Dagoth Ur (55). JUDGED: B stays at 30, asks Vivec for
//         "business", answers four times and holds Wraithguard at 50.
//         THE SERVER'S LOG must have quest.party_credit_slip, b8_meetvivec, index 55, to B.
//   2300. Two friends at TG_SS_ChurchPolice 10. A has told Danso Indules whose goblet it is (60). JUDGED: B stays at 10, and once B has
//         given it as a gift Stacey pays B: 100 and five points of standing in the Thieves Guild.
//         THE SERVER'S LOG must have quest.party_credit_slip, tg_ss_churchpolice, index 60, to B.
// FAIL only for what the finding says: a door that does not open at that pull, a stage B was given, another line than the one that
// pays. B left at their stage without the log line is NOT JUDGED (B was passed over for another reason), as is all that goes wrong before.
// After a FAIL: "SHOWS" lines with both journals and every server line about that quest, or the numbers before the pull.
// SEAMS (logged): every stage before the judged one, A's own word and B's gift (quest:); membership (faction:); the trips
// (PositionCell, snapto:); levers by activate: (the engine's own activation by the player); a door's number read through a marker global.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: one can walk from the lever's hall through door 1 (else its number alone is judged, and it
// says so); the fabricants of the inner hall leave a toughened player at lever 6 alone long enough.
// Pinned to the retail masters by server/test/s2234plan.test.ts. RETAIL DATA with Tribunal + phase tables with script classes +
// managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, STEP, SCRIPT_CLASSES_RULES, partyUp, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { countUntil, globalOf, hasExpr, reloadPage, toughen } from './_journey.mjs';
import { converse, seamRank, standingOf } from './_contract.mjs';
import { cellOf, poseOf } from './_dayone.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { MARK, MARKS, jump, pair, reaches, runLine, seam, skipped, stageByHook, stageNow, stageWithin, stored } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000; // expected: 10 to 14 min for all three
const PART_MS = 11 * 60_000; // one part at most, so that a page that hangs does not take the others' time

export const CLAIMS = {
  2281: 'after the page was loaded anew the first pull of lever 1 opens the first door of the Clockwork City',
  2301: 'the friend of somebody who asked Vivec about Dagoth Ur first still gets Wraithguard',
  2300: "the friend of somebody who told Danso Indules whose goblet it is still gets Stacey's pay",
};
export const HALLS = 'Sotha Sil, Outer Flooded Halls', INNER = 'Sotha Sil, Inner Flooded Halls';
export const LEVER1 = 'act_sotha_lever1a', DOOR1 = 'act_sotha_pre_door1', LEVER6 = 'act_sotha_lever6a', DOOR6 = 'act_sotha_pre_door6';
/** Where one stands: `wakes` after a death in the City (questplace.ts), before each lever (the first as s1577), and on both sides of door 1. */
export const AT = { wakes: { x: -50, y: -124, z: -37 }, lever1: { x: 676, y: -384, z: 90 }, lever6: { x: 1536, y: -1280, z: 8 }, near: { x: 913, y: -125, z: -56 }, far: { x: 1289, y: -111, z: -64 } };
/** Past door 1 (x 1152) with the whole body, and well before the blades at 1536. */
export const PAST_X = 1215;
/** The two of the party: where, the stage of both, A's word, and B's talk. */
export const VIVEC = { cell: 'Vivec, Palace of Vivec', quest: 'b8_meetvivec', from: 30, word: 55, why: 'A asked Vivec how to defeat Dagoth Ur', npc: 'vivec_god', to: 50, pays: 'wraithguard',
  talk: [{ topic: 'business', expectInfo: '9654141542779126358' }, { choice: 1, expectInfo: '781611952132852829' }, { choice: 2, expectInfo: '323618749958311718' },
    { choice: 5, expectInfo: '13783146652734014349' }, { choice: 8, expectInfo: '1389871372227023138' }] };
export const STACEY = { cell: 'Vivec, Simine Fralinie: Bookseller', quest: 'tg_ss_churchpolice', from: 10, word: 60, why: 'A told Danso Indules that the goblet is stolen', gift: 50, npc: 'stacey', to: 100,
  guild: 'thieves guild', pays: 5, before: ['tg_ss_plutocrats', 100], talk: [{ topic: 'dwemer goblet', expectInfo: '12110311893013414604' }] };

/** Between the click on door 6 and its lever: well inside the six seconds a page watches what was clicked on (quests.lua MEMBER_WATCH_SECONDS). */
export const CLICK_MS = 4_500;
/** The parts S2234_ONLY asks for, all of them without it. */
export function chosen(only = process.env.S2234_ONLY ?? '') {
  const want = String(only).split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of want) assert.ok(CLAIMS[n], `S2234_ONLY: ${n} is not one of ${Object.keys(CLAIMS).join(', ')}`);
  return [2281, 2301, 2300].filter((n) => !want.length || want.includes(String(n)));
}
/** What the engine and the page are asked through: the plan test puts a stand-in here. */
export const HANDS = { BOOT, STEP, partyUp, waitClasses, countUntil, globalOf, hasExpr, reloadPage, toughen, converse, seamRank, standingOf, cellOf, poseOf, activateAnswer,
  jump, pair, reaches, runLine, stageByHook, stageNow, stageWithin, stored };

/** The part could not be put to the test: neither a pass nor a fail. */
class Unjudged extends Error {}
const low = (s) => String(s ?? '').toLowerCase();
const line1 = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

export default async function run(ctx) {
  if (!skipped(ctx)) await journey(ctx);
}

export async function journey(ctx, only = chosen(), h = HANDS) {
  const v = verdicts(ctx, Object.fromEntries(only.map((n) => [n, CLAIMS[n]])));
  const lua = [];
  const setup = async (what, fn) => { try { return await fn(); } catch (e) { throw new Unjudged(`${what}: ${line1(e)}`); } };
  /** One finding with its own pages. `show`: said after a FAIL. */
  const part = async (n, fn) => {
    const pages = [], shows = [];
    let timer;
    try {
      const work = fn(pages, shows);
      work.catch(() => {}); // awaited below, unless the time is up first
      await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Unjudged(`not over in ${PART_MS / 60_000} min`)), PART_MS); })]);
      v.ok(n, CLAIMS[n]);
    } catch (e) {
      if (e instanceof Unjudged) v.skip(n, line1(e));
      else {
        v.fail(n, line1(e));
        for (const s of shows) for (const l of await Promise.resolve().then(s).catch((x) => [`(not to be had: ${line1(x)})`])) ctx.log(`SHOWS ${n}: ${l}`);
      }
    }
    clearTimeout(timer);
    for (const c of pages) { try { lua.push(...c.luaErrors()); await c.close(); } catch { /* it is gone already */ } }
    await ctx.sleep(3_000);
  };

  const parts = {
    2281: (pages, shows) => lever(ctx, h, setup, pages, shows),
    2301: (pages, shows) => friends(ctx, h, setup, pages, shows, 'vv', VIVEC, async (b) => {
      assert.ok(await h.countUntil(ctx, b, VIVEC.pays, (k) => k > 0, 20_000) > 0, `B answered Vivec and holds no ${VIVEC.pays}`);
    }),
    2300: (pages, shows) => friends(ctx, h, setup, pages, shows, 'gb', STACEY, async (b, had) => {
      let now = had;
      for (const until = Date.now() + 20_000; now < had + STACEY.pays && Date.now() < until; await ctx.sleep(500)) now = (await h.standingOf(b, STACEY.guild))?.reputation ?? 0;
      assert.equal(now - had, STACEY.pays, `what Stacey's thanks did to B's standing in the ${STACEY.guild}`);
    }),
  };
  let bad = null;
  await v.play(async () => { for (const n of only) await part(n, parts[n]); }).catch((e) => { bad = e; });
  if (lua.length) throw new Error([bad?.message, 'Lua errors:', ...lua].filter(Boolean).join('\n'));
  if (bad) throw bad;
  ctx.log("PASS: the first door of the Clockwork City opens after a login, and one friend's word does not cost the other Wraithguard or Stacey's pay");
}

/** 2281. */
async function lever(ctx, h, setup, pages, shows) {
  const read = [];
  shows.push(() => read);
  let a = null;
  /** A door's number as A's engine has it, through the marker global, asked of a lever of the room A is in (as s1577). */
  const doorOf = async (door, via) => {
    await a.cmd(`gvar:${MARK}:-7`);
    await a.waitFor(h.hasExpr('globalVars', MARK, -7), STEP, 'the marker');
    await h.runLine(ctx, a, via, `set ${MARK} to "${door}".state`);
    let x = -7;
    for (const until = Date.now() + 15_000; x === -7 && Date.now() < until; await ctx.sleep(500)) x = Number(await h.globalOf(a, MARK));
    await a.cmd(`gvar:${MARK}:${MARKS.a}`);
    assert.notEqual(x, -7, `${door}'s number was not to be read`);
    return x;
  };
  const both = async (when) => { const l = `${when}: door 1 is at ${await doorOf(DOOR1, LEVER1)}, door 6 at ${await doorOf(DOOR6, LEVER1)}`; read.push(l); ctx.log(l); };
  const to = async (p) => { await a.cmd(`snapto:${p.x},${p.y},${p.z}`); await ctx.sleep(2_000); };
  const click = async (rec) => {
    seam(ctx, a, `${rec} by the activate: hook`);
    const got = await h.activateAnswer(ctx, a, rec);
    assert.ok(!got.missed, `no ${rec} near A`);
  };
  const pull = async (rec) => { await click(rec); await ctx.sleep(4_000); }; // the door's way, and the number to the server
  /** Walks at door 1 from the lever's side. True: A is past it. */
  const through = async () => {
    await to(AT.near);
    await a.cmd(`face:${AT.far.x},${AT.far.y},${AT.far.z + 100}`);
    let p = await h.poseOf(a);
    for (let i = 0; i < 9 && !(p?.x > PAST_X); i++) {
      await a.cmd('walk:0,1,1000');
      await ctx.sleep(1_600);
      p = await h.poseOf(a);
    }
    ctx.log(`A walked at door 1 and stands at x ${Math.round(p?.x ?? NaN)} (the door is at 1152)`);
    return p?.x > PAST_X;
  };
  const kept = async () => {
    const d = await h.stored(ctx, MARKS.a), out = [];
    for (const [cell, refs] of Object.entries(d?.memberVars ?? {})) if (/flooded halls/i.test(cell)) for (const [ref, vars] of Object.entries(refs)) out.push(`${cell} ${ref} ${JSON.stringify(vars)}`);
    return out.length ? out.map((l) => `RECORD ${l}`) : ['RECORD: the server keeps no number of a lever or a door in the Flooded Halls'];
  };

  let measured = false;
  await setup('before the page is loaded anew', async () => {
    a = await ctx.launchClient('lv-a', '', { ...h.BOOT, startCell: HALLS });
    pages.push(a);
    await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal');
    await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(HALLS))}`, 180_000, `A starts in "${HALLS}"`);
    await h.waitClasses(a);
    await h.toughen(ctx, a, 4);
    await h.stageByHook(ctx, a, 'tr_sothasil', 20, 'Almalexia has sent them');
    const shut = await through();
    await to(AT.lever1);
    await pull(LEVER1);
    assert.equal(await doorOf(DOOR1, LEVER1), 1, 'the first pull of all: door 1');
    const open = await through();
    measured = !shut && open;
    if (!measured) ctx.log(`the walk tells nothing here (past the shut door: ${shut}, past the open one: ${open}): door 1's number alone is judged`);
    await h.jump(ctx, a, LEVER1, INNER, AT.lever6, 'the way through the halls is not played');
    const t0 = Date.now(); // from before the click, so that the time is never told too short
    await click(DOOR6);
    await click(LEVER6);
    const took = Date.now() - t0;
    assert.ok(took <= CLICK_MS, `the lever came ${took} ms after the click on door 6: its number need not have been filed`);
    await ctx.sleep(4_000);
    assert.equal(await doorOf(DOOR6, LEVER6), 1, 'the pull at the end of the inner hall: door 6');
    await h.jump(ctx, a, LEVER6, HALLS, AT.wakes, 'they died further in and wake here');
    await ctx.sleep(5_000); // the server has it all
    for (const l of await kept().catch((e) => [`(the record was not to be had: ${line1(e)})`])) { read.push(l); ctx.log(l); }
    await h.reloadPage(a);
    await a.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 30_000, 'the hold on the logged-out spot is over');
    assert.equal(low(await h.cellOf(a)), low(HALLS), 'the room A is back in');
    await ctx.sleep(5_000);
    await both('after the reload, before any lever');
    await to(AT.lever1);
    await pull(LEVER1);
    await both('after the first pull of lever 1');
  });
  const now = await setup("door 1's number", () => doorOf(DOOR1, LEVER1));
  assert.equal(now, 1, "door 1's number after the first pull since the login (1 open, 0 shut)");
  if (measured) assert.ok(await setup('the walk at door 1', through), 'door 1 counts as open after the first pull, and A does not get through it');
}

/** 2301 and 2300: the word of A is not B's, and whoever pays pays B. `paid(b, had)` throws when they did not. */
async function friends(ctx, h, setup, pages, shows, tag, o, paid) {
  let a = null, b = null, had = 0;
  const t0 = Date.now();
  /** Every line of the server about this quest since the two are there. */
  const lines = () => String(ctx.serverLogTail(400_000)).split('\n').filter((l) => l.includes('"event":"quest.') && low(l).includes(`"${o.quest}"`))
    .map((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return null; } }).filter((e) => e && Date.parse(e.ts) >= t0);
  shows.push(async () => [`the journals: A at ${o.quest} ${await h.stageNow(a, o.quest)}, B at ${await h.stageNow(b, o.quest)}`,
    ...lines().slice(-20).map((e) => `the server: ${JSON.stringify(e)}`)]);
  await setup('two friends in the room', async () => {
    ({ a, b } = await h.pair(ctx, tag, o.cell));
    pages.push(a, b);
    // Everything before the party, or each stage would be credited to the other.
    if (o.guild) await h.seamRank(ctx, b, o.guild, 1, 'whom Stacey sends');
    if (o.before) await h.stageByHook(ctx, b, ...o.before, 'the errand before');
    for (const c of [a, b]) await h.stageByHook(ctx, c, o.quest, o.from, 'where the two are in it');
    await h.partyUp(ctx, a, [[b, `${tag}-b`]]);
    for (const c of [a, b]) await c.walk(0, 1, 400, 10, 2).catch(() => {}); // at the keyboard, for credit
    await ctx.sleep(3_000); // the server has it all
    if (o.guild) had = (await h.standingOf(b, o.guild))?.reputation ?? 0;
  });
  const said = Date.now();
  await setup("A's word", () => h.stageByHook(ctx, a, o.quest, o.word, o.why));
  const given = await h.stageWithin(b, o.quest, o.word, 10_000), at = await setup("B's journal", () => h.stageNow(b, o.quest));
  const wrong = given || at !== o.from ? `B was put at ${o.quest} ${at} by A's word` : null;
  if (!wrong) {
    const slip = lines().find((e) => e.event === 'quest.party_credit_slip' && Date.parse(e.ts) >= said - 1_000 && Number(e.index) === o.word && low(e.to) === low(b.name));
    if (!slip) throw new Unjudged(`B stays at ${o.from}, but the server has no quest.party_credit_slip for it (${lines().map((e) => e.event).join(', ') || 'no line at all'}): B was passed over for another reason`);
    ctx.log(`the server: ${JSON.stringify(slip)}`);
    if (o.gift) await setup("B's gift", () => h.stageByHook(ctx, b, o.quest, o.gift, 'B gave it to Danso Indules as a gift'));
  }
  // Also after a wrong stage: what it costs B is the finding.
  let talk = null;
  try { await h.converse(ctx, b, o.npc, o.talk); } catch (e) { talk = line1(e); }
  if (wrong) throw new Error(`${wrong}; ${talk ? `and ${o.npc}: ${talk}` : `${o.npc} still pays`}`);
  // Another line than the one that pays is the game's; a talk that never came about is not.
  if (talk) throw /was answered by INFO/.test(talk) ? new Error(`B, at the right stage, is not paid: ${talk}`) : new Unjudged(`B's talk with ${o.npc}: ${talk}`);
  await h.reaches(b, o.quest, o.to, `the talk with ${o.npc}`);
  await paid(b, had);
}
