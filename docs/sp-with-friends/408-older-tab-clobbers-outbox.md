# 408: an older tab wrote its stale tail into the slot the newer tab had emptied

Builds on finding 406 (OT3-1804): 406 signs the stored outbox journal with a per-page tab id,
claims it at Welcome and stops a page from writing over another page's journal. 408 closes the
gap 406 left.

- **Where:** client `scripts/mp/outbox.lua` (`persist`).
- **What:** server dedup across sessions holds (`oseqApplied` is per character in the shared cached
  doc; A's session closes synchronously inside B's login, so a seq is applied once whichever tab
  delivers it). The hole was 406's empty case: when the newer tab B's acks emptied its tail,
  `persist` wrote `''`, which removed the localStorage key and the tab signature with it. Tab A,
  still playing on its dead link and not having written since B took over (so it never saw B's
  signature), then found an empty slot and wrote its stale tail into it. The next page replayed
  A's events under seqs B had used.
- **Reproduce:** Lua runner "finding 408: an older tab never writes its stale tail into the slot
  the newer tab emptied" (A has #6 in flight, B takes over and its ack empties the slot, A sends).
- **Who:** two tabs of one browser on one character.
- **Severity:** medium.
- **Fix:** an empty tail is still stored signed (`{v=1, char, tab, entries=[]}`), so the claim
  outlives the acks; restore and the scenario readers already treat an empty entry list as nothing.
- **Proof:** failed first (A's `a_stale2` landed in B's emptied slot); 4560 passed, RUNNER COMPLETE.
  Engine rebake. OT3-1806.
