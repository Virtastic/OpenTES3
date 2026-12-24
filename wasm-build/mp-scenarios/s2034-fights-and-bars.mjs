// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2034: A JOURNEY THROUGH FIGHTS AND BARS, two strangers (OT3-2375, _verdicts.mjs: one line per finding).
// Both start in the Redoran Practice Room of Ald-ruhn, where one peaceful spearman stands (Vonden Mano, 208 health).
// There they work at the same time; then both stand in the Arena Pit.
//
// A, WITH VONDEN MANO:
//   530  A's first harmful spell (Frostbite, cast with the key; he is a Dark Elf, so not fire) takes health from him.
//        Before the fix: the private copy stood up at the full 208 and only the second cast hurt.
//   431  A casts Hearth Heal and draws the spear at once, no click: the body on the peer does not swing. Before: the
//        cast's press waited there as an attack ("avatar use press") and the spear swung. Control: a click after it does.
//   429  A walks forward (W) into each blow of an iron spear: the blows that land are thrusts (6-15), not chops or
//        slashes (2-4). Damage is read before armour, divided by the Strength factor; the cut is at 5. Before: one in
//        three was a thrust, and 9 of 10 or better came by chance once in 2800 runs.
// B, AT THE OTHER END OF THE ROOM:
//   1122 at 40% magicka the Mentor's Ring (Fortify Intelligence 10) goes on and off: the share stays. Before: the peer
//        doubled the maximum and with it what was left.
//   1125 the Ebony Cuirass of Soscean (Fortify Health 50) at full health; the record is refreshed (an item, a skill);
//        cuirass off: full health again. Before: cut to the base at the refresh, 50 short at the end.
//   1126 the cuirass on, 25 health lost, a relog: the same health. Before: 50 more at every login.
// BOTH, IN THE PIT:
//   765  both at HR_Archmaster 50 and no party: A kills Bolvyn Venim (70 for A). B, who never struck him, still reads 50,
//        has him to fight, kills him and reads 70. Before: he was dead for B as well, for good.
//   434  a duel: A with eight diseases lands 25 dagger blows on B; B catches none. Each blow rolls 2.5% per disease, so
//        the old build got through 200 rolls clean once in 158 runs.
//
// NOT HERE: 1126's other half (a login under Drain Health): no retail item or own spell drains health for long enough
// without harm of another kind. 427 (feet held by an ordinary blow): the page has no mirror of it.
// SEAMS (logged): toughen, items by equip:/give:, skills and spells by hook, B's health loss by a script line, the
// Redoran rank and HR_Archmaster 50 by hook, PositionCell into the pit, the blows on Bolvyn by hitn:, A's diseases.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Ald-ruhn, Practice Room" is a valid ?start= cell; one sweep of W and the
// mouse button gives a blow in reach; both characters see the ONE copy of Bolvyn (else 765 is NOT JUDGED).
// RETAIL DATA (Tribunal for the cuirass) + managed peer + TEST_HOOKS.
// FIRST RUN (65b8c54f, 24 December): 765, 434 and 1125 PASS; 429, 431, 1122 and 1126 were red and 530 not judged, all five by this file: he walks about
// and each touch missed him; the engine takes no stance change while a cast runs; W came up before a wind-up a stagger had delayed; a new character's
// 50 magicka are 30 at the first change of Intelligence; and the server puts health no level-1 character can have back at a login. Unrun in this form.
import assert from 'node:assert/strict';
import { barsOf, relogFresh, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, SCRIPT_CLASSES_RULES, killUntil, rowOf, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { S, W, focus, poseOf, snapBeside, swingUntil } from './_realfight.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { parseBlow } from './_hitroll.mjs';
import { duel } from './_downed.mjs';
import { recordUntil } from './_systems.mjs';
import { MARKS, pair, reaches, runLine, seam, stageByHook, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const ROOM = { name: 'Ald-ruhn, Practice Room', via: 'in_r_s_door_01', far: [-519, 231, -100] };
export const MAN = { rec: 'vonden mano', health: 208 };
export const PIT = { name: 'Vivec, Arena Pit', at: [15, 640, -315] };
export const DUEL = { rec: 'bolvyn venim', ref: 249942, quest: 'hr_archmaster', from: 50, to: 70, faction: 'redoran', rank: 9 };
export const SPELL = { hurt: 'frostbite', least: 15, own: 'hearth heal' };
export const SPEAR = { id: 'iron spear', blunt: 4, thrust: 6, cut: 5 };
export const DAGGER = 'iron dagger';
export const RING = { id: 'ring_mentor_unique', slot: 12, points: 10 };
export const CUIRASS = { id: 'ebony_cuirass_soscean', slot: 1, points: 50 };
export const SICK = ['greenspore', 'dampworm', 'rust chancre', 'ash-chancre', 'helljoint', 'witbane', 'rockjoint', 'chanthrax blight'];
const LOSS = 25, STEPS = 4, BLOWS = 10, SICK_BLOWS = 25;

/** Thrown where the check could not be made: NOT JUDGED, never a pass. */
class Untested extends Error {}
const near = (x, want, by) => Math.abs(x - want) <= by;
const worn = (id) => `(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(id)}) >= 0`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    530: 'the first harmful spell on a peaceful NPC took health from him',
    431: 'a spear drawn right after a cast did not swing by itself',
    429: 'the blows that landed were the thrusts the player pressed',
    1122: 'a Fortify Intelligence going on and off kept the share of magicka',
    1125: 'a Fortify Health ended with the health there was before it',
    1126: 'a relog under a worn Fortify Health gave no health',
    765: 'the opponent a stranger killed still stood for the other challenger',
    434: 'a sick player infected nobody by hitting them',
  });
  /** v.beat, but an Untested is a skip. */
  const judge = async (n, what, fn) => {
    try { const said = await fn(); v.ok(n, `${what}${said ? ` (${said})` : ''}`); }
    catch (e) { if (e instanceof Untested) v.skip(n, `${what}: ${e.message}`); else v.fail(n, `${what}: ${String(e?.message ?? e).split('\n')[0]}`); }
  };
  // The peer's own lines since `t0` (the server stamps them).
  const said = (t0) => srvEvents(ctx, 'simpeer.output', 2_000_000).filter((e) => Date.parse(e.ts) >= t0).map((e) => String(e.text ?? ''));
  const attr = async (c, id) => {
    await c.eval('window.omw.state.attrOf = null; 1');
    await c.cmd(`attrof:${id}`);
    await c.waitFor('typeof window.omw.state.attrOf === "string"', 15_000, `${c.name}'s ${id}`);
    const [base, dmg, mod] = String(await c.eval('window.omw.state.attrOf')).split('/').map(Number);
    return base - dmg + mod;
  };
  const magicka = async (c) => { const [cur, b] = String(await c.eval('window.omw.state.selfMagicka||""')).split('/').map(Number); return { c: cur, b }; };
  const wear = async (c, it) => { await c.cmd(`equip:${it.id}:${it.slot}`); await c.waitFor(worn(it.id), 15_000, `${c.name} wears ${it.id}`); };
  const takeOff = async (c, it) => { await c.cmd(`unequip:${it.slot}`); await c.waitFor(`!(${worn(it.id)})`, 15_000, `${c.name} took ${it.id} off`); };
  const heal = async (c, share = 0.6) => { const h = await barsOf(c); if (h && h.c > 0 && h.c < h.b * share) await c.cmd(`sethp:${h.b}`); };

  await v.play(async () => {
    let { a, b, boot } = await v.need('both in the Practice Room', () => pair(ctx, 'fb', ROOM.name));
    const idA = Number(await a.eval('window.omw.state.playerId'));
    await v.need('Vonden Mano stands there', () => a.waitFor(standingExpr(MAN.rec), 180_000, `A sees ${MAN.rec}`));

    // ------------------------------------------------------------------ A and the spearman
    const man = () => rowOf(a, MAN.rec);
    const beside = async (side = 0) => { const t = await man(); assert.ok(t, `${MAN.rec} is not on A's screen`); await snapBeside(ctx, a, t, side); return t; };
    /** He walks about, and a touch needs him where it was aimed: the row of a moment in which he stands, null if none comes. */
    const standing = async (ms = 30_000) => {
      for (let was = await man(), until = Date.now() + ms; Date.now() < until;) {
        await ctx.sleep(600);
        const now = await man();
        if (was && now && Math.hypot(now.x - was.x, now.y - was.y) < 6) return now;
        was = now;
      }
      return null;
    };
    const apart = (p, q) => (p && q ? Math.round(Math.hypot(p.x - q.x, p.y - q.y)) : '?');
    const fighter = async () => {
      seam(ctx, a, `toughened (${STEPS} steps): a new character is no match for a master-at-arms`);
      await toughen(ctx, a, STEPS);
      await judge(530, 'the first Frostbite', async () => {
        await prepareCast(a, ctx, SPELL.hurt, 'destruction');
        const full = Number((await man())?.hp);
        if (!near(full, MAN.health, 1)) throw new Untested(`${MAN.rec} has ${full} health before the first spell, not ${MAN.health}`);
        const t0 = Date.now();
        const hits = () => said(t0).filter((l) => l.includes(`CombatSpellHit on peer: spell=${SPELL.hurt}`) && l.includes(`resolved=${MAN.rec}`)).length;
        for (let i = 0; i < 8 && !hits(); i++) {
          if (!(await standing())) { ctx.log(`  530: cast ${i + 1}: he did not stand still for 30 s`); continue; }
          await beside(i);
          const t = await man(), mp = await magicka(a);
          if (!t) continue;
          await castAt(a, ctx, t);
          await ctx.sleep(1_000);
          const now = await man(), me = await poseOf(a);
          ctx.log(`  530: cast ${i + 1}: he moved ${apart(now, t)} u, A ${apart(now, me)} u from him, magicka ${mp.c} -> ${(await magicka(a)).c}, reached him ${hits()}x`);
        }
        if (!hits()) throw new Untested('no cast reached him on the peer');
        let hp = full;
        for (const until = Date.now() + 8_000; Date.now() < until && hp > full - 10; await ctx.sleep(500)) hp = Number((await man())?.hp ?? hp);
        assert.equal(hits(), 1, `${hits()} spells reached him: this was not the first alone`);
        assert.ok(hp <= full - 10, `the first ${SPELL.hurt} (${SPELL.least} or more) left him at ${hp} of ${full}: it was lost when the private fight began`);
        return `${full} -> ${hp}`;
      });
      await heal(a);

      await focus(a);
      await a.cmd('setskill:spear:100');
      await a.cmd(`equip:${SPEAR.id}:16`);
      await a.waitFor(worn(SPEAR.id), 15_000, 'A holds the spear');
      const presses = (t0) => said(t0).filter((l) => l.includes('[mp] avatar use press')).length;
      const faceMan = async () => { const t = await man(); if (t) await a.cmd(`face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 30)}`); };
      await judge(431, 'the spear drawn after Hearth Heal', async () => {
        await prepareCast(a, ctx, SPELL.own, 'restoration');
        await ctx.sleep(1_500);
        const m0 = (await magicka(a)).c, t0 = Date.now();
        await a.cmd('press:400');
        await ctx.sleep(700); // the button is up again: one still held when the weapon comes up swings, as in the game
        // The engine takes no change of stance while the cast runs, from the key either: said again until it does.
        for (const until = t0 + 6_000; Date.now() < until && (await a.eval('window.omw.state.stance')) !== 'weapon'; await ctx.sleep(120)) await a.cmd('stance:weapon');
        if ((await a.eval('window.omw.state.stance')) !== 'weapon') throw new Untested('the spear was not up 6 s after the cast');
        const drawn = Date.now() - t0;
        await ctx.sleep(4_000);
        const alone = presses(t0), blows = said(t0).map(parseBlow).filter((x) => x?.by === idA).length;
        const m1 = (await magicka(a)).c;
        const t1 = Date.now();
        await faceMan();
        await a.mouseHold(700);
        await ctx.sleep(1_500);
        const clicked = presses(t1);
        assert.ok(alone === 0 && blows === 0, `with no click A's body on the peer pressed the attack ${alone} time(s) and struck ${blows} blow(s) after the cast`);
        if (!(m1 < m0)) throw new Untested(`the cast cost no magicka (${m0} -> ${m1}): it was never cast`);
        if (drawn > 1_900) throw new Untested(`the spear was up only ${drawn} ms after the cast; the old press waited 2 s`);
        if (!clicked) throw new Untested('a real click right after it showed no press on the peer either');
        return `drawn after ${drawn} ms; the click after it: ${clicked} press(es)`;
      });

      await judge(429, 'forward into every blow', async () => {
        const k = 0.5 + 0.01 * (await attr(a, 'strength'));
        await a.cmd('stance:weapon');
        const t0 = Date.now(), blow = new RegExp(`hit on peer: ${MAN.rec} by generated:\\S+ ok=true health=([\\d.]+)`, 'i');
        const landed = () => said(t0).map((l) => blow.exec(l)).filter(Boolean).map((m) => Number(m[1]) / k).filter((d) => d > 0);
        let swings = 0;
        for (const until = Date.now() + 120_000; Date.now() < until && landed().length < BLOWS; swings++) {
          await heal(a);
          const t = await man(), me = await poseOf(a);
          if (!t || t.dead || !me) break;
          const d = Math.hypot(t.x - me.x, t.y - me.y);
          await faceMan();
          if (d > 220) { await snapBeside(ctx, a, t, swings); await faceMan(); }
          else if (d < 90) await a.keyHold(S, 300); // room to walk forward in
          // W goes down before the button and comes up after it, however long that takes: the kind of a blow is what the player holds as the
          // wind-up starts, and a stagger puts that off.
          let up = false;
          const walk = a.keyHold(W, 8_000, { until: () => up });
          await ctx.sleep(250);
          await a.mouseHold(1_300, 'left', { tick: faceMan, every: 300 }).finally(() => { up = true; });
          await walk;
          await ctx.sleep(500);
        }
        const got = landed(), thrusts = got.filter((d) => d >= SPEAR.cut).length;
        ctx.log(`  429: ${swings} swings, ${got.length} landed, as weapon damage: ${got.map((d) => d.toFixed(1)).join(' ')}`);
        if (got.length < 8) throw new Untested(`only ${got.length} blows landed in ${swings} swings`);
        assert.ok(thrusts >= got.length - 1, `${thrusts} of ${got.length} blows were thrusts (${got.map((d) => d.toFixed(1)).join(' ')}): the peer chose its own attack`);
        return `${thrusts} of ${got.length} thrusts`;
      });
      await a.cmd('stance:none');
    };

    // ------------------------------------------------------------------ B and the bars
    const settled = async (c, read, ms = 6_000) => { await ctx.sleep(ms); return read(c); };
    const bars = async () => {
      await b.cmd(`snapto:${ROOM.far.join(',')}`);
      await judge(1122, "the Mentor's Ring at 40% magicka", async () => {
        // A new character's maximum is what the start gave; it follows Intelligence from the first change on.
        await wear(b, RING); await ctx.sleep(3_000); await takeOff(b, RING); await ctx.sleep(4_000);
        const int = await attr(b, 'intelligence'), full = await magicka(b);
        if (!(full.b >= 20 && int > 0)) throw new Untested(`B's magicka reads ${JSON.stringify(full)}, Intelligence ${int}`);
        const some = Math.round(full.b * 0.4);
        await b.cmd(`setmp:${some}`);
        const low = await settled(b, magicka);
        if (!near(low.c, some, 2)) throw new Untested(`B's magicka did not go down to ${some} (${low.c}/${low.b})`);
        await wear(b, RING);
        const on = await settled(b, magicka), intOn = await attr(b, 'intelligence');
        if (intOn !== int + RING.points) throw new Untested(`the ring took Intelligence from ${int} to ${intOn}`);
        const want = low.c * intOn / int;
        await takeOff(b, RING);
        const off = await settled(b, magicka);
        ctx.log(`  1122: Intelligence ${int} -> ${intOn}; magicka ${low.c}/${low.b}, ring on ${on.c}/${on.b} (the share is ${want.toFixed(1)}), off ${off.c}/${off.b}`);
        assert.ok(near(on.c, want, 3), `the ring took B's magicka from ${low.c}/${low.b} to ${on.c}/${on.b}, not to ${want.toFixed(0)}`);
        assert.ok(near(off.c, low.c, 3), `the ring on and off took B's magicka from ${low.c} to ${off.c}`);
        return `${low.c} -> ${on.c} -> ${off.c}`;
      });

      await judge(1125, 'the cuirass on at full health, and off', async () => {
        const h = await barsOf(b);
        if (!h || !near(h.c, h.b, 2)) throw new Untested(`B is not at full health (${JSON.stringify(h)})`);
        await wear(b, CUIRASS);
        const on = await settled(b, barsOf);
        if (!near(on.c, h.c + CUIRASS.points, 3)) throw new Untested(`the cuirass took health from ${h.c} to ${on.c}/${on.b}`);
        await b.cmd('give:misc_com_bottle_01');
        await b.cmd('setskill:armorer:20');
        const refreshed = await settled(b, barsOf, 8_000);
        await takeOff(b, CUIRASS);
        const off = await settled(b, barsOf);
        ctx.log(`  1125: ${h.c}/${h.b}, on ${on.c}, after an item and a skill ${refreshed.c}, off ${off.c}`);
        assert.ok(near(refreshed.c, on.c, 3), `an item and a skill took the fortified health from ${on.c} to ${refreshed.c}`);
        assert.ok(near(off.c, h.c, 3), `the Fortify's end left ${off.c} of the ${h.c} there were`);
        return `${h.c} -> ${on.c} -> ${off.c}`;
      });
      await heal(b, 0.98);

      await judge(1126, 'a relog under the cuirass', async () => {
        await ctx.sleep(2_000);
        await wear(b, CUIRASS);
        const on = await settled(b, barsOf);
        seam(ctx, b, `${LOSS} health lost by a script line (a trap's or a curse's)`);
        await runLine(ctx, b, ROOM.via, `Player->ModCurrentHealth -${LOSS}`);
        const hurt = await settled(b, barsOf);
        if (!near(hurt.c, on.c - LOSS, 5)) throw new Untested(`the loss of ${LOSS} took health from ${on.c} to ${hurt.c}`);
        const still = await settled(b, barsOf); // it stays, and the record has it
        b = await relogFresh(ctx, b, 'fb-b', boot);
        await b.waitFor('/^[0-9.]+\\/[0-9.]+$/.test(String(window.omw.state.selfStats||"")) && !/\\/0$/.test(window.omw.state.selfStats)', 180_000, 'B: the peer reports the bars after the relog');
        const back = await settled(b, barsOf, 10_000);
        ctx.log(`  1126: ${on.c}, hurt ${still.c}/${still.b}, after the relog ${back.c}/${back.b}`);
        if (!(await b.eval(worn(CUIRASS.id)))) throw new Untested('B came back without the cuirass on');
        assert.ok(near(back.c, still.c, 5), `the relog took health from ${still.c} to ${back.c}`);
        return `${still.c} -> ${back.c}`;
      });
      // Only now: at a login the server puts health that no character of that level can have back (players.bases_repaired).
      seam(ctx, b, `toughened (${STEPS} steps), for the pit`);
      await toughen(ctx, b, STEPS);
    };
    // What one of them could not get ready for stays NOT JUDGED; the other, and the pit, go on.
    await Promise.all([fighter, bars].map((f) => f().catch((e) => ctx.log(`  (${f.name} stopped early: ${String(e?.message ?? e).split('\n')[0]})`))));
    // B again whatever became of the relog: the pit needs both.
    await v.need('B is in the world for the pit', () => b.waitFor('window.omw.state.state === "Joined"', 30_000, 'B is joined'));

    // ------------------------------------------------------------------ both in the pit
    await v.need('both in the Arena Pit', async () => {
      for (const c of [a, b]) {
        await c.cmd('stance:none');
        await heal(c, 0.98);
        seam(ctx, c, `${DUEL.faction} rank ${DUEL.rank} by the faction: hook, the walk to the pit by PositionCell`);
        await c.cmd(`faction:${DUEL.faction}:${DUEL.rank}`);
        await stageByHook(ctx, c, DUEL.quest, DUEL.from, "Bolvyn Venim's challenge, taken");
      }
      await ctx.sleep(3_000);
      await Promise.all([a, b].map((c) => scriptMove(ctx, c, ROOM.via, `Player->PositionCell ${PIT.at.join(' ')} 0 "${PIT.name}"`, /^vivec, arena pit$/i, 'placed in the pit')));
    });
    await judge(765, 'A kills Bolvyn Venim beside B', async () => {
      for (const c of [a, b]) if (!(await c.waitFor(standingExpr(DUEL.rec), 60_000, 'x').then(() => true, () => false))) throw new Untested(`${DUEL.rec} was not brought into the pit for ${c.name}`);
      const copies = new Set(srvEvents(ctx, 'phase.relocated_variant').filter((e) => String(e.key).includes(String(DUEL.ref)) && /arena pit/i.test(String(e.cellKey))).map((e) => e.phase));
      if (copies.size !== 1) throw new Untested(`${copies.size} copies of him stood in the pit, not the one both would share`);
      const k = await killUntil(ctx, a, DUEL.rec, { dmg: 400, budgetMs: 60_000 });
      if (k.n < 0) throw new Untested(`A never killed him (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await reaches(a, DUEL.quest, DUEL.to, `${DUEL.rec}'s death at A's hand`, 60_000);
      await ctx.sleep(4_000); // two seconds dead, then a new body for B
      let up = 0;
      for (const until = Date.now() + 40_000; Date.now() < until && up < 3; await ctx.sleep(1_000)) { up = (await b.eval(standingExpr(DUEL.rec))) ? up + 1 : 0; await heal(b); }
      const at = await stageNow(b, DUEL.quest);
      assert.equal(at, DUEL.from, `A's kill took B's ${DUEL.quest} to ${at}`);
      assert.ok(up >= 3, `${DUEL.rec} is not there for B to fight, 40 s after A killed him`);
      const kb = await killUntil(ctx, b, DUEL.rec, { dmg: 400, budgetMs: 60_000 });
      assert.ok(kb.n > 0, `B could not kill him in turn (${kb.how})`);
      await reaches(b, DUEL.quest, DUEL.to, `${DUEL.rec}'s death at B's hand`, 60_000);
      return `A in ${k.n} blow(s), then B in ${kb.n}; stood up again: ${srvEvents(ctx, 'phase.rest_risen').length}`;
    });

    // Last: A is sick from here on.
    await judge(434, `a duel, A with ${SICK.length} diseases`, async () => {
      seam(ctx, a, `the diseases by learnspell: (${SICK.join(', ')})`);
      for (const s of SICK) { await a.cmd(`learnspell:${s}`); await ctx.sleep(250); }
      const has = (d) => (d?.spells ?? []).map((s) => String(s).toLowerCase()).filter((s) => SICK.includes(s));
      const mine = has(await recordUntil(ctx, MARKS.a, (d) => has(d).length === SICK.length));
      if (mine.length < SICK.length) throw new Untested(`A's record holds only ${mine.length} of the diseases (${mine.join(', ')})`);
      await ctx.sleep(3_000); // the record on its way to A's body on the peer
      const nameB = b.name, t0 = Date.now();
      const caught = () => srvEvents(ctx, 'state.peer_effects').filter((e) => e.player === nameB && Date.parse(e.ts) >= t0)
        .flatMap((e) => (e.spells ?? []).map((s) => String(s).toLowerCase())).filter((s) => SICK.includes(s));
      const landed = () => said(t0).map(parseBlow).filter((x) => x && x.by === idA && x.success && /^applied/.test(x.fate)).length;
      await a.cmd('setskill:shortblade:100');
      await a.cmd(`equip:${DAGGER}:16`);
      await a.waitFor(worn(DAGGER), 15_000, 'A holds the dagger');
      await a.cmd('stance:weapon');
      await focus(a);
      await b.cmd(`sethp:${(await barsOf(b))?.b ?? 40}`);
      await duel(ctx, { a, b });
      await ctx.sleep(3_000);
      const r = await swingUntil(ctx, a, () => poseOf(b), async () => { await heal(b); return caught().length > 0 || landed() >= SICK_BLOWS; }, { holdMs: 350, budgetMs: 150_000 });
      await ctx.sleep(6_000); // the peer tells what a body caught every few seconds
      const n = landed(), ill = [...new Set(caught().concat(has(await recordUntil(ctx, MARKS.b, () => true))))];
      ctx.log(`  434: ${r.swings} swings, ${n} landed with ${SICK.length} diseases each; B caught: ${ill.join(', ') || 'nothing'}`);
      assert.equal(ill.length, 0, `B caught ${ill.join(', ')} from A's blows (${n} landed)`);
      if (n < SICK_BLOWS) throw new Untested(`only ${n} of ${SICK_BLOWS} blows landed`);
      return `${n} blows`;
    });
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n${c.luaErrors().join('\n')}`);
  });
  ctx.log('PASS: s2034');
}
