// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2037: THE SERVER DIES IN THE MIDDLE OF A CHANGE, AND THE CLAN'S CATTLE HOLD STILL (OT3-2375). One player, one verdict
// line for each finding (_verdicts.mjs). About 7 minutes, two boots and a server restart included.
//
//   1261 Vampire_Aundae_PC runs. The page tells PCVampire and VampClan, and the spells a few frames later. Here the link dies
//        between the two, then the server is killed (SIGKILL, not a clean stop) and the page is closed. The server is back,
//        nobody has logged in, and its record already has the clan's six powers and their points; a new browser then logs in
//        and has them, once.
//        Old build: the record says "vampire" and has none of the powers. (A build with finding 1260 mends that at the login,
//        which is why the record is read before it, and why a repair at the login fails the finding.)
//        PROOF OF THE CUT: the socket's send() is wrapped, passes everything up to the second of the two globals and drops
//        the rest (s2036's muted WebSocket, by event name). The server acknowledges an event only when the record that has
//        it is on the disk, and the page keeps what is not acknowledged in localStorage. So the cut was right when that list
//        has PlayerSpellbook and neither global. Otherwise NOT JUDGED. The server logs no line for an arriving spellbook.
//   1262 In Ashmelech A strikes one of the cattle at VA_VampHunter 90, not entitled: it runs (cattleScript: flee 100). At 100,
//        entitled, A strikes another one, and once more, and walks away: it stays where it is, give or take its own stroll.
//        Old build: it runs at the first blow, or the second blow starts the fight again and it comes after A.
//        The first of the two is the yardstick: if that one does not run, 1262 is NOT JUDGED.
//        Judged 4 s after the first blow: the order takes a trip to the server and the cattle may take a step before it.
//
// SEAMS (logged): the bite and the three days of the disease (s728's), VA_VampHunter 90 and 100 by quest:, the trips by
// PositionCell, toughen, health kept up, the blows (2 points) by hitnet: / hitn: through the peer's holder.
// NOT PLAYED: a clean stop of the server and a new sim peer in the same moment (changecutshort1261.test.ts: both were right
// before the fix), the cure and Corprus, clans Berne and Quarra, script classes off.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, and a SERVER AND PEER WITH a49793c20 (finding 1262), which is
// NOT in the build fa9f1157; 1261 (ee8b26801) is. Pinned by server/test/s2037plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { keepFull, maxHp } from './_bm2.mjs';
import { STEP, globalOf, hasExpr, joinFresh, toughen } from './_journey.mjs';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, probeAll, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { noLuaErrors, storedGlobal, storedSpells, storedStage, storedUntil } from './_solstheim.mjs';
import { MARK, MARKS, jump, seam, stageByHook } from './_trib.mjs';
import { CLANS, SHOP_CELL, turnInto } from './_vampclan.mjs';
import { verdicts } from './_verdicts.mjs';
import { CATTLE, HEAD_AT, LAIR, LIST, QUEST, VIA } from './s1751-clan-war-count-and-cattle.mjs';
import { ABILITIES, POINTS, TURN } from './s2104-reload-in-the-middle-of-a-change.mjs';

export { ABILITIES, CATTLE, HEAD_AT, LAIR, LIST, POINTS, QUEST, TURN, VIA };
export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const CLAIMS = {
  1261: 'a server that dies between the change and its spells leaves a whole vampire',
  1262: "the clan's cattle hold still for the vampire who may feed on them",
};
export const NOT_YET = 90, MAY = 100, BLOW = 2;
/** Where the list in_vamp_cattle_aun stands in Ashmelech; its people stroll 128 u around their place. */
export const PLACES = [[3456, 5760, 4000], [2049, 5015, 3994], [3374, 4243, 2981], [4443, 5440, 3861], [4089, 4347, 3868], [3099, 3836, 3996]].map(([x, y, z]) => ({ x, y, z }));
export const STROLL = 128, STILL = 320, RAN = 450, AWAY = 600;
const TAG = 'cut';
/** What the change tells first, and what it tells after that. */
export const FIRST = ['pcvampire', 'vampclan'], REST = ['PlayerSpellbook', 'PlayerAttributes', 'PlayerSkills'];

/** Runs in the page. Event frames (NetManager::sendEvent): u16 type, u32 seq, u8 length, name, body with plain strings.
 *  Passes everything until both globals of FIRST went out, then nothing. */
export function installCut(w, first, rest) {
  const cut = w.__s2037 = { told: [], early: [], held: [], on: false };
  const send = w.WebSocket.prototype.send;
  w.WebSocket.prototype.send = function (d) {
    let name = '', text = '';
    if (typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      for (let i = 0; i < u.length && i < 4096; i++) text += String.fromCharCode(u[i]);
      if (u.length > 7) name = text.slice(7, 7 + u[6]);
    }
    if (cut.on) { cut.held.push(name); return undefined; }
    if (rest.includes(name)) cut.early.push(name);
    const r = send.call(this, d);
    if (name === 'GlobalVarUpdate') for (const g of first) if (text.toLowerCase().includes(g) && !cut.told.includes(g)) cut.told.push(g);
    cut.on = first.every((g) => cut.told.includes(g));
    return r;
  };
  return 1;
}
/** Runs in the page: what the server has not acknowledged, as "<event>" or "<event>:<global>". */
export function unacknowledged(w) {
  const out = [];
  for (let i = 0; i < w.localStorage.length; i++) {
    const k = w.localStorage.key(i);
    if (!k.startsWith('omwmp:outbox:')) continue;
    for (const e of JSON.parse(w.localStorage.getItem(k) || '{}').entries || []) out.push(e.name === 'GlobalVarUpdate' ? `${e.name}:${String(e.body.name).toLowerCase()}` : e.name);
  }
  return out;
}

const numbersOf = (d) => Object.fromEntries(Object.entries(POINTS).flatMap(([map, of]) => Object.keys(of).map((id) => [id, Number(d?.stats?.[map]?.[id])])));
const plus = (n) => Object.fromEntries(Object.entries(n).map(([id, v]) => [id, v + (POINTS.attributes[id] ?? POINTS.skills[id])]));
/** What `d` lacks of a whole vampire of the clan with the numbers `want`; '' = nothing. */
export function lacks(d, want) {
  const out = ABILITIES.filter((s) => storedSpells(d).filter((x) => x === s).length !== 1).map((s) => `"${s}" is there ${storedSpells(d).filter((x) => x === s).length}x`);
  const got = numbersOf(d);
  for (const id of Object.keys(want)) if (got[id] !== want[id]) out.push(`${id} ${got[id]}, not ${want[id]}`);
  return out.join('; ');
}
const skillOf = async (ctx, c, id) => { await c.cmd(`skillof:${id}`); await ctx.sleep(800); return Number(await c.eval('window.omw.state.skillOf')); };
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (p.z ?? 0) - (q.z ?? 0));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), boot = { ...BOOT, startCell: SHOP_CELL.name };
  const skipOn = (n, what) => (e) => { v.skip(n, `${what}: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); return null; };
  let a, stop = null;

  await v.play(async () => {
    try {
      await v.need('A in the tradehouse', async () => {
        a = await ctx.launchClient(TAG, '', boot);
        await a.waitFor('String(window.omw.state.baselineReady||"") === "1" && window.omw.state.journalSynced === "true"', 300_000, 'A settled');
        await a.cmd(`gvar:${MARK}:${MARKS.a}`);
        await a.waitFor(hasExpr('globalVars', MARK, MARKS.a), STEP, 'A: marker global set');
        await a.waitFor(standingExpr('arrille'), 180_000, 'A sees Arrille');
      });

      // --- 1261. The link dies between the globals and the spells, then the server does.
      let gone = false; // this page is dead to the server
      const middle = await (async () => {
        await ctx.sleep(20_000); // the server only notes PCVampire in the first 15 s after a login
        const want = plus(numbersOf(await storedUntil(ctx, MARKS.a, (d) => Object.values(numbersOf(d)).every(Number.isFinite), 60_000)));
        assert.ok(Object.values(want).every(Number.isFinite), `the record has no full set of numbers: ${JSON.stringify(want)}`);
        const skill = await skillOf(ctx, a, 'destruction');
        await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything from before');
        seam(ctx, a, `StartScript ${TURN} (the bite and the three days are s728's), on a link that dies behind the second global`);
        await a.eval(`(${installCut})(window, ${JSON.stringify(FIRST)}, ${JSON.stringify(REST)})`);
        gone = true;
        await a.cmd(`mwscript:arrille:StartScript ${TURN}`);
        await a.waitFor('window.__s2037.on && window.__s2037.held.includes("PlayerSpellbook")', STEP, 'the page told both globals and then tried to tell the spells');
        let left = [];
        for (const by = Date.now() + 20_000; Date.now() < by; await ctx.sleep(500)) {
          left = JSON.parse(await a.eval(`JSON.stringify((${unacknowledged})(window))`));
          if (!FIRST.some((g) => left.includes(`GlobalVarUpdate:${g}`))) break;
        }
        const seen = JSON.parse(await a.eval('JSON.stringify(window.__s2037)'));
        ctx.log(`the cut: told ${seen.told.join(', ')}; before it ${seen.early.join(', ') || 'none of the rest'}; held back ${[...new Set(seen.held)].join(', ')}; not acknowledged ${left.join(', ')}`);
        assert.deepEqual(seen.early, [], 'part of the rest went out before the globals');
        assert.ok(!FIRST.some((g) => left.includes(`GlobalVarUpdate:${g}`)), `the server never acknowledged the globals (${left.join(', ')})`);
        assert.ok(left.includes('PlayerSpellbook'), `the spells are not among what the server has not acknowledged (${left.join(', ')})`);
        noLuaErrors(a);
        ctx.log('SIGKILL to the server; the page is closed while it is down');
        const up = ctx.serverRestart({ crash: true, downMs: 6_000 });
        await ctx.sleep(1_500);
        await a.close();
        await up;
        const d = await storedUntil(ctx, MARKS.a, () => true, STEP);
        assert.deepEqual([storedGlobal(d, 'pcvampire'), storedGlobal(d, 'vampclan')], [1, CLANS.aundae], 'the globals the server acknowledged are not in its record');
        return { want, skill, d };
      })().catch(skipOn(1261, 'the moment between the two messages'));
      if (middle) await v.beat([1261], "the dead server's record, before anybody logs in", () => {
        const missing = lacks(middle.d, middle.want);
        assert.equal(missing, '', `PCVampire 1 is in the record, but ${missing}`);
      });
      if (gone) {
        await a.close();
        a = await v.need('A is back in a new browser', () => joinFresh(ctx, TAG, boot));
        await v.need('A sees Arrille again', () => a.waitFor(standingExpr('arrille'), 300_000, 'the new sim peer has the tradehouse'));
      }
      if (middle) await v.beat([1261], 'after the login', async () => {
        await ctx.sleep(12_000); // the page has told its own book and numbers by now
        const d = await storedUntil(ctx, MARKS.a, (x) => lacks(x, middle.want) === '', 15_000);
        assert.deepEqual([await globalOf(a, 'pcvampire'), await globalOf(a, 'vampclan')].map(Number), [1, CLANS.aundae], 'the page does not have a vampire of the clan');
        assert.equal(lacks(d, middle.want), '', 'the record after the login');
        assert.equal(await skillOf(ctx, a, 'destruction'), middle.skill + POINTS.skills.destruction, "the page's destruction");
        const mended = srvEvents(ctx, 'players.stuck_repair', 1e9).filter((e) => JSON.stringify(e.repairs ?? '').includes('vampire'));
        assert.equal(mended.length, 0, `the login had to repair the record: ${JSON.stringify(mended)}`);
      });

      // --- 1262. The cattle of Ashmelech.
      await v.need('A is a vampire of the clan, in its lair', async () => {
        if (Number(await globalOf(a, 'pcvampire')) !== 1) await turnInto('aundae')(ctx, a);
        maxHp[a.name] = await toughen(ctx, a, 4);
        stop = keepFull(ctx, a);
        await stageByHook(ctx, a, QUEST, NOT_YET, "the hunter's own part of the quest is not played here");
        await jump(ctx, a, SHOP_CELL.via, LAIR, HEAD_AT, 'the way to the lair is not played');
      });
      const place = (p) => PLACES.find((q) => flat(p, q) < STILL);
      /** The cattle standing in their places: one of each record, those with no double first. */
      const herd = async () => Object.entries(await probeAll(a)).filter(([rec, r]) => CATTLE.includes(rec) && !r.dead && r.hp > 4 * BLOW && place(r))
        .sort(([, r], [, q]) => (r.n ?? 1) - (q.n ?? 1)).map(([rec, r]) => ({ rec, id: r.id, net: r.net, home: place(r) }));
      /** This very one, or null while the page's row of its record is another's. */
      const look = async (cow) => { const r = (await probeAll(a))[cow.rec]; return r && r.id === cow.id ? r : null; };
      const beside = async (at, why) => { await jump(ctx, a, VIA, LAIR, { ...at, z: at.z + 10 }, why); };
      const strike = async (cow) => {
        const was = await look(cow);
        assert.ok(was && !was.dead, `${cow.rec} is not in sight`);
        await a.cmd(cow.net ? `hitnet:${cow.net}:${BLOW}` : `hitn:${cow.rec}:${BLOW}`);
        for (const by = Date.now() + 10_000; Date.now() < by; await ctx.sleep(250)) { const r = await look(cow); if (r && r.hp < was.hp) return was; }
        throw new Error(`the blow on ${cow.rec} never landed (${was.hp} hp)`);
      };
      /** How far from `from` it gets in `ms`. */
      const strays = async (cow, from, ms) => {
        let far = 0, n = 0;
        for (const by = Date.now() + ms; Date.now() < by; await ctx.sleep(500)) {
          const r = await look(cow);
          if (r) { assert.ok(!r.dead, `${cow.rec} died of ${BLOW}-point blows`); n++; far = Math.max(far, flat(r, from)); }
        }
        assert.ok(n >= ms / 1_500, `${cow.rec} was seen only ${n} times in ${ms / 1000} s`);
        return Math.round(far);
      };
      const ready = await (async () => {
        let cows = [];
        for (const by = Date.now() + 90_000; Date.now() < by && cows.length < 2; await ctx.sleep(2_000)) cows = await herd();
        assert.ok(cows.length >= 2, `fewer than two of the cattle stand in their places (${cows.map((c) => c.rec).join(', ')})`);
        const wild = cows[0];
        await beside(wild.home, 'to one of the cattle');
        const ran = await strays(wild, await strike(wild), 12_000);
        ctx.log(`at ${QUEST} ${NOT_YET} ${wild.rec} got ${ran} u away in 12 s`);
        await a.cmd('bounty:0');
        assert.ok(ran > RAN, `at ${QUEST} ${NOT_YET} the struck one got only ${ran} u away: standing still would prove nothing`);
        await stageByHook(ctx, a, QUEST, MAY, "Dhaunayne's reward is s1751's");
        const d = await storedUntil(ctx, MARKS.a, (x) => storedStage(x, QUEST) === MAY, 20_000);
        assert.equal(storedStage(d, QUEST), MAY, 'the server has the right to feed');
        const tame = (await herd()).find((c) => c.id !== wild.id && c.rec !== wild.rec);
        assert.ok(tame, 'no second one stands in its place');
        const back = PLACES.filter((p) => flat(p, tame.home) > AWAY && Math.abs(p.z - tame.home.z) < 200).sort((p, q) => flat(p, tame.home) - flat(q, tame.home))[0];
        assert.ok(back, `nowhere to step back to from ${JSON.stringify(tame.home)}`);
        await beside(tame.home, 'to another one');
        await strike(tame);
        await ctx.sleep(4_000); // the order's trip to the server and back to the peer
        return { tame, back, from: await strike(tame) };
      })().catch(skipOn(1262, 'the cattle'));
      if (ready) await v.beat([1262], 'struck twice by the vampire who may feed', async () => {
        const near = await strays(ready.tame, ready.from, 6_000);
        await beside(ready.back, 'A walks away');
        const after = await strays(ready.tame, ready.from, 12_000);
        ctx.log(`at ${QUEST} ${MAY} ${ready.tame.rec} got ${near} u away beside A and ${after} u once A had left (server: ${srvEvents(ctx, 'world.cattle_submits', 1e9).length} order(s))`);
        assert.ok(near <= STILL, `struck, it got ${near} u away from the vampire who may feed`);
        assert.ok(after <= STILL, `it left its place (${after} u) after the vampire who may feed`);
      });
      noLuaErrors(a);
    } finally { await stop?.(); }
  });
  ctx.log('PASS: a whole vampire out of a dead server, and cattle that hold still for them');
}
