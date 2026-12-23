# 2020: the client's large scripts read whole

- **Ticket:** OT3-3118. **Read:** 23 December 2026, the integration branch at `f0fcc834e`; what was merged into these files later
  that morning (1474, 1916 to 1918, 1923 to 1925, 1927, 2001) was read as commits. 1785 and 1475 were not read.
- **Why:** since the live build `8093645c` each mend was read by itself; these eleven files changed 2 to 124 times each.
- **How:** each file from its first line to its last, as it stands. What follows says for each point what is proved by a test, what
  was only read, and what is not known. Nothing here was played.

## Read, in order

`interp`, `puppet`, `avatars`, `global`, `actors`, `combat`, `companion`, `identity`, `player`, `partyui`, `scriptorders` (all under
`openmw/files/data/scripts/mp/`, about 23,500 lines with their comments).

## Found

| | what | state |
|---|---|---|
| [2021](2021-what-was-kept-of-who-had-left.md) | the simulator kept nine rows of everybody who had left; guards stayed alarmed about them | fixed, test |
| [2022](2022-a-miss-counted-against-the-next-swing.md) | a miss that met nobody on the page was counted against the next swing (from the review of 1918) | fixed, test |
| [2023](2023-the-whole-pack-as-one-text-every-two-seconds.md) | the whole pack was written out as text every 2 s | fixed, test |
| 1474, review | an order to a copy whose original is gone waited 10 s | fixed, test (`47d0b1550`) |

## 1. Mends that undo or double each other

Read: no pair found that does. Looked at in particular: held spells (combat) beside held blows (companion), both 10 s and 60 s; the
removal of summons when an avatar is rebuilt; the restore of the sheet beside the numbers kept over a lost line; kept deaths beside
revives; the queue of held orders beside the rows that wait for a cell (that order did matter, and 2001 was changed for it before its
merge). Event names defined in two modules: `MP_PlayerDowned`, `MP_PlayerDownedEnd` and `MP_PlayerRevived` alone, in `global` and
`avatars`, chained on purpose.

Known and left: while a copy is being built, an order to follow or fight that comes as `ActorAI` is carried out before a walk that
was given earlier and waits. A protection that ends within the grace after a respawn also ends the "busy" mark of the grace.

## 2. What is never thrown away

- By player: a search over every table the scripts can reach, in the Lua runner, finds no row of a player who left (2021). It is
  only as good as the life the test leads: a table no step of it fills would not be seen.
- By object, read only: the simulator's rows for an actor (whom it fights, its first mood, its last voice) are as many as the world's
  actors; those of spawned creatures stay until the restart, some tens of bytes each. The tables of spells and blows are bounded
  (256 or 512).

## 3. The five most expensive pieces of work

Counts are from the runner's models or from the code. Times are native Lua on the laptop, without the time in the engine. **What a
slow machine pays in the browser is not measured**; the browser's Lua and a weak processor each make it several times more.

| | where | how often | what |
|---|---|---|---|
| 1 | `puppet.lua` `onUpdate` | every frame, every NPC and friend in view | 1 call into the engine standing, at most 5 walking, 2 for a friend standing (710). In a town still the largest: it is the only work that is per frame and per body |
| 2 | `identity.lua` pack | every 2 s, and a quick look every 0.25 s | 6 ms with 300 stacks, now 0.3 (2023); the quick look 0.2 ms |
| 3 | `actors.lua` page mirror | every 0.5 s | one call for each person near, then one text for the page's NPC telemetry: 0.16 ms for 20 kinds of people, 0.45 for 60, 0.96 for 120, and the page reads it back |
| 4 | `actors.lua` `premarkNeighbours` | with the sweep for new copies | all NPCs and creatures of nine cells listed, up to four reads each, to find the switched-off ones |
| 5 | `identity.lua` effects | every 0.1 s | the running effects are read up to three times, with a table for each |

On the simulator the largest is the actor stream, `broadcastCell`: 2.6 ms a frame at 500 actors on a host bench (618). I saw no
new loop over all actors in every frame since then (read, not measured).

Not changed: 3, 4 and 5. For 4 the engine could say which cells changed; that is C++ and not for this release.

## 4. Errors that hide

About 1,000 `pcall` in these files, a third of them without a look at the result. The two ways a mend can do nothing without a word
are a name the engine does not have and an event nobody listens to. All were checked, and the check stays in the runner
(`wasm-build/lua-tests/wired.lua`): 222 functions of `openmw.mp`, 156 events between scripts, 99 messages to the server and every event
the server sends exist at the other end. It was tried with three wrong names planted and named each. One name is absent on purpose:
`mp.phasesMeet`, for which `puppet.lua` has the same rule in Lua. Writes that only an actor's own script may make (bars, mood, gear):
none in a global script. Not covered: a call with wrong arguments inside a `pcall`.

## 5. Leftovers

`puppet.lua`'s call to `mp.phasesMeet` always takes the way without it. Nothing else found that a later finding replaced and that
still does something.
