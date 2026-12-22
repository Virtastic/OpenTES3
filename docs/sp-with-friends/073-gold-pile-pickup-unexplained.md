# 073: A gold pile picked up read as unexplained gold

- **Where:** `server/src/core/itemsource.ts` (credit attribution), fed by `worldstate.ts`
  `creditContentPickup` and the client's `objects.takeBody` (`itemId` = the ref's record).
- **What:** the world's gold piles are the records `gold_005`, `gold_010`, `gold_025` and `gold_100`.
  Taking one (ActionTake or InventoryWindow::pickUpObject: `Class::isGold`, count x value) adds
  count x value of `gold_001` to the pack; the pile records never appear in an inventory. The
  pickup credit named the pile's record and one unit, so it never matched the gold the next
  declaration showed: the gold was logged `item.unexplained_increase` and the credit stayed unspent.
- **Evidence (live, 2026-12-03 11:04 UTC):** `item.unexplained_increase gold_001 delta 50` in
  -2,-8 (Seyda Neen), with two unspent `pickup gold_025 n 1` credits 15 s before it.
- **How to reproduce:** pick up any placed gold pile (Seyda Neen has several), wait 10 s.
- **Who is affected / severity (low-medium, operations):** every player who picks up placed gold;
  observe mode only, but each pile is a moderation-log anomaly against an honest player, and
  gold is the item an operator looks at first.
- **Root cause:** credits were kept in the ref's record units, declarations are in pack units.
- **Fix (unbaked, peer):** `goldUnits()` turns a `gold_NNN` credit into `gold_001` x n x NNN in
  `ItemSources.credit` (every kind, server-seen or client-reported) and in `applied` (retail's
  pile values are their suffixes).
- **Proof:** `server/test/itemsource.test.ts` "finding 073" fails on the old code (50 gold
  unexplained) and passes on the new; tsc clean.

## Pass note: the lighthouse skill book (072's side lead), not resolved

`bookskill_unarmored1` (a loose content ref on the lighthouse table, owned by Thavere Vedrano)
reached the pack about 37 s into the visit, 1-3 s after the brandy beside it, with no credit
and no take refusal or reach warning in the log. Read and found sound: the book-read path
(onItemActivate keeps a book native, pollBookReads asks once the world copy's count is 0 and the
pack gained), BookWindow/ScrollWindow Take (ActionTake, not in GM_Inventory mode), the
window-pickup hook (hud.cpp, finding 060), every silent refusal in `take()` (a refusal takes the
copy back out, so no increase would remain). Not found: which path this was. Unexplained gains of
other loose books on 2026-12-02 (sc_hellfire, sc_telvinscourage, bk_affairsofwizards) and
2026-12-03 (bk_falljournal_unique) suggest a books-specific gap; a client log of a book take
(the `[mp] native take refused` line, or its absence) would settle it. Single lead, no fix.

## Pass 4 note: the book lead, narrowed, still not resolved

- **Most loose-book takes are credited.** The live log (12-01 to 12-03) shows many peer
  `avatar adds 1 x bookskill_unarmored1` / `bk_falljournal_unique` lines with no unexplained
  increase; the misses are a minority, so no book take path is wholly silent.
- **Finding 060 was live for the 12-03 misses** (e2443764b is in release 8, 169dd1e1), so the
  window-pickup gap does not explain them.
- **Read and found sound this pass:** a book's activation always reaches the Lua handler
  (Player::activate -> objectActivated; only mwscript `Activate` bypasses Lua, and none of these
  books has a script except the fall journal's `fallingScript`); the sendEvent serializer needs no
  live Ptr; the server's take() refusals are logged except `gone`, a phase refusal, `hub_copy`
  and `guest`, and every refusal makes the client take the copy back out; no
  `item.pickup_claim_mismatch` exists in the logs.
- **Still possible:** a silent refusal (`gone`/phase) whose undo lands after a declaration that
  already showed the gain (net.tick runs before objects.tick in the same onUpdate), which would
  read as unexplained though nothing was kept. The lighthouse miss of 12-03 kept the book for 4
  minutes (peer `sheds` at 23:33:31), which argues against it there.
- **Several misses sit next to container or corpse loots in the same seconds** (Samarys urns,
  Meldor's, Tarhiel's corpse, the lighthouse's chest): a scroll from a levelled urn the server
  seeded differently would be refused as `gone`. A client log of one miss (the
  `[mp] native take refused` or `[mp] loot: ... not ours` lines) is still what settles it.
- Found on the way: finding 074 (a drop re-picked before its ack), fixed.
