# 107: a summon standing just across an exterior cell border was left behind at a door

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`actors.summonsOf`, finding 084's door carry on the sim peer).
- **What:** the carry gathered only the creatures in the avatar's own cell. A Scamp a step across an exterior border
  from the door (Seyda Neen's, Balmora's, Vivec's doors near a border) stayed outside; vanilla gathers followers from
  every active cell within 800 u.
- **Reproduce:** summon a Scamp, stand at a door within a few metres of a cell border with the Scamp across it, go in.
- **Who:** conjurers near borders. **Severity:** low.
- **Fix (OT3-1563):** outdoors, summonsOf scans the 3x3 neighbouring exterior cells (`world.getExteriorCell`); the
  caller's FOLLOW_RANGE (800 u) still applies. Indoors, the avatar's cell only.
- **Proof:** Lua runner "finding 107". **Needs:** an engine rebake and a peer (tier2) rebuild.
