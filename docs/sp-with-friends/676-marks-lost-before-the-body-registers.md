# 676: what the sim peer was told about a player's body before its cell had loaded was lost

- **Where:** the sim peer, `scripts/mp/avatars.lua` (`applyAvatarDoc`, `setDry`, `ownerWaterTick`), `scripts/mp/avatar.lua`
  (`onActive`), `mwmp/puppets.cpp` (`setAvatarCalms`, `setAvatarClawMult`, `setAvatarBounty` and the like).
- **What:** you log in inside or near a place whose people your quest has calmed (Shishi, Odirniran, the Ministry of
  Truth; finding 620) and they attack on sight all the same. A werewolf with Hircine's stronger claws (finding 596)
  strikes with the ordinary ones. A wanted player is not wanted yet.
- **Cause:** the engine keeps these marks only for a body it knows as a player's, and it learns that from the body's own
  script when the body's cell is loaded. The character's record is laid on the body at the spawn, before that. Findings
  620 and 596 put two new marks on the record and met the same rule. The marks came back only when the record was next
  sent (a changed inventory, skill or spell). The dry mark and the owner's own water (OT3-916, OT3-943) were worse
  placed: the script remembers the last value it sent and does not repeat it.
- **How often:** in nine days of the live log about half of the 54 spawns registered more than 0.2 s after the spawn, the
  slowest after 3.6 s. A record with items still on their way is laid again in the next frames, so a quick registration
  hid it. In the live log the bounty of a wanted player arrived within 2.2 s of the registration, so the gap was usually
  short; nothing guaranteed that it closed.
- **Who:** anyone who logs in, or whose simulator restarts, where the cell is slow to load. **Severity:** medium.
- **Reproduce:** the Lua runner's model of it (below). Not played.
- **Fix:** the body says when it has registered (`mpAvatarActive`). The peer then lays the calms, claws, known-werewolf
  mark and bounty again, forgets which dry and water values it sent, and repeats a running protection.
- **Proof:** Lua runner, "finding 676": an engine that keeps marks for registered bodies only had none of them before the
  fix. Needs a peer rebuild (the client's copy of the Lua goes with the engine rebake).
- **Ticket:** OT3-2203.
