// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1313: A FRESH CHARACTER'S HIT CHANCE, MEASURED (OT3-1085). Every fight scenario seams the
// weapon skill to 100 (armMelee, s171: 'avatar hit roll: chance=128 skill="LongBlade"=100'), so
// no scenario ever rolled at a new character's numbers, while live on 2026-12-01 fresh characters
// missed 125 of 127 connecting blows. s1312 runs s171 at the chargen Long Blade against one
// creature; this one covers what the ticket lists: the character's REAL skills, Agility and Luck
// (no setskill, no setattr), with its FISTS and with the game's own starter weapon (the "chargen
// dagger" the census office hands out), against a MUDCRAB (Seyda Neen's placed one), a RAT (a
// levelled roll in -2,-7), a COMMONER (a peaceful townsperson: the blow forks it, OT3-269) and an
// IMPERIAL GUARD (a crime: last).
//
// THE CHARACTER IS BUILT AS CHARGEN BUILDS ONE. The harness boots with ?start= (chargen bypassed),
// so the body is Morrowind.esm's raw "player" NPC record: every attribute 30, every skill 5 and
// HAND-TO-HAND 100 (Bethesda's placeholder; the record's NPDT). The d302fd67 run measured exactly
// that ("handtohand 100", 22 fist blows of 22 at chance 115-131): a seam in all but name. Chargen's
// own rebuild (MechanicsManager::buildPlayer with a race and a class selected: skills from 5 + the
// race's bonuses + the class's +25/+10 + its specialization's +5, attributes from the race + the
// class's favoured +10) is what every live character went through; the scenario asks for it with
// the record's own race and class (applyrace:dark elf, setclass:acrobat: Hand-to-hand 20, Short
// Blade 20, Agility 50, Luck 40 on the hd302fd67 images) and refuses to measure a Hand-to-hand of
// 100. The dagger then rolled at 35% (vanilla's at full fatigue) against the mudcrab.
// The starter dagger goes FIRST at each mark (it is what the live players swung): on d302fd67 the
// fists left the crab and the commoner down before the dagger and the guard arrested it, so the
// weapon was never rolled at all.
//
// For every blow the peer logs what it rolled from (npc.cpp, OT3-1085: the attacker's skill,
// Agility, Luck and fatigue term, the victim's Agility, Luck and fatigue term, the two terms and
// whether the victim's evasion counted) and then the outcome ('avatar blow: ... success=0|1').
// _hitroll.mjs pairs each roll with its blow and judges:
//   1. every roll was made at THIS character's numbers: the skill the client holds (skillof:, a
//      range when the fight trained it), its Agility and Luck (attrof:) -- the avatar is the
//      character, not a default body;
//   2. every logged chance is vanilla's from the same inputs (combat.cpp getHitChance:
//      round((skill + agi/5 + luck/10) x fatigue term + Fortify Attack - Blind - evasion));
//   3. the hits counted are what those chances promise: observed within 3.29 sd (99.9%) of the
//      sum of the chances, per kit and over the whole run.
// It logs, per mark and kit, the mean chance, the hit rate and what vanilla gives at full fatigue,
// so "my blows do nothing" can be read against Morrowind's own first hour. A miss is never a
// failure here.
//
// SEAMS: the health pool only (+200 in the server's legal 60-point steps, raisePool: health is not
// in the formula; a guard would kill a fresh character before a sample is taken), and the snaps
// beside each mark.
// RETAIL DATA + the managed sim peer + an engine and a peer with OT3-1085 (the hit roll's inputs,
// the unequip: hook). Unrun at commit time.
//
// OT3-1093: AND THE PLAYER SEES THE PEER'S ROLL, NOT ITS OWN. The client's engine rolls the same
// swing against its puppet, and with hit prediction on (the old default) a local success played a
// connect the peer then missed. Now nothing is predicted (window.omw.state.hitPredicted stays
// unset) and each miss the peer rolls is told to the client (SelfBlow), which plays vanilla's miss
// cue on the body its swing met (window.omw.state.selfMiss counts them): never more cues than the
// peer's misses. Needs the engine and the peer with OT3-1093.
// VERDICT 1918: nine in ten of the peer's misses are heard, none too many; NOT JUDGED (red) under ten misses. Since finding 1918 the
// verdict names the body it is about. The line here is good and the swings are 1.5 s apart, where the old build lost nothing
// either: a PASS says that naming the body breaks nothing, not that a slow line is mended.
// THEN, WHATEVER CAME BEFORE, ABOUT 3 MINUTES ON EMPTY GROUND (findings 1927 and 1918): twenty full blows with an iron longsword (hold 0.6 s, one
// every 2.6 s) at a dremora_ttpc (placed by scriptspawn:; peaceful, 225 health, immune to normal weapons, so it outlives them all). Ten
// on the good line, looking a quarter turn aside while the arm is back and at it as the button goes up: the blow has to go where the
// player looks now. Ten more while what the page SENDS is held for the first 0.8 s of every 2.6 s, so that press and release arrive
// together: as many blows, and as hard. VERDICT 1927: the simulator's own "avatar blow: strength=" lines. VERDICT 1918 for that stretch:
// at least five misses, eight in ten of them heard. The Lua model of the first build of 1927 (deeb2adb6): most of the ten go past.
import assert from 'node:assert/strict';
import { focus, leashed, probeOf, swingUntil } from './_realfight.mjs';
import { BOOT, PEACEFUL, RETAIL, SEYDA, STEP, pickShared, srvEvents } from './_phase.mjs';
import { barsOf, closeWindows, heldByPeer, raisePool, snapTo } from './_dayone.mjs';
import { CATCH, blowsOf, holdSends, judgeBlows, strikeBlows } from './_heldline.mjs';
import { WATCH } from './s2020-friends-copy-keeps-up.mjs';
import { cueVerdict, fatigueTerm, judgeRate, pairRolls, parseBlow, rollFaults, rollVanilla, vanillaChance } from './_hitroll.mjs';

export const managedPeer = true;
export const serverRules = 'respawnCellKey = ""';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 56 * 60_000;

const SWINGS = Number(process.env.OMW_S1313_SWINGS || 12); // connecting blows wanted per mark and kit
const SEGMENT_MS = Number(process.env.OMW_S1313_SEGMENT_MS || 150_000);
const DAGGER = 'chargen dagger'; // Morrowind.esm WEAP, script CharGenDagger: the starter weapon
const KITS = [
  { name: DAGGER, weapon: DAGGER, skill: 'shortblade' }, // first: the weapon live players swung
  { name: 'fists', weapon: null, skill: 'handtohand' },
];
// Morrowind.esm's "player" record, built as chargen builds it (see the header).
const CHARGEN = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', cls: 'acrobat' };
const RAW_HANDTOHAND = 100; // the record's placeholder: a body chargen never rebuilt
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // Morrowind.esm, cell -2,-9 (s401, s1311)
const RAT_SPOT = { x: -12500, y: -53100, z: 512 }; // -2,-7: the peer rolls rats, scribs, foragers there (s171)
const GUARD = 'imperial guard';
const GUARD_AT = { x: -11433, y: -67760, z: 322 }; // Morrowind.esm, one of -2,-9's three guards
const MARK = 'dremora_ttpc', LONG = 'iron longsword'; // the held line
const BLOWS = 10, HOLD_MS = 600, EVERY_MS = 2_600, HOLE_MS = 800;
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : String(n));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('fresh', '', { ...BOOT, newDocScript: CATCH });
  await c.waitFor('window.omw.state.state === "Joined"', 60_000, 'joined');
  await heldByPeer(c, 'Seyda Neen', 300_000);
  const bad = [];
  for (const part of [hitChance, heldLine]) await part(ctx, c).catch((e) => { ctx.log(`${part.name}: ${e.message}`); bad.push(e.message); });
  if (bad.length) throw new Error(bad.join('\n'));
}

/** Findings 1927 and 1918 on a line that holds what the page sends. */
async function heldLine(ctx, c) {
  const said = {};
  const tell = (n, [how, why]) => { said[n] = how; ctx.log(`VERDICT ${n} ${how}: ${why}`); };
  try {
    if (String(await c.eval('window.omw.state.uiMode')) !== 'none') await closeWindows(ctx, c).catch(() => {});
    await snapTo(ctx, c, { ...WATCH, z: 400 }, { what: 'the empty ground of -5,-6', within: 300 });
    const b = await barsOf(c);
    if (b && b.b < 150) await raisePool(c, 120);
    else if (b) await c.cmd(`sethp:${b.b}`);
    await focus(c);
    await c.cmd(`scriptspawn:${MARK}`);
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MARK)}];return !!r&&!r.dead;})()`, 60_000, `the ${MARK} stands there`);
    await c.cmd(`equip:${LONG}:16`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(LONG)}) >= 0`, 15_000, `the ${LONG} is in hand`);
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the sword is drawn');
    const cuesNow = async () => Number(await c.eval('String(window.omw.state.selfMiss||"0")')) || 0;
    /** Ten blows from the page's clock t0 (an expression) on; the simulator's lines of them. */
    const stretch = async (t0, turn) => {
      const m = await probeOf(c, MARK);
      if (!m) throw new Error(`the ${MARK} is gone`);
      const from = Date.now(), cues = await cuesNow();
      await c.eval(`(${strikeBlows.toString()})(window, ${JSON.stringify(MARK)}, ${BLOWS}, ${EVERY_MS}, ${HOLD_MS}, ${t0}, ${turn})`);
      await c.waitFor('window.__blows.done === true', BLOWS * EVERY_MS + 30_000, 'the ten blows');
      await ctx.sleep(3_000); // the last one's lines and its cue
      const hp = await barsOf(c);
      if (!hp || !(hp.c > 0)) throw new Error('the player died in the ten blows');
      const texts = srvEvents(ctx, 'simpeer.output', 2_000_000).filter((e) => Date.parse(e.ts) >= from).map((e) => String(e.text ?? ''));
      return { ...JSON.parse(await c.eval('JSON.stringify(window.__blows)')), blows: blowsOf(texts, parseBlow), misses: pairRolls(texts).filter((p) => !p.success).length, cues: (await cuesNow()) - cues };
    };
    const beside = async () => { const m = await probeOf(c, MARK); if (m) await snapTo(ctx, c, { x: m.x + 90, y: m.y, z: m.z + 16 }, { what: `beside the ${MARK}`, within: 250 }); await ctx.sleep(1_500); };
    await beside();
    const good = await stretch('performance.now() + 500', true);
    const b1 = await barsOf(c);
    if (b1 && b1.c > 0) await c.cmd(`sethp:${b1.b}`);
    await beside();
    const made = String(await c.eval(`(${holdSends.toString()})(window, ${HOLE_MS}, ${EVERY_MS}, 1000)`));
    if (made !== 'ok') throw new Error(`what the page sends could not be held: ${made}`);
    let held, line;
    try {
      held = await stretch('window.__heldSends.t0', false);
      line = JSON.parse(await c.eval('(function(){var L=window.__heldSends;return JSON.stringify({holes:L.holes,held:L.held,same:L.same()});})()'));
    } finally { await c.eval('window.__heldSends && window.__heldSends.end(); 1').catch(() => {}); }
    ctx.log(`the held line: ${line.held} messages held in ${line.holes} holes; the page saw no mark ${good.blind} and ${held.blind} times`);
    tell(1927, judgeBlows(good, held, line));
    tell(1918, cueVerdict(held.misses, held.cues, { least: 5, share: 0.8 }));
  } catch (e) {
    for (const n of [1927, 1918]) if (!said[n]) tell(n, ['NOT JUDGED', String(e.message).split('\n')[0]]);
  }
  const red = Object.entries(said).filter(([, how]) => how !== 'PASS');
  if (red.length) throw new Error(`the held line: ${red.map(([n, how]) => `VERDICT ${n} ${how}`).join(', ')} (the lines above say why)`);
}

/** What a new character's blows are rolled from (the header's first part). */
async function hitChance(ctx, c) {
  const skillOf = async (id) => { await c.cmd(`skillof:${id}`); await ctx.sleep(300); return Number(await c.eval('String(window.omw.state.skillOf||"-1")')); };
  const attrOf = async (id) => {
    await c.cmd(`attrof:${id}`); await ctx.sleep(300);
    const [base, dmg, mod] = String(await c.eval('String(window.omw.state.attrOf||"")')).split('/').map(Number);
    return base - dmg + mod;
  };

  // CHARGEN'S REBUILD (see the header): race first (buildPlayer resets the skills to 5 + its bonuses
  // only once a race is selected), then the class.
  const raw = { handtohand: await skillOf('handtohand'), shortblade: await skillOf('shortblade') };
  const bars0 = await barsOf(c);
  await c.cmd(`applyrace:${CHARGEN.race}:${CHARGEN.head}:${CHARGEN.hair}`);
  await ctx.sleep(1_500);
  await c.cmd(`setclass:${CHARGEN.cls}`);
  await ctx.sleep(2_500);
  const built = { handtohand: await skillOf('handtohand'), shortblade: await skillOf('shortblade') };
  ctx.log(`chargen rebuild (${CHARGEN.race}, ${CHARGEN.cls}): handtohand ${raw.handtohand} -> ${built.handtohand}, shortblade ${raw.shortblade} -> ${built.shortblade}`);
  assert.ok(built.handtohand >= 0 && built.handtohand < RAW_HANDTOHAND,
    `the character is still Morrowind.esm's raw "player" record (Hand-to-hand ${built.handtohand}): chargen's rebuild did not take, and measuring it would measure a placeholder`);
  // The rebuilt health maximum is a base change: the server takes one per 10 s, so the pool's
  // first step waits until the peer holds the new one and the window has passed.
  if (bars0) {
    await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) !== ${bars0.b}`, STEP, 'the peer holds the rebuilt health maximum')
      .catch(() => ctx.log(`  (the rebuilt health maximum is still ${bars0.b} on the peer: the same as the raw record's)`));
  }
  await ctx.sleep(11_000);
  await raisePool(c, 200);
  await focus(c);

  // THE CHARACTER'S OWN NUMBERS, as the client holds them (no seam beyond chargen's own rebuild).
  const own = { agility: await attrOf('agility'), luck: await attrOf('luck'), skills: {} };
  for (const k of KITS) own.skills[k.skill] = await skillOf(k.skill);
  ctx.log(`THE CHARACTER (as chargen built it; no seam): agility ${own.agility}, luck ${own.luck}, ${KITS.map((k) => `${k.skill} ${own.skills[k.skill]}`).join(', ')}`);

  const arm = async (kit) => {
    if (kit.weapon) {
      await c.cmd(`equip:${kit.weapon}:16`);
      await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(kit.weapon)}) >= 0`, 15_000, `the ${kit.weapon} is in hand`);
    } else {
      await c.cmd('unequip:16');
      await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(DAGGER)}) < 0`, 15_000, 'the right hand is empty (fists)');
    }
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, `${kit.name} raised`);
  };
  const heal = async () => { const b = await barsOf(c); if (b && b.c > 0 && b.c < b.b) await c.cmd(`sethp:${b.b}`); };
  // The peer's lines since t0, rolls paired with their blows.
  const pairsSince = (t0) => pairRolls(srvEvents(ctx, 'simpeer.output', 2_000_000)
    .filter((e) => Date.parse(e.ts) >= t0 - 500).map((e) => String(e.text ?? '')));

  const segments = [];
  const missing = [];
  const mirrorN = async (k) => Number(await c.eval(`String(window.omw.state[${JSON.stringify(k)}]||"0")`)) || 0;
  const selfMiss0 = await mirrorN('selfMiss'), firstBlow = Date.now(); // OT3-1093
  // One mark, both kits: swing until SWINGS blows have been rolled on it, it dies, or the budget ends.
  async function fight(label, rec, getTarget) {
    for (const kit of KITS) {
      const t = await getTarget();
      if (!t || t.dead) { ctx.log(`  ${label}: down before the ${kit.name}`); missing.push(`${label}/${kit.name} (the mark was down)`); continue; }
      await heal();
      await arm(kit);
      const lo = await skillOf(kit.skill);
      const t0 = Date.now();
      const enough = async () => {
        const r = await getTarget();
        return !r || r.dead || pairsSince(t0).filter((p) => p.victim === rec).length >= SWINGS;
      };
      const r = await swingUntil(ctx, c, getTarget, enough, { budgetMs: SEGMENT_MS, maxSwings: SWINGS * 3 });
      if (r.arrested) await closeWindows(ctx, c).catch((e) => ctx.log(`  (${e.message})`));
      await ctx.sleep(1_500); // the last blow's lines reach the server log
      const hi = await skillOf(kit.skill);
      own.skills[kit.skill] = hi;
      const pairs = pairsSince(t0).filter((p) => p.victim === rec);
      const seg = { label, rec, kit: kit.name, skill: kit.skill, range: [lo, hi], swings: r.swings, pairs };
      segments.push(seg);
      const j = judgeRate(pairs);
      const v0 = pairs[0];
      // What vanilla gives this character at FULL fatigue against this victim at full fatigue.
      const full = v0 && v0.vagi !== undefined
        ? vanillaChance({ skill: lo, agi: own.agility, luck: own.luck, fterm: fatigueTerm(1, 1) }, { agi: v0.vagi, luck: v0.vluck, fterm: fatigueTerm(1, 1) }).chance
        : NaN;
      const mean = pairs.length ? pairs.reduce((s, p) => s + p.chance, 0) / pairs.length : NaN;
      ctx.log(`SEGMENT ${label} / ${kit.name}: ${r.swings} swings, ${pairs.length} rolls; ${kit.skill} ${lo}${hi !== lo ? '->' + hi : ''}; mean chance ${f1(mean)} (vanilla at full fatigue ${full}); hits ${j.observed} of ${j.n}, expected ${f1(j.expected)} +- ${f1(j.sd)} (z ${f1(j.z)})${r.died ? '; the swinger died' : ''}${r.arrested ? '; arrested' : ''}`);
      for (const p of pairs.slice(0, 4)) ctx.log(`    roll chance=${p.chance} ${p.skillId}=${p.skill} agi=${p.agi} luck=${p.luck} fterm=${p.fterm} | victim ${p.victim} agi=${p.vagi} luck=${p.vluck} fterm=${p.vfterm} defended=${p.defended} | attack=${p.attack} defense=${p.defense} -> ${p.success ? 'HIT' : 'miss'} (${p.fate})`);
      if (!pairs.length) missing.push(`${label}/${kit.name} (${r.swings} swings, no roll)`);
      if (r.died) await heal();
    }
  }

  // --- 1. the mudcrab on the shore (shared, Fight 83)
  await snapTo(ctx, c, { x: CRAB_AT.x + 200, y: CRAB_AT.y, z: CRAB_AT.z }, { cell: SEYDA, what: 'the shore west of Seyda Neen', within: 600 });
  const crabAlive = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true&&Math.hypot(r.x-(${CRAB_AT.x}),r.y-(${CRAB_AT.y}))<=900;})()`;
  if (await c.waitFor(crabAlive, 120_000, `the placed ${CRAB}`).then(() => true, () => false)) {
    await fight('mudcrab', CRAB, leashed(() => probeOf(c, CRAB), CRAB_AT, 900));
  } else missing.push('mudcrab (none standing)');

  // --- 2. a rat: the levelled roll of -2,-7 (none placed near Seyda Neen)
  await heal();
  await snapTo(ctx, c, RAT_SPOT, { what: 'the levelled spawns of -2,-7', within: 600 });
  const RAT = `(function(){var pr=JSON.parse(window.omw.state.actorProbe||"{}");for(var k in pr){if(/^rat/.test(k)&&!pr[k].dead&&(pr[k].n||1)===1)return k;}return "";})()`;
  let rat = '';
  for (const until = Date.now() + 90_000; !rat && Date.now() < until; await ctx.sleep(2_000)) rat = String(await c.eval(RAT));
  if (rat) {
    ctx.log(`the rat: "${rat}"`);
    const home = await probeOf(c, rat);
    await snapTo(ctx, c, { x: home.x + 250, y: home.y, z: home.z + 16 }, { what: `near the ${rat}`, within: 500 });
    await fight('rat', rat, () => probeOf(c, rat));
  } else {
    ctx.log(`NO RAT: the levelled roll of -2,-7 left none alone (probe ${await c.eval('Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).join(" ")')})`);
    missing.push('rat (none rolled)');
  }

  // --- 3. a commoner (a peaceful townsperson: the first blow forks it into this character's phase)
  await heal();
  await snapTo(ctx, c, { x: GUARD_AT.x - 400, y: GUARD_AT.y - 600, z: GUARD_AT.z }, { cell: SEYDA, what: 'Seyda Neen', within: 600 });
  let X = null;
  try { X = await pickShared(ctx, [c], PEACEFUL, 90_000); } catch (e) { ctx.log(`NO COMMONER: ${e.message}`); missing.push('commoner (none standing)'); }
  if (X) {
    const home = await probeOf(c, X);
    ctx.log(`the commoner: "${X}" at ${Math.round(home.x)},${Math.round(home.y)}`);
    await snapTo(ctx, c, { x: home.x + 120, y: home.y, z: home.z + 8 }, { what: `beside "${X}"` });
    await fight('commoner', X, () => probeOf(c, X));
  }
  if (String(await c.eval('window.omw.state.uiMode')) !== 'none') await closeWindows(ctx, c).catch(() => {});

  // --- 4. an Imperial Guard (a crime, so last)
  await heal();
  await snapTo(ctx, c, { x: GUARD_AT.x + 150, y: GUARD_AT.y, z: GUARD_AT.z }, { cell: SEYDA, what: 'beside a guard', within: 600 });
  if (await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, STEP, 'a guard in the probe').then(() => true, () => false)) {
    await fight('guard', GUARD, () => probeOf(c, GUARD));
  } else missing.push('guard (none in the probe)');

  // ---------------------------------------------------------------- verdicts
  const all = segments.flatMap((s) => s.pairs.map((p) => ({ ...p, seg: s })));
  const fails = [];
  ctx.log(`ROLLS: ${all.length} in ${segments.length} segments; not measured: ${missing.join(', ') || 'none'}`);
  const old = all.filter((p) => p.agi === undefined);
  if (old.length) fails.push(`${old.length} of ${all.length} rolls carry no inputs (agi=, vagi=, attack=...): the peer predates OT3-1085, rebuild it`);
  const faults = [];
  for (const p of all) {
    const f = rollFaults(p, { agility: own.agility, luck: own.luck, skills: { [p.seg.skill]: p.seg.range } });
    if (f.length) faults.push(`${p.seg.label}/${p.seg.kit}: ${f.join('; ')}`);
  }
  ctx.log(`rolls at numbers that are not the character's, or not vanilla's: ${faults.length}${faults.length ? ' e.g. ' + faults.slice(0, 4).join(' | ') : ''}`);
  if (faults.length) fails.push(`${faults.length} of ${all.length} rolls were not this character's vanilla roll: ${faults.slice(0, 3).join(' | ')}`);
  const byKit = KITS.map((k) => ({ k, j: judgeRate(all.filter((p) => p.seg.kit === k.name)) }));
  for (const { k, j } of byKit) {
    ctx.log(`HIT RATE ${k.name}: ${j.observed} of ${j.n}, the dice promise ${f1(j.expected)} +- ${f1(j.sd)} (z ${f1(j.z)})`);
    if (j.n === 0) fails.push(`no roll with the ${k.name} at all: nothing measured`);
    else if (!j.ok) fails.push(`with the ${k.name} ${j.observed} of ${j.n} blows hit where the logged chances promise ${f1(j.expected)} +- ${f1(j.sd)}: the outcome is not the roll`);
  }
  const jAll = judgeRate(all);
  ctx.log(`HIT RATE overall: ${jAll.observed} of ${jAll.n}, expected ${f1(jAll.expected)} (z ${f1(jAll.z)}); live 2026-12-01 had 2 of 127`);
  for (const p of all.slice(0, 1)) { const v = rollVanilla(p); ctx.log(`first roll recomputed: attack ${f1(v?.attack)} defense ${f1(v?.defense)} chance ${v?.chance} (logged ${p.chance})`); }
  // OT3-1093: the feel follows the peer's roll.
  // Every miss of the run, also one at a body beside the mark: its cue is counted too.
  const peerMisses = pairsSince(firstBlow).filter((p) => !p.success).length;
  const cues = (await mirrorN('selfMiss')) - selfMiss0;
  const predicted = await mirrorN('hitPredicted');
  ctx.log(`OT3-1093: the peer rolled ${peerMisses} misses; the client played ${cues} miss cues from its verdicts; local hit predictions ${predicted}`);
  if (predicted > 0) fails.push(`the client predicted ${predicted} hits from its own roll (hitPrediction must be off by default: the peer's roll is the one that lands)`);
  const [how, why] = cueVerdict(peerMisses, cues);
  ctx.log(`VERDICT 1918 ${how}: ${why}`);
  if (how !== 'PASS') fails.push(`VERDICT 1918 ${how}: ${why}`);
  const errs = c.luaErrors();
  if (errs.length) fails.push('Lua errors:\n' + errs.join('\n'));
  assert.ok(fails.length === 0, 'a fresh character\'s blows are not rolled as vanilla rolls them:\n  - ' + fails.join('\n  - '));
  ctx.log('PASS: every blow was rolled at this character\'s own numbers, by vanilla\'s formula, and hit as the dice say');
}
