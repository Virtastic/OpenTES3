# 147: a client script's one-time setup on an NPC ran before the holder's mark and never reached the peer (OT3-1616)

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`orderBaseStat`, `noteSpellOrder`),
  `openmw/apps/openmw/mwmp/puppets.cpp` (`ordersPuppet`, `setPuppet`), new
  `openmw/apps/openmw/mwmp/deferredorders.hpp`.
- **What:** a client-class script's AddSpell / RemoveSpell and Set/Mod<Skill|Attribute> on an NPC
  is ordered to the sim peer only while the NPC is a puppet. A client marks an actor a puppet when
  the holder's stream reaches it (`puppet.lua markPuppet`), which is seconds after the cell loads:
  the peer takes a cell only once a player stands in it. The cell's local scripts run on its first
  frame. So a one-time setup gated on a local of the NPC ran on the client's copy only:
  `Vampire_Aundae` / `_Berne` / `_Quarra` (65 clan vampires) add Vampire Blood, Vampire
  Attributes, Skills, Immunities, Sun Damage, Touch and the clan Specials, then `ModRestoration 75`,
  then `set done to 1`. The vampire records carry none of these spells (`NPCS` is empty on
  `aundae vampire 1`), so the peer's vampire, the one that fights, had none of them: no vampirism
  from a clan vampire's blow, no Vampire Touch, no immunities, no +75. The local `done` stays 1, so
  the script never tries again in that session.
- **How to reproduce:** s1557 on f694ab05, both tries: `A's arrival forwarded Restoration orders
  for 0 of 10 vampires`; the server log has no `world.script_effect` for `Vampire_Aundae` at all
  (only `cattleScript` orders on the peer's net-spawned cattle, marked as they are made). B's
  client log shows the ten vampires' scripts running as puppets, but their `done == 0` block had
  already run during the boot.
- **Who is affected:** anyone fighting a clan vampire (Ashmelech, Galom Daeus, Druscashti, the
  vampire quests); any client-class one-time setup on an NPC in a cell the peer did not hold yet.
- **Severity:** medium (a vampire's whole kit missing; vampirism by infection unreachable from
  clan vampires).
- **Root cause:** the order rule needs the puppet mark, and the mark comes after the first frame.
- **Fix:** while the class table is loaded, a client-class script's spell or base-stat change on a
  content-file actor that is not marked yet is still applied to the local copy (it was ours that
  frame) and kept (`DeferredOrders`, at most 32 per actor and 1024 in all). `setPuppet(on)`
  records the kept notes as orders, once. Finding 124's server rule drops a friend's repeat of a
  relative order as `mod_applied`. Dynamic stats are not kept (a per-frame drain would arrive
  summed). Before the join (no class table) nothing is kept, as nothing could be classified.
- **Scenario:** s1557 booted both friends into the lair (`?start=Ashmelech`): the lair's scripts
  ran before the join, which a player never does (a returning character is held by the restore
  gate, a new one starts in chargen). It now boots in 2,19 and walks through Ashmelech's door
  after the join.
- **Residual:** a peer restart gives fresh actors; a client whose `done` is already 1 does not
  send the setup again until its own reload. Not fixed here.
- **Proof:** `server/test/deferredorders.test.ts` 2/0 (the host-compiled header, 21 checks; the
  wiring in puppets.cpp and statsextensions.cpp), fails on the old code; `s1557plan.test.ts` 4/0
  with the retail masters (boots outside, walks in after the classes; 2,19 is the door's cell).
  Engine rebake needed; s1557 unrun with the fix.
