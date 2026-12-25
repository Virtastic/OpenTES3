# 909: an NPC won over against the odds liked the player less after every new visit

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`applyPersonal`, `noteDisposition`).
- **What:** the number the engine keeps per NPC leaves out race, Personality, faction, disease and crime. Whoever these
  count against needs more than 100 there to be liked by 100: the engine allows it when a conversation ends
  (`goodbyeSelected`). This client wrote the number back cut to 0..100, at every new visit and at every report of the
  simulator about that NPC.
- **Result:** persuasion paid for was partly gone. The Nerevarine and a Temple priest (reaction -8, 24 points): liked by
  100 when the window closed, by 76 at the next visit. An Arch-Mage and a Telvanni: 45 points. Prices and services
  followed. The simulator always had the right sum, so the two disagreed.
- **How to reproduce:** as the Nerevarine bribe a Temple priest up to 100, say goodbye, leave the room and come back.
- **Who:** anyone with a hostile faction, low Personality or a disease. **Severity:** medium.
- **Root cause:** `clampDisp` (0..100, right for the value on the wire) was used for the engine's own value too. The same
  cut made the difference count as a new change of the player's at the next report (OT3-883).
- **Fix (OT3-2315):** the engine gets the shared base plus the character's modifier, uncut. The server already stored the
  modifier in full, so what was lost comes back.
- **Proof:** Lua runner "finding 909", four checks seen failing before. Engine rebake.
- **Checked along the way, no defect:** two players at one NPC each keep their own modifier; a taunt or a line that turns
  the NPC hostile is that player's own fight (OT3-795).
