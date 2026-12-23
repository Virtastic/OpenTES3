# 1701: the fatigue a lesson, a paid trip or a sentence gives back was gone a moment later

- **Where:** `openmw/files/data/scripts/mp/identity.lua` `trackLocalChange` (fatigue is claimed only while `resting`).
- **What:** the simulator says four times a second how much fatigue the body has, and the page shows that. What the page won back by
  hours of rest it has to claim, for the body never lived those hours. It did so only while the Rest window was open. A trainer's two
  hours, a strider's or a boat's trip and a sentence rest the player as well (`trainingwindow.cpp`, `travelwindow.cpp`,
  `jailscreen.cpp`), in the same call that closes their own window: the page saw the gain with no window open, took it for what comes
  back by itself, and claimed nothing. The next report put the old fatigue back.
- **Result:** a player who ran to the trainer or the port tired is tired after the lesson or the trip, until it comes back by
  itself (2.5 a second and a little more with endurance: about a minute). Tired means worse prices, persuasion and blows.
- **Who:** everyone who trains, travels or serves a sentence with less than full fatigue. A friend taken along on a paid trip already
  kept theirs. **Severity:** low. Live build: has it.
- **Fix (OT3-2914):** the one measurement in which such a window (or Rest) has just closed counts as rest. While it is open nothing is
  claimed, so what comes back by itself is still counted once.
- **Proof:** Lua runner, "the rest that comes with a lesson, a paid trip or a sentence is claimed" (the three claims fail
  before). The engine's order of the calls is read, not played.
- **Needs:** engine rebake (client Lua). Related: 1700 (the same shape with items).
