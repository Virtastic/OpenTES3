# 177: Drop from a client-class script on a peer NPC never reached the peer (a freed slave's bracers)

- **Where:** `openmw/apps/openmw/mwscript/miscextensions.cpp` OpDrop; retail `slaveScript` (every slave) and
  `eleedalScript` (Eleedal-Lei), both client class in the scanner tables.
- **What:** freeing a slave sets `slaveStatus 3`; the script then runs `Drop Slave_Bracer_Left 1` /
  `Drop Slave_Bracer_Right 1` on the slave. OpDrop had no MWMP hook, so on a client it changed the puppet only: the
  bracers left the puppet and a local world copy appeared beside the player. `objects.onItemActive` took that copy
  for a drop out of the PLAYER's pack (`fromInventory = true`), which the server refuses (they never had it). The sim
  peer's slave kept and wore both bracers, so every friend still saw them on the freed slave, and nobody could pick
  them up.
- **Reproduce:** free a slave (buy one, or Twin Lamps / Abebaal slaves) with a friend present; look at the slave's
  wrists and the ground.
- **Who:** anyone freeing slaves (Twin Lamps quests, Abebaal, Eleedal-Lei). **Severity:** medium (items, one-off).
- **Root cause:** same as 176: a client-class script's mutation of a puppet must be an order to the holder.
- **Fix (OT3-1659):** OpDrop on a puppet (`ordersPuppet`, or deferred per finding 147) records a `drop` order
  (item, count) and only removes the item from the puppet (its GetItemCount reads 0, the script stops); nothing is
  placed locally. objects.lua sends `{ item, count }`; server `scriptorders.ts` accepts `drop` (count 1..100);
  the holder's `scriptorders.lua` calls the new `mp.dropItem`, which drops up to what the peer actor carries
  (unequipped first, no owner), and the peer's `onItemActive` reports the ground item to everyone.
- **Proof:** `server/test/scriptorders.test.ts` (fails before), Lua runner 4363/0 (effect args, holder handler,
  source checks), syn-hooks ok. Needs an engine rebake (C++ + client Lua) and a peer rebuild. Scenario s1576 (S'Vandra, Hlormaren Dome: A frees her, both see her right bracer on the ground, B takes it, A no longer sees it), unrun.

## Audit: actor-mutating script ops on a peer NPC from a client-class script (pass 121)

| op | status |
|---|---|
| AddItem / RemoveItem | forwarded (`additem` / `removeitem` effects) |
| Drop | **was not forwarded: fixed here (177)** |
| AIWander/Travel/Escort/Follow, StartCombat/StopCombat | forwarded (`ai`, `combat`) |
| SetFight/Flee/Alarm/Hello, Mod* | forwarded (`aisetting`) |
| Set/Mod/ModCurrent Health/Magicka/Fatigue, attributes, skills | forwarded (`stat`); lethal = `kill` |
| AddSpell / RemoveSpell | forwarded (`spell`) |
| Cast / ExplodeSpell | forwarded (`cast`) |
| Resurrect | forwarded (`resurrect`) |
| BecomeWerewolf / UndoWerewolf | forwarded (`werewolf`, 176) |
| SetPos / Position / PositionCell / MoveWorld, SetAngle / Rotate | forwarded (`move`, `pose`) |
| Enable / Disable / SetDelete, Lock / Unlock | forwarded (existing effects) |
| Set/ModDisposition | per character (`disposition`, OT3-451) |
| SetScale / ModScale | not forwarded; retail: spriggans (treesprigScript, ColonySpriggan1-4, Spriggan) resize on their revive. Visual on each client, which runs the same script itself; low, not fixed |
| ForceSneak / ClearForceSneak / ForceRun | not forwarded; Fargoth (lookoutScript), barAssScript, tarenScript, ColonyUryn, Baslod (ColonyAssassin, ColonyWolfKill). Gait only (the peer's AI still walks the same path); low, not fixed here. Mended since: ForceSneak in 2062, ForceRun in 2680 |
| Face | left out of this table: not forwarded; KarrodMovement (Helseth's court). Mended in 2681 |
| RaiseRank / LowerRank on an NPC | not forwarded; ajiraScript only, read by the same client's dialogue: per character is right. Irrelevant |
| PlayGroup / LoopGroup on an NPC | not forwarded; mostly activators / end game; cosmetic per client. Irrelevant here |
| SetLevel, RemoveSpellEffects, RemoveEffects, Set/ModMagicEffect, Equip on an NPC | not forwarded; no retail use on NPCs. Irrelevant |
| ForceGreeting | local dialogue, per character. Irrelevant |

## Follow-up: the peer dropped it out of every avatar's report range (proof 16cdd7c5)

s1576 failed both tries at step 2 ("sl-a does not see the freed slave's slave_bracer_right on the
ground"). The order worked: the server forwarded it (`world.script_order` kind drop, to simpeer-world)
and the peer logged `[mp] script order drop on s'vandra by player 2 (slaveScript)`. Nothing was ever
reported after it (no `world.spawn`). The peer reports a runtime item only within
`DROP_DETECT_RANGE` (600 u) of an avatar (`objects.onItemActive`), and the dome's entrance lands at
(320,-256) while S'Vandra stands at (19,318): 648 u (ESM). Her bracer fell on the peer alone, as in
any game where the freeing player is not standing next to the slave.

Fix: `scriptorders.lua` names the drop before `mp.dropItem` (`objects.expectOrderDrop`: record,
count, the actor's cell); on the peer `onItemActive` reports an item of that record in that cell,
within 10 s, as a placement (`requestSpawn`, not from an inventory) at any distance, once per
ordered count. Tests: Lua runner OT3-1659 follow-up checks (the far item unreported without an
order, reported with one, once, another record not, the expectation expires). Engine rebake (client
Lua baked into openmw.data; the peer reads the same scripts).
