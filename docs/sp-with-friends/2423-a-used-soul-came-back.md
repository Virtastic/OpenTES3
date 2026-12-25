# 2423: a soul that was used, sold or handed in could be back in the pack

- **Where:** `openmw/files/data/scripts/mp/reconcile.lua` (`reconcileInventory`), `avatars.lua` (the simulator's body of a player). **Ticket:** OT3-3386.
- **Who:** everybody with filled and empty soul gems of one kind, after a login. Quests that ask for souls (the mages' ash ghoul, the Telvanni stronghold)
  as well as enchanting, recharging and trade. **Severity:** high (souls without end, as finding 1697). **Live:** yes, 8093645c has it.

## What

The simulator keeps a body for each player, with the same pack. When the pack gets one gem smaller, the body takes one out. It keeps the filled gems the
record still names (OT3-1475), but it did not know which filled one had just been given up, and the empty one, of which there is nothing to say, could go
in its place. The body then reported the old soul, and as souls are caught on the simulator, its word counts: record and page had the soul back, in the gem
that had been empty.

## Fix

The body remembers which souls the last sheet from the server named. A soul that sheet had and the new one has not is the one that was given up, and its gem
goes. A soul no sheet has named yet is one the body has just caught: it is not touched.

## Proof

- Real server with a model page and a model simulator: one of two filled gems handed in, a body that holds the wrong one reports, and the record takes the
  handed-in soul back and loses the other. (A trial, not kept: nothing on the server is changed.)
- Lua runner "2423": the pack taken apart as the engine does it, red before. That an empty gem lies before the filled ones after a login is read in
  `writeState` and `ContainerStore::addNewStack`.
- Not played with the engine; s2229 plays it on the final build. **Needs:** a peer rebuild and an engine rebake (the same Lua files are in both).
