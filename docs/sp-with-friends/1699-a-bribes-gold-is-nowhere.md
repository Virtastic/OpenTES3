# 1699: the gold of a bribe is on the briber's page only (open)

- **Where:** `openmw/apps/openmw/mwdialogue/dialoguemanagerimp.cpp` `persuade`: the 10, 100 or 1,000 gold goes into the NPC's
  pack on that page. No script reports it: `player.lua` watches an NPC's pack in the service windows, and the persuasion box is
  part of the talk.
- **Result:** the player pays, as in the original. But the NPC the simulator holds never gets the gold, so who then robs or
  kills that NPC does not find it, where the original gives it back.
- **Who:** somebody who bribes a person and kills or robs them later. **Severity:** low (up to 1,000 gold per bribe, lost, never
  gained). Live build: has it.
- **Not mended:** the gold would have to become the shared NPC's, for everybody who can pick that pocket, or a pack of this
  player's own; that is a decision and a new path through the container code. OT3-2848: the maintainer decided on 24 December that the gold stays gone.
- **Proof:** read only.
