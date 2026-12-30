// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2228: ONE FIGHTS, THE OTHER WATCHES: BOTH SEE AND HEAR WHAT THE SIMULATOR DECIDED (findings 1977 to 1979, 2100 to 2102).
// Two strangers. A fights, B stands beside and never strikes. About six minutes.
//   1. Seyda Neen: what the three Imperial guards and everybody else wear (the guards' helmet, shield and weapon come out of random lists).
//   2. The cave Sanabi: Dredyni Salvani (a random blade, light armour) with a sword, then with bare hands; Sulen Sarandus, who always has a longsword and a steel shield.
//   3. Seyda Neen again: an Imperial guard. Last, because it makes a criminal of A.
// A VERDICT LINE FOR EACH, out of the lines both pages write in a test build ("blow told", "blow shown", "block told", "gear on"):
//   1977  a fall in the simulator's report: the enemy lies on both screens 0.4 s later
//   1978  a block in the report: the shield is up and rings on both pages
//   1979  a bare-handed blow that landed (`pn`) is heard on both pages; fatigue that fell for another reason is not
//   2100  the armour a blow met (`arm`) rings on both pages beside the wound
//   2101  a landed blow's report did not wait for the quarter of a second between two: some come within 150 ms of the last one
//         (counted only where a report came in the half second before: the pause between two blows is no wait)
//   2102  everybody wears on both screens what the simulator named, and somebody had to be given it
// FAIL only when the report is there and a page does not show it, or one page never got what the other got. Dice that did not fall: NOT
// JUDGED, with the number of blows. So is a page on which not even a wound is heard (no sound there at all).
// SEAMS (logged): toughen (sethpbase:), setskill:, PositionCell for the ways, bounty: before the guard (over 5000: the guard speaks, then attacks),
// and orders to the enemies by a client-class script (mwscriptas:): Agility 0 (a landed blow throws them down every second time), Block 100
// for the shield bearer (his best chance is one in two), much Health, and their weapon skills to 0, so that A and B live.
// PICTURES, FOR SOMEBODY TO LOOK AT (harness-out/s2228, one for each finding, from B's page as the line comes; the fight does not wait
// for them and they have no verdict): a shield is up for a moment only, so that one may come too late.
// NOT SEEN HERE: whether it LOOKS right (no picture is judged), a shield raised by a page's own dice, a friend's armour, a private copy.
// RETAIL DATA, the managed peer, real tables, script classes, TEST_HOOKS, an engine with the "blow told" lines.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { scriptMove } from './_contract.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { closeAll } from './_dialogue.mjs';
import { toughen } from './_journey.mjs';
import { BOOT, RETAIL, ROOT, SCRIPT_CLASSES_RULES, rowOf, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000; // the gate waits behind it
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;

export const CLAIMS = {
  1977: 'an enemy thrown down lies on both screens',
  1978: 'a block is seen and heard on both pages',
  1979: 'a bare-handed blow that landed is heard on both pages, and nothing else sounds like one',
  2100: 'a blow rings on the armour it met, on both pages',
  2101: 'a landed blow is told at once',
  2102: 'everybody wears the same on both screens and on the simulator',
};
export const GUARD = 'imperial guard', BANDIT = 'dredyni salvani', SHIELD = 'sulen sarandus', ORDER_SCRIPT = 'matchmakefons';
export const CAVE = 'Sanabi';
/** Points of the cave's own path grid: A about 160 u from the bandit, B 270 from A. */
export const AT = { a: { x: 1584, y: -1956, z: 312 }, b: { x: 1849, y: -2048, z: 357 } };
/** Beside the shield bearer. Not Golar Omoran near the bandit (r-s2228b): his sword comes out of a list with two-handed ones, and nobody blocks with those. */
export const AT_SHIELD = { a: { x: 591, y: 1133, z: 138 }, b: { x: 911, y: 1041, z: 144 } };
export const TOWN = { x: -11290, y: -70635, z: 300 }; // between two of the guards' posts (s2133)
export const FIGHT_MS = { bandit: 55_000, hands: 35_000, shield: 50_000, guard: 35_000 };
const OUT = process.env.S2228_OUT || join(ROOT, 'wasm-build', 'harness-out', 's2228');
const WEAK = ['SetLongBlade 0', 'SetShortBlade 0', 'SetAxe 0', 'SetBluntWeapon 0', 'SetSpear 0', 'SetHandToHand 0'];
// A thousand short of full, the fatigue climbs all through the fight, so reports keep coming between the blows (2101 needs one just before).
// The shield bearer keeps a little of his blade: at 0 he puts the sword away and boxes, and nobody blocks with bare hands (r-s2228c: 29 blows, no block).
export const ORDERS = {
  [BANDIT]: ['SetHealth 3000', 'SetFatigue 3000', 'ModCurrentFatigue -1000', 'SetAgility 0', ...WEAK],
  [SHIELD]: ['SetHealth 3000', 'SetFatigue 3000', 'ModCurrentFatigue -1000', 'SetBlock 100', 'SetLongBlade 5', ...WEAK.slice(1)],
  [GUARD]: ['SetHealth 3000', 'SetFatigue 3000', 'ModCurrentFatigue -1000', 'SetAgility 0', ...WEAK],
};

// ------------------------------------------------------------------ the pages' lines
const TOLD = /\[mp\] blow told "([^"]+)" (\S+) hp=(\S+) ft=(\S+) drop=(\w+) kd=(\w+) pn=(\w+) arm=(\S+) gap=(\S+) \| wound=(\d) ring=(\d) thud=(\d) quiet=(\d+)/;
const SHOWN = /\[mp\] blow shown "([^"]+)" (\S+) (fall|block) floored=(\w+) legs=(\S*) left=(\S*)/;
const BLOCK = /\[mp\] block told "([^"]+)" (\S+) snd=(\S+) \| ring=(\d)/;
const GEAR = /\[mp\] gear on "([^"]+)" (\S+) want=(\S*) has=(\S*)/;
const GIVEN = /\[mp\] gear given "([^"]+)" (\S+) (\S+)/;
export const LINES = /\[mp\] (blow (told|shown)|block told|gear (on|given)) /;
const slots = (s) => Object.fromEntries(String(s).split(',').filter(Boolean).map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]));

export function parse(lines) {
  const out = { told: [], shown: [], blocks: [], gear: {}, given: [] };
  for (const l of lines) {
    let m;
    if ((m = TOLD.exec(l))) {
      out.told.push({ rec: m[1], id: m[2], key: `${m[2]}|${m[3]}|${m[4]}`, drop: m[5] === 'true', kd: m[6] === 'true', pn: m[7] === 'true', arm: m[8] === 'nil' ? null : m[8],
        gap: m[9] === 'none' ? null : Number(m[9]), wound: m[10] === '1', ring: m[11] === '1', thud: m[12] === '1', quiet: Number(m[13]) });
    } else if ((m = SHOWN.exec(l))) out.shown.push({ rec: m[1], id: m[2], what: m[3], floored: m[4] === 'true', legs: m[5], left: m[6] });
    else if ((m = BLOCK.exec(l))) out.blocks.push({ rec: m[1], id: m[2], snd: m[3], ring: m[4] === '1' });
    else if ((m = GEAR.exec(l))) out.gear[m[2]] = { rec: m[1], want: slots(m[3]), has: slots(m[4]) }; // the last one counts
    else if ((m = GIVEN.exec(l))) out.given.push({ rec: m[1], id: m[2], piece: m[3] });
  }
  return out;
}

/** Which finding's picture a line of B's page asks for: the fall once the body lies (0.4 s after its report), the rest at once. */
export function pictureOf(line) {
  let m = SHOWN.exec(line);
  if (m) return m[3] === 'fall' ? 1977 : null;
  if (BLOCK.test(line)) return 1978;
  if (!(m = TOLD.exec(line))) return null;
  return m[7] === 'true' ? 1979 : m[8] !== 'nil' ? 2100 : m[5] === 'true' && m[6] !== 'true' ? 2101 : null;
}

/** One in five may be lost to a slow frame; of fewer than five none. */
export const nearlyAll = (n, of) => of - n <= Math.floor(of / 5);
/** At least three wounds, and not one of them heard: this page has no sound, and nothing about sounds can be said. */
export const deaf = (p) => { const w = p.told.filter((t) => t.drop); return w.length >= 3 && !w.some((t) => t.wound); };

/** `seen` of `told` on each page, and that both pages were told about as many. */
function both(pages, what, count) {
  const n = Object.entries(pages).map(([name, p]) => ({ name, ...count(p) }));
  const most = Math.max(...n.map((x) => x.told)), said = n.map((x) => `${x.name} ${x.seen} of ${x.told}`).join(', ');
  if (most === 0) return ['skip', `${what}: none in the simulator's reports`];
  for (const x of n) if (!nearlyAll(x.told, most)) return ['bad', `${what}: ${x.name}'s page was told ${x.told} of ${most}`];
  for (const x of n) if (!nearlyAll(x.seen, x.told)) return ['bad', `${what}: told, but not shown (${said})`];
  return ['ok', `${what}: ${said}`];
}

export function judge(n, pages) {
  const all = Object.values(pages), blows = Math.max(...all.map((p) => p.told.length + p.blocks.length));
  const mute = Object.entries(pages).filter(([, p]) => deaf(p)).map(([name]) => name);
  const quietPage = () => ['skip', `no sound at all on ${mute.join(' and ')}'s page, not even of a wound`];
  const tell = ([how, why]) => [how, how === 'skip' ? `${why} (${blows} blows)` : why];
  switch (Number(n)) {
    case 1977: return tell(both(pages, 'falls', (p) => ({ told: p.told.filter((t) => t.kd).length,
      seen: p.shown.filter((s) => s.what === 'fall' && s.floored && /knock/.test(s.legs)).length })));
    case 1978: {
      const up = both(pages, 'shields raised', (p) => ({ told: p.blocks.length, seen: p.shown.filter((s) => s.what === 'block' && s.left === 'shield').length }));
      if (up[0] !== 'ok') return tell(up);
      return mute.length ? quietPage() : both(pages, 'blocks heard', (p) => ({ told: p.blocks.length, seen: p.blocks.filter((b) => b.ring).length }));
    }
    case 1979: {
      if (mute.length) return quietPage();
      for (const [name, p] of Object.entries(pages)) {
        const last = {}; // the sound of the punch before may still be there
        for (const t of p.told) {
          if (t.thud && !t.pn && !last[t.id]) return ['bad', `${name} heard a punch land on ${t.rec}, and the simulator told of none`];
          last[t.id] = t.pn || t.thud;
        }
      }
      const r = both(pages, 'punches heard', (p) => { const w = p.told.filter((t) => t.pn && !t.drop); return { told: w.length, seen: w.filter((t) => t.thud).length }; });
      const quiet = Math.min(...all.map((p) => Math.max(0, ...p.told.map((t) => t.quiet))));
      if (r[0] === 'ok' && quiet < 3) return ['skip', `${r[1]}, but the enemies' fatigue fell only ${quiet} times for another reason`];
      return r[0] === 'ok' ? ['ok', `${r[1]}; ${quiet} other falls of the fatigue were silent`] : tell(r);
    }
    case 2100: return mute.length ? quietPage() : tell(both(pages, 'armour heard', (p) => { const w = p.told.filter((t) => t.arm && t.drop); return { told: w.length, seen: w.filter((t) => t.ring).length }; }));
    case 2101: {
      // Only a blow with a report shortly before it says anything: a gap of a second is the pause between two blows, not a wait.
      const gaps = all.map((p) => p.told.filter((t) => (t.drop || t.pn) && t.gap !== null && t.gap < 500).map((t) => t.gap));
      const early = Math.max(...gaps.map((g) => g.filter((x) => x < 150).length)), of = Math.max(...gaps.map((g) => g.length));
      const said = `${early} of ${of} landed blows with a report in the half second before were told within 150 ms of it`;
      if (early >= 3) return ['ok', said];
      return of >= 12 && early === 0 ? ['bad', `${said}: they wait their turn`] : tell(['skip', said]);
    }
    case 2102: {
      const ids = Object.keys(all[0].gear).filter((id) => all.every((p) => p.gear[id])), wrong = [];
      let same = 0;
      for (const id of ids) {
        const off = Object.entries(pages).flatMap(([name, p]) => Object.entries(p.gear[id].want)
          .filter(([s, w]) => p.gear[id].has[s] !== w && !w.startsWith('bound_')) // a conjured piece comes with its spell
          .map(([s, w]) => `${name} sees ${p.gear[id].rec} with ${p.gear[id].has[s] ?? 'nothing'} for ${w}`));
        if (off.length) wrong.push(...off); else same++;
      }
      const given = all.map((p) => p.given.length), said = `${same} of ${ids.length} dressed alike, pieces given ${given.join(' and ')}`;
      if (wrong.length) return ['bad', `${said}; ${wrong.slice(0, 4).join('; ')}`];
      if (ids.length < 3) return ['skip', `only ${ids.length} people were dressed on both pages`];
      return Math.max(...given) > 0 ? ['ok', said] : ['skip', `${said}: both pages had rolled the simulator's own gear`];
    }
  }
  throw new Error(`no judge for ${n}`);
}

// ------------------------------------------------------------------ the play
export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const [a, b] = await v.need('both in Seyda Neen', async () => {
      const two = await Promise.all([ctx.launchClient('two-a', '', BOOT), ctx.launchClient('two-b', '', BOOT)]);
      for (const c of two) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name}: the simulator holds Seyda Neen`);
      await waitClasses(two[0]);
      await two[0].cmd(`snapto:${TOWN.x},${TOWN.y},${TOWN.z}`);
      await two[1].cmd(`snapto:${TOWN.x + 200},${TOWN.y + 100},${TOWN.z}`);
      seam(ctx, two[0], 'toughen, both');
      await Promise.all(two.map(async (c) => { maxHp[c.name] = await toughen(ctx, c); }));
      for (const c of two) await focus(c);
      return two;
    });
    const page = (c) => parse(c.logMatches(LINES));
    const pages = () => ({ A: page(a), B: page(b) });
    /** The same on both pages: the smaller number. */
    const count = (f) => Math.min(...Object.values(pages()).map(f));
    const orders = async (rec) => {
      const from = Date.now(), of = ORDERS[rec];
      seam(ctx, a, `orders to ${rec}: ${of.join(', ')}`);
      for (const line of of) { await a.cmd(`mwscriptas:${ORDER_SCRIPT}:${rec}:${line}`); await ctx.sleep(250); }
      await ctx.sleep(1_000);
      const taken = srvEvents(ctx, 'world.script_order').filter((e) => Date.parse(e.ts) >= from - 500 && e.kind === 'stat').length;
      ctx.log(`  ${taken} of ${of.length} orders to ${rec} reached the simulator`);
    };
    const go = async (line, cellRe, at) => {
      await Promise.all([[a, at.a], [b, at.b]].map(async ([c, p]) => scriptMove(ctx, c, await near(c), line(p), cellRe, 'on the way')));
    };
    /** Anybody of the place: the line is run on them. */
    const near = async (c) => {
      const who = Object.entries(JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))).find(([rec, r]) => r.puppet && !r.dead && !r.net && !/^generated|^player/i.test(rec));
      assert.ok(who, `${c.name} sees nobody to run the line on`);
      return who[0];
    };
    // B looks at the enemy and takes a picture as the first line of each kind comes. Beside the fight: nothing waits for it.
    const taken = new Set();
    const snap = async (n, what) => {
      taken.add(n);
      const file = join(OUT, `s2228-${n}-${what.replace(/[^a-z]+/gi, '-')}.png`);
      await b.screenshot(file).then(() => ctx.log(`picture ${n} (${what}): ${file}`), (e) => ctx.log(`no picture ${n}: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`));
    };
    const watch = (rec) => {
      let on = true, read = b.logMatches(LINES).length, faced = 0;
      const work = (async () => {
        while (on) {
          if (Date.now() - faced > 1_000) {
            faced = Date.now();
            const t = await rowOf(b, rec).catch(() => null);
            if (t) await b.cmd(`face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 60)}`).catch(() => {});
          }
          const lines = b.logMatches(LINES), fresh = lines.slice(read);
          read = lines.length;
          for (const n of new Set(fresh.map(pictureOf))) if (n && !taken.has(n)) await snap(n, rec);
          await ctx.sleep(60);
        }
      })().catch((e) => ctx.log(`B's pictures of ${rec} ended: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`));
      return async () => { on = false; await Promise.race([work, ctx.sleep(3_000)]); };
    };
    /** A strikes `rec` until `enough`, or the time is over. Nothing here fails: the reports are judged at the end. */
    const fight = async (what, rec, ms, enough) => {
      let stop = async () => {};
      try {
        await a.waitFor(`!!(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||{}).puppet`, 45_000, `${rec} is there`);
        await b.waitFor(`!!(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||{}).puppet`, 45_000, `B sees ${rec}`);
        stop = watch(rec);
        if (what !== 'hands') await orders(rec);
        if (!taken.has(2102)) await snap(2102, rec); // what the bandit holds, on the watcher's screen
        const r = await swingUntil(ctx, a, () => rowOf(a, rec), async () => enough(), { budgetMs: ms, holdMs: 900 });
        ctx.log(`${what}: ${r.swings} swings at ${rec}${r.died ? ', A fell' : ''}; told so far: ${count((p) => p.told.length)} blows, ${count((p) => p.told.filter((t) => t.kd).length)} falls, `
          + `${count((p) => p.blocks.length)} blocks, ${count((p) => p.told.filter((t) => t.pn).length)} punches, ${count((p) => p.told.filter((t) => t.arm).length)} on armour`);
      } catch (e) { ctx.log(`${what}: not played to its end: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); } finally { await stop(); }
    };
    const inside = (p) => `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${CAVE}"`;
    const town = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;
    // r-s2228, 28 December 2026: the bandits killed A after five swings, and nothing after that was played.
    seam(ctx, a, 'both are kept at full health by sethp:');
    const full = [a, b].map((c) => keepFull(ctx, c));
    try {
      await armMelee(a);
      seam(ctx, a, `PositionCell into ${CAVE}, both`);
      await go(inside, `/${CAVE}/i`, AT);
      await fight('bandit', BANDIT, FIGHT_MS.bandit, () => count((p) => p.told.filter((t) => t.kd).length) >= 4 && count((p) => p.told.filter((t) => t.arm).length) >= 4
        && count((p) => p.told.filter((t) => t.drop).length) >= 12);
      seam(ctx, a, 'setskill:handtohand:100, bare hands');
      await a.cmd('unequip:16');
      await a.cmd('setskill:handtohand:100');
      await a.cmd('stance:weapon');
      await ctx.sleep(1_500);
      await fight('hands', BANDIT, FIGHT_MS.hands, () => count((p) => p.told.filter((t) => t.pn && !t.drop).length) >= 5);
      await armMelee(a);
      seam(ctx, a, 'snapto: the shield bearer, both');
      for (const [c, p] of [[a, AT_SHIELD.a], [b, AT_SHIELD.b]]) await c.cmd(`snapto:${p.x},${p.y},${p.z}`);
      await ctx.sleep(3_000);
      await fight('shield', SHIELD, FIGHT_MS.shield, () => count((p) => p.blocks.length) >= 4);
      seam(ctx, a, 'back to Seyda Neen; bounty:6000, so that the guards fight');
      await go(town, '/^-2,-9$/', { a: TOWN, b: { x: TOWN.x + 200, y: TOWN.y + 100, z: TOWN.z } });
      await a.cmd('bounty:6000');
      // The guard comes and says his line first, then he attacks (the greeting's own script, from 5000 on): the window is no arrest.
      await a.waitFor('window.omw.state.uiMode === "Dialogue"', 45_000, 'a guard has come and speaks').then(() => ctx.sleep(1_500)).then(() => closeAll(a))
        .catch((e) => ctx.log(`no guard spoke: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`));
      await fight('guard', GUARD, FIGHT_MS.guard, () => false);
    } catch (e) { ctx.log(`the way was cut short: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); }
    for (const stop of full) await stop();
    await ctx.sleep(2_000); // the last fall is looked at 0.4 s after its report

    const seen = pages();
    for (const [name, p] of Object.entries(seen)) ctx.log(`${name}'s page: ${p.told.length} blows, ${p.shown.length} shown, ${p.blocks.length} blocks, ${Object.keys(p.gear).length} people dressed, ${p.given.length} pieces given`);
    for (const n of Object.keys(CLAIMS)) {
      const [how, why] = judge(n, seen);
      if (how === 'ok') v.ok(n, why); else if (how === 'bad') v.fail(n, why); else v.skip(n, why);
    }
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
