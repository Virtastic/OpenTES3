# 060: A world item picked up with the inventory or a loot window open was never asked for: a silent native take

| | |
|---|---|
| Category | items and containers, per-character world, duplication, anti-cheat false positive (observe) |
| Severity | medium: a content item taken this way comes back for the same character on the next cell load (a second copy), and a dropped item stays in the world for everybody (two players can both take it); and every such take is an `item.unexplained_increase` against the honest player |
| Who | every player who clicks an item lying in the world while their inventory or a container (corpse, chest) window is open: vanilla's quick way to gather loot around a body |
| Status | fixed, unbaked (21c9e325e: engine C++ + client Lua; engine rebake) |
| Ticket | OT3-1063 (pass 25, the open lead of finding 058) |

## Where

- `openmw/apps/openmw/mwgui/hud.cpp` `HUD::onWorldClicked`: with the inventory or a container window open, a click on
  the world calls `InventoryWindow::pickUpObject(object)` directly. That moves the item into the pack and deletes it
  from the world natively, onto the cursor. It runs no activation at all.
- `openmw/files/data/scripts/mp/objects.lua` `onItemActivate`: the pickup request (`ObjectTakeRequest`, the server's
  per-character take record, OT3-165, and its race arbitration) is an `I.Activation` handler, so it never saw this take.
  The book window's Take (OT3-600, `pollBookReads`) is the one native take the client asked for afterwards.

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`)

SaintJiub looted Tarhiel's corpse at -3,-8 (16:29:31: six `loot: take ... from agronian guy`, each a container take
with its credit). Tarhiel's journal (`bk_falljournal_unique`) is not in his inventory: it is a placed reference beside
him (Morrowind.esm cell -3,-8, carrying `fallingScript`). At 16:29:35.885 the avatar added the journal (doc 1, had 0),
with no `ObjectTakeRequest`, no book-take line and no pickup credit; at 16:29:48 `item.unexplained_increase
bk_falljournal_unique`, the ring's last credits the corpse's (spent, `n: 0`). The journal was picked up from the world
with the corpse's loot window still open.

## How to reproduce

1. Kill or find a body with items lying beside it (or stand by any loose item). Open the body's loot window (or the
   inventory).
2. Click the loose item in the world: it goes onto the cursor; drop it into the pack.
3. Old code: no take is asked. The server logs `item.unexplained_increase`; walk away and back (or relog): the item lies
   there again for this character. With a friend's dropped item, the friend still sees it and can take it too.

## Root cause

The fork made every world pickup a request (OT3-165) by vetoing the activation, and the book's Take an after-the-fact
request (OT3-600), but missed the third native take path: the window click, which never activates.

## Fix (21c9e325e)

- `hud.cpp` notes each window pickup once it happened (the object's count fell to 0: it left the world) in a new
  MWMP queue, `puppets.hpp WindowPickup` (ref, record, count, the wire cell key). Singleplayer records nothing; 64 at
  most undrained.
- `mp.takeWindowPickups` (luabindings.cpp) drains it: `{ref, content, recordId, count, cellKey}`.
- `objects.pollWindowPickups` (each tick, before the book reads) asks the server afterwards with the ref or net id,
  the record and the count, exactly as a book window's Take is asked: on a refusal (`gone`: someone else's take won;
  a phase) the copy is taken back out of the pack, one still on the cursor too (`DragAndDrop::onFrame` ends a drag whose
  item count fell to 0). A chargen cell (each character's own) and an unjoined session ask nothing; a book watched since
  it was read is asked for once.

DECIDED (2026-12-01, delegated): the window pickup stays native and instant (vanilla's feel: the item lands on the
cursor at once), and the server is asked afterwards, as for a book's Take; it is not turned into an activation that
waits for the server's answer. A lost race takes the copy back (the player is told "Someone else got there first.").
Recorded in DECISIONS-V2.

## Proof

Lua runner 4050/0: the new block "a world item picked up with a window open is asked for afterwards (finding 060)"
asks for a journal picked up beside a corpse (by its ref, once, the book watch not asking again), takes a refused
stack back out of the pack, asks nothing for an unaddressable object, a chargen cell or an unjoined session, and pins
the tick order and the hud.cpp hook. It fails on the old objects.lua. The C++ was reviewed by reading, not compiled in
this pass (no host build of the engine): the bake compiles it.

## Rebake

Engine (C++ and client Lua). The peer image carries the same engine; the peer never opens windows.
