// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2022: A RELOAD RIGHT AFTER A BREW AND A PICKUP, AND A PERSUASION BOX WHOSE SPEAKER DIES (OT3-2415, OT3-2449, OT3-2423);
// A POTION STRONGER THAN ANY SPELL AND A GIFT THAT COMES AS THE PAGE GOES (OT3-2158, OT3-2482);
// THINGS TAKEN OUT OF A BASKET (OT3-2932).
// One player in Arrille's Tradehouse, one verdict line for each finding (_verdicts.mjs). About 17 minutes (cap 27),
// five reloads, seven when the first two have to be tried again.
//
//   913 A potion is brewed in the Alchemy window and the page is gone before the server has named it. After the reload the
//       character has the potion and used one of each ingredient, or neither. Then a brew nobody disturbs, still there after
//       the next reload. Old build: bread and crab meat are gone and there is no potion.
//   915 A cuirass that lies in the tradehouse is picked up and the page is gone before the answer. After the reload it is in
//       the pack, or it can be picked up again. Old build: it is in no pack and can never be taken again.
//   1120 With a master's mortar and Alchemy 100 a Light potion is over 200 points (a made spell may have 100). It is there after
//       the next reload. Old build: refused by the server, gone.
//   735 The server gives A one thing, and the page is gone as it arrives, before it has said what is in the pack. After the reload
//       A has it, once. Old build: it was noted as given and never came. The gift is a staff gift: the quest item off a body, a
//       helper's gold and a plugin's reward go through the same function (owedgives.ts giveItem); those are NOT played here.
//   1890 Things are taken out of Arrille's basket: the order in which the server hears of each, and that nothing is missing or there twice after a reload.
//       The last two mends are on ot3-jan-items: until they are in this tree it is left out with a SKIP line, and the run is not counted as passed.
//   2168, 1542, 2164 (OT3-3293, OT3-3168, OT3-3284), one reload for the three: the page hears nothing any more and is still heard. In those four seconds A tries to put down a quest thing (the server
//       refuses), takes greaves out of the basket while the server gives A another pair, and a line of a conversation gives a diamond while the server gives another. Then the page is loaded again.
//       WANTED: the quest thing is in the pack, and two pairs of greaves and two diamonds more. Old build: the quest thing is in no place, and one of the two is missing, each time.
//       NOT JUDGED when the page did not say what it did before it went, or needed so long that a gift counts as arrived all the same (GIFT_MS, known limit of 1542).
//       The mends are on ot3-jan-items: until they are in this tree the run says so with a SKIP line and is not counted as passed.
//   1559 (OT3-2961), in the same four seconds' reload: a ring is laid down and in the same second a line of a conversation gives one like it. WANTED after the reload: one in the pack, one on the ground.
//       Old build: the pack is empty, for the gift passed for the ring come back.
//   2522 (OT3-3410) A talk is asked for, and before the server has answered (600 ms) A stands in another house. WANTED: no window opens there. Old build: it opens with somebody who was left behind.
//       FAIL when the window is still up STAYS_MS after the page has reported the new place, whenever it came up: the page may report the place later than the window. One that goes with the
//       move, or by itself, is NOT JUDGED, and so is a move not ordered within MOVE_MS of the click. S2022_PLAY=2522 plays it on a build without the mend (left out there else): that must be red.
//   2208, 2210 (numbers of tickets, OT3-): what the page does at every start and says every five seconds, looked up beside the rest, no time of their own.
//       2208: a second start of the same profile asks for no list beside the asset pack and throws nothing stored away. NOT JUDGED without the asset pack.
//       2210: the server has [telemetry] lines with the whole census (OT3-3534: the tail of a long one is cut off), the time of the scripts, the pictures read and the waits by kind of file, and no name of the account in them.
//   914 The Persuasion box is open and the speaker dies. The conversation closes and the box with it.
//       Old build: the box stays up in the middle of play.
//   2507 (OT3-3227) That speaker, at peace until then, dies of the FIRST blow, which is far stronger than his health. Old build: he stands there with 1 health and takes a second.
//       The mend is on ot3-jan-items: until it is in this tree the run says so with a SKIP line (_parts.mjs leftOut) and is not counted as passed.
//
// THE MOMENT: every message takes 300 ms each way (OMWMP_NET_DELAY_MS). The socket's send() is wrapped: LEAVE_MS after the
// frame that asks went out, the page reloads itself. The server has the ask by then (300) and the page has no answer (600).
// A reload that came later than that (a busy page) is NOT JUDGED and tried once more. For 735 the page reloads itself when the
// frame with the gift has come in.
// SEAMS (logged): ingredients, mortar and Alchemy 100 are given; the Alchemy window is opened by its mode, not by the
// mortar, and filled through its own list and Create button (bot:brew); takeref: is the hand's activation; the speaker is
// killed by one blow of A's through the sim peer (hitn:), where the finding's story has a friend do it.
// NOT PLAYED: enchanting, a trader's work, a server killed in that moment (pickupdrop915.test.ts), a guard's arrest.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, an engine with this commit (bot:brew, persuade, question).
// Pinned by server/test/s2022plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, LONG, countOf, countUntil, give } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, acctName, deadOrGoneExpr, ownerToken, srvEvents, staffCommand, standingExpr } from './_phase.mjs';
import { noLuaErrors } from './_solstheim.mjs';
import { jump, seam } from './_trib.mjs';
import { bot, moveNear, talkTo } from './_dialogue.mjs';
import { deadLineAt, deafLine } from './_deadline.mjs';
import { inTree, leftOut } from './_parts.mjs';
import { verdicts } from './_verdicts.mjs';

export const RTT_MS = 600, LEAVE_MS = 420, TOO_LATE_MS = 560;
export const managedPeer = true;
export const serverEnv = { OMWMP_NET_DELAY_MS: String(RTT_MS) };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 27 * 60_000; // counted from run(): one boot, up to seven reloads

export const CLAIMS = {
  913: 'a reload right after a brew leaves the potion and its price, or neither',
  914: 'the Persuasion box goes with the conversation when the speaker dies',
  915: 'an item picked up right before a reload is in the pack or still there to take',
  735: 'a gift that arrives as the page goes is in the pack afterwards, once',
  1120: 'a potion stronger than any made spell is kept',
  1890: 'a thing taken out of a container is told as taken first, and is there once after a reload',
  2168: 'a quest thing the server would not let go is still theirs when nobody heard the refusal',
  1542: 'a gift nobody heard of comes although the same thing was taken out of a chest meanwhile',
  2164: 'a gift nobody heard of comes although a conversation gave the same thing meanwhile',
  1559: 'a thing laid down and one like it given in the same second are both there after a reload',
  2208: 'a second start asks for no list of ordered archives and throws nothing stored away',
  2210: 'the telemetry line reaches the server whole, with the new figures and no name',
  2522: 'a talk asked for right before the player is taken elsewhere opens no window there',
  2507: 'one blow strong enough kills somebody who was at peace',
};
export const NEEDS = {
  1890: ['openmw/files/data/scripts/mp/objects.lua', 'function objects.openPendingNow('],
  2168: ['server/src/core/refusalheard.ts', 'export function leavingAsked('],
  1542: ['server/src/core/owedgives.ts', 'export function owedBeside('],
  2164: ['server/src/core/owedgives.ts', 'else g.base += own;'],
  1559: ['server/src/core/opentakes.ts', 'export function rememberUndone('],
  2522: ['openmw/files/data/scripts/mp/quests.lua', 'function quests.cellTold('],
  2507: ['openmw/files/data/scripts/mp/combat.lua', 'landBlow('],
};
const NAMED = String(process.env.S2022_PLAY ?? '').split(/[\s,]+/).filter(Boolean).map(Number); // played though the mend is not in the tree: a control
export const { ORDER, EXTRA } = inTree(Object.keys(CLAIMS).map(Number), Object.fromEntries(Object.entries(NEEDS).filter(([n]) => !NAMED.includes(Number(n)))));
export const CELL = "Seyda Neen, Arrille's Tradehouse";
export const MORTAR = 'apparatus_a_mortar_01', HERBS = ['ingred_bread_01', 'ingred_crab_meat_01'], POTION = 'Restore Fatigue';
/** Their only shared effect is Light, the cheapest there is. */
export const STRONG = { mortar: 'apparatus_m_mortar_01', herbs: ['ingred_black_anther_01', 'ingred_red_lichen_01'], potion: 'Light' };
export const GIFT = 'ingred_diamond_01';
/** Lie there, owned by nobody. The second is for a first try that came too late. */
export const LYING = ['newtscale_cuirass', 'steel dagger of swiftblade'];
export const SPEAKER = 'tolvise othralen';
/** Stands beside Arrille; each lies in it once or as one stack, and A has none of them. The last is for the reload. */
export const BASKET = "com_basket_arille's";
export const TAKES = ['chitin short bow', 'steel_gauntlet_right', 'steel_gauntlet_left', 'iron shortsword', 'iron club', 'pick_journeyman_01', 'probe_journeyman_01', 'repair_journeyman_01', 'iron longsword'];
/** The quest thing nobody can put down; what is taken out of the basket with the line alive, so that its contents are there; what is taken and given at once. */
export const KEEP = 'misc_dwrv_ark_cube00', OPENER = 'iron spear', TWICE = 'steel_greaves';
/** Laid down while a line gives another one. */
export const SAME = 'common_ring_01';
/** Where A is taken right after the click; the move has to be ordered this soon after it. (s996 stands there too.) */
// (Not the census office: its script shows the Captain's hint again, a message box that then lay over the Persuasion box of 914, 26 December.)
export const AWAY = { cell: "Balmora, Caius Cosades' House", at: { x: 163, y: -228, z: 192 }, back: 'caius cosades' }, MOVE_MS = 450, STAYS_MS = 1_500;
/** A gift the page has had this long counts as arrived (owedgives.ts, finding 098: 5 s). */
export const GIFT_MS = 4_500;
/** What the frames a deaf page sent say about each of the three: '' when it can be judged. */
export function deafSaid(said, ms) {
  const at = (name, id = '') => said.findIndex((x) => x.startsWith(`${name} `) && x.toLowerCase().includes(id)), drop = at('ObjectSpawnRequest', KEEP), late = ms > GIFT_MS ? `the page left ${ms} ms after the gift` : '';
  return {
    2168: drop < 0 ? 'the page never asked to put it down' : !said.slice(drop).some((x) => x.startsWith('PlayerInventory ')) ? 'the page told no pack after it' : '',
    1542: late || (at('ContainerOpRequest', TWICE) >= 0 ? '' : 'the page never told the take'),
    2164: late || (at('PlayerItemAcquired', GIFT) >= 0 ? '' : 'the page never told what the conversation gave'),
  };
}

/** Runs in the page: `ms` after a frame named `name` went out, reload. Event frames (NetManager::sendEvent): u16 type,
 *  u32 seq, u8 length, name. What it did stays in sessionStorage for the next page. */
export function leaveAfter(w, name, ms) {
  w.__s2022 = 1;
  w.sessionStorage.removeItem('s2022');
  const send = w.WebSocket.prototype.send;
  let armed = true;
  w.WebSocket.prototype.send = function (d) {
    const r = send.call(this, d);
    if (!armed || typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length < 7 || String.fromCharCode(...u.slice(7, 7 + u[6])) !== name) return r;
    armed = false;
    const t0 = w.performance.now();
    w.setTimeout(() => {
      w.sessionStorage.setItem('s2022', JSON.stringify({ name, after: Math.round(w.performance.now() - t0) }));
      w.__omwAllowLeave = true;
      w.location.reload();
    }, ms);
    return r;
  };
  return 1;
}

/** Runs in the page: when a frame named `name` has come in, reload. The socket is the one the page sends on next. */
export function leaveOnArrival(w, name) {
  w.sessionStorage.removeItem('s2022');
  const want = [name.length, ...Array.from(name, (ch) => ch.charCodeAt(0))], send = w.WebSocket.prototype.send;
  let heard = null, armed = true;
  w.WebSocket.prototype.send = function (d) {
    if (this !== heard) {
      heard = this;
      this.addEventListener('message', (ev) => {
        if (!armed || !(ev.data instanceof ArrayBuffer)) return;
        const u = new Uint8Array(ev.data);
        if (!want.every((x, i) => u[6 + i] === x)) return;
        armed = false;
        w.sessionStorage.setItem('s2022', JSON.stringify({ name, after: 0 }));
        w.__omwAllowLeave = true;
        w.location.reload();
      });
    }
    return send.call(this, d);
  };
  return 1;
}

/** Runs in the page: for each of `items`, the first of the frames that tell of a take or a gain which names it (w.__s2022first). */
export function firstWord(w, items) {
  const first = w.__s2022first = {}, send = w.WebSocket.prototype.send, times = w.__s2022times = [], heard = new Set();
  const note = (name) => { if (times.length < 40) times.push([Math.round((w.performance ?? Date).now()), name]); };
  w.WebSocket.prototype.send = function (d) {
    // When the chest was opened, its contents came and each thing was told: the first take of 26 December was told late, and nothing said why.
    if (this.addEventListener && !heard.has(this)) { heard.add(this); this.addEventListener('message', (e) => { if (!(e.data instanceof ArrayBuffer)) return; const v = new Uint8Array(e.data); let n = ''; for (let i = 7; i < 7 + v[6] && i < 60; i++) n += String.fromCharCode(v[i]); if (/^Container/.test(n)) note('< ' + n); }); }
    if (typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      let text = '';
      for (let i = 7; i < u.length; i++) text += String.fromCharCode(u[i]);
      const name = text.slice(0, u[6]);
      if (/^Container|^PlayerItemAcquired$/.test(name)) note('> ' + name);
      if (['ContainerOpRequest', 'PlayerItemAcquired', 'PlayerInventory'].includes(name)) for (const i of items) if (!first[i] && text.toLowerCase().includes(i)) first[i] = name;
    }
    return send.call(this, d);
  };
  return 1;
}

/** Runs in the page: when a talk was asked for, and in which place a conversation window was up afterwards (w.__s2022talk). The scenario writes `ordered` as it sends the move. */
export function watchTalk(w) {
  const now = () => Math.round(w.performance.now()), t = w.__s2022talk = { from: String(w.omw.state.cell), asked: 0, ordered: 0, open: [], there: 0, stayed: 0 }, send = w.WebSocket.prototype.send;
  w.WebSocket.prototype.send = function (d) {
    if (!t.asked && typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      if (u.length >= 7 && String.fromCharCode(...u.slice(7, 7 + u[6])) === 'DialogueLock') t.asked = now();
    }
    return send.call(this, d);
  };
  w.setInterval(() => {
    const c = String(w.omw.state.cell);
    if (t.asked && c !== t.from && !t.there) t.there = now(); // the page has reported the new place
    if (!t.asked || w.omw.state.uiMode !== 'Dialogue') return;
    if (!t.open.includes(c)) t.open.push(c);
    if (t.there && c !== t.from) t.stayed = now() - t.there;
  }, 50);
  return 1;
}
/** What that says: { skip } when the moment was missed, { fail } when the window opened in the new place, {} when it did not. */
export function talkSaid(t) {
  if (!t.asked) return { skip: 'the page never asked for the talk' };
  if (!t.ordered || t.ordered - t.asked > MOVE_MS) return { skip: `the move was ordered ${t.ordered - t.asked} ms after the click` };
  if (!t.there) return { skip: 'the page never reported the new place' };
  if (t.stayed >= STAYS_MS) return { fail: `a conversation with somebody left behind is up, ${t.stayed} ms after the page reported the new place (seen in ${t.open.join(', ')})` };
  return t.open.length ? { skip: `the window came up (${t.open.join(', ')}) and went again by itself` } : {};
}

/** The telemetry lines the server has, as one verdict: '' when they are as they should be, { skip } when there are too few. `who`: the account's name. */
export function telemetryWrong(lines, who) {
  const later = lines.filter((l) => l.startsWith('[telemetry] ') && !l.includes(' state={')); // the first of a start carries the dump
  if (later.length < 5) return { skip: `only ${later.length} telemetry line(s) reached the server` };
  const out = [], whole = later.filter((l) => / census=cells:\S*,picReadMb:\d+( |$)/.test(l)), cut = later.filter((l) => l.length >= 2_000 && !/ census=\S*,picReadMb:\d+ /.test(l)); // OT3-3534: the tail of a long line may go, the front not
  if (!whole.length) out.push('no line has the pictures read (picReadMb)');
  if (cut.length) out.push(`${cut.length} of ${later.length} lines are cut off at 2,000 characters before the end of the census`);
  if (!later.some((l) => / luaParts=[a-z_]+:\d+\.\d\d/i.test(l))) out.push('no line has the time of the scripts (luaParts)');
  const waits = lines.flatMap((l) => / sfsWaited=(\S*)/.exec(l)?.[1] ?? []);
  if (!waits.length) out.push('no line has a wait for a file (sfsWaited)');
  const odd = waits.find((x) => !/^[a-z]+:\d+\/\d+(,[a-z]+:\d+\/\d+)*$/.test(x));
  if (odd) out.push(`more than kinds of files in sfsWaited: ${odd.slice(0, 80)}`);
  if (lines.some((l) => l.toLowerCase().includes(who.toLowerCase()))) out.push('the name of the account is in a line');
  return out.join('; ');
}

const named = async (c, name) => {
  await c.eval("window.omw.state.countName = null; 'cleared';");
  await c.cmd(`countname:${name}`);
  await c.waitFor("typeof window.omw.state.countName === 'string'", STEP, `the count of "${name}"`);
  return Number(await c.eval('window.omw.state.countName'));
};
const packOf = async (c) => ({ herbs: [await countOf(c, HERBS[0]), await countOf(c, HERBS[1])], potions: await named(c, POTION) });
/** What is wrong with a pack after one brew that may or may not have happened; '' = nothing. */
export function brewWrong(was, now) {
  const used = HERBS.map((_, i) => was.herbs[i] - now.herbs[i]), made = now.potions - was.potions;
  return used[0] === used[1] && used[0] === made && (made === 0 || made === 1) ? '' : `used ${used.join(' and ')} of the ingredients, ${made} potion(s) made`;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  leftOut(ctx, EXTRA, NEEDS);
  const v = verdicts(ctx, Object.fromEntries(ORDER.map((n) => [n, CLAIMS[n]])));
  let a;

  /** Arms the page, lets `act` happen and waits until the page that left is back in the world: how long after `event` it left. */
  const cut = async (arm, act, event) => {
    noLuaErrors(a);
    // Asked while its document is replaced, a page may never answer (mp-harness.mjs handle.reload): the command is not
    // waited for, and nothing is asked before the new page's load event.
    let loaded = false;
    const off = a.onCdp('Page.loadEventFired', () => { loaded = true; });
    try {
      await a.eval(arm);
      await act();
      for (const by = Date.now() + LONG; Date.now() < by && !loaded;) await ctx.sleep(500);
    } finally { off(); }
    if (!loaded) throw new Error(`the page did not reload: it never saw its ${event}`);
    await a.waitFor('window.omw.state.state === "Joined" && String(window.omw.state.baselineReady||"") === "1" && window.omw.state.journalSynced === "true"', 300_000, 'A is back after the reload');
    const { after } = JSON.parse(await a.eval("sessionStorage.getItem('s2022')"));
    ctx.log(`the page left ${after} ms after ${event}`);
    await ctx.sleep(12_000); // whatever is still replayed or held back is through
    return after;
  };
  /** Sends `cmd`; the page leaves LEAVE_MS after it asked for `event`. Did it leave in time? */
  const cutBy = async (cmd, event) => await cut(`(${leaveAfter})(window, ${JSON.stringify(event)}, ${LEAVE_MS})`,
    () => { a.cmd(cmd).catch(() => {}); }, event) < TOO_LATE_MS;

  await v.play(async () => {
    await v.need('A in the tradehouse, with a mortar and the ingredients', async () => {
      a = await ctx.launchClient('brew', '', { ...BOOT, startCell: CELL });
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1" && window.omw.state.journalSynced === "true"', 300_000, 'A settled');
      await a.waitFor(standingExpr(SPEAKER), 180_000, `A sees ${SPEAKER}`);
      seam(ctx, a, 'a mortar, three of each ingredient and Alchemy 100 (no brew fails)');
      await a.cmd('setskill:alchemy:100');
      await give(ctx, a, MORTAR);
      for (const h of HERBS) await give(ctx, a, h, 3);
      await ctx.sleep(6_000); // the server has the pack
    });

    // --- 913.
    const brew = `brew:${HERBS.join('|')}`;
    let judged = false;
    for (let i = 0; i < 2 && !judged; i++) {
      const was = await packOf(a);
      judged = await v.need('the reload after the brew', () => cutBy(`bot:${brew}`, 'RecordCreate'));
      const now = await packOf(a), wrong = brewWrong(was, now);
      ctx.log(`before ${JSON.stringify(was)}, after ${JSON.stringify(now)}`);
      if (wrong) { v.fail(913, wrong); judged = true; } else if (judged) v.ok(913, `${now.potions - was.potions} potion(s), the ingredients to match`);
    }
    if (!judged) v.skip(913, 'both reloads came after the answer');
    let undisturbed = null;
    await v.beat([913], 'a brew nobody disturbs', async () => {
      const was = await packOf(a);
      await bot(a, brew);
      await bot(a, 'close');
      for (const by = Date.now() + STEP; Date.now() < by && (await named(a, POTION)) !== was.potions + 1;) await ctx.sleep(1_000);
      undisturbed = await packOf(a);
      assert.equal(undisturbed.potions, was.potions + 1, 'the potion never came');
      assert.equal(brewWrong(was, undisturbed), '');
      await ctx.sleep(6_000);
    });

    // --- 915. (Its reload is the second look at the brew.)
    judged = false;
    for (const id of LYING) {
      const had = await countOf(a, id);
      judged = await v.need('the reload after the pickup', () => cutBy(`takeref:${id}`, 'ObjectTakeRequest'));
      if (!judged) continue;
      await v.beat([915], `${id}: in the pack, or there to take`, async () => {
        const now = await countOf(a, id);
        ctx.log(`${id}: ${had} before, ${now} after the reload; the server took back ${JSON.stringify(srvEvents(ctx, 'state.open_takes_closed').map((e) => e.undone))}`);
        if (now === had + 1) return;
        assert.equal(now, had, 'more than one of it');
        await a.cmd(`takeref:${id}`);
        assert.equal(await countUntil(ctx, a, id, (n) => n > had, STEP), had + 1, 'it is in no pack and cannot be taken again');
      });
      break;
    }
    if (!judged) v.skip(915, 'both reloads came after the answer');
    if (undisturbed) await v.beat([913], 'the second potion after a reload', async () => assert.deepEqual(await packOf(a), undisturbed));

    // --- 2208: this is a later start of the same profile by now.
    const shipped = () => srvEvents(ctx, 'client.log', 4_000_000).map((e) => String(e.text ?? ''));
    try {
      const { pack, asked } = JSON.parse(await a.eval(`JSON.stringify({ pack: window.StreamFS ? StreamFS.mounted(/openmw-web-assets/i).length : 0, asked: performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /openmw-web-assets[^/]*\\.json/i.test(n)) })`));
      const thrown = shipped().filter((l) => /^\[sfs\] \d+ stored file\(s\) of an earlier version/.test(l));
      if (asked.length || thrown.length) v.fail(2208, `the page went by a list this server does not have: ${[...asked, ...thrown].join('; ')}`);
      else if (!pack) v.skip(2208, 'this run has no asset pack: no build would ask for its list');
      else v.ok(2208, 'no list asked for, nothing thrown away');
    } catch (e) { v.skip(2208, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }

    // --- 1120 and 735, one reload for both. Before 914, whose blow makes A's neighbours enemies.
    let strong = 0;
    try {
      seam(ctx, a, "a master's mortar and one of each of two more ingredients");
      for (const id of [STRONG.mortar, ...STRONG.herbs]) await give(ctx, a, id, 1);
      const had = await named(a, STRONG.potion);
      await bot(a, `brew:${STRONG.herbs.join('|')}`);
      await bot(a, 'close');
      for (const by = Date.now() + STEP; Date.now() < by && strong <= had;) { await ctx.sleep(1_000); strong = await named(a, STRONG.potion); }
      assert.equal(strong, had + 1, `the ${STRONG.potion} potion was not brewed`);
      await ctx.sleep(6_000); // the server has answered
    } catch (e) { strong = 0; v.skip(1120, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }
    const gifts = await countOf(a, GIFT);
    let given = null;
    const went = await cut(`(${leaveOnArrival})(window, 'AdminGive')`, async () => {
      seam(ctx, a, `a staff gift of one ${GIFT}`);
      given = await staffCommand(ctx, await ownerToken(ctx), `/give ${acctName(ctx, 'brew')} ${GIFT} 1 s2022 a gift as the page goes`);
    }, 'AdminGive').then(() => true, (e) => { v.skip(735, `${String(e?.message ?? e).split('\n')[0].slice(0, 200)} (the gift: ${JSON.stringify(given)})`); return false; });
    if (went) await v.beat([735], 'the gift after the reload', async () => {
      await countUntil(ctx, a, GIFT, (n) => n > gifts, STEP);
      await ctx.sleep(12_000); // a second copy would come with what is owed, 10 s after a join
      assert.equal(await countOf(a, GIFT), gifts + 1, `${GIFT} in the pack (${gifts} before the gift)`);
    });
    if (strong && !went) v.skip(1120, 'the page was not reloaded after the brew');
    else if (strong) await v.beat([1120], `the ${STRONG.potion} potion after the reload`, async () => assert.equal(await named(a, STRONG.potion), strong, 'the strong potion is gone'));

    // --- 1890. Good only when both halves are: whatever stops it in between leaves it not judged.
    const loot = async (id) => {
      const moved = () => a.logMatches(/\[mp\] mpTestLoot: /), n = moved().length;
      await a.cmd(`loot:${BASKET}:${id}`);
      for (const by = Date.now() + STEP; moved().length === n;) { assert.ok(Date.now() < by, `loot:${BASKET}:${id} was never answered`); await ctx.sleep(500); }
      const k = Number(/moved (\d+) x/.exec(moved().at(-1))?.[1] ?? 0);
      assert.ok(k > 0, `no ${id} in ${BASKET}: ${moved().at(-1)}`);
      return k;
    };
    if (!EXTRA.includes(1890)) try {
      seam(ctx, a, `things out of ${BASKET} by the loot: hook, which opens it and moves them as the window does`);
      const last = TAKES.at(-1), some = TAKES.slice(0, -1);
      assert.equal(await countOf(a, last), 0, `A has a ${last} already`);
      await a.eval(`(${firstWord})(window, ${JSON.stringify(some)})`);
      let k = 0;
      for (const [i, id] of some.entries()) { k = await loot(id); await ctx.sleep(2_000 + 70 * i); }
      await ctx.sleep(6_000);
      const first = JSON.parse(await a.eval('JSON.stringify(window.__s2022first)')), told = some.filter((id) => first[id]);
      ctx.log(`the first word about each: ${JSON.stringify(first)}`);
      ctx.log(`the first messages (ms): ${await a.eval('JSON.stringify((window.__s2022times||[]).slice(0, 16))')}`);
      const early = told.filter((id) => first[id] !== 'ContainerOpRequest');
      if (early.length) v.fail(1890, `the gain was told before the take: ${early.map((id) => `${id} (${first[id]})`).join(', ')}`);
      assert.equal(told.length, some.length, `nothing was said about ${some.filter((id) => !first[id]).join(', ')}`);
      assert.equal(await countOf(a, some.at(-1)), k, `the server does not leave ${some.at(-1)} with A, line or no line`);
      let n = 0;
      await cut(`sessionStorage.setItem('s2022', '{"after":1500}'); (${deadLineAt})(window, 'ContainerOpRequest', 1500)`,
        async () => { n = await loot(last); }, 'ContainerOpRequest');
      const now = await countOf(a, last);
      ctx.log(`${last}: ${n} taken before the reload, ${now} in the pack after it`);
      if (now > n) v.fail(1890, `${last}: ${n} taken, ${now} in the pack after the reload`);
      else if (now === n) v.ok(1890, `${told.length} takes told before their gains, and ${last} is there once`);
      else {
        const again = await loot(last).catch(() => 0);
        if (now + again === n) v.ok(1890, `${told.length} takes told before their gains, and ${last} is still in the basket`); else v.fail(1890, `${last}: neither in the pack nor in the basket (${now} and ${again} of ${n})`);
      }
    } catch (e) { v.skip(1890, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }

    // --- 2168, 1542, 2164. All three or none: they came with one branch.
    const deaf = [2168, 1542, 2164, 1559];
    if (!deaf.some((n) => EXTRA.includes(n))) try {
      seam(ctx, a, `a ${KEEP}, two gifts by staff, a line's AddItem through ${SPEAKER}, and a page that hears nothing any more`);
      await give(ctx, a, KEEP);
      await give(ctx, a, SAME);
      await loot(OPENER);
      await ctx.sleep(6_000); // the server has the pack
      const had = { [TWICE]: await countOf(a, TWICE), [GIFT]: await countOf(a, GIFT) }, token = await ownerToken(ctx), gift = (id) => staffCommand(ctx, token, `/give ${acctName(ctx, 'brew')} ${id} 1 s2022 a gift nobody hears of`);
      assert.equal(await countOf(a, KEEP), 1);
      const lying = async () => Object.values(JSON.parse(await a.eval('window.omw.state.netObjects||"{}"'))).filter((id) => String(id).toLowerCase() === SAME).length;
      const ring = { pack: await countOf(a, SAME), ground: await lying() };
      assert.deepEqual(ring, { pack: 1, ground: 0 }, `${SAME} at the start`);
      await a.cmd(`drop:${SAME}`);
      await a.cmd(`mwscript:${SPEAKER}:Player->AddItem "${SAME}" 1`);
      await ctx.sleep(6_000); // both are told and answered
      ctx.log(`${SAME} before the reload: ${await countOf(a, SAME)} in the pack, ${await lying()} on the ground`);
      let ms = 0, wrong;
      await cut(`sessionStorage.setItem('s2022', '{"after":0}'); 1`, async () => {
        // Whatever goes wrong, the page is loaded again: a deaf one is of no use to what comes after.
        try {
          const line = await a.eval(`(${deafLine})(window, 's2022said')`);
          assert.equal(line, 'ok', line);
          const taken = loot(TWICE); // the hook moves it 1.5 s from now
          taken.catch(() => {});
          await ctx.sleep(500);
          const t0 = Date.now();
          for (const r of await Promise.all([gift(TWICE), gift(GIFT)])) assert.equal(r.ok, true, `a gift was refused: ${JSON.stringify(r)}`);
          await a.cmd(`drop:${KEEP}`);
          await a.cmd(`mwscript:${SPEAKER}:Player->AddItem "${GIFT}" 1`);
          await taken;
          await ctx.sleep(2_300); // a change of the pack is told within two seconds
          ms = Date.now() - t0;
        } catch (e) { wrong = e; }
        await a.eval("setTimeout(() => { window.__omwAllowLeave = true; location.reload(); }, 50); 1");
      }, 'last word');
      if (wrong) throw wrong;
      const why = deafSaid(JSON.parse(await a.eval("sessionStorage.getItem('s2022said')")), ms), refused = srvEvents(ctx, 'world.bound_drop_refused').length;
      if (!refused) why[2168] ||= 'the server refused no drop';
      const now = { [KEEP]: await countUntil(ctx, a, KEEP, (n) => n > 0, STEP) };
      for (const id of [TWICE, GIFT]) now[id] = await countUntil(ctx, a, id, (n) => n >= had[id] + 2, STEP);
      ctx.log(`the page left ${ms} ms after the gifts; had ${JSON.stringify(had)}, now ${JSON.stringify(now)}`);
      const judge = (n, is, want, what) => { if (why[n]) v.skip(n, why[n]); else if (is === want) v.ok(n, `${is} ${what}`); else v.fail(n, `${is} ${what}, not ${want}`); };
      judge(2168, now[KEEP], 1, `${KEEP} in the pack after a refusal nobody heard`);
      judge(1542, now[TWICE] - had[TWICE], 2, `${TWICE} more: one out of the basket, one given`);
      judge(2164, now[GIFT] - had[GIFT], 2, `${GIFT} more: one from the conversation, one given`);
      const down = await lying();
      if (!down) why[1559] = `no ${SAME} on the ground: it was never laid down, or picked up by the count`;
      judge(1559, await countOf(a, SAME), 1, `${SAME} in the pack, ${down} on the ground`);
    } catch (e) { for (const n of deaf) v.skip(n, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }

    // --- 2522. Whatever becomes of it, A is brought back: 914 needs the speaker.
    if (!EXTRA.includes(2522)) try {
      const home = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
      let said = { skip: 'never tried' };
      for (let i = 0; i < 2 && said.skip; i++) {
        await moveNear(ctx, a, SPEAKER);
        seam(ctx, a, `taken to "${AWAY.cell}" by PositionCell right after the click on ${SPEAKER}`);
        await a.eval(`(${watchTalk})(window)`);
        await a.cmd(`bot:talk:${SPEAKER}`);
        for (const by = Date.now() + 2_000; Date.now() < by && !await a.eval('window.__s2022talk.asked');) await ctx.sleep(20);
        await a.eval('window.__s2022talk.ordered = Math.round(performance.now()); 1');
        await a.cmd(`mwscript:${SPEAKER}:Player->PositionCell ${AWAY.at.x} ${AWAY.at.y} ${AWAY.at.z} 0 "${AWAY.cell}"`);
        await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(AWAY.cell.toLowerCase())}`, 60_000, `A is in "${AWAY.cell}"`);
        await ctx.sleep(8_000);
        const t = JSON.parse(await a.eval('JSON.stringify(window.__s2022talk)'));
        said = talkSaid(t);
        ctx.log(`the talk and the move: ${JSON.stringify(t)}`);
        await bot(a, 'close', { allowFail: true });
        await ctx.sleep(15_000); // the bot gives its talk up after 20 s
        await jump(ctx, a, AWAY.back, CELL, home, 'back to the speaker');
        await a.waitFor(standingExpr(SPEAKER), 60_000, `A sees ${SPEAKER} again`);
      }
      if (said.fail) v.fail(2522, said.fail); else if (said.skip) v.skip(2522, said.skip); else v.ok(2522, 'the click was dropped with the move');
    } catch (e) { v.skip(2522, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }

    // --- 2210.
    const wrong = telemetryWrong(shipped(), acctName(ctx, 'brew'));
    if (wrong.skip) v.skip(2210, wrong.skip); else if (wrong) v.fail(2210, wrong); else v.ok(2210);

    // --- 914.
    const box = await (async () => {
      await talkTo(ctx, a, SPEAKER);
      await bot(a, 'persuade');
      seam(ctx, a, `blows of 1000 at ${SPEAKER} through the sim peer, for the friend who kills the speaker`);
      const seen = () => a.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SPEAKER)}]||null)`)
        .then((j) => { const p = JSON.parse(j); return p ? `health ${p.hp}, dead ${p.dead}` : 'not in the probe'; });
      const before = await seen();
      // Not dead: with its health unchanged the blow did not land under the open window, which says nothing about 914.
      // The first blow makes A's own copy of him and left it 1 health (60271e3a, 12-23): up to three, and 2507 is about the first.
      try {
        for (let i = 0; i < 3 && !await a.eval(deadOrGoneExpr(SPEAKER)); i++) {
          await a.cmd(`hitn:${SPEAKER}:1000`);
          await a.waitFor(deadOrGoneExpr(SPEAKER), 10_000, 'the speaker is dead').catch(() => {});
          if (i > 0 || EXTRA.includes(2507)) continue;
          const now = await seen();
          if (await a.eval(deadOrGoneExpr(SPEAKER))) v.ok(2507, `dead of the first blow (${before})`);
          else if (now === before) v.skip(2507, `the first blow did not reach him: ${now}`); else v.fail(2507, `the first blow left him standing: ${before}, then ${now}`);
        }
        assert.ok(await a.eval(deadOrGoneExpr(SPEAKER)), 'the speaker did not die of three blows');
      } finally {
        ctx.log(`${SPEAKER} before the blow: ${before}; after: ${await seen().catch(() => 'no answer')}`);
      }
      try { await a.waitFor('String(window.omw.state.uiMode||"none") === "none"', STEP, 'the conversation closed'); } catch {
        // A window that stays up over a dead speaker is what 914 is about: a fault, not "not judged".
        v.fail(914, `${STEP / 1000} s after the speaker's death ${await a.eval('String(window.omw.state.uiMode||"none")')} is still open, the Persuasion box ${(await bot(a, 'question').catch(() => ({}))).question ? 'up' : 'not up'}`);
        await a.screenshot(new URL('../harness-out/s2022-914-still-open.png', import.meta.url).pathname).catch(() => {});
        return false;
      }
      return true;
    })().catch((e) => { v.skip(914, String(e?.message ?? e).split('\n')[0].slice(0, 300)); return false; });
    if (box) await v.beat([914], 'after the speaker died', async () => assert.equal((await bot(a, 'question')).question, false, 'the Persuasion box is still up'));
    noLuaErrors(a);
  });
}
