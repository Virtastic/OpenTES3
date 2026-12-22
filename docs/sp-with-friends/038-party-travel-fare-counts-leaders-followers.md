# 038: A party member following the leader's strider paid for the leader's companions too

| | |
|---|---|
| Category | economy, parties, travel, followers |
| Severity | medium: each friend pays (1 + leader's followers) fares; a friend short of it is refused and left behind |
| Who | a party whose leader has hired companions or an escort, taking a strider, boat or guild guide |
| Status | fixed, unbaked: 6dd7ae4b5. Engine rebake (C++, client Lua) |
| Ticket | OT3-1063 (pass 13, queue item "the Siltstrider/boat fare with a follower") |

## Where

- `openmw/apps/openmw/mwgui/travelwindow.cpp`: `price *= 1 + followers.size()`. The traveller pays for the
  followers who come along (within 800 u, not fighting).
- `openmw/files/data/scripts/mp/player.lua`: the PartyTravel fare was `travelWatch.gold - goldCount()`, the
  leader's whole gold drop.
- `server/src/core/social.ts` `offerFollow` / `partyFollow`: each member is offered that fare and charged exactly
  it (OT3-450 `chargeGold`).

## How to reproduce

The leader has two companions and takes a 30-gold strider (90 paid). Each member following is asked for 90, and a
member with 60 is refused.

## Fix (6dd7ae4b5)

- The engine says how many followers it counts: `mp.travelFollowers()`, which is `ActionTeleport::getFollowers` as
  the window uses it (0 on the headless peer).
- `player.lua` reads it as the Travel window opens, which is when the window prices the trip.
- It sends the fare per head: `shared.perHeadFare` = drop / (1 + followers), rounded.
- An engine without the binding sends the drop, as before.

## Left as is

The member's own followers come along on the follow without being charged. That is in the player's favour, so it
is not fixed here: the server would need the member's follower count.

## Proof

- Lua runner 3974/0: per head alone, with two followers, rounding, no count, nothing paid, nonsense counts; the
  wiring in `player.lua`.
- C++ read, not compiled.
