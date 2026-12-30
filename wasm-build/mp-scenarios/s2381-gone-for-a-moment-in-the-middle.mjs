// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2381: SOMETHING WAS AWAY FOR A MOMENT, IN THE MIDDLE OF IT. Four parts for one player and one for two strangers, with a verdict each. S2381_ONLY=250901 plays only that one.
//   250901. Finding 2509 (OT3-3488). The server starts anew while Mehra Milo, who said "follow me", is on her way to the back of the library. WANTED: she gets there, and says the next line
//           (A1_10_MehraMilo 20). RED: she stands at her place and says "follow me" at every greeting. NOT JUDGED: she was there before the server stopped.
//   254301. Finding 2543 (OT3-3357). The Puzzle Canal: A nearly drowns, the room's script shows the bridges, on a line that is dead; 20 s later the page is loaded again. WANTED: the bridges are there.
//           RED: the script knows that it is done, and there is no bridge. NOT JUDGED: the bridges never came, or not before the reload.
//   226001. Finding 2260 (OT3-3405). Karrod, paid to lose, fights A, and the simulator dies and comes back. WANTED: the new one is told once more what the bargain made of him (five skills and
//           attributes, by its own log). RED: it is not told, and he is at full strength. NOT JUDGED: he was not weakened for the fight before; the new simulator has no body of him for A.
//   200301. Finding 2003 over a restart (OT3-3268), two strangers in the North Building of Moril Manor. A strikes Dandras Vules once; B, who only stands by, is told that his forced greeting is not B's. The
//           server starts anew, both pages play on. WANTED: B's page is told so again (read on the wire). RED: it hears nothing more of it, holds back for 15 s, and then the greeting is B's: the journal stage
//           of a fight B only watched. NOT JUDGED: B was not told the first time, or the fight was with a copy of A's own (a restart does not keep those).
//           Not played: the greeting itself on B's screen; that the hold lapses is the Lua runner's ("finding 2003").
//   250301. Finding 2503 (OT3-3275), the only one with nothing gone but the talk itself. A bribes Raflod the Braggart with 100 gold, by the box and the keys; before A says goodbye Arrille speaks up
//           (ForceGreeting), and A says goodbye to him. WANTED: Arrille likes A as before, Raflod more than before, 100 gold for each bribe taken; so too in the server's record. Then a lesson with
//           Raflod: one skill up by one, its price once, two hours once, Arrille untouched. RED: "the bribe went to the wrong one": Arrille likes A better by what Raflod was paid for. MUST BE RED ON THE
//           CHRISTMAS ENGINE. NOT JUDGED: no bribe was taken in eight tries, another button was hit, or Arrille never spoke.
//           Not played: somebody who speaks up while the bar of a lesson runs. That bar runs a twentieth of a second, nothing from outside meets it (settled2503.test.ts has it).
// THE MENDS ARE ON ot3-jan-items, ot3-jan-quest AND ot3-jan-walk, NOT YET HERE (250301's is only in the join, ot3-jan-all): until then each part is played only when it is named (NEEDS, inTree of _parts.mjs).
// HOOKED (logged as SEAM): the stages before, the Blades, the ways, health 5 for the drowning (s1420), the bargain's global (karrodBribe), his order to fight as his own script gives it, more health; gold, speech and trade for the bribe, and Arrille's ForceGreeting.
// NOT PLAYED: a fight, a lock or somebody placed beside the player on a dead line (scriptact2543.test.ts); the same simulator that lets the room go and takes it again (scriptmade2260.test.ts).
// Pinned to the retail files by server/test/s2381plan.test.ts, s1420plan.test.ts, s2369plan.test.ts and mqplans.test.ts. RETAIL DATA, 226001 with Tribunal + phase tables + managed peer + TEST_HOOKS.
// About 5, 4, 7, 6 and 6 minutes, a guess from s1102, s1420, s2369, s712 and s1240. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, rowOf, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { restartPeer } from './_peerdown.mjs';
import { clockOf, restartAndRejoin, skillOf } from './_systems.mjs';
import { bot, dialogueOf, dispositionOf, goldOf, goodbye, talkTo } from './_dialogue.mjs';
import { setStat } from './_contract.mjs';
import { deadLineAt } from './_deadline.mjs';
import { mwRead, mwReadUntil } from './_mwread.mjs';
import { besideNpc, greet } from './_mq.mjs';
import { TRIBUNAL, globalByHook, jump, reaches, runLine, seam, stageByHook } from './_trib.mjs';
import { keepFull } from './_bm2.mjs';
import { Unjudged, hurtWithin, inTree, players, recordOf, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { INFO as MEHRA_INFO } from './s1102-mehra-milo-moved-per-character.mjs';
import { CELL as CANAL, HOUSE, OBJECTS, READER } from './s1420-puzzle-canal-drowning.mjs';
import { PILES, PURSE, SHOP, TRAINER as RAFLOD, trainOnce } from './s1240-training-two-players.mjs';
import { FIGHTS_MS, HALL, HALL_DOOR, KARROD, THRONE, THRONE_AT } from './s2369-the-party-parts-and-he-fights-on.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\nrespawnCellKey = ""\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  250901: 'the server started anew while she showed me the way, and she gets there',
  254301: "what the room's script did on a dead line is there on the next page",
  226001: 'the opponent I had paid is still weakened after the simulator came back',
  200301: 'after the server started anew, the one who only watched a fight is still told that it was not theirs',
  250301: 'somebody spoke up over my bribe, and it went to the one I had paid',
};
const WORLD = 'server/src/core/worldstate.ts';
export const NEEDS = { 250901: ['server/src/server.ts', 'world.walksHerself ='], 254301: [WORLD, 'private storedAct('], 226001: [WORLD, 'private remakeCopies('], 200301: ['server/src/core/greetowners.ts', 'private recall('],
  250301: ['openmw/apps/openmw/mwdialogue/dialoguemanagerimp.cpp', 'settlePartner(actor);'] };
export const { ORDER, EXTRA } = inTree([250901, 254301, 226001, 200301, 250301], NEEDS);
export const LIMIT_MS = { 250901: 9 * 60_000, 254301: 8 * 60_000, 226001: 12 * 60_000, 200301: 11 * 60_000, 250301: 10 * 60_000 };
export const timeoutMs = 52 * 60_000;

export const MEHRA = 'mehra milo', LIBRARY = besideNpc('Vivec, Library of Vivec', [-3, 489, -95]), ERRAND = 'a1_10_mehramilo';
/** Her line sends her to y 1734; her script takes her for arrived past 1730. Near enough, and still far from it. */
export const THERE_Y = 1_650, HALFWAY_Y = 1_000; // a slow stop must not let her arrive first
const SHRINE_AT = { x: 5470, y: 7650, z: 848 }; // s1420
/** What the bargain takes from him for good until the duel is over (s1343): the server keeps these for each new body; the bars it does not. */
export const MADE = 5, RELOAD_MS = 20_000;

/** s712. He stands for everybody as the same one; the assassins beside him attack whoever comes in. */
export const MANOR = 'Old Mournhold: Moril Manor, North Building', DANDRAS = 'dandras vules', BY_DANDRAS = { x: 3, y: 3203, z: -19 }, MANOR_DOOR = { x: 57, y: 165, z: -63 };

/** 250301: who speaks up, the refs of both in the server's record, and where "Bribe 100 Gold" stands: so many below "Admire", which has the focus as the box opens (openmw_persuasion_dialog.layout). */
export const ARRILLE = 'arrille', REFS = { [RAFLOD]: 331474, [ARRILLE]: 331473 }, BRIBE = 100, BRIBE_DOWN = 4, BETTER = 5;
/** What the server's record keeps about somebody's liking, as text; '' for nothing. */
export const likingKept = (doc, who) => JSON.stringify(Object.entries(doc?.dispositions ?? {}).filter(([k]) => k.split(':')[1] === String(REFS[who])).map(([, v]) => [v.d, v.m ?? null])).replace(/^\[\]$/, '');

/** Runs in the page: every word of the server's about a forced greeting, on whatever socket the page speaks: w.__s2381told = [{ at, mine }]. */
export function hearGreetings(w) {
  const told = w.__s2381told = [], send = w.WebSocket.prototype.send, heard = new w.WeakSet(), bytes = (t) => Array.from(t, (ch) => ch.charCodeAt(0));
  const name = bytes('ForcedGreeting'), mine = [0x24, ...bytes('mine'), 0x02]; // the key of four letters, then a truth value (server/src/proto/lser.ts)
  const find = (u, what) => { for (let i = 0; i + what.length <= u.length; i++) if (what.every((x, k) => u[i + k] === x)) return i; return -1; };
  w.WebSocket.prototype.send = function (d) {
    if (!heard.has(this)) {
      heard.add(this);
      this.addEventListener('message', (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const u = new Uint8Array(ev.data);
        if (find(u.subarray(0, 40), name) < 0) return;
        const at = find(u, mine);
        if (at >= 0) told.push({ at: Date.now(), mine: u[at + mine.length] !== 0 });
      });
    }
    return send.call(this, d);
  };
  return 1;
}

/** How many orders about his skills and attributes the simulator carried out for player `id` since `since`, by its own log (a row of the same line comes as one, with `times`). */
export function weakened(events, id, since) {
  const re = new RegExp(`\\[mp\\] script order stat on ${KARROD} by player ${id} \\(`, 'i');
  return events.filter((e) => Date.parse(e.ts) >= since && re.test(String(e.text ?? ''))).reduce((n, e) => n + Math.max(1, Number(e.times) || 1), 0);
}

/** How many bodies of him the simulator made since `since`: each new one is told. */
export const stoodUp = (events, since) => events.filter((e) => Date.parse(e.ts) >= since && new RegExp(`\\[mp\\] variant .* of ${KARROD} standing up`, 'i').test(String(e.text ?? '')))
  .reduce((n, e) => n + Math.max(1, Number(e.times) || 1), 0);

export const PARTS = {
  async 250901(ctx, P) {
    const y = async (c) => (await rowOf(c, MEHRA))?.y;
    const a = await P.setup('Mehra is on her way', async () => {
      const { cs: [c] } = await players(ctx, P, 's81mehra', LIBRARY.cell, 1);
      await c.waitFor(standingExpr(MEHRA), LONG, 'A sees her');
      await stageByHook(ctx, c, 'a1_v_vivecinformants', 1, "Caius's errand in Vivec: s1101 plays it");
      seam(ctx, c, 'the Blades by faction:blades:1');
      await c.cmd('faction:blades:1');
      await ctx.sleep(2_000);
      await greet(ctx, c, MEHRA, MEHRA_INFO.sendsAway);
      await reaches(c, ERRAND, 10, 'her greeting');
      return c;
    });
    await P.setup('the server starts anew', async () => {
      const at = await y(a);
      if (!(at < HALFWAY_Y)) throw new Unjudged(`she was at y ${Math.round(at)} already`);
      ctx.log(`   she is at y ${Math.round(at)} of 1734 as the server stops`);
      await restartAndRejoin(ctx, [a]);
      await a.waitFor(standingExpr(MEHRA), LONG, 'A sees her again');
    });
    const there = await until(ctx, async () => (await y(a)) > THERE_Y, 90_000, 1_000), at = Math.round(await y(a));
    assert.ok(there, `90 s after the restart she stands at y ${at}, and was on her way to 1734`);
    await ctx.sleep(4_000);
    const r = await greet(ctx, a, MEHRA, [MEHRA_INFO.arrived, MEHRA_INFO.notArrived, MEHRA_INFO.sendsAway]);
    ctx.log(`   she is there (y ${at}) and greets with ${r.info}`);
    await reaches(a, ERRAND, 20, 'what she says at the back of the library');
  },
  async 254301(ctx, P) {
    const disabled = (c, rec) => mwRead(ctx, c, READER, `"${rec}"->GetDisabled`);
    const bridges = async (c) => [await disabled(c, OBJECTS.bridgeA), await disabled(c, OBJECTS.bridgeB)];
    const a = await P.setup('A in the room without a bridge', async () => {
      const { cs: [c] } = await players(ctx, P, 's81canal', HOUSE.cell, 1);
      await waitClasses(c);
      await jump(ctx, c, HOUSE.rec, CANAL, SHRINE_AT, 'the swim through the canal is not played');
      if (!await until(ctx, async () => (await bridges(c)).every((d) => d === 1), 60_000, 3_000)) throw new Error('the bridges are there from the start');
      await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server has all that was sent so far');
      return c;
    });
    await P.setup('the bridges come on a dead line, and the page is loaded again', async () => {
      let loaded = false;
      const off = a.onCdp('Page.loadEventFired', () => { loaded = true; });
      try {
        await a.eval(`(${deadLineAt})(window, 'ObjectEnabled', ${RELOAD_MS})`);
        seam(ctx, a, 'nearly drowned: health 5 by sethp: (s1420)');
        await a.cmd('sethp:5');
        const seen = await Promise.race([mwReadUntil(ctx, a, READER, `"${OBJECTS.bridgeA}"->GetDisabled`, (v) => v === 0, 100_000).then((r) => r.ok, () => false),
          until(ctx, () => loaded, 110_000, 300).then(() => false)]);
        if (!seen) throw new Error(loaded ? 'the page was loaded again before the bridge was seen' : 'no bridge came');
        if (!await until(ctx, () => loaded, 150_000, 300)) throw new Error('the page was not loaded again: it never said that something was shown');
      } finally { off(); }
      await a.waitFor('window.omw.state.state === "Joined" && window.omw.state.journalSynced === "true"', 200_000, 'A is back');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CANAL.toLowerCase())}`, STEP, 'A is in the room');
      await waitClasses(a);
      await ctx.sleep(8_000);
    });
    let now = [];
    const open = await until(ctx, async () => (now = await bridges(a)).every((d) => d === 0), 45_000, 3_000);
    assert.ok(open, `the page was loaded again, and the bridges are gone (bridge A ${now[0]}, bridge B ${now[1]}; 1 = not there)`);
    await ctx.sleep(15_000);
    if (!(now = await bridges(a)).every((d) => d === 0)) P.fault(`the bridges were there and went away again (${now})`);
  },
  async 226001(ctx, P) {
    const said = () => srvEvents(ctx, 'simpeer.output', 1e9);
    const { a, id } = await P.setup('A before Karrod, the bargain made', async () => {
      if (!TRIBUNAL) throw new Unjudged('no Tribunal');
      const { cs: [c] } = await players(ctx, P, 's81duel', HALL, 1);
      await waitClasses(c);
      await stageByHook(ctx, c, 'tr_bamz', 100, 'it brings the King back');
      await jump(ctx, c, HALL_DOOR, THRONE, THRONE_AT, 'the door between the two rooms');
      await c.waitFor(standingExpr(KARROD), LONG, 'A sees Karrod');
      const me = Number(await c.eval('window.omw.state.playerId')), t0 = Date.now();
      await globalByHook(ctx, c, 'karrodBribe', 1, "Ra'tesh's paid line is not played");
      if (!await until(ctx, () => weakened(said(), me, t0) >= MADE, 60_000, 1_000)) throw new Error(`the bargain did not reach the simulator (${weakened(said(), me, t0)} of ${MADE})`);
      return { a: c, id: me };
    });
    await P.setup('he fights A, weakened', async () => {
      const [stop] = await strong(ctx, P, [a], 10); // all of it before the fight: nothing keeps A full while it grows, and he took 335 in 34 s (26 December)
      await stop();
      await stageByHook(ctx, a, 'tr_champion', 70, "the King's word");
      const t0 = Date.now();
      seam(ctx, a, 'karrod->StartCombat Player, run as KarrodMovement');
      await a.cmd(`mwscriptas:karrodmovement:${KARROD}:StartCombat Player`);
      if (!await hurtWithin(ctx, a, FIGHTS_MS)) throw new Error('he never came for A');
      if (!await until(ctx, () => weakened(said(), id, t0) >= MADE, 30_000, 1_000)) throw new Unjudged(`the body that fights was told ${weakened(said(), id, t0)} of ${MADE} before the restart: he was at full strength already`);
      P.stops.push(keepFull(ctx, a));
    });
    const t0 = Date.now();
    await P.setup('the simulator dies and comes back', async () => {
      const { lines } = await restartPeer(ctx, a);
      if (!lines.some((l) => /\[mp\] variant .* of karrod standing up/i.test(l))) throw new Unjudged('the new simulator has no body of him for A');
      await a.waitFor(standingExpr(KARROD), LONG, 'A sees him again');
    });
    await until(ctx, () => weakened(said(), id, t0) >= MADE, 60_000, 1_000);
    await ctx.sleep(5_000);
    const n = weakened(said(), id, t0), bodies = Math.max(1, stoodUp(said(), t0));
    ctx.log(`   the new simulator was told ${n} of ${MADE}, and made ${bodies} of him`);
    assert.ok(n >= MADE, `the new simulator was told ${n} of the ${MADE} things the bargain took from him: he fights at full strength`);
    if (n >= MADE * (bodies + 1)) P.fault(`it was told ${n} times for ${bodies} of him, not ${MADE} each: he is weakened twice`);
  },
  async 200301(ctx, P) {
    const told = async (c, since) => JSON.parse(await c.eval('JSON.stringify(window.__s2381told||[])')).filter((x) => x.at >= since);
    const [a, b] = await P.setup('A strikes him, B stands by', async () => {
      if (!TRIBUNAL) throw new Unjudged('no Tribunal');
      const { cs } = await players(ctx, P, 's81watch', HALL, 2);
      await strong(ctx, P, cs, 8); // elsewhere: the assassins of the manor killed both on their first 35 health, twice (26 December)
      for (const c of cs) await jump(ctx, c, HALL_DOOR, MANOR, MANOR_DOOR, 'the sewer walk to Moril Manor (s712)');
      for (const c of cs) await c.eval(`(${hearGreetings})(window)`);
      for (const [i, c] of cs.entries()) await c.cmd(`snapto:${BY_DANDRAS.x + (i ? 250 : 90)},${BY_DANDRAS.y - 60},${BY_DANDRAS.z + 8}`);
      for (const c of cs) await c.waitFor(standingExpr(DANDRAS), LONG, `${c.name} sees ${DANDRAS}`);
      const t0 = Date.now(), noted = () => srvEvents(ctx, 'quest.forced_greeting_owners', 1e9).find((e) => Date.parse(e.ts) >= t0 && e.by === cs[0].name);
      seam(ctx, cs[0], `one small blow at ${DANDRAS} by hitn: (s712 fights him out)`);
      for (let i = 0; i < 4 && !noted(); i++) { await cs[0].cmd(`hitn:${DANDRAS}:5`); await until(ctx, noted, 8_000); }
      const e = noted();
      if (!e) throw new Error('the server noted no fight with him');
      if (e.vphase !== undefined) throw new Unjudged(`A fights a copy of A's own (${e.vphase})`);
      if (!await until(ctx, async () => (await told(cs[1], t0)).some((x) => !x.mine), STEP)) throw new Error('B was not told that his greeting is not theirs');
      if ((await told(cs[1], t0)).at(-1).mine) throw new Unjudged('B struck him too, or the fight is over already');
      await ctx.sleep(3_000);
      return cs;
    });
    const t0 = Date.now();
    await P.setup('the server starts anew, both pages play on', () => restartAndRejoin(ctx, [a, b]));
    await until(ctx, async () => (await told(b, t0)).length > 0, 45_000, 1_000);
    const [ofA, ofB] = [await told(a, t0), await told(b, t0)];
    ctx.log(`   told since the restart: A ${JSON.stringify(ofA.map((x) => x.mine))}, B ${JSON.stringify(ofB.map((x) => x.mine))}`);
    assert.ok(ofB.length, 'after the restart B hears nothing more of the fight: his greeting will come to B, who only watched');
    assert.equal(ofB.at(-1).mine, false, 'after the restart B is told that the fight was theirs');
    if (ofA.length && !ofA.at(-1).mine) P.fault('after the restart A is told that the fight was not theirs');
  },
  async 250301(ctx, P) {
    const likes = async (c) => ({ raflod: await dispositionOf(c, RAFLOD), arrille: await dispositionOf(c, ARRILLE) });
    const press = async (c, key, keyCode) => { await c.key({ key, code: key, keyCode }); await ctx.sleep(350); };
    const heard = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server has all that A did');
    const { a, before, kept } = await P.setup('A in the tradehouse, with gold and a good tongue', async () => {
      const { cs: [c] } = await players(ctx, P, 's81bribe', SHOP, 1);
      for (const who of [RAFLOD, ARRILLE]) await c.waitFor(standingExpr(who), LONG, `A sees ${who}`);
      seam(ctx, c, `${PILES} x ${PURSE} by give:`);
      for (let i = 0; i < PILES; i++) await c.cmd(`give:${PURSE}`);
      for (const [kind, id] of [['skill', 'speechcraft'], ['skill', 'mercantile'], ['attribute', 'personality'], ['attribute', 'luck']]) await setStat(ctx, c, kind, id, 70, 'so that a bribe is taken');
      await talkTo(ctx, c, ARRILLE); // his first greeting is said, and an ordinary talk changes nothing between them
      await goodbye(c);
      await heard(c);
      await ctx.sleep(8_000);
      const d = await recordOf(ctx, c.name);
      return { a: c, before: await likes(c), kept: likingKept(d, ARRILLE) };
    });
    const paid = await P.setup('A bribes Raflod', async () => {
      const gold0 = await goldOf(a);
      await talkTo(ctx, a, RAFLOD);
      for (let i = 0; i < 8; i++) {
        const had = await goldOf(a);
        await bot(a, 'persuade');
        await a.eval(`document.getElementById('canvas').focus()`);
        for (let k = 0; k < BRIBE_DOWN; k++) await press(a, 'ArrowDown', 40);
        await press(a, 'Enter', 13);
        await ctx.sleep(1_500);
        if ((await bot(a, 'question')).question) throw new Unjudged('the box is still open: the keys did not reach it');
        const gave = had - await goldOf(a), now = await likes(a);
        ctx.log(`   try ${i + 1}: ${gave} gold, Raflod ${before.raflod} -> ${now.raflod}`);
        if (gave !== 0 && gave !== BRIBE) throw new Unjudged(`another button was hit (${gave} gold)`);
        if (now.raflod >= before.raflod + BETTER) return gold0 - await goldOf(a);
      }
      throw new Unjudged('he took no bribe, or is no better for it, in eight tries');
    });
    if (!paid) throw new Unjudged('he likes A better, and no gold was paid: that was no bribe');
    await P.setup('Arrille speaks up, and A says goodbye to him', async () => {
      seam(ctx, a, `${ARRILLE}->ForceGreeting while the talk with ${RAFLOD} is open`);
      await runLine(ctx, a, ARRILLE, 'ForceGreeting');
      await a.waitFor(`(JSON.parse(window.omw.state.dialogueLock||"{}")||{}).ref === ${JSON.stringify(ARRILLE)} && window.omw.state.uiMode === "Dialogue"`, STEP, 'the talk is with Arrille now');
      await ctx.sleep(1_000);
      await goodbye(a);
      await ctx.sleep(2_000);
    });
    const look = async (when) => {
      const now = await likes(a);
      ctx.log(`   ${when}: Raflod ${before.raflod} -> ${now.raflod}, Arrille ${before.arrille} -> ${now.arrille}`);
      if (now.arrille !== before.arrille) P.fault(`${when} the bribe went to the wrong one: Arrille likes A ${now.arrille}, and it was ${before.arrille}`);
      if (now.raflod <= before.raflod) P.fault(`${when} Raflod likes A ${now.raflod}, and it was ${before.raflod}: he was paid ${paid} for nothing`);
      return now;
    };
    await look('after the goodbye');
    await heard(a);
    await ctx.sleep(10_000);
    const lasting = await look('ten seconds later');
    const doc = await recordOf(ctx, a.name, (d) => likingKept(d, RAFLOD) !== '', 40_000);
    if (!doc) P.fault("the server's record knows nothing of what Raflod thinks of A");
    else if (likingKept(doc, ARRILLE) !== kept) P.fault(`the server's record has a new liking of Arrille's: ${likingKept(doc, ARRILLE)}`);

    // An ordinary lesson after it.
    const hours = () => srvEvents(ctx, 'time.personal', 1e9).filter((e) => e.from === a.name).length;
    const gold = await goldOf(a), h0 = hours(), at = await clockOf(a), t = await P.setup('a lesson with Raflod', () => trainOnce(ctx, a, 0));
    await heard(a);
    await ctx.sleep(8_000);
    const skill = await skillOf(a, t.skill), left = await goldOf(a);
    ctx.log(`   the lesson: ${t.skill} ${t.from} -> ${skill}, gold ${gold} -> ${left}, the clock ${at.toFixed(1)} -> ${(await clockOf(a)).toFixed(1)}, ${hours() - h0} personal rest`);
    if (skill !== t.from + 1) P.fault(`the lesson: ${t.skill} ${t.from} -> ${skill}`);
    if (!(t.price > 0) || left !== gold - t.price) P.fault(`the lesson cost ${t.price}, and ${gold - left} gold is gone`);
    if (hours() - h0 !== 1) P.fault(`the lesson took its two hours ${hours() - h0} times`);
    const end = await likes(a);
    if (end.arrille !== lasting.arrille) P.fault(`the lesson changed what Arrille thinks of A: ${lasting.arrille} -> ${end.arrille}`);
    if ((await dialogueOf(a))?.mode) await bot(a, 'close', { allowFail: true });
  },
};
export const LOOKS = { 250901: [[ERRAND], [MEHRA], /quest\.|walk|follow|phase\./i], 254301: [[], [], /stored_act|phase\.|player\.death/i], 226001: [['tr_champion', 'tr_bamz'], [KARROD], /script order .* on karrod|variant|phase\.fork/i],
  200301: [['tr_dbhunt'], [DANDRAS], /forced_greeting|phase\.fork|player\.death/i], 250301: [[], [RAFLOD, ARRILLE], /disposition|dialogue_hold|time\.personal|merchant/i] };

export default (ctx) => runParts(ctx, '3,-12', { id: 's2381', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2381_ONLY);
