# A short run that shows the dead lying there (OT3-2679), and doors standing open (OT3-2695)

OT3-1065, pass 335, 2026-12-23. **Now scenario s2187** (`wasm-build/mp-scenarios/s2187-the-dead-lie-the-door-stands.mjs`), which has not been run yet. What follows is the proposal it was written from; where the two differ, the scenario is right.

**The question.** Somebody was killed before you came. When you arrive, does the body lie there from the first picture, or does it stand, cry out and fall?

## Where

Balmora, Lucky Lockup, the lower room. Read from the retail file: Hickim at (109, 973, -495), no script; a swinging door without a lock at (128, 192, -384), record `in_hlaalu_door`.
The house has two more swinging doors, one of them with the same record, so check first which one `activate:` takes.

## What the harness can and cannot read today

- `actorProbe` has `dead`, and that is **true in both cases**: a falling body is dead too. It is also written only about twice a second. A verdict from it alone would pass with the old code.
- Nothing says that a death animation runs or that a cry was played.

So the run needs one of these:

1. **Better: one line from the engine, in builds with test hooks only,** in `CharacterController::kill`: `[mp] death lies <record>` in the branch of OT3-2679, `[mp] death falls <record>` in the other. It has to be in the engine that is baked. Then the page's console decides.
2. **Without it: pictures**, looked at by a person. The run then gives no verdict of its own on the fall.

## Steps

One player, about 5 minutes. Retail data, managed peer, engine with OT3-2679 and test hooks. Helpers that exist: `toughen` and `reloadPage` (`_journey.mjs`), `verdicts` (`_verdicts.mjs`), `hitn:`, `activate:`, `screenshot`, `logMatches`.

1. A joins and goes to the lower room by `PositionCell`, two or three steps from Hickim, looking at him. More health. Wait until the probe has him with `puppet` true.
2. **Control:** kill him with `hitn:hickim:400`. Wait for `dead`, then 5 s. The engine must say `falls` once: the live death still has its fall. If it says nothing, the lines are missing and the rest is NOT JUDGED.
3. Picture `lying.png`: how the body lies.
4. **Reload beside the body** (`reloadPage`). Start a loop before it: a picture every 200 ms, with the time, from the moment the loading screen goes, for 3 s.
5. **Come in with the picture already running.** The loading screen can hide the fall in step 4, so this is the harder half: go to the Eight Plates by `PositionCell`, reload there, then go back to the Lucky Lockup and take the same 3 s of pictures.
6. The body opens (`activate:hickim`), so it is a real one.

## Verdicts

| # | claim | passes when | fails when |
|---|---|---|---|
| 1 | after a reload he lies there | since the reload the console has `death lies hickim` and no `death falls hickim` | one `falls` line |
| 2 | the same on coming in later | the same, since the way back | the same |
| 3 | he can be opened | the container window opens within 10 s | it does not |

NOT JUDGED, and red: he was not dead on the page within 30 s of the arrival; or neither line came.
By eye: the first picture of steps 4 and 5 shows the body as in `lying.png`. A body standing or half fallen is the fault.

## The door, in the same run (needs the draft of OT3-2695)

After step 1 open the door with `activate:` and wait 3 s. In the pictures of steps 4 and 5 it must stand open in the first one; the fault is a door that swings open in the first second. If the camera cannot hold both, turn for step 5.
By a line: `mp.standDoor` could say `[mp] door stands <record>` in test builds. The draft has no such line.

## What it does not show

The cry itself (nobody hears the run), a friend's screen (the same code, *read*), and an essential person's message.
