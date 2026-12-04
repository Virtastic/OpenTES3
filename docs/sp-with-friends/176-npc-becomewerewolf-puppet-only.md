# 176: An NPC's BecomeWerewolf from a client-class script turned only the client's puppet; the sim peer's actor fought as a man

| | |
|---|---|
| Where | Bloodmoon: Hircine's hounds on the Wild Hunt (`bm_werewolf_wildhunt`..4, wildwereScript), the Skaal village siege (`bm_werewolf_skaal*`, skaalwere1-6Script), the bear hunt werewolf (werebearhuntScript), Tharsten Heart-Fang's turn at BM_WildHunt 62 (heartfanghuntScript) |
| Who | everyone, alone or with friends (the sim peer holds every NPC) |
| Severity | high: the Hunt's hounds and the siege werewolves cannot hurt a player's health with their claws, and their look disagrees with their blows |
| Ticket | OT3-1652 (child of OT3-1063) |
| Status | fixed, awaiting bake/sweep (engine rebake + peer rebuild); proof scenario s1575, unrun |

## What happens

All four scripts are client-class (script-classes.json `run: client`, they read the player) and call
`BecomeWerewolf` on their own NPC. `OpSetWerewolf` (openmw/apps/openmw/mwscript/statsextensions.cpp) calls
`MechanicsManager::setWerewolf` on whatever the ref is, with no `MWMP::ordersPuppet` check, unlike AI, combat,
stats, spells and resurrect (OT3-291). On a client that ref is an AI-off puppet: it turns into a wolf there. The
sim peer never runs a client-class script, so the authoritative actor keeps its human form: no unequipAll, no
`werewolfrobe`, and in `combat.cpp` its hand-to-hand is not a claw (`healthdmg` is set only when the attacker
`isWerewolf`), so an unarmed hound drains fatigue only. Nothing in mwmp/, the mp Lua or the server handles an NPC's
werewolf state (grep: only the avatar paths, OT3-348/899/1028).

## How to reproduce (read, not run)

BM_WildHunt 30 (hircine1Script), walk into the Mortrag Glacier outer ring among `bm_werewolf_wildhunt`. Every
client shows wolves; the peer's log/stats show NPCs with isWerewolf false; a hound's hit lowers fatigue, not health.
Heart-Fang at 62: wolf on screen, a man with his gear on the peer.

## Fix plan

New order kind `werewolf` {on}: the engine records an mOrder note in OpSetWerewolf when ordersPuppet (and still
applies it locally for the look); `isEffectKind` adds it; server core/scriptorders.ts ORDER_KINDS,
ORDER_ONLY_KINDS, SELF_KINDS and orderArgsOk (`on` boolean), worldstate SCRIPT_EFFECT_KINDS, idempotent per actor
(wildwereScript calls BecomeWereWolf every frame); the holder's scriptorders.lua calls a new `mp.setWerewolf` binding
(setWerewolf on the peer's actor). The actor stream should carry the flag so a late joiner's puppet matches.
Proof: scenario s1575 (a hound's claw takes health; Heart-Fang on the peer is a werewolf after 62).

## Fix (pass 119)

- Engine `mwscript/statsextensions.cpp`: OpSetWerewolf still applies the form locally (the puppet's look, the
  script's own IsWerewolf) and, through `noteWerewolfOrder`, records a `werewolf` order note (mOn = the state) when
  `ordersPuppet` holds (deferred like a spell order when the holder has not marked the actor yet, finding 147).
  `mwmp/puppets.cpp` isEffectKind adds `werewolf`, so every frame's call coalesces into one pending note.
- Client Lua `objects.lua`: `werewolf` is an effect kind with args `{on}`; orderRepeated drops the same state within
  10 s.
- Server `core/scriptorders.ts`: ORDER_KINDS / ORDER_ONLY_KINDS (so worldstate SCRIPT_EFFECT_KINDS) / SELF_KINDS,
  orderArgsOk (`on` boolean). The form is a state: per (holder session, phase copy, actor) only a change is
  forwarded (`idempotent` otherwise, recorded after the rate check); `forgetActor` (death/respawn) clears it.
- Holder `scriptorders.lua` calls the new `mp.setWerewolf(obj, on)` (`mwmp/luabindings.cpp`): NPCs only, never the
  player, queued as a Lua action, applied only when `isWerewolf()` differs (setWerewolf re-equips on every call).
- Tests: `server/test/scriptorders.test.ts` "OT3-1652" (unknown kind before: fails), Lua runner OT3-1652 checks
  (client order once, holder applies, repeat no-op, malformed refused, static engine checks), syn-hooks clean on
  the three C++ files with and without OMW_TEST_HOOKS. Scenario s1575 (two clients at the Skaal siege: orders
  relayed once per wolf; a wolf's blow on the peer takes health).
- The actor stream carries the form (pass 120): the holder's equipment beat in `actors.lua` sends `ww` on
  ActorEquip (true while the actor is a werewolf, false once after it was one, absent otherwise) and puts it in the
  equip fingerprint, so a turn is sent at once and `catchUpCell` re-sends it to every newcomer (a late joiner, or
  a friend back from a load screen). The server (`worldstate.ts` actor relay) passes only a boolean `ww`. A
  puppet's `MP_ActorEquip` calls `types.NPC.setWerewolf` only when its form differs, before the slots (which then
  name the holder's werewolf robe). So a friend whose story does not run the turning script, or who came later,
  sees the peer's wolf. Tests: `server/test/actor.test.ts` (non-boolean `ww` dropped; fails before), Lua runner
  OT3-1652 ActorEquip checks. s1575 step 4: a late-joining friend C hears `ww = true` for all seven wolves.

## Proof 16cdd7c5: s1575 ran with the class table off (scenario, not product)

s1575 failed both tries ("no werewolf order reached the peer"; the retry died booting). The server
log has no `world.script_effect` of kind werewolf, not even an invalid one: no client ever sent the
order. It also shows the peer running skaalwere1-6Script itself (`script enable note:
bm_werewolf_skaal1a3 ... script=skaalwere1Script` from the peer), which happens only with
`[sharing] scriptClasses` off. s1575 exported `serverEnv` (the tables) but no `serverRules`, and the
switch is off in config.default.toml, so no engine had a class table: `ordersPuppet` and
`defersOrder` never hold and nothing is ever an order. Production runs with it on. Fix: s1575 sets
`serverRules = SCRIPT_CLASSES_RULES` and waits for each client's class table; new
`server/test/scenarioorders.test.ts` requires it of every scenario that judges script orders (fails
on the old s1575; s212, s213, s965, s1557, s1576 already had it). No rebuild needed for this.
