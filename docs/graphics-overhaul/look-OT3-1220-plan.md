# OT3-1220: blood from friends' hits (plan and diff, pass 163)

**Verdict: a genuine multiplayer bug fix, not a look call.** In the single-player game you see the spray
on every landed blow: yours, a companion's, an NPC's on another NPC. In OpenTES3 a watcher sees blood
only from their own blows, so a friend's fight looks like misses (sound and flinch play, no blood). That
is a divergence multiplayer caused (AGENTS.md standing goal, OT3-1063), so the coordinator may apply it.
No new network message, no server change, no C++.

## Where blood is spawned today

- Vanilla path: `openmw/files/data-mw/scripts/omw/combat/local.lua` `spawnBloodEffect(position)` (GMST
  `Blood_Model_0..2`, the record's `Blood_Texture_n`, `SpawnVfx` global event), called from its `onHit`
  handler when `data.hitPos` is set. It runs only on the engine that applies the hit.
- Puppets (`openmw/files/data/scripts/mp/puppet.lua`): every NPC and friend you see is a puppet; the
  local onHit chain is cancelled and the holder (sim peer / owner) applies the damage. Blood is played in
  two places, both only for **our own** blow:
  1. `predictHit` (~line 439): our player's landed blow, at `attack.hitPos`.
  2. `MP_Stats` (~line 1142): the bar drop, at `lastSwingPos`, only if `recent` (our swing inside 1 s).

## Why a friend's hit shows no blood

The friend's `CombatHit` (with `hitPos`) goes from their client to the server (`server/src/core/combat.ts`
~614) and is routed **only to the victim's owner** (the peer for NPCs). The watcher gets nothing but the
holder's bar report, `MP_Stats { hp, mp, ft }`, which has no position and no cause. In `MP_Stats` the
health-drop branch plays 'Health Damage' and the flinch for any drop, but the blood is gated on
`recent and lastSwingPos`, so a drop from anyone else bleeds nothing.

## The fix (`~/opentes3-work/gfx-diffs-combined/fix-OT3-1220.diff`, puppet.lua only, +17/-1)

On a health drop that was not predicted and not from our recent swing, spawn the same spray at the body
(bounding-box centre raised 0.4 x half-height, roughly the chest), except when:
- it is the **first** `MP_Stats` this puppet received (`statsSeen`): a spawn or resync lowers the template
  health to the holder's value, which is not a blow (today that drop already plays a stray 'Health
  Damage'; the fix does not add blood to it);
- relayed **magic** arrived within 1 s (`MP_EffectFx` burst stamps `magicFxAt`) or a relayed glow is still
  live (`EffectFx.bookWanted(glowBook)` non-empty: damage over time). Vanilla puts no blood on spell damage.

`spawnBloodEffect` already honours `spawnBloodEffectsOnPlayer` only for the local player's own body, so a
friend's puppet bleeds like an NPC, as in vanilla.

## Cost

Frame and network: nothing new. One `SpawnVfx` per landed blow by others (a sub-second particle the
engine already draws for your own blows); one `getBoundingBox` call per such drop. Rebake needed
(client Lua is in `openmw.data`). Effort: the diff plus one rebake; under an hour of work.

## Risks

- Position is the body, not the exact weapon contact: fine for a 0.5 s spray (OT3-1202, blood placed on
  the body, uses the same point and can replace `othersBloodPos`).
- Ordering: if a spell's `MP_EffectFx` burst arrives **after** its bar drop, that drop bleeds once. Spell
  damage is rarer than melee, and the spray is cosmetic; a fall or a trap hit also bleeds, as in vanilla
  (vanilla plays blood for traps' hits through onHit; falls do not). Accept, or extend the window.
- Phases: a puppet you do not see gets no `MP_Stats`; nothing new.
- Trust: none; nothing is sent.

## Test

`~/opentes3-work/gfx-diffs-combined/test-OT3-1220.lua` (static, host `lua5.1 test-OT3-1220.lua <puppet.lua>`):
6 checks; on the current tree 4 fail, with the diff applied all pass, and the patched file compiles.
When the diff is applied, fold the checks into `wasm-build/lua-tests/run.lua` (beside the "puppet.lua
words the cast" checks). Proof in game: two clients, A hits an NPC, B's screen shows the spray (a
scenario screenshot, after the rebake). The diff applies with `git apply --check` on 673752847.

## Follow-up (pass 165): the exact hit position from the peer (`fix-OT3-1220b.diff`)

The client-only fix above (committed 5ad255233) sprays at a fixed body point. The ticket also asks for
the real contact point. Research of the peer side:

- **Where the blow is applied.** Under Phase 4C a player's melee is not relayed: their avatar swings
  natively on the sim peer, and NPC-vs-NPC blows are native there too. Every blow an actor the peer holds
  takes passes through `companion.lua`'s peer-only `I.Combat.addOnHitHandler` (the "[mp] hit on peer"
  line, OT3-164 licence check, kill credit). `attack.hitPos` is set there for melee and projectiles. The
  relayed `CombatHit` (`server/src/core/combat.ts` `hit()`/`borderHit()`, harness and degraded mode only)
  already carries `hitPos` to the peer (`combat.lua attackInfoFrom`), and it ends in the same handler.
- **How the watcher learns of it.** Only by the holder's bar report: `actors.lua` stats diff ->
  `ActorStatsDynamic` -> `worldstate.ts actorEvent` (holder- and epoch-checked, relayed verbatim to the
  cell) -> `actors.lua MP_ActorStatsDynamic` -> puppet `MP_Stats`. No combat message reaches watchers.
- **Smallest change: ride the bar report**, no new wire message.
  1. `companion.lua` (peer): on a successful blow with health damage and a `hitPos`, a global event
     `mpActorHitPos {actor, x, y, z}`; `global.lua` hands it to `actors.noteHitPos`.
  2. `actors.lua` (peer): keep the last point per actor (rounded, 0.5 s, consumed once, table capped at
     2048); the next `ActorStatsDynamic` whose health dropped carries `hit = {x,y,z}`.
  3. `worldstate.ts`: `boundHitPos` on `ActorStatsDynamic` (shared and variant paths): only a finite
     in-world x/y/z (`MAX_ABS_COORD`) in whole units travels; anything else is stripped and the bars
     still relay.
  4. `actors.lua` (watcher) forwards `hit` into `MP_Stats`; `puppet.lua` sprays at `data.hit` when it is
     there (not our own recent swing, not a resync), and falls back to the body point otherwise (spells,
     traps, a report without a point).
- **Bandwidth.** About 20 bytes (three small ints) on only the bar reports that follow a landed blow, per
  watcher in the cell; bar reports are already diffed and capped at 4/s per actor. Nothing on misses.
- **Ordering.** The handler runs before the engine applies the damage; the global event lands at the next
  Lua update, before the global tick reads the bars, so the point is noted before the report that shows
  the drop. Two blows inside one 0.25 s stats window send one point (the last). A report that shows no
  drop keeps a fresh point for the next one.
- **Anti-cheat.** Cosmetic only, never applied to state. Only the cell's holder (the peer) can send it
  (`authCheck`), and the server bounds it. A modified client cannot send it at all.
- **Not covered.** Friends' puppets (PvP) get their bars from the player-state path (`global.lua` 675),
  not `ActorStatsDynamic`, and `variants.lua` sends its own bar reports: both keep the body point. Same
  pattern would extend to them if wanted.
- **Test.** `server/test/actorhitpos.test.ts`: a holder's report with a hit point relays rounded; out of
  the world, not a vec3, or extra fields are stripped or trimmed, and the bars still relay. Fails before
  (the raw `{x:10.4,...}` relays verbatim), passes after; `actor.test.ts` 26/26 and `tsc --noEmit` clean
  with the diff (run on a scratch copy through `ci/capped.sh`). The four Lua files parse with `luac5.1 -p`;
  the Lua runner was not run (under repair). Needs an engine rebake (client Lua) and a peer rebuild.
  `git apply --check` passes on 5ad255233.


## Proof after the bake: harness scenario outline (pass 167; not written)

Needs an engine rebake (puppet.lua) and a peer rebuild (companion.lua, server `boundHitPos`) of `21b579166` or later.

- **Id/name:** next free `s1xxx-friend-blood-contact.mjs`; retail, phase tables on; run once with `?renderer=webgl2` and
  once with WebGPU (same scenario, a `RENDERER` param, two lanes or two runs).
- **Setup:** clients A and B in one phase, same exterior cell (Seyda Neen, flat ground, noon, clear weather), B
  4-5 m from a scripted target NPC (or a rust rat), camera fixed on the target via the test hooks, both 1 m apart so
  the victim is centred on B's frame. No god mode on the victim; set its health high so it does not die.
- **Act:** A lands 3 melee hits from a known bearing (test-hook hit, `mpTest`), 2 s apart. Repeat once from the
  opposite side.
- **Assert (B, the watcher):** (1) B's client log shows an MP_Stats with `hit` per landed blow and an
  `OT3-1220b` spray at that point (log the point; add a one-line test-hook log if missing); (2) the sprayed point is
  within 30 units of the peer's logged `attack.hitPos` (identical after rounding) and inside 2x the victim's box;
  (3) frames at +100 ms after each hit vs a pre-hit control: mean red in a box around the projected spray point rises
  above a threshold, and is on the attacker's side of the victim (opposite-side run flips it); (4) the fallback:
  a blow whose `hit` is stripped (a test hook feeds an out-of-world point) still sprays at the body point.
- **Assert (A, the striker):** exactly one spray per blow (predicted + confirming drop must not double up), at A's own
  `attack.hitPos`.
- **Negatives:** a resync/first MP_Stats after spawn sprays nothing; a magic-damage drop (within 1 s of a relayed
  burst) sprays nothing.
- **Pass on both renderers.** Frames kept for OT3-1202's before/after (the same frames show the box-plane gap).

## The proof scenario is written (pass 179): s1580

`wasm-build/mp-scenarios/s1580-friend-blood-contact.mjs`, pinned by `server/test/s1580plan.test.ts` (3/3; tsc
clean). Unrun (node --check). Run twice: default (WebGL2) and `S1580_RENDERER=webgpu`. A swings for real
(the peer's avatar, so the peer's onHit has a native `hitPos`) 3 times from the mark's east flank and 3 from
the west; B, 300 u south facing north, takes a control frame before and a frame right after each bar drop:
blood-red pixels must rise on 2 of 3 blows and on the struck half. Negatives: A's `castat:` spell drop and a
third client joining afterwards (resync) show no spray. The 30 u contact check runs only when the peer logs
`[mp] OT3-1220 hitpos x,y,z` and B logs `[mp] OT3-1220 spray x,y,z`; both are now @testhook prints (pass 180:
actors.noteHitPos, and both of puppet.lua's spray points), so the check needs a rebake and a peer rebuild,
else it is a logged SEAM. Mark: a guar when the spot (`S1580_SPOT`, default -3514,-61750,520 in -1,-8, by the
wild guar Morrowind.esm places at -3514,-61923,408) has one, else the nearest creature (logged as a SEAM). Frames are
kept in `harness-out/s1580/` for OT3-1202's before/after.
