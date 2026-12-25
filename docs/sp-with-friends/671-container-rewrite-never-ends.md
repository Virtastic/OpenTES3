# 671: a chest the client could not bring to the server's list was rewritten every frame, for the rest of the session

- **Status:** fixed on `ot3-fan-bl-longsession`, needs an engine rebake (client Lua); the peer uses the same file
- **Ticket:** OT3-1978
- **Severity:** high ("the game gets bogged down")
- **Where:** `openmw/files/data/scripts/mp/objects.lua`, `setContainerContents` and the `containerRedo` tick

## What the player sees

The game gets slower the longer they play, in every place, and only a reload helps.

## Cause

A container is brought to the server's list in passes, one a frame, until a pass finds nothing left in flight. That is two
or three passes. A list the engine can never hold never finishes, and nothing stopped it: the row was kept by object, so it
went on in every later cell. Each pass makes one object, and the engine keeps every removed item in the container's list
with a count of 0. Each later pass walks all of them.

[417](417-rolled-chest-refills-itself.md) was one such list (an item id in the content file's spelling) and is fixed on the branch
(not live on 2026-12-22). Any other still looped: a gold pile, for example, always lands as `gold_001`.

## Live evidence (telemetry 2026-12-09 to 12-22, 65 page loads)

19 loads had 20 or more active minutes. In 11 of them the player came back to the same cells at a like number of draws: ten
cost 0.79 to 1.15 times as much late as early, one cost 2.6 times (2026-12-21). A second (2026-12-20) had no such pair and
shows in its trend. Both are the same player and machine, on the high tier.

| session | what came first | engine time per frame, indoors at 150-500 draws |
|---|---|---|
| 2026-12-21 18:41 | 417's chest opened at 18:50:00 | about 10 ms before (5 samples), then 13, 19, 26, 32, 38 ... 54 ms, 3 minutes apart, over 35 minutes |
| 2026-12-20 14:24 | entered the guild at 14:25:50, where the chest's saved row still had the old spelling | 12 ms, then 22 ms at 9 minutes and 27-29 ms at 20 |

- The same player's other long sessions stayed flat. In one of them the chest lost the item instead of looping.
- The cost was not in drawing: the WebGPU recorder took 9.1 ms early and 5.9 ms late in the first session.
- Memory taken per frame stayed level (about 215 KB, a rough proxy), so the time went into walking something.

**This link is inferred.** The start times, the sessions and the one-object-a-frame rate fit, but nobody has reproduced the
slowdown in a running client or profiled it. A straight line fits the first session as well as the curve that one entry a
frame predicts (r2 0.89 and 0.85).

## Fix

A rewrite stops after 30 passes, says so once in the log, and leaves the container as it is. A new list from the server
starts from pass 1, so a container that can settle is never cut short.

## Proof

Lua runner, "finding 671", through the real `objects.tick` for a minute at 30 fps. Before: 1802 objects made and 1802 dead
items in the chest, one a frame. After: at most 40 and 42. A good list settles in full, and so does a good list after a bad one.

## Left open

- The engine still keeps every removed item with count 0 for as long as a container or pack is loaded (`ContainerStore::remove`,
  as desktop OpenMW does). Without a loop that is a few hundred entries in a long session. Not changed: other code holds
  pointers to them.
- `avatars.lua` reruns an avatar's pack on the peer in the same way, with no limit. No list that loops there is known.
