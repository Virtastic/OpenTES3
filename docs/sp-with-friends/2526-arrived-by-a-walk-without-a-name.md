# 2526: a friend's page heard "arrived" as soon as it had ordered the next walk

- **Where:** the server, `AiWaits.repeated` in `server/src/core/aiwaits.ts`. Ticket OT3-3507. It belongs to finding [1475](1475-arrived-before-he-was-there.md).
- **Seen:** never. Found by reading, while looking for the cause of OT3-3506 (scenario s2066, the Ristaag).
- **It is not the cause of OT3-3506.** The first text of this page and of its commits said so, by exclusion. The second run of s2066 (67c507092) wrote down who told a page "arrived": the server told that friend to wait
  (`why: repeat_waits`, both walks known by their orders), and the script went on 0.04 s later all the same. It had its own old numbers back from the server when it came into the marker's cell again; the mend is b9515586e
  (release branch).
- **What:** the server keeps, for each character, whose walk their script waits for, and by which order. A page that has an actor not yet as the simulator's puts the walk on its own copy of him and reports it as a claim, not as an
  order. That wait is filed without a name, and a wait without a name matches every order. When a friend's page then orders the next walk first, this page's order is the repeat of it, and "is that walk over?" is
  answered by the walk before: "arrived" at once.
- **When:** all of these: script classes on; one page's claim for a walk; that walk is over; a friend gives the next order first; no order of one's own sent on in between (it files a new wait with a name and hides the old one).
- **Who:** friends who share a quest walk. **Severity:** medium: rare by reading (not counted), but the friend's script is a scene ahead from then on, and a script that waits for one exact stage can stand still.

## Fix

A claim is known by its walk: the same package and the same place are the same order. A walk that was over before a restart of the server, and one that nobody was sent on, are filed with their name too; they had the same hole.
Without a name are now only a walk that waits in the line for a copy (finding 1400) and a claim made while no simulator holds the cell: that one still answers every order (narrow, left as it is).

## Proof

`server/test/twofriendswalk1475.test.ts`, two tests "finding 2526": a friend whose page said the first leg as a claim, and a walk that was over before a restart. **Not run yet**, neither with the fix nor without
it; the results come on the ticket. Not played. In the log of a server without this mend the fault is the line `npc.arrived` with `why: repeat` and `waits: unnamed`; with it, a claim known by its walk is still printed as "unnamed". Needs the peer image (server).
