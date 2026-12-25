// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE QUEST MATRIX RUNNER'S PURE PARTS (s710, OT3-865). No harness: server/test/qm-runner.test.ts
// pins them. Library, not a scenario (leading underscore).
//
// What the 349d6da7 solo run (128 plans, 89 blocked) taught:
//   - ONE CHARACTER FOR EVERY PLAN poisons the later plans. c3_destroydagoth's script steps (the
//     2nd plan) and the sleepers' seams put the character at the endgame (Dralas Gilu's and
//     Kaushad's "after Dagoth Ur" greetings answered); a2_4_milo_hola_go's seam a2_4_milogone 20
//     made SpyMasterScript disable Caius Cosades (9 plans "not seen"); fg_killcronies 10 made
//     eydisScript and lorbumolScript StartCombat (16 plans: "noopen", the window refused in
//     combat); its seam killed Lorbumol; b1_urshilakukill killed Nibani Maesa (4 plans: no-npc);
//     fg_beneranbounty's seam fg_vas 100 answered "vas" with the after-the-quest line. So each
//     plan gets a FRESH character by default (QUEST_FRESH=0 keeps one for the whole run).
//   - A `dead` seam travels to the victim and the talk then ran in the victim's cell (persius
//     mercius, hrundi, sjoring hard-heart, kurapli, gindrala hleran, velanda omani, nevena ules,
//     yngling half-troll "not seen"): travelling seams go first, then the step's own cell.
//   - QUEST_OUT named a host path the harness container cannot see (EACCES on mkdir): the
//     harness mounts it now, and a failed write falls back to quest-matrix/ in the checkout.

const OFF = /^(0|false|off|no|run)$/i;

/** One fresh character per plan, unless QUEST_FRESH says one character plays the whole run. */
export const freshPerPlan = (env) => !OFF.test(String(env.QUEST_FRESH ?? '1'));

/** The step's seams in the order the runner meets them: the ones that travel (a `dead` seam with
 *  a cell walks to the victim, a `talk` seam to the speaker) first, so the step's own cell and its
 *  NPC-side seams (disposition, local, both run on the speaker's ref) come after the last trip. Stable
 *  otherwise; seamWhen says which of the rest wait for the speaker. */
export function seamOrder(seams) {
  const list = Array.isArray(seams) ? seams : [];
  const travels = (s) => seamWhen(s) === 'trip';
  return [...list.filter(travels), ...list.filter((s) => !travels(s))];
}

/** The quest a plan plays: its id, or for another way through a quest ("hh_bankfraud+100") the quest's. */
export const questOf = (plan) => plan.quest ?? plan.id;

/** True when the character's journal for the quest already stands past this step's stage (a line
 *  of an earlier step set a later stage too: athyn sarethi's "redoran hortator" sets 10 with 5). */
export function alreadyPast(journal, stage) {
  if (stage === undefined || stage === null) return false;
  const j = Number(journal);
  return Number.isFinite(j) && j > Number(stage);
}

/** True when a step needs no playing: its stage is already past, or it is the greeting the previous
 *  step's script forced (`forced`, OT3-884: ulyneFollow writes FG_Vas 70 and ForceGreetings, and
 *  Ulyne's greeting writes 80 on the spot) and the journal already reads its stage. */
export function stepPassed(journal, step) {
  if (alreadyPast(journal, step?.stage)) return true;
  return !!step?.forced && Number.isFinite(Number(journal)) && journal !== null && Number(journal) >= Number(step.stage);
}

/** Where the matrix JSON goes: QUEST_OUT (relative to the checkout), else
 *  quest-matrix/<run id>-<mode>[-classes].json under it. `join`/`isAbsolute` from node:path. */
export function matrixPath(env, root, runId, mode, { join, isAbsolute }) {
  if (env.QUEST_OUT) return isAbsolute(env.QUEST_OUT) ? env.QUEST_OUT : join(root, env.QUEST_OUT);
  const classes = /^(1|true|on|yes)$/i.test(env.HARNESS_SCRIPT_CLASSES ?? '') ? '-classes' : '';
  return join(root, 'quest-matrix', `${runId}-${mode}${classes}.json`);
}

/** The place a matrix goes when its own path cannot be written: quest-matrix/ in the checkout,
 *  under the same file name. */
export const fallbackPath = (root, out, { join, basename }) => join(root, 'quest-matrix', basename(out));

// ---- THE APPROACH (OT3-870): moveNear/talkTo in _dialogue.mjs use these.
// The 80f43aa0 runs: moveNear measured FLAT (x, y) to the page's probe and stopped there, while the
// quest bot's Activate measures 3D to the nearest living body (questbot.lua findNpc, TALK_RANGE
// 220). Eydis Fire-Eye in pair mode read near on the flat and 293-303 u at the Activate on every
// try, every plan after the 45th (a body ~300 u below the floor we stood on); Lorbumol read
// 847k-900k u (growing plan by plan: a body falling out of the world); Berwen 2.9-3.0k and 10k.
// The flat check never snapped, so the three re-approaches were the same no-op. And a snap 60 u
// to one side lands short when that side is a wall, a bed or the other player (s722: Risi
// Ice-Mane, 249 u after 3 tries, B standing in the hut beside her).

export const flatDist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const dist3 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (Number(p.z) || 0) - (Number(q.z) || 0));

/** A body this far above or below us is not "on another floor": it fell out of the world (or
 *  stands where nothing stands). The runner does not follow it there; it says so. */
export const FELL_DZ = 1_000;

/** Where around the NPC each try stands: the caller's side first, then a third of a turn either
 *  way (never the opposite side: in a pair the other player takes side + PI). */
export function approachSides(side = 0, tries = 3) {
  const turns = [0, Math.PI / 3, -Math.PI / 3, Math.PI / 6, -Math.PI / 6];
  return Array.from({ length: Math.max(1, tries) }, (_, i) => side + turns[i % turns.length]);
}

/** Where to stand 60 units beside `pos`, outdoors never over the border of the speaker's own cell `key`:
 *  goTo waits for that cell, and co_7's Dralora stands 56 units from the next one. */
export function besideSpot(key, pos, side = 0) {
  const spot = [pos[0] + 60 * Math.cos(side), pos[1] + 60 * Math.sin(side)].map(Math.round);
  const cell = /^(-?\d+),(-?\d+)$/.exec(key);
  if (!cell) return spot;
  return spot.map((v, i) => { const low = Number(cell[i + 1]) * 8192; return Math.max(low + 4, Math.min(low + 8188, v)); });
}

/** How we stand to the NPC: the 3D distance the Activate uses, the flat one, and the height gap
 *  (positive: the NPC is above us). `ok` once within `reach`; `fell` when the gap says the body is
 *  out of the world. Null when either position is unknown. */
export function standing(npc, me, reach) {
  if (!npc || !me) return null;
  const d = dist3(npc, me);
  const dz = (Number(npc.z) || 0) - (Number(me.z) || 0);
  return { d, flat: flatDist(npc, me), dz, ok: d <= reach, fell: Math.abs(dz) > FELL_DZ };
}

const r0 = (v) => Math.round(Number(v) || 0);
/** One line for a log or an error: where the probe draws the NPC (and which body), where we are. */
export function describeStanding(npc, me) {
  const at = (p) => (p ? `(${r0(p.x)},${r0(p.y)},${r0(p.z)})` : '(?)');
  // OT3-903: a puppet's row carries the holder's z (hz, the newest pose): drawn and held apart
  // says the copy left its holder's floor on this client; together, the peer's body is there.
  const held = npc && npc.puppet && Number.isFinite(npc.hz) ? `holder z ${r0(npc.hz)}` : null;
  const body = npc ? [npc.puppet ? 'puppet' : 'local', held, npc.dead ? 'dead' : null, Number(npc.n) > 1 ? `${npc.n} bodies` : null].filter(Boolean).join(' ') : 'not in the probe';
  const s = standing(npc, me, Infinity);
  return `npc ${at(npc)} [${body}], us ${at(me)}${s ? `, 3D ${r0(s.d)} u, flat ${r0(s.flat)} u, dz ${r0(s.dz)}` : ''}`;
}

/** What talkTo does after a failed `bot:talk:` (`r`: its report; `lock`: the page's dialogueLock;
 *  `tries`: the window-open answers seen so far for this NPC, this one included):
 *    'approach'  too-far: the NPC moved, or we stood beside the wrong body; approach again
 *    'clear'     a window was open (a ForceGreeting, or a conversation the last step left up):
 *                close it and Activate again
 *    'adopt'     the window is a conversation with THIS NPC that opened again on its own (a script
 *                ForceGreeting, every time we come near): take it as the talk
 *    'fail'      anything else */
export function afterTalk(r, lock, npc, tries = 1, firstTalk = false) {
  const res = String(r?.result ?? '');
  if (/^too-far/.test(res)) return 'approach';
  if (/^window-open/.test(res)) {
    const mine = !!lock && String(lock.ref ?? '').toLowerCase() === String(npc).toLowerCase() && lock.granted === true;
    // OT3-1417: a firstTalk ForceGreeting (Dralas's sleeper line) that opens DURING the Activate
    // is the first talk too: closing it spends TalkedToPC, and the re-Activate hears the next
    // greeting (s1096/s1107 on 2cdbf4ea; the r7c run saw it open before the Activate and adopted).
    if (mine && /Dialogue/.test(res) && firstTalk) return 'adopt';
    return mine && /Dialogue/.test(res) && tries >= 2 ? 'adopt' : 'clear';
  }
  return 'fail';
}

// ---- A SPEAKER THAT IS NOT THERE (OT3-872). The 80f43aa0 matrix waited 60 s to "see" Mehra Milo
// (Caius's "orders" line, the plan's own stage-1 step, PositionCells her to the Ministry of Truth's
// holding cells; the plan still looks in the library), Huleeya and Sondaale of Shimmerene (both
// following the character after "travel together": the follow scripts' stages were set by quest:,
// and the cell round trip left the follower in another cell), and said only "timeout".

/** The next thing to try for a step's NPC that the probe does not list in the step's cell:
 *    'ok'        seen
 *    'enable'    a line of the data Enables it (the plan's `enableable`): enable it (a seam)
 *    'disabled'  disabled here for this character (the page's actorProbeOff) and nothing playable
 *                enables it: blocked, and the row says so
 *    'fetch'     enabled but somewhere else (a line or a script moved it, a follower left behind):
 *                PositionCell it to the plan's spot (a seam: the row says what was fetched)
 *    'gone'      none of that brought it
 *    'dead'      seen, but its only body lies dead (OT3-889: Telasero's dreamers killed Sondaale of
 *                Shimmerene, the escort, and the talk then answered "no-npc"): blocked, said so */
export function unseenAction({ seen, dead = false, disabled, enableable, tried = [] }) {
  if (seen) return dead ? 'dead' : 'ok';
  if (enableable && !tried.includes('enable')) return 'enable';
  if (disabled) return 'disabled';
  if (!tried.includes('fetch')) return 'fetch';
  return 'gone';
}

/** The script line that brings `npc` to `pos` in the cell `target` ({ name, interior }). */
export function fetchLine(npc, target, pos) {
  const [x, y, z] = pos.map((v) => Math.round(Number(v) || 0));
  return target.interior
    ? `${JSON.stringify(npc)}->PositionCell ${x} ${y} ${z + 10} 0 ${JSON.stringify(target.name)}`
    : `${JSON.stringify(npc)}->PositionCell ${x} ${y} ${z + 10} 0 "Seyda Neen"`; // `Position` leaves whoever is indoors there (Pemenie, who had followed into the Caldera mine); any outdoor name does, x and y say where
}

// ---- THE KILL GOES THROUGH THE HOLDER (OT3-881). killnpc: attaches selfkill.lua to THIS client's
// copy. Since the sim peer owns every NPC that copy is a puppet, and a client kill of a puppet is
// exactly the unilateral authorship the model refuses (s40 asserts it never reaches anyone): no
// ActorDeath, no kill credit, no WorldKillCount. On 8f7a1778 it "held" only where the local
// corpse stayed down long enough for this engine's own death counter to read 1 (a calm NPC: the
// peer sends no bars while they do not change); every hostile victim fought back, its bars
// streamed, and the client stood it up ("alive on its holder (hp 104.0), dead here: stood up",
// dovres verethi): the 12 dead-seam blocks. And the peer never saw any of those deaths, so a
// script that runs THERE (ulyneFollow's GetDeadCount "daris adram", bolvynScript's OnDeath) never
// ran: fg_vas@70 and b5_venimhort@50. hitn: strikes the copy, combat.lua relays the blow to the
// peer (limits.harness lets a test hit ride the relay), the peer kills its own body, and the
// death comes back as ActorDeath with this character as the hitter: the server credits the kill
// (charKills) and sends WorldKillCount, which is what GetDeadCount and killCountOf read.

/** One blow: the default [limits] maxHitDamage (1000; a larger one is dropped as over cap). */
export const KILL_DAMAGE = 1000;

/** The harness command for one blow at the nearest living body of `rec`, through the holder. */
export function killHit(rec, damage = KILL_DAMAGE) {
  const r = String(rec ?? '').trim();
  if (!r) throw new Error('killHit: no record');
  return `hitn:${r}:${Math.max(1, Math.round(Number(damage) || KILL_DAMAGE))}`;
}

/** How long a blow's round trip (client -> server -> peer -> death -> server -> WorldKillCount)
 *  may take before the runner strikes again. */
export const KILL_REHIT_MS = 2_500;

/** After a blow: 'done' once this character's GetDeadCount reached `want`; 'wait' while the last
 *  blow may still be on its way; 'hit' to strike again (the blow missed a body that walked off,
 *  or armour took it). */
export function afterHit({ tally, want, sinceHitMs }) {
  if (Number(tally) >= Number(want)) return 'done';
  return Number(sinceHitMs) < KILL_REHIT_MS ? 'wait' : 'hit';
}

/** A blocked row's `why` and the log tail that rode its error. The harness's waitFor appends
 *  "--- last logs ---" and the client's last lines; sliced to 400 characters together, the tail
 *  ate everything a runner error said after it (every 8f7a1778 dead-seam row lost its killCountOf
 *  and probe row). The why keeps the head (900 characters); the tail goes to the scenario log. */
export function splitWhy(message, max = 900) {
  const [head, ...rest] = String(message ?? '').split('\n--- last logs ---\n');
  return { why: head.slice(0, max), tail: rest.join('\n').slice(-1_500) };
}

/** A short note at the end of a stop's head, where splitWhy keeps it: before the client's last lines, inside the `max` characters. */
export function noteInWhy(message, note, max = 900) {
  const cut = '\n--- last logs ---\n', [head, ...rest] = String(message ?? '').split(cut);
  return [head.slice(0, max - note.length) + note, ...rest].join(cut);
}

/** The spots a `dead` seam kills at, in order (OT3-884), as { cell, pos, count }: its `spots` (every
 *  placed body, when n > 1: FG_RatHunt's cave rats, one in Drarayne Thelas' house and two in her
 *  storage) grouped by cell, the seam's own cell first; `count` is how many bodies stand there.
 *  Without spots, the seam's own spot (count n); without a cell, one spot with none (kill where we
 *  stand). */
export function killSpots(seam) {
  const n = Math.max(1, Number(seam?.n ?? 1));
  const spots = (Array.isArray(seam?.spots) ? seam.spots : []).filter((x) => x && x.cell && Array.isArray(x.pos));
  if (!spots.length) return [seam?.cell && Array.isArray(seam.pos) ? { cell: seam.cell, pos: seam.pos, count: n } : { cell: null, pos: null, count: n }];
  const by = new Map();
  for (const x of spots) {
    const row = by.get(x.cell);
    if (row) row.count++;
    else by.set(x.cell, { cell: x.cell, pos: x.pos, count: 1 });
  }
  const own = seam?.cell && by.get(seam.cell);
  if (own && Array.isArray(seam.pos)) own.pos = seam.pos;
  return [...(own ? [own] : []), ...[...by.values()].filter((x) => x !== own)];
}

// ---- A CHARACTER THE SEAM'S VICTIM KILLED (OT3-884). a1_sleepers_neldris on 8f7a1778+2d2a7e16:
// the dead seam's trip killed Dagoth Hlevul, but the fresh level-1 character died too (seconds
// after the kill, already on the way out) and the server respawned it in Seyda Neen (player.death,
// respawn.sent -2,-9). The page still read the cell it had left, so solo ran its next script line
// on a door of the shrine it no longer stood in ("no ref of door_cavern_doors10"), and pair waited
// 60 s at 6,-7 for Neldris Llervu while standing in Seyda Neen, then "fetched" her there.

/** How many times the server logged this character's death (`"event":"player.death"` with its
 *  name) in a server log tail. */
export function deathsOf(log, name) {
  const want = JSON.stringify(String(name ?? ''));
  let n = 0;
  for (const line of String(log ?? '').split('\n')) if (line.includes('"event":"player.death"') && line.includes(`"name":${want}`)) n++;
  return n;
}

/** How many deaths of `rec` the server put down to this character: of its own copies (phase.phase_copy_death names it), or of
 *  the shared body (the quest.ondeath_grant that names it stands right before the world.kill; only with script classes on).
 *  The page's mirror names only the record that died last: two deaths within half a second, and it never says the first. */
export function creditsOf(log, name, rec) {
  const me = JSON.stringify(String(name ?? '')), it = JSON.stringify(String(rec ?? '').toLowerCase());
  let copies = 0, grants = 0, granted = false;
  for (const raw of String(log ?? '').split('\n')) {
    if (raw.includes('"event":"phase.phase_copy_death"')) { if (raw.toLowerCase().includes(`"recordid":${it}`) && raw.slice(raw.indexOf('"names":')).includes(me)) copies++; }
    else if (raw.includes('"event":"quest.ondeath_grant"')) { const to = /"to":\[([^\]]*)\]/.exec(raw); granted = !!to && to[1].split(',').includes(me); }
    else if (raw.includes('"event":"world.kill"')) { if (granted && raw.toLowerCase().includes(`"refid":${it}`)) grants++; granted = false; }
  }
  return Math.max(copies, grants);
}

// ---- A CHARACTER THAT DIES BETWEEN THE CHECKS, A SPEAKER OFF ITS FLOOR (OT3-889). The fb598a53
// matrix had four new blocks, three of them a fresh level-1 character killed by a cell's hostiles
// where OT3-884 did not look (it counts deaths only around the talk step's own trip):
//   - fg_telasero@75 (pair A): Telasero's dreamers (Fight 90) killed it after step 70; the respawn
//     put it in Seyda Neen, so the "enable" and "fetch" of Sondaale ran through Seyda Neen's door
//     (chargen_ship_trapdoor, the plans' via for -2,-9) and she was "not seen" there. B's escort lay
//     dead: "no-npc".
//   - b2_ahemmusasafe@25 (pair): Kardryn, Je Tee, Kar Alber, Brelda Quintella and a golden saint
//     (Fight 90) in Ald Daedroth's antechamber. A died as Hlireni's window opened ("closed-again":
//     a dead player's client tears the window down); B died after step 20, travelled back from
//     Seyda Neen, died again there and fetched Hlireni through Seyda Neen's door. The solo run of
//     the same plan logged two DIED seams.
//   - b6_omanihort@50 (pair A): Navil Ienith (Fight 100) in Dren's villa: 12 blows "no victim",
//     killCountOf unset, the probe row gone, and not one CombatHit on the peer -- the character
//     struck from Seyda Neen. B, after it, killed Orvas Dren normally.
// None is the product's: those NPCs are hostile in the game. What was missing is the runner
// seeing it: a death since the last step is a seam, a death inside a step is named in its block,
// and the talk and the kill travel again after one (twice and once at most).
// And a2_4_milo_hola_go@1 (solo): the sim peer's Blatta Hateria stood 240 u below the deck the
// ESM places her on (z -154 for 86, in the harbour under her ship); our first snap landed on the
// deck, the warp beside her body fell to the seabed. A speaker drawn on another floor than its
// placed spot is fetched back to it (a seam) and approached again; why she was there: OT3-890.

/** A body this far above or below the spot the plan places it on stands on another floor. */
export const OFF_SPOT_DZ = 150;

/** True when the probe draws `npc` on another floor than the plan's spot `pos` ([x, y, z]). */
export function offSpot(npc, pos, dz = OFF_SPOT_DZ) {
  if (!npc || !Array.isArray(pos) || pos.length < 3) return false;
  const z = Number(npc.z), pz = Number(pos[2]);
  if (!Number.isFinite(z) || !Number.isFinite(pz)) return false;
  return Math.abs(z - pz) > dz;
}

// OT3-903: WHAT MOVED A PLACED NPC OFF ITS SPOT, said whether s710 passes or not. The drop is in
// no kept log: a passing s710 keeps no peer log, and the client's console is printed only on a
// failure. The peer now names every mp move of a content NPC on the holder (actors.lua
// noteNpcMove/watchLanding/grantPose) and placeheal's "fell off its spot" line ends with the last
// one ("last mp move: grant 0.4s ago, z 74 -> -154", or "no mp move ...: it fell"); the client
// says "off its holder's floor" when it snaps its copy back up (puppet.lua). These are the lines.
export const DROP_LINE = /fell off its spot|puts it under its own spot|under its spot -> put on its spot|dropped it from z|off its holder's floor/;

/** The lines of `text` matching DROP_LINE not reported before (`seen`, a Set the caller keeps; a
 *  deduplicated tail's "(xN)" count is not part of a line), at most `max` per call. */
export function dropLines(text, seen, max = 12) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    if (!DROP_LINE.test(raw)) continue;
    const line = raw.replace(/\s+\(x\d+\)$/, '').trim().slice(0, 400);
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

/** The note a step's block carries when the character died in it (`died` deaths since the last
 *  step ended), put FIRST so the 900-character why keeps it; '' when it did not. */
export function diedNote(died, cell) {
  const n = Number(died) || 0;
  return n > 0 ? `[the character died ${n === 1 ? 'once' : `${n} times`} since the last step (player.death); it stands in "${cell}" now] ` : '';
}
// ---- THE fb598a53 PLANNER BLOCKS (OT3-888).
// A1_SleepersAwake 1: Dralas Gilu's sleeper greeting wants sleeperOn 1, which sleeperScript writes
// from GameHour (1 only outside 6..18), and the run talked at the morning start: "Greeting 9"'s
// NoLore line answered. The plan now carries an `hour` seam, met by resting (rest:, a clock-only
// jump of this character's own clock; s710 runs with [rules] restSky = "personal" so the whole
// offset reaches it), and sleeperScript itself writes the local. At night that script also
// ForceGreetings within 150 u, so the greeting step is `forced`: its result may have run before
// our Activate, which then hears the next greeting.

/** The hours to rest from GameHour `h0` to reach `target` (0..24), or 0 when already within half
 *  an hour of it. */
export function restHoursTo(h0, target) {
  const d = ((Number(target) - Number(h0)) % 24 + 24) % 24;
  return d < 0.5 || d > 23.5 ? 0 : Math.ceil(d * 4) / 4;
}

/** True when GameHour `h` is within `slack` hours of `target`, across midnight. */
export function hourNear(h, target, slack = 1) {
  if (!Number.isFinite(Number(h))) return false;
  const d = Math.abs(((Number(h) - Number(target)) % 24 + 24) % 24);
  return Math.min(d, 24 - d) <= slack;
}

/** The verdict of a plan with no step (OT3-888): `orphan` when nothing in the load order writes its
 *  journal at all (FG_Sanit: cut content, two stages and no setter), else `no-path`. */
export const emptyVerdict = (plan) => (plan?.orphan ? 'orphan' : 'no-path');

/** What a talk step does when the plan's topic is not offered (OT3-888): `teach-and-retalk` (the
 *  old way: Goodbye, topic:, Activate again), or `fail` for a `firstTalk` step whose topic was
 *  taught before the conversation already: a second conversation hears a greeting that ends it
 *  (the Grand Inquisitor's SetFight 100 and Goodbye after his TalkedToPC 0 line). */
export const unofferedTopic = (step, taughtBefore) => (step?.firstTalk && taughtBefore ? 'fail' : 'teach-and-retalk');

// ---- THE DEATHS THE 2771453d PAIR STILL MISSED, AND A CHARACTER KEPT ALIVE (OT3-892).
// Three blocks of the 2771453d pair matrix were a fresh level-1 character killed in a lair the plan
// sends it to, by NPCs that are hostile in the game (the ESM's Fight, met at close range):
//   - fg_tenimbounty@100 (A): Rels Tenim (Fight 90, level 19) in Shallit killed it after the probe
//     saw him standing and before the first blow; killThroughHolder counted deaths from its own
//     start and only after a blow (OT3-889), so it struck 12 times from Seyda Neen: "no victim".
//   - a2_1_kurapli_zallay@50 (A): Zallay Subaddamael (Fight 80, Ashlanders) in his yurt swung his
//     two-hander as it arrived; it died before the standing wait passed and waited 60 s in Seyda
//     Neen for him: "zallay subaddamael seen standing" timed out, and no retry looked at deaths.
//   - fg_telasero@75 (A): Sondaale of Shimmerene (Fight 30, the escort) lay dead in Telasero's
//     lower level; the dreamers there are Fight 90. Blocked as dead, correctly (OT3-889).
// None is the product's or OT3-875's: these deaths were not new in fb598a53, they were first SEEN
// there. Before it the kill seam killed only the client's puppet (OT3-881) and nothing counted a
// death (OT3-884/889 landed in the same range): the 8f7a1778 and 80f43aa0 pair logs carry no
// player.death at all. So the kill seam now counts deaths from before its trip and retries after
// one wherever it happened, and the runner keeps its character alive (keepAliveHp: sethp: back to
// the maximum when a blow took health), saying so on the row as a KEPT ALIVE seam with the lowest
// health seen, so a hostile that should not have fought is still visible. QUEST_KEEPALIVE=0 turns
// it off (the character then dies as a level-1 character does).

/** The runner refills its character's health while it plays (OT3-892), unless QUEST_KEEPALIVE says not. */
export const keepAliveOn = (env) => !OFF.test(String(env.QUEST_KEEPALIVE ?? '1'));

/** The health to set from the client's selfStats mirror ("cur/max"): the maximum when a living
 *  character is below it, else null (full, dead, or no report yet). A dead character is never
 *  "healed": the respawn stands it up (and the server refuses a raise off 0, OT3-322). */
export function keepAliveHp(selfStats) {
  const m = /^(-?[\d.]+)\/(-?[\d.]+)$/.exec(String(selfStats ?? ''));
  if (!m) return null;
  const cur = Number(m[1]), max = Number(m[2]);
  if (!(max > 0) || !(cur > 0) || cur >= max) return null;
  return Math.round(max);
}

/** The KEPT ALIVE seam for a step (OT3-892): '' when no refill was needed. */
export function keptAliveNote({ refills, low, max } = {}) {
  const n = Number(refills) || 0;
  if (n <= 0) return '';
  return `KEPT ALIVE: ${n} sethp refill(s), lowest health ${Math.round(Number(low))}/${Math.round(Number(max))} (health fell during the step: a hostile's blows, or a fall)`;
}

/** True when the character died since `d0` deaths were counted (OT3-892: counted BEFORE the trip,
 *  so a death between the arrival and the first blow is one too). */
export const diedSince = (d0, now) => Number(now) > Number(d0);

// ---- A DEAD SEAM'S SECOND TRY IS TOUGHENED (OT3-909). f8a771dc solo b6_uleshort@50 and pair
// b6_omanihort@50 died twice at "orvas dren druglord" in Dren's villa ("died after 1 blow(s)": the
// character's OWN blows: the count of the hits it made before it died). The game's, not the peer's.
// Morrowind.esm arms the villa past a level-1 character's 35 health: Navil Ienith (Fight 100, so on
// sight; wild viperblade, chop 7-12 at Str 71 plus a 1-20 poison on strike) takes up to ~35 in one
// strike, and once the druglord is struck Galos Farethi (level 28 Warrior, Alarm 90, 430 u from him)
// swings a daedric katana whose full chop (44 x (0.5 + Str/100)) is up to ~60. The 1 s keep-alive
// never sees such a blow hurt, only dead (b6_omanihort solo survived on luck, lowest health
// 8/35; 358f964e's rows too). So after a death in a dead seam, before it travels again, the
// character's maximum is raised from where the respawn put it (a safe cell) with the toughen ladder
// (_journey.mjs, s849's: sethpbase: +60 per 10 s step) to TOUGH_HP, which holds three such blows
// between two refills. Only on the retry: a seam no hostile defends costs nothing.

/** The maximum health a dead seam's second try fights with (OT3-909). */
export const TOUGH_HP = 215;

/** Toughen steps (60 points each) that bring the maximum in the client's selfStats ("cur/max") to
 *  TOUGH_HP before a dead seam travels again (OT3-909): 0 when keep-alive is off (QUEST_KEEPALIVE=0
 *  lets the character die as a level-1 one does) or the maximum already holds it; with no report,
 *  a level-1 character's 35 is assumed. */
export function toughenSteps(selfStats, { keepAlive = true, target = TOUGH_HP } = {}) {
  if (!keepAlive) return 0;
  const m = /^(-?[\d.]+)\/(-?[\d.]+)$/.exec(String(selfStats ?? ''));
  const max = m && Number(m[2]) > 0 ? Number(m[2]) : 35;
  return Math.max(0, Math.ceil((target - max) / 60));
}

// ---- WHERE A SCRIPT LINE RUNS (OT3-891). The 2771453d runs blocked A1_SleepersAwake 5 in solo and
// pair alike: the move to Caius's house was sent on a ref the mwscript: hook could not find, so it
// never ran ("mpTestRunScript: no ref of ..."), and the 90 s wait said "console: " because the
// console was read before the line was even sent. Solo stood in 0,-8 (the door back from Dralas
// Gilu's house opens there), a cell the plans name no via for, and took the probe's "mudcrab": a
// leveled spawn (@0xb7, no content file), which the hook skips. Pair stood in 0,-7, whose via was
// prisonmarker: a hidden marker no Lua object list holds (the planner skips them now).

/** The statics the engine leaves out of Lua's object lists (Misc::ResourceHelpers::isHiddenMarker). */
export const HIDDEN_MARKERS = new Set(['prisonmarker', 'divinemarker', 'templemarker', 'northmarker']);
const usable = (id) => typeof id === 'string' && id !== '' && !HIDDEN_MARKERS.has(id.toLowerCase());
const GRID = /^(-?\d+),(-?\d+)$/;

/** The records a script line can run on from cell `here`, best first: the plan's via for it; outdoors, a
 *  via of a neighbouring cell (the hook searches the 3x3 around the player); then the actors the probe
 *  lists that are content refs (an id that is not a generated "@0x..."), alive. More than one, because the
 *  first can be switched off for this character: co_9 20 stood 90 s at the Raven Rock mine door, which its
 *  own quest had not built yet (fa9f1157: "nearestContentRef ex_colony_minedoor ... enabled=false"). */
export function viasFor(here, cells, probe) {
  const out = [];
  const add = (id) => { if (usable(id) && !out.includes(id)) out.push(id); };
  add(cells?.[here]?.via);
  const g = GRID.exec(String(here ?? ''));
  if (g) {
    const [x, y] = [Number(g[1]), Number(g[2])];
    for (const [key, row] of Object.entries(cells ?? {})) {
      const h = GRID.exec(key);
      if (h && Math.abs(Number(h[1]) - x) <= 1 && Math.abs(Number(h[2]) - y) <= 1) add(row?.via);
    }
  }
  for (const [rec, row] of Object.entries(probe ?? {})) {
    if (rec.includes(':') || !row || row.dead === true) continue;
    if (typeof row.id === 'string' && row.id.startsWith('@')) continue; // a leveled spawn or a copy: no content ref
    add(rec);
  }
  return out;
}
/** The first of them, or null. */
export const viaFor = (here, cells, probe) => viasFor(here, cells, probe)[0] ?? null;

/** When a talk or kill step's seam is applied: 'trip' (it walks to its victim, or to somebody whose line
 *  brings the victim out), 'before' (it can decide who stands where, and needs nobody: bm_moonsugar 10
 *  looked for Severia Gratius, whom BM_Morale 100 brings, before it was set), 'here' (in the cell, before
 *  the speaker is looked for) or 'speaker' (on the speaker, or once they are there). */
export function seamWhen(s) {
  if (s && (s.k === 'dead' || s.k === 'talk' || s.k === 'put' || s.k === 'led') && !!s.cell && Array.isArray(s.pos)) return 'trip';
  return ['journal', 'faction', 'vampire'].includes(s?.k) ? 'before' : s?.k === 'global' || (s?.k === 'hour' && s.shows) ? 'here' : 'speaker'; // an hour that brings the speaker out comes before we look for them
}

/** ... in a kill step. A global beside deaths to travel to is what brings the victims out (tr_mhattack 30: while
 *  FabAttack is 0 the fabricants' own script says Disable, and the first run waited 60 s for nobody): it goes first. */
export const killSeamWhen = (s, seams) => (s?.k === 'global' && (seams ?? []).some((x) => x?.k === 'dead' && seamWhen(x) === 'trip') ? 'before' : seamWhen(s));
/** Whether a step asks for more than one kind of victim: killCountOf names only the last record that died,
 *  and beside guards who fight too that is often the other kind. */
export const severalKinds = (step) => new Set([step?.npc, ...(step?.seams ?? []).filter((s) => s.k === 'dead').map((s) => s.npc)].filter(Boolean).map((x) => String(x).toLowerCase())).size > 1;

/** The stages that say a step's script has done its work: its own, and every higher one the plan itself plays. A script
 *  can write the next stage a frame later (bm_beasts: 40 with the arrow, 50 at once after it), and the page never shows 40. */
export function stagesReached(plan, step) {
  const own = (step.oneOf ?? [step.stage]).map(Number), top = Math.max(...own);
  return [...new Set([...own, ...(plan?.steps ?? []).flatMap((x) => x.oneOf ?? [x.stage]).map(Number).filter((n) => n > top)])];
}
/** Where the journal stands for such a step: 'no' (not there yet), 'here', 'past' (at a later stage) or 'other': at a higher
 *  number that is another way or another end than this plan's (bm_beasts 105: the bear died). A higher number the plan left out
 *  for any other reason (nobody sets it, somebody is dead by then) is later, not elsewhere. */
export function stageCame(journal, plan, step) {
  const j = Number(journal), own = (step.oneOf ?? [step.stage]).map(Number);
  if (journal === undefined || journal === null || !Number.isFinite(j)) return 'no';
  if (own.includes(j)) return 'here';
  if (j <= Math.max(...own)) return 'no';
  if (stagesReached(plan, step).includes(j)) return 'past';
  const why = (plan?.skipped ?? []).find((x) => Number(x.stage) === j)?.why;
  return (plan?.finished ?? []).map(Number).includes(j) || !why || /^(another (branch|way)|an ending of its own|not on the way|the same death)/.test(why) ? 'other' : 'past';
}

/** The INFO a conversation opened with: the first response of the report that is not a voice bark.
 *  The report's `info` is the LAST INFO heard, and a combat bark said during the talk (the "attack"
 *  voice of an NPC whose greeting set Fight 100) came last: the 2771453d rows named an Attack
 *  voice line as the Grand Inquisitor's "greeting" (OT3-891). */
export function greetingInfo(r) {
  const said = Array.isArray(r?.responses) ? r.responses.find((x) => x && x.type !== 'voice' && x.info) : null;
  return said ? String(said.info) : r?.info ? String(r.info) : '';
}

/** Whether a Dialogue window already up before the Activate is this step's own first conversation,
 *  to be taken as the talk rather than closed (OT3-891). Only for a `firstTalk` step: closing it
 *  spends TalkedToPC, and the Grand Inquisitor's second greeting is SetFight 100 and Goodbye (pair
 *  A on 2771453d heard exactly that, 1357629128158639483, after a window with him had opened before
 *  the talk and been closed). Or for a step whose speaker's Hello voice line ForceGreets
 *  (`helloGreets`, OT3-896): that window is vanilla's own first conversation, opened when we came
 *  near (the Grand Inquisitor's is the Hall of Processing Dunmer line 247923152300814562), and a
 *  player would have it. The window must be a conversation this client holds with that NPC. */
export function adoptOpenTalk({ mode, lock, npc, firstTalk, helloGreets }) {
  if (!(firstTalk || helloGreets) || !/^Dialogue$/i.test(String(mode ?? ''))) return false;
  return !!lock && lock.granted === true && String(lock.ref ?? '').toLowerCase() === String(npc ?? '').toLowerCase();
}

// ---- A TOPIC TAUGHT BEFORE THE TRIP (OT3-935). Pair B blocked a2_4_miloprisonsafe at 100 on all
// four pair runs. On fb598a53 and 2771453d both characters closed the window the Grand Inquisitor's
// Hello line opened and heard his TalkedToPC 1 greeting (SetFight 100, Goodbye): fixed by OT3-891/896.
// On 358f964e and f8a771dc B adopted that window and it offered nothing ("offered []", Goodbye not
// set). Not the product, and not one character's conversation reaching the other: the Hello line
// (247923152300814562) has a TalkedToPC == 0 filter and runs on B's own engine, so B's Inquisitor
// had not been talked to there; A's line (30608182281366221362) sets no Fight. The dialogue window
// builds its topic list when it opens and after each answer only (mwgui/dialogue.cpp setPtr ->
// updateTopics; DialogueManager::addTopic does not touch an open window), and the plan's topic
// was taught in the speaker's cell, after the arrival, the item seams and the disposition seam:
// a window the Hello line opened before that teach lists only what the character knew then (a
// fresh character: nothing, and "proper authorization" has a fallback line with no filter, so a
// known topic is always listed). B came into a cell the peer already held around A, the
// Inquisitor there at once, so its Hello came before its teach; A's came after. The topic of a
// step whose first conversation can open on its own (`firstTalk`, `helloGreets`) is now taught
// before the trip to the speaker, so any window that opens on arrival lists it.
/** Whether a talk step's topic is taught before the trip to its speaker (OT3-935). */
/** What a talk step still needs of its speaker's liking (`mood`, the disposition its lines ask for) at the disposition the
 *  window shows; 0 = nothing, or the window does not say. */
export const moodMissing = (step, disposition) => (step?.mood > 0 && Number.isFinite(disposition) ? Math.max(0, Math.ceil(step.mood - disposition)) : 0);
export const teachBeforeTrip = (step) => !!(step?.topic && (step.firstTalk || step.helloGreets));

// ---- THE TWO BLOCKS 358f964e LEFT, ONE PER MODE (OT3-898). Both were the runner's, not the game's:
//   - solo b2_ahemmusasafe@30: Ald Daedroth's antechamber (the witches the 2771453d pair already died
//     to) took the character from 1/35 to 0 between Hlireni Indavel's answer and choice 2, faster
//     than the 1 s keep-alive; the respawn tore the window down ("choice 2: no-dialogue"). OT3-889
//     travelled again after a death at the Activate only, not after one inside the conversation.
//   - pair fg_telasero@100: Hrundi answered INFO 1928280813149921891 ("I heard Sondaale of
//     Shimmerene was dead. You idiot!", filter Dead "sondaale of shimmerene" >= 1, no journal
//     filter, result FG_Telasero 110) over 19680231976348865 (Journal fg_telasero >= 70, the
//     reward). Sondaale died after A's stage 75: A stood in Telasero's lower level through B's
//     steps (13 refills against the dreamers), and the dreamers (Fight 90) killed her in A's sight;
//     an unattributed death counts for every witness (worldstate ActorDeath, OT3-51), as vanilla
//     counts it for its one player. B then found her dead at 75. In solo A leaves for Sadrith Mora
//     at once and the cell unloads with her alive. The game's own rule, met by the runner's pace.

/** True when a conversation that failed should be made again (OT3-898): the character died since it
 *  began (`d0` deaths counted before the talk, `now` after the failure), twice at most. */
/** The end of a talk step whose character died again and again beside the speaker (bm_smugglers 90 on fa9f1157:
 *  Gualtierus Spurius killed it 12 times in 342 s): after the second death nobody goes back. `base`: the deaths
 *  counted when the character first stood there. */
export const TALK_DEATHS = 2;
export const notTalkable = (base, now) => Number(now) - Number(base) >= TALK_DEATHS;
export const notTalkableNote = (npc, n, fight) => `hostile, not talkable here: the character died ${n} times in the talk to ${npc}${fight === undefined || fight === null ? '' : ` (Fight ${fight})`}`;
export const talkAgainAfterDeath = (life, d0, now, max = 2) => Number(life) < max && Number(now) > Number(d0);

/** Where A goes after a step in pair mode, before B plays the same step (OT3-898): the next step's
 *  cell and spot when it is a talk or a kill in ANOTHER cell, the trip a solo character makes at
 *  once; else null (the same cell, the last step, or a script or hook step, which may need A where
 *  it stands: sondaaleFollow wants the escort beside it). */
export function leaveAhead(step, next) {
  if (!next || (next.act !== 'talk' && next.act !== 'kill') || !next.cell || !Array.isArray(next.pos)) return null;
  if (step?.cell && String(step.cell).toLowerCase() === String(next.cell).toLowerCase()) return null;
  return { cell: next.cell, pos: next.pos };
}

// ---- A DEATH BETWEEN THE ARRIVAL AND THE TALK (OT3-911). The f8a771dc matrix blocked two talks the
// character could not hold because it no longer stood where it had arrived:
//   - solo a1_sleepers_neldris@1: the dead seam's trip to Assemanu's shrine killed Dagoth Hlevul and
//     the fresh character fell too, but its player.death reached the server log only after the trip
//     on to Neldris Llervu (6,-7) and bringNpc had already seen her: the server takes a client's
//     PlayerDeath only once the peer's bars read 0 (state.death_unconfirmed, the 5 s resend), so the
//     log lags the death by seconds. The respawn then put it in Seyda Neen during the journal seam,
//     the talk waited 60 s there "sees neldris llervu", and no death retry fired: OT3-889 counts
//     from before the travel, OT3-898 from the conversation's start, and the death was logged
//     between the two.
//   - pair fg_telasero@75 (A): Telasero's dreamers (Fight 90) killed the character once in the step
//     (the travel loop went back), and killed Sondaale, the escort, around it: the talk said
//     "no-npc" (questbot findNpc: no LIVING body of hers nearby), not why.
// So a talk that fails with the character away from the step's cell, or after a death since it
// arrived, or with its speaker lost (no-npc, never seen), travels back to the speaker (bringNpc:
// seen, enabled, fetched, or "lies dead" said as such) and talks once more, a seam on the row; and
// a character already away before the talk goes back before it rather than waiting 60 s.

/** How long a failed talk waits for a death the server has not logged yet (the resend, 5 s, and a
 *  refused first report, up to 15 s: core/playerstate.ts deathRefusedAt). */
export const DEATH_LOG_MS = 15_000;

/** True when cell `here` is not the step's cell `want`: another interior, or an exterior more than
 *  one grid square away (the hook and the speaker's wander span the 3x3). */
export function awayFrom(here, want) {
  const a = String(here ?? '').toLowerCase(), b = String(want ?? '').toLowerCase();
  if (!a || !b || a === b) return false;
  const g = GRID.exec(a), h = GRID.exec(b);
  if (g && h) return Math.max(Math.abs(Number(g[1]) - Number(h[1])), Math.abs(Number(g[2]) - Number(h[2]))) > 1;
  return true;
}

/** Why a failed talk goes back to its speaker and talks once more (OT3-911), or null: `died` (a
 *  death since the character arrived: `arrived` deaths then, `now` after the failure), `away` (it
 *  stands elsewhere: a respawn whose death is not logged yet), `lost` (the talk found no living
 *  speaker: questbot "no-npc", or the probe never listed it). Once per talk (`retried`). */
export function backToSpeaker({ retried, arrived, now, cell, stepCell, why }) {
  if (retried) return null;
  if (Number(now) > Number(arrived)) return 'died';
  if (awayFrom(cell, stepCell)) return 'away';
  if (/\bno-npc\b|\bsees "/.test(String(why ?? ''))) return 'lost';
  return null;
}

// ---- A FOLLOWER THAT NO LONGER FOLLOWS ON THIS CLIENT (OT3-910). fg_vas@70 (solo f8a771dc, and
// 80f43aa0 / 8f7a1778): Daris Adram died through the holder (killStep returned: the client's
// GetDeadCount read the kill) and ulyneFollow never wrote FG_Vas 70. ulyneFollow is a CLIENT-class
// script (script-classes.json: reads-player, story-global) on our puppet of Ulyne Henim, and it
// writes the stage only while GetCurrentAiPackage == 3, which on a puppet is the HOLDER's package
// as it last said (OT3-356 `ap`, change-only, the client's puppets.cpp map). The f8a771dc row's
// KEPT ALIVE came from step 50 (Ulyne's spot, 0,22): a hostile struck the character there, and a
// follower that sides with it is in Combat (0), not Follow. The runner then teleported away and
// PositionCell'd our puppet into the tower; nothing told it the fight was over, so the puppet's
// package stayed what it was when we left, and the script took its else branch (followNow 0).
// The script's own followNow says what it saw: 1 = the package read Follow in its last frame.

/** True when the follower's stage script (ulyneFollow) saw a Follow package in its last frame on
 *  this engine: the lscript: answer (_mwread.mjs localsOf) has the ref and followNow 1. */
export const followerReady = (locals) => !!locals && locals.present === true && Number(locals.vars?.follownow) === 1;

/** What a follower's lscript: answer says, for a seam or a block (OT3-910). */
export function followerNote(locals) {
  if (!locals) return 'no lscript: answer';
  if (locals.present !== true) return 'no ref of it on this engine';
  if (locals.scripted !== true) return 'its local script is not running on this engine';
  const v = locals.vars?.follownow;
  return `followNow ${v === undefined ? 'unset' : v}${typeof locals.d === 'number' ? `, ${locals.d} u from us` : ''}`;
}

// ---- A BODY ANOTHER CHARACTER KILLED IN THE SHARED WORLD (OT3-933). The f8a771dc pair matrix
// blocked 12 B rows (and 358f964e, 2771453d, fb598a53 the same ones) on A's kill one step ahead:
// 11 dead seams "timeout (60000ms) waiting for: <victim> seen standing" (Dagoth Hlevul, Nerer
// Beneran, Daldur Sarys, the cave rats, ...) and fg_vas's kill step "daris adram lies dead". These
// are hostile-by-default quest kill targets: they die in the SHARED world (phase/fork.ts OT3-270),
// the killer keeps them dead through its own `dead` fact, and the body is a `reset` death for
// everyone else, forgotten after UNIQUE_RESET_HOURS (worldstate.ts: 2 game hours, ~4 real minutes
// at timescale 30) and stood up again by the holder (OT3-634) at the next cell entry: the server
// reads the deaths only when it sends a cell (liveDeaths). s489's B waits for that reset; the
// matrix gave B 60 s. So a victim this character did not kill, lying dead where the step stands,
// is waited for by the world clock, the character leaving the cell and coming back once it is due
// (twice at most), and a WAITED seam says so; one that still lies dead blocks as such.

/** worldstate.ts UNIQUE_RESET_HOURS: a story actor's or a quest kill target's shared death. */
export const SHARED_RESET_HOURS = 2;
/** Game hours after the wait began at which the character leaves the cell and comes back (the
 *  entry the server forgets the death at): just past the reset, and once more. */
export const RESET_TRIPS_H = [SHARED_RESET_HOURS + 0.1, SHARED_RESET_HOURS + 0.6];
/** The wait's real-time cap (a clock that does not run, a timescale far below 30). */
export const RESET_REAL_MS = 12 * 60_000;

/** What a victim the probe shows lying dead asks for (OT3-933):
 *    'none'  it stands, or the death is this character's own (`own`: its GetDeadCount counts it;
 *            its `dead` fact keeps the body down for it, nothing to wait for)
 *    'wait'  another character's shared kill, not due yet by the world clock
 *    'trip'  due: leave the cell and come back (trip number `trips`)
 *    'over'  the trips are spent */
export function sharedReset({ dead, own, startH, nowH, trips = 0, at = RESET_TRIPS_H }) {
  if (!dead || own) return 'none';
  if (trips >= at.length) return 'over';
  const d = Number(nowH) - Number(startH);
  if (!Number.isFinite(d)) return 'wait'; // no clock read: the real-time cap decides
  return d >= at[trips] ? 'trip' : 'wait';
}

/** The seam (or the block's reason) for a shared reset wait (OT3-933). */
export function resetNote({ rec, startH, nowH, trips, ms, stood }) {
  const d = Number(nowH) - Number(startH);
  const span = `${Number.isFinite(d) ? `game hours +${d.toFixed(2)}` : 'no game clock'}, ${Number(trips) || 0} trip(s) out and back, ${Math.round((Number(ms) || 0) / 1000)} s`;
  return stood
    ? `WAITED for the shared reset of ${rec} (another character's kill lay dead here; ${span}): it stood again`
    : `${rec} lies dead here, not this character's kill, and did not stand again after the ${SHARED_RESET_HOURS} h shared reset (${span})`;
}

// ---- A SPEAKER THAT WALKED AWAY FROM THE PROBE (OT3-934). Pair B a1_6_addhiranirrinformant 5 on
// f8a771dc: Adaves Therayn walked down the St. Olms waistworks ramp. Four Activates measured her
// 224, 230, 235 and 246 u away ("too-far", over questbot TALK_RANGE), each "approaching again",
// while B never moved: the probe still drew her 157 u away in 3D, under moveNear's 160 u reach, so
// moveNear stood still. The Activate measures the engine's body; the probe row lags a walking
// NPC. So after a too-far Activate the next approach aims at the body the Activate measured
// (the report's npcAt) and stands within a tighter reach.

/** The smallest reach a re-approach asks for (snapBeside lands 60 u from the aim). */
export const REACH_FLOOR = 80;

/** The reach of the approach after `tooFar` Activates that measured the NPC too far (OT3-934):
 *  the caller's (160 by default) at first, then 0.6x per too-far, never under REACH_FLOOR (nor
 *  above the caller's own). */
export function retryReach(reach, tooFar = 0) {
  const r = Number(reach) > 0 ? Number(reach) : 160;
  const n = Math.max(0, Math.floor(Number(tooFar) || 0));
  return Math.max(Math.min(REACH_FLOOR, r), Math.round(r * 0.6 ** n));
}

/** The target an approach aims at (OT3-934): the probe's row, or where the last Activate measured
 *  the body (`at`, the report's npcAt) when it has a finite position. */
export function aimAt(row, at) {
  if (!at || ![at.x, at.y, at.z].every((v) => Number.isFinite(Number(v)))) return row ?? null;
  return { ...(row ?? {}), x: Number(at.x), y: Number(at.y), z: Number(at.z) };
}

// ---- THE SECOND CHARACTER'S TOTALS (OT3-645 audit 2026-11-27). A pair run's totals counted A's
// verdicts only: f8a771dc pair read "seams 126, blocked 2" while 15 of its rows had B blocked, and
// "how far a second character one stage behind gets" is half of the matrix's acceptance.

/** Verdict counts of a matrix's rows ('blocked@50' counts as 'blocked'): A's (`side` 'a'), or B's
 *  ('b': a row's B verdict, else its own, as for a plan with no step that neither played). */
export function matrixTotals(rows, side = 'a') {
  const out = {};
  for (const r of rows ?? []) {
    const v = String((side === 'b' ? r?.b?.verdict : undefined) ?? r?.verdict ?? 'not-run').replace(/@.*/, '');
    out[v] = (out[v] ?? 0) + 1;
  }
  return out;
}

// ---- AN ESCORT THE CELL'S HOSTILES KILL (OT3-936). Pair fg_telasero blocked on every pair run
// (fb598a53 A@75, 2771453d A@75, 358f964e A@100 B@75, f8a771dc A@75 B@100): A's "no-npc" (no
// living Sondaale of Shimmerene after the step-75 trip back), B's Hrundi answering 1928280813149921891
// (Dead "sondaale of shimmerene" >= 1, no journal filter, FG_Telasero 110) over the reward line.
// The runner keeps its own character alive (OT3-892: sethp: refills, a KEPT ALIVE seam) but never
// fights, so Telasero's dreamers (dreamer, dreamer_f_01, dreamer_02 in the lower level; Fight 90)
// live on and kill the escort (Fight 30) around it. Vanilla fails the contract the same way (the
// "dead" line has no journal filter), and a human player clears the route first. So the escort is
// kept alive the way the character is, under the same switch: before a talk with an escort
// (quest-plans.mjs marks `escort` on every talk step of a speaker whose follow script reads
// GetCurrentAiPackage == 3, or whom a line of the plan sends AiFollow / AiEscort with the player),
// the living hostiles the probe lists in the cell are killed through the holder (killThroughHolder,
// the kill seams' hitn: blows), nearest to the escort first, and a CLEARED seam names them.
// QUEST_KEEPALIVE=0 leaves them standing (the escort then dies as it would beside a player who
// does not fight).

/** The AI Fight at which an actor attacks on sight (the dreamers 90, Rels Tenim 90, the
 *  Ashlanders 80; a townsperson 30, a guard lower). */
export const HOSTILE_FIGHT = 80;
/** The most kills one clear makes (a lair is a handful; a runaway list stops here). */
export const CLEAR_MAX = 8;

/** True when a step's talk is with an escort and the runner keeps it alive (OT3-936). */
export const clearsFor = (step, keepAlive = true) => !!(keepAlive && step && step.act === 'talk' && step.escort);

/** Every actor a plan needs standing: its steps' speakers, victims and followers, and its seams'
 *  NPCs (a dead seam's victim is killed by its own seam, never by a clear). Lower case. */
export function planActors(plan) {
  const out = new Set();
  const add = (v) => { if (typeof v === 'string' && v) out.add(v.toLowerCase()); };
  for (const s of plan?.steps ?? []) {
    add(s.npc); add(s.follower);
    for (const x of s.seams ?? []) add(x.npc);
  }
  return out;
}

/** The records to kill around an escort (OT3-936), from this client's probe: living, Fight at or
 *  over `minFight`, not far (a frozen body past the processing range strikes nobody), not a player
 *  or a generated record (a ':' in the key), not one the plan needs (`keep`) nor one already
 *  `tried`; nearest to the escort's row first (else to `at`). */
export function hostilesAround(probe, { escort, keep = [], tried = [], minFight = HOSTILE_FIGHT, at = null } = {}) {
  const skip = new Set([...keep, ...tried, escort].filter(Boolean).map((s) => String(s).toLowerCase()));
  const rows = probe && typeof probe === 'object' ? probe : {};
  const origin = (escort && rows[escort]) || at;
  const d = (r) => (origin && Number.isFinite(Number(r.x)) ? dist3(r, origin) : Infinity);
  return Object.entries(rows)
    .filter(([rec, r]) => r && !rec.includes(':') && !skip.has(rec.toLowerCase()) && r.dead !== true && !r.far
      && Number.isFinite(Number(r.fight)) && Number(r.fight) >= minFight)
    .sort(([a, x], [b, y]) => d(x) - d(y) || a.localeCompare(b))
    .map(([rec]) => rec);
}

/** The CLEARED seam (OT3-936): '' when nothing hostile stood around the escort. */
export function clearedNote({ escort, cell, killed = [], failed = [] }) {
  if (!killed.length && !failed.length) return '';
  const k = killed.length ? `killed ${killed.join(', ')} by hitn: through the holder` : 'killed none';
  const f = failed.length ? `; not killed: ${failed.join(' | ')}` : '';
  return `CLEARED around the escort ${escort} in "${cell}" (Fight >= ${HOSTILE_FIGHT}: they kill the escort otherwise): ${k}${f}`;
}

// ---- THE FULL MATRIX IN SLICES (OT3-645 audit 2026-11-27). Every run so far used the one filter
// '^(a1_|a2_|b[1-8]_|c3_|fg_|ee_)': 129 of the 772 plans, nothing of Tribunal, Bloodmoon, the other
// factions, the rank-ups or the readmissions. All 772 do not fit one QUEST_BUDGET_MIN=720 run (the
// 129-plan pair run took 3.5 h, the solo 1.7 h), so the matrix runs in named slices (QUEST_PRESET),
// which together hold every plan exactly once, and ci/jenkins/run-quest-matrix.sh plays them solo
// then pair and merges the JSONs (mergeMatrices). A plan's slice is decided by its kind, its
// expansion (`exp`: ms_* is Morrowind's and Tribunal's both) and its id's prefix; any quest none
// of the named lines claims is misc's, so a new id can never fall out of the matrix.

// OT3-438 (audit Phase 1 coverage): CX_BackPath, the Wraithguard back path, is the main quest's
// too; `c\d` alone left it in misc.
const MW_MAIN = /^(a\d|b\d[a-z]?|c[\dx])_/;
const MW_GUILDS = /^(fg|mg|tg|mt)_/;
const MW_HOUSES = /^(hh|hr|ht|tt)_/;
const MW_IMPERIAL = /^(ic\d*|il|eb|blades)_/;
const isQuest = (p) => p?.kind === 'quest';
const isBase = (p) => isQuest(p) && p.exp !== 'tribunal' && p.exp !== 'bloodmoon';
const idOf = (p) => String(p?.id ?? '').toLowerCase();

/** The slices, in the order run-quest-matrix.sh plays them. `what` goes in the docs and the log. */
export const PRESETS = {
  main: { what: 'Morrowind main quest (a*_, b*_, c*_)', test: (p) => isBase(p) && MW_MAIN.test(idOf(p)) },
  guilds: { what: 'Fighters, Mages, Thieves Guild, Morag Tong (fg_ mg_ tg_ mt_) + every rank-up and readmission', test: (p) => p?.kind === 'rank' || p?.kind === 'readmit' || (isBase(p) && MW_GUILDS.test(idOf(p))) },
  houses: { what: 'Great Houses Hlaalu, Redoran, Telvanni and the Temple (hh_ hr_ ht_ tt_)', test: (p) => isBase(p) && MW_HOUSES.test(idOf(p)) },
  imperial: { what: 'Imperial Cult, Legion, East Empire Company, Blades (ic*_ il_ eb_ blades_)', test: (p) => isBase(p) && MW_IMPERIAL.test(idOf(p)) },
  tribunal: { what: 'every Tribunal quest (exp tribunal: tr_*, ms_*, merc_*)', test: (p) => isQuest(p) && p.exp === 'tribunal' },
  bloodmoon: { what: 'every Bloodmoon quest (exp bloodmoon: bm_*, co_*)', test: (p) => isQuest(p) && p.exp === 'bloodmoon' },
  misc: { what: 'every other Morrowind quest (ms_ mv_ town_ va_ da_ rules_ ...)', test: (p) => isBase(p) && ![MW_MAIN, MW_GUILDS, MW_HOUSES, MW_IMPERIAL].some((re) => re.test(idOf(p))) },
};
export const PRESET_NAMES = Object.keys(PRESETS);

/** A plan's solo time, estimated (seconds): a fresh character's join plus its steps, fitted to the
 *  f8a771dc solo run (128 plans with 356 steps in 6129 s; 358f964e 5940 s). A plan with no step is
 *  a row only. Pair takes about twice as long (12517 s). Sizes the slices: each is under 3 h solo. */
export const soloSeconds = (plan) => { const n = plan?.steps?.length ?? 0; return n ? 15 + 11.7 * n : 0; };

/** The presets a plan is in (exactly one for every plan: qm-runner.test.ts pins it on the retail
 *  masters). */
export const presetsOf = (plan) => PRESET_NAMES.filter((n) => PRESETS[n].test(plan));

/** OT3-1030 (the full game for two players): named GROUPS of slices. `fullgame` is every plan the
 *  generator produces, Morrowind, Tribunal and Bloodmoon, quests, rank-ups and readmissions, solo
 *  and pair: all seven slices. One s710 run of it (QUEST_PRESET=fullgame) selects all 772 retail
 *  plans, which overruns a 720-minute budget in pair (about 23 h); run-quest-matrix.sh --presets
 *  fullgame plays it slice by slice and merges (docs/FULLGAME-COVERAGE.md has the commands). */
export const PRESET_GROUPS = Object.freeze({ fullgame: Object.freeze([...PRESET_NAMES]) });

/** Slice names for a list of preset or group names (`fullgame` and `all` expand to every slice),
 *  each once, in PRESETS order. Throws on a name that is neither, as presetFilter does. */
export function expandPresets(names) {
  const want = new Set();
  for (const raw of [].concat(names ?? []).flatMap((n) => String(n).split(/[\s,]+/))) {
    const n = raw.trim().toLowerCase();
    if (!n) continue;
    if (n === 'all' || PRESET_GROUPS[n]) { for (const s of PRESET_GROUPS[n] ?? PRESET_NAMES) want.add(s); continue; }
    if (!PRESETS[n]) throw new Error(`preset "${n}" is none of ${PRESET_NAMES.join(', ')} (or ${['all', ...Object.keys(PRESET_GROUPS)].join(', ')})`);
    want.add(n);
  }
  return PRESET_NAMES.filter((n) => want.has(n));
}

/** The plan selection QUEST_PRESET names (null: every plan; 'all' too). A group (`fullgame`)
 *  selects the plans of its slices. Throws on a name it does not know, so a typo cannot run an
 *  empty slice for hours. */
export function presetFilter(env) {
  const name = String(env?.QUEST_PRESET ?? '').trim().toLowerCase();
  if (!name || name === 'all') return null;
  const group = PRESET_GROUPS[name];
  if (group) return (plan) => group.some((n) => PRESETS[n].test(plan));
  const p = PRESETS[name];
  if (!p) throw new Error(`QUEST_PRESET "${name}" is none of ${PRESET_NAMES.join(', ')} (or all, ${Object.keys(PRESET_GROUPS).join(', ')})`);
  return p.test;
}

/** Pair over solo on the same plans: f8a771dc, 129 plans, pair 12517 s against solo 6129 s. */
export const PAIR_FACTOR = 12517 / 6129;

/** The time a set of plans takes, per slice and in all (OT3-1030): plans, plans with a step, steps,
 *  and the solo and pair hours by the soloSeconds fit (pair = PAIR_FACTOR x solo). `names` is a
 *  list of preset or group names (expandPresets); a plan counts in the first slice that holds it. */
export function estimatePresets(plans, names = ['fullgame']) {
  const slices = expandPresets(names);
  const rows = slices.map((preset) => {
    const mine = (plans ?? []).filter((p) => presetsOf(p)[0] === preset);
    const solo = mine.reduce((a, p) => a + soloSeconds(p), 0);
    return {
      preset, plans: mine.length, withSteps: mine.filter((p) => (p.steps?.length ?? 0) > 0).length,
      steps: mine.reduce((a, p) => a + (p.steps?.length ?? 0), 0),
      soloH: solo / 3600, pairH: (solo * PAIR_FACTOR) / 3600,
    };
  });
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { slices: rows, total: { preset: 'total', plans: sum('plans'), withSteps: sum('withSteps'), steps: sum('steps'), soloH: sum('soloH'), pairH: sum('pairH') } };
}

/** The estimate as the table QUESTBOT.md and docs/FULLGAME-COVERAGE.md print. */
export function estimateTable(est) {
  const line = (r) => `| ${r.preset === 'total' ? '**total**' : `\`${r.preset}\``} | ${r.plans} | ${r.withSteps} | ${r.steps} | ${r.soloH.toFixed(1)} h | ${r.pairH.toFixed(1)} h |`;
  return ['| preset | plans | with steps | steps | solo (est.) | pair (est.) |', '|---|---|---|---|---|---|', ...est.slices.map(line), line(est.total)].join('\n');
}

/** OT3-438 (audit Phase 1): named QUEST_FILTER values, so a chain names the set instead of copying
 *  a regex. `phase1` is the audit's Phase 1 exit as a matrix run: the whole main quest (every
 *  a*_/b*_/c*_ line and CX_BackPath, the main slice), the whole Fighters Guild line (every run up to
 *  f8a771dc had it), and the first contract of every other faction that s480-s488, s493 and s987
 *  play by hand (Mages, Thieves, Legion, Cult, Temple, Morag Tong, the three Houses, the East Empire
 *  Company's CO_1). The filter the runs used before, '^(a1_|a2_|b[1-8]_|c3_|fg_|ee_)', left out
 *  CX_BackPath, C2_Sunder and C0_Act_C*, and its `ee_` matched no plan (the Company's ids are co_*).
 *  Any other value is a regex on the plan id, as before. */
export const NAMED_FILTERS = Object.freeze({
  phase1: '^(a\\d_|b\\d[a-z]?_|c[\\dx]_|fg_|mg_bcshrooms$|tg_diamonds$|il_widowland$|ic1_marshmerrow$|tt_compassion$|mt_writoran$|hr_mudcrabnest$|ht_muck$|hh_indesp1$|co_1$)',
});

/** The plan-id filter QUEST_FILTER names (null: none). Case-insensitive, as s710 always read it. */
export function questFilter(env) {
  const v = String(env?.QUEST_FILTER ?? '').trim();
  if (!v) return null;
  return new RegExp(NAMED_FILTERS[v.toLowerCase()] ?? v, 'i');
}

/** Merge the slice JSONs of one mode (`parts`: [{ preset, file, json }], json null when the slice
 *  wrote none) into one matrix: every row once (a duplicate id is listed, never counted twice),
 *  the totals recomputed from the rows (A's, and B's in pair), the leaks of every slice, and per
 *  slice its plans and totals, or `missing`. */
export function mergeMatrices(mode, parts) {
  const rows = [], seen = new Map(), duplicates = [], leaks = [], slices = {}, missing = [];
  let scriptClasses = null;
  for (const { preset, file, json } of parts ?? []) {
    if (!json || !Array.isArray(json.rows)) { missing.push(preset); slices[preset] = { file, missing: true }; continue; }
    scriptClasses ??= json.scriptClasses ?? '';
    for (const r of json.rows) {
      if (seen.has(r.id)) { duplicates.push(`${r.id} (${seen.get(r.id)}, ${preset})`); continue; }
      seen.set(r.id, preset);
      rows.push({ ...r, preset });
    }
    for (const l of json.leaks ?? []) leaks.push(`[${preset}] ${l}`);
    slices[preset] = { file, plans: json.rows.length, totals: matrixTotals(json.rows), ...(mode === 'pair' ? { totalsB: matrixTotals(json.rows, 'b') } : {}), leaks: (json.leaks ?? []).length };
  }
  return {
    mode, scriptClasses: scriptClasses ?? '', plans: rows.length,
    totals: matrixTotals(rows), ...(mode === 'pair' ? { totalsB: matrixTotals(rows, 'b') } : {}),
    leaks, missing, duplicates, slices, rows,
  };
}

/** The one-line summary of a merged matrix, for the log and the gate evidence. */
export function mergedLine(m) {
  const b = m.totalsB ? ` B ${JSON.stringify(m.totalsB)}` : '';
  const miss = m.missing?.length ? `; MISSING slices ${m.missing.join(', ')}` : '';
  const dup = m.duplicates?.length ? `; DUPLICATE rows ${m.duplicates.length}` : '';
  return `MATRIX ${m.mode} ${m.plans} plans${m.scriptClasses ? ` (script classes ${m.scriptClasses})` : ''}: ${JSON.stringify(m.totals)}${b}; leaks ${m.leaks.length}${miss}${dup}`;
}
