// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1604: A FRIEND WHO PARTIES UP MID-FIGHT AND HELPS KILL THE FORK COPY KEEPS THE KILL IN THEIR OWN
// WORLD (OT3-1690, OT3-1063 finding 196).
// Read from Morrowind.esm (NPC_ AIDT, CELL -2,-9) through _phase.mjs PEACEFUL: unique Seyda Neen
// townsfolk, Fight 30-40, no quest names them, not Respawn-flagged. A player's blow on one FORKS the
// fight into the striker's own phase (fork.ts defaultForkSharers: attacker + party at the first blow).
// Before eda3ed7e2 the friend who joined A's party after the first blow followed A into the fork
// (partyphase.ts OT3-273), fought the copy, and took the per-character tally (variantDeath) but no
// `dead` fact; after the party split the townsperson stood again in B's world while B's GetDeadCount
// said 1 (finding 163's mismatch, through a fork).
// Asserted:
//   1. A and B, unpartied, both see the same peaceful townsperson standing.
//   2. A strikes it (phase.fork, one member); B still sees it standing (its own world).
//   3. A invites B mid-fight, B accepts and strikes it too; A finishes it.
//   4. The server counts B in: B was taken into the fight on joining the party (phase.fork_gathered,
//      finding 682), or got the death as a witness (phase.fork_death_witness, finding 196's own way).
//   5. B leaves the party: within 60 s B draws no standing copy, and B's tally of it reads 1
//      (the fact and the tally agree), A's tally reads 1.
//   6. No Lua error on either client.
//   7. (finding 771, OT3-2533; one VERDICT line, last of all.) A strikes two more of them, kills the first and closes the page while the
//      second still fights. Back in, A sees no first one standing, and the server's record has the death and one kill. Before: he stood
//      there again, with the kill counted. NOT JUDGED (and no fail of this scenario) when the scene was not reached: the two were not
//      in one private fight, or it had ended before the page was closed.
// SEAMS (logged): the blows are hitn: relay blows.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the first PEACEFUL both see stays within reach of both
// clients for the fight; B's partied view moves into A's fork phase quickly enough for B's blows to
// land on the copy (B is credited as a witness only if it sees the copy die).
// RETAIL DATA + managed peer + TEST_HOOKS (hitn:, social:). Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { PEACEFUL, SEYDA, STEP, hitUntil, killUntil, partyUp, pickShared, relog, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { partySizeExpr, toughen } from './_journey.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { findings, seam, skipped } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;

/** B was taken into the running fight `forkId`: phase.fork_gathered lines of it, from `from` on. */
export const gatheredInto = (lines, forkId, from = 0) => lines.slice(from).filter((e) => forkId !== undefined && e.id === forkId);

/** The fork-witness lines naming at least one witness, from `from` on. */
export const witnessLines = (lines, from = 0) => lines.slice(from).filter((e) => Number(e.witnesses ?? 0) >= 1);

export const CLAIMS = { 771: 'whoever you killed stays dead when you leave before the other opponent is down' };

/** Finding 771: was the page closed in the middle of a fight against both? Null, or why nothing can be judged.
 *  `began`: phase.fork and phase.fork_joined lines, `killed`: phase.fork_killed, `ended`: phase.fork_end, all since the first blow. */
export function twoAgainstOne({ began, killed, ended }, first, second) {
  const of = (rec) => began.find((e) => String(e.refId ?? '').toLowerCase() === rec);
  const one = of(first), two = of(second), dead = killed.find((e) => String(e.refId ?? '').toLowerCase() === first);
  if (!one || !two) return `no private fight began with ${one ? second : first}`;
  if (one.id !== two.id) return 'the two were in two fights';
  if (!dead) return `the server never counted ${first} as killed in the fight`;
  if (ended.some((e) => e.id === two.id)) return `the fight had ended before the page was closed`;
  return null;
}
/** After the return. `stood` = the first one was seen standing; `fact` = what the record says of them; `kills` = the record's count. */
export function staysDead({ stood, fact, kills }) {
  assert.ok(!stood, 'whoever A had killed stands there again');
  assert.equal(fact, 'dead', `the server's record says "${fact}" of them, not that they are dead`);
  assert.equal(kills, 1, `the record counts ${kills} kills, not 1`);
}
/** The record of the one character who has killed `rec`: what it says of `refKey` in `cellKey`, and the count. */
async function recordOf(ctx, rec, cellKey, refKey) {
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
  try {
    for (const { key, doc } of db.prepare('SELECT key, doc FROM players').all()) {
      const kills = Object.entries(JSON.parse(doc).kills ?? {}).find(([k]) => k.toLowerCase() === rec)?.[1];
      if (!kills) continue;
      const row = db.prepare('SELECT facts FROM player_facts WHERE key = ? AND cell = ?').get(key, cellKey);
      return { kills, fact: JSON.parse(row?.facts ?? '{}')[refKey]?.t ?? 'nothing' };
    }
    return { kills: 0, fact: 'nothing' };
  } finally { db.close(); }
}
/** Step 7. Never throws: a FAIL goes to the scenario's findings, a scene that was not reached only to the log. */
async function leavesMidFight(ctx, f, a, gone) {
  const v = verdicts(ctx, CLAIMS), others = PEACEFUL.filter((r) => r !== gone);
  await v.play(async () => {
    let first, second, a2, refKey, why = null;
    try {
      first = await pickShared(ctx, [a], others);
      second = await pickShared(ctx, [a], others.filter((r) => r !== first));
      const n = Object.fromEntries(['phase.fork', 'phase.fork_joined', 'phase.fork_killed', 'phase.fork_end'].map((e) => [e, srvEvents(ctx, e).length]));
      const since = (e) => srvEvents(ctx, e).slice(n[e]);
      seam(ctx, a, `strikes ${second} and ${first} by hitn: blows, and kills ${first}`);
      await hitUntil(ctx, a, second, 'false', { dmg: 5, budgetMs: 3_000 });
      await hitUntil(ctx, a, first, 'false', { dmg: 5, budgetMs: 3_000 });
      const k = await killUntil(ctx, a, first, { dmg: 80, budgetMs: 60_000 });
      assert.ok(k.n >= 0, `${a.name} never killed ${first} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await ctx.sleep(1_500); // the server has the death
      const seen = { began: [...since('phase.fork'), ...since('phase.fork_joined')], killed: since('phase.fork_killed'), ended: since('phase.fork_end') };
      why = twoAgainstOne(seen, first, second);
      refKey = seen.killed.find((e) => String(e.refId ?? '').toLowerCase() === first)?.refKey;
      if (!why) {
        ctx.log(`${a.name} closes the page: ${first} is dead, ${second} still fights`);
        a2 = await relog(ctx, a, 'fj-a');
      }
    } catch (e) { why = `the scene was not reached: ${String(e?.message ?? e).split('\n')[0]}`; }
    if (why) { v.skip(771, why); return; }
    await v.beat([771], 'back after a page closed in mid-fight', async () => {
      let stood = false, other = false;
      for (const end = Date.now() + 40_000; Date.now() < end && !stood; await ctx.sleep(1_000)) {
        stood = await a2.eval(standingExpr(first));
        other ||= await a2.eval(standingExpr(second));
      }
      const seen = { stood, other, ...await recordOf(ctx, first, SEYDA, refKey) };
      ctx.log(`  ${first} after the return: ${JSON.stringify(seen)}`);
      if (!stood) assert.ok(other, `nothing was tested: ${second} was not seen either in 40 s`);
      staysDead(seen);
    });
    for (const e of a2.luaErrors().slice(0, 5)) f.add(`${a2.name}: Lua error after the return: ${e}`);
  }).catch(() => {});
  for (const l of v.lines()) if (/ FAIL/.test(l)) f.add(l);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['fj-a', 'fj-b']);
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`target: ${rec}`);
  await Promise.all([toughen(ctx, a, 2), toughen(ctx, b, 2)]); // the copy strikes back while the party forms

  // --- 2. A's first blow forks the fight for A alone.
  const forks0 = srvEvents(ctx, 'phase.fork').length, wit0 = srvEvents(ctx, 'phase.fork_death_witness').length, gat0 = srvEvents(ctx, 'phase.fork_gathered').length;
  seam(ctx, a, `strikes ${rec} by hitn: blows`);
  await hitUntil(ctx, a, rec, 'false', { dmg: 5, budgetMs: 3_000 });
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0)[0];
  if (!fork) f.add(`${a.name}'s blow on ${rec} forked nothing (no phase.fork): the scene is not finding 196's`);
  if (!(await b.eval(standingExpr(rec)))) f.add(`${b.name} (unpartied) does not see ${rec} standing after ${a.name}'s first blow`);

  // --- 3. B joins mid-fight and helps.
  await partyUp(ctx, a, [[b, 'fj-b']]);
  ctx.log('ok: B joined A\'s party mid-fight');
  await b.waitFor(standingExpr(rec), STEP, `${b.name} sees no standing ${rec} after following ${a.name}`);
  seam(ctx, b, `strikes ${rec} by hitn: blows`);
  await hitUntil(ctx, b, rec, 'false', { dmg: 10, budgetMs: 4_500 });
  const k = await killUntil(ctx, a, rec, { dmg: 80, budgetMs: 120_000 });
  if (k.n < 0) throw new Error(`${a.name} never killed ${rec} (${k.how}${k.why ? `: ${k.why}` : ''})`);

  // --- 4. B is in the fight, or its witness.
  await ctx.sleep(5_000);
  const wl = witnessLines(srvEvents(ctx, 'phase.fork_death_witness'), wit0);
  const gl = gatheredInto(srvEvents(ctx, 'phase.fork_gathered'), fork?.id, gat0);
  if (wl.length === 0 && gl.length === 0) f.add(`neither phase.fork_gathered nor phase.fork_death_witness: ${b.name}'s world was not told of the death`);

  // --- 5. split, then B's world.
  await b.cmd('social:PartyLeave:');
  await b.waitFor(partySizeExpr(0), STEP, `${b.name} is still in the party after PartyLeave`);
  const t0 = Date.now();
  let stood = false;
  while (Date.now() - t0 < 60_000) {
    if (await b.eval(standingExpr(rec))) { stood = true; break; }
    await ctx.sleep(2_000);
  }
  if (stood) f.add(`${rec} stands again in ${b.name}'s own world after the split: the copy's death was not B's (finding 196)`);
  const tb = await settledTallyOf(b, rec), ta = await settledTallyOf(a, rec);
  if (tb !== 1) f.add(`${b.name}'s tally of ${rec} reads ${tb}, not 1`);
  if (ta !== 1) f.add(`${a.name}'s tally of ${rec} reads ${ta}, not 1`);

  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  await leavesMidFight(ctx, f, a, rec);
  f.check('s1604 a mid-fight joiner keeps the fork kill');
  ctx.log(`PASS: ${b.name} joined mid-fight, the copy died, and ${rec} stays dead in ${b.name}'s world with tally 1`);
}
