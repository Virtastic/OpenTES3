# 625: one player's kill turned a quest NPC's friends hostile to everybody, for good

- **Where:** `server/src/core/scriptorders.ts` (orders of a player's quest scripts to NPCs of the sim peer).
- **What:** a quest script can turn a peaceful NPC hostile with `SetFight 100`. Finding 189 kept that off the shared NPC
  only when the same script also starts the fight itself. A script that only sets the value reached the shared NPC, who
  then attacked every player in sight. The sim peer saves changed values, so he stayed hostile after a restart.
- **Houses:** HR_BillCollect. When Giras Indaram dies, his script turns his brothers Tidros and Birer, who stand in the
  same room in Molag Mar, on the killer. The next Redoran sent to collect the bill, and any visitor, was attacked too.
- **Also:** the three atronachs at Mount Kand, Irarak, the two Talos conspirators in Gnisis (for whoever holds the
  evidence), and the clan vampires who are peaceful to begin with.
- **Reproduce:** `[sharing] scriptClasses` on. A kills Giras Indaram at HR_BillCollect 70. B, on no quest, walks in.
- **Who:** strangers and friends of the player who did it. The player alone sees what the original game does.
- **Severity:** medium with the switch on. On the live site today the switch is off and the order is dropped (finding
  184): there the brothers do not react at all.
- **Fix:** such an order is about the player whose script gave it. The NPC splits off a copy for that player, as he does
  when a script starts a fight (OT3-358), and only the copy turns hostile. If he cannot split because he is dead or gone in
  that player's world, the order is dropped. An NPC who is hostile to everybody already is handled as before.
- **Difference from the original:** the copy goes for the player at once, and is gone when the player leaves the fight.
  The brothers' own greeting then starts the fight again.
- **Proof:** `scriptorders.test.ts` "finding 625" fails before, passes after. Found by reading; not played. Needs a server
  rebuild.
- **Ticket:** OT3-2045.
