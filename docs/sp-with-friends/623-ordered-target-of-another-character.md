# 623: an NPC set on another NPC could pick another player's copy of it

- **Where:** `openmw/files/data/scripts/mp/scriptorders.lua`, `nearestByRecord` (sim peer).
- **What:** a quest script on a player's client that says "attack this NPC" or "follow this NPC" is carried out by the
  sim peer, which looks the target up by its record. It took the nearest one, without asking whose copy it is. With two
  players on the same quest in the same place there are two copies, and the nearer one can be the other player's.
- **Houses:** HH_TwinLamps1 50 to 70: three slave hunters wait on the road for J'Saddha. If two players escort him at the
  same time, the hunters of one player could attack the slave of the other, who may have nothing to do with them.
- **Also:** every ordered fight or follow that names an NPC, among them Therana and Ra'Zahr (HT_TheranaClothes), and Falco's
  attackers at Raven Rock.
- **Reproduce:** two players at stage 50 lead their J'Saddha past the hunters together.
- **Who:** two or more players on the same quest in the same place, strangers or friends in different phases. Never a
  player alone.
- **Severity:** medium: a failed escort through no fault of the player, but it needs both there at once.
- **Fix:** the target must be seen by both the ordered NPC and the player whose script gave the order. If only another
  player's copy is near, nothing happens. The server's own stand-down order (finding 136) goes by the ordered NPC alone.
- **Proof:** Lua runner, 5 checks "finding 623" (3 fail before, all pass after). Found by reading; not seen live and not
  played. Needs a peer rebuild (and the matching engine bake).
- **Ticket:** OT3-2018.
