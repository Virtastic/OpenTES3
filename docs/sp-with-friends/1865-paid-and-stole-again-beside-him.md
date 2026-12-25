# 1865: whoever paid a guard and stole again beside him within eight seconds was not arrested

- **Where:** `openmw/apps/openmw/mwmp/puppets.cpp` (`recordArrest`), on the simulator.
- **What:** a guard reaches you, you pay, the window closes, and a few seconds later you take the next thing under his eyes. He walks up to you and nothing happens. For less than
  1000 gold a guard comes once, so the bounty stands and nobody asks for it until you talk to a guard yourself.
- **Why:** several guards reach a wanted player within moments and only one window can open, so the simulator sends on one arrival per player in eight seconds. A fine
  paid meanwhile did not end that wait. In the original every arrival opens the talk.
- **Who:** a quick thief beside a guard; the others notice nothing. **Severity:** low. **Live:** 8093645c has the same wait, by its source.
- **Fix:** a bounty that goes to 0 ends the wait (`arrestprompt.hpp` `ArrestForwards`).
- **Proof:** `server/test/arrestprompt.test.ts`, compiled with the host compiler (three checks fail with the old rule). Not played.
- **Found by** the question to finding 1864: is an arrest dropped there lost for good? It is not. The simulator's guard sets out only for a bounty the server has told it of,
  so whoever owes nothing at the server when he arrives has paid.
- **Needs:** peer rebuild (C++). **Ticket:** OT3-3195.
