# 027: Tarhiel is put back on his platform in the sky after his scripted fall, and falls a second time

| | |
|---|---|
| Category | sim peer place-heal (OT3-890) vs a vanilla scripted event; live log |
| Severity | medium: the best-known scene on the road out of Seyda Neen plays wrong for every new character (he falls, lands, teleports back into the sky, falls again) |
| Who | every character who walks near Tarhiel's spot (cell -3,-8) while his fall is still to come in their phase |
| Status | fixed, unbaked: 5bf6bb279 (branch ot3-fan-sp1063k). Engine rebake (client Lua; the peer image carries the same scripts) |
| Ticket | OT3-1063 (pass 11, queue item 2: "the 199-unit snap near agronian guy at 11:17") |

## Where

- `openmw/files/data/scripts/mp/placeheal.lua` `placeheal.judge`; `actors.lua` `placeHealOne` (the peer, every 2 s, for
  the content NPCs of the cells it holds).
- Morrowind.esm: Tarhiel's NPC record is `agronian guy`, placed at (-16747,-58568,3132) on the invisible
  `fallguy_collision_unique`; `fallingScript` (on his journal, `bk_falljournal_unique`) enables him when the player
  comes within 2000 u, disables the platform two seconds later, and he dies at its foot. The terrain there is 664.

## What the live log shows (release 3c, 2026-12-01, `docker logs opentes3-mp`)

```
11:17:37.092 [mp] npc agronian guy (o:0x1073d4b) fell off its spot in -3,-8: body at (-16747,-58568,668),
             placed at (-16747,-58568,3132), 2464 below; cell held 624s; no mp move in the last 120s: it fell
             -> put back on its spot (1 in 120s)
11:17:40.000 world.kill agronian guy count 3
11:18:07-23  the player loots him (robe, shoes, helm, sparksword, gold, three Icarian Flight scrolls)
```

The platform was already off at boot (`script enable note: fallguy_collision_unique ... on=false ... muted`): an
earlier character's run of the script is a shared object state, so for every later character Tarhiel drops the
moment the script enables him, without the two seconds on the platform. Minor and left as it is.

## Root cause

placeheal judges a body "fallen" on two checks in a row, 2 s apart, without asking whether it has come to rest. A
scripted fall of 2464 u lasts long enough for one check while he falls and the next on the landing frame
(z 668, the terrain), before the landing's damage has killed him (the dead are never judged). He was put back in the
sky and fell again.

## Fix (5bf6bb279)

`placeheal.judge` counts only readings AT REST: the body moved `REST` = 24 u or less since the last check. A falling
or just-landed body restarts the run, and by the next check a lethal landing has killed it. A body that went through
a floor and lies still (Blatta Hateria in Ebonheart's harbour, OT3-890's case) is healed as before.

## The 199-unit snap in the same seconds

`[mp] puppet far-gap snap: 199 u off (flat 3, dz 199: off its holder's floor) for 2.0 s (o:@0x331)`, three times
(11:17:37, :40, :43) on the client of the player who looted him. Not Tarhiel: `@0x331` is a runtime-spawned object on
that client, Tarhiel the content ref 0x1073d4b. The holder held that body 199 u above where the client's physics let
its copy rest; the far snap is an exact-pose teleport, physics dropped it again, three times in 8 s, then it stopped.
The line could not be traced further: it named only the client's local key. 5bf6bb279 adds the copy's record and
both z to the line, so the next one names the actor.

## Proof

- Lua runner 3926/0: placeheal checks with Tarhiel's live readings (2600 while falling, 668 on the landing): the old
  judge puts him back at the landing reading, the new one does not; a still body under a floor is still healed on
  the second still reading; a swimmer's bob is at rest.
- After the bake: no "fell off its spot" for `agronian guy`, one fall, the corpse at the foot of the platform.
