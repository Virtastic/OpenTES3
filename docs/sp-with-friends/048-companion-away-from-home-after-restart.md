# 048: A companion away from its home cell is back on its spot at home after every deploy (alive if it died away), and a friend who was not there when it crossed sees it frozen at home

| | |
|---|---|
| Category | followers, actor authority, persistence, deploys |
| Severity | medium: after every deploy a companion left in a dungeon is back home on its spot, alive if it died there, until both cells load on the peer; at any time, a friend who arrives after the companion crossed sees it frozen on its spot at home and nothing where it really is |
| Who | anyone with a companion (or any NPC that walked out of its content cell: a trader over a border, an escort) when the peer restarts; every friend who meets that NPC later |
| Status | fixed, unbaked (ceca56834: engine + peer; c5bd1c0c3 on ot3-fan-r7fix: the home table, without which nothing was filed, release 7 s1337/s1338) |
| Ticket | OT3-1063 (pass 18, queue item 1: the open note of finding 045) |

## Where

- Every engine (the peer and each browser) loads a content actor at its **content placement** in its **home** cell.
  The engine resolves a content ref only while its home cell's store is loaded (objects.lua OT3-271 note).
- `openmw/files/data/scripts/mp/actors.lua` `MP_ActorAuthorityGrant`: a snapshot entry's actor is resolved by ref and
  teleported **within the cell the engine has it in** (`obj.cell`).
- `actors.lua` `noteCellDeaths`: a death row whose ref does not resolve is skipped ("not loaded here yet").
- `openmw/files/data/scripts/mp/puppet.lua` OT3-840: poses for a copy that stands in an inactive cell are dropped.
- `server/src/core/worldstate.ts` ActorCellChange: the server kept no record of where a content actor went, other than
  the snapshot of the cell it stands in (finding 045 keeps that snapshot right).

## How to reproduce (read from the code)

Peer restart:
1. A recruits a Seyda Neen townsperson (home: the street) and takes it into a house (or a dungeon). It may die there.
2. A deploy restarts the peer. The fresh peer loads the townsperson on its spot on the street.
3. A logs in, in the house. The house's grant names the companion, but its ref does not resolve (the street is not
   loaded on the peer): the entry is skipped, the death row in the house's state too. The companion is not in the
   house. When the street loads, it stands on its spot, alive.
4. Or A logs in on the street first: the house's snapshot is not granted, the street's names nobody: the companion
   stands on its spot. When the house is granted later, the companion is teleported **within the street** to the
   house's coordinates.

Friend's client (no restart needed):
1. A takes the companion indoors. B was not on the street then.
2. B walks down the street: B's engine has the companion on its spot (frozen: a puppet nobody streams there).
3. B enters the house: the peer streams the companion's poses there, but B's copy is on the street (inactive), so the
   poses are dropped. B never sees it in the house.

## Root cause

Where a content actor stands is state that every engine files by the content placement, and the world never said
otherwise: no row on the server named the cell a content actor was in, only the 5 s snapshot of that cell, which was
applied only by the peer, only when the home store was loaded, and only within the home cell.

## Fix (ceca56834)

- **Server.** The non-variant `ActorCellChange` files a content actor away from home under both cells
  (`worldstate.ts noteActorAway`): `CellDoc.awayActors[ref] = {cell, x, y, z, rotZ}` under its home, and
  `CellDoc.visitors[ref] = {from, x, y, z, rotZ}` under the cell it stands in; a crossing on moves the visitor row; a
  return home clears both. Kept through an operator reset, remapped with the content list, capped like every cell map.
  Both reach every cell state (`cellStateBody`: `away`, `visitors`, only when non-empty).
- **Grant.** Each snapshot entry of a content actor whose home is another cell carries `home`
  (`authority.ts snapshotWithHomes`). An entry with no row yet (a crossing from before this change) is filed at that
  grant (`fileAwayFromGrant`), so the deploy that ships this fixes the companions already away.
- **Peer.** `actors.lua awayEntry`: for an entry with `home`, the home store is loaded so the ref resolves; a copy
  still at home, unmoved, is carried **into the granted cell** with its stats (a dead one too, without stats: the
  cell's death row then finds it there).
- **Every engine.** `objects.lua applyVisitor` / `applyAway` (WorldCellState `visitors` / `away`): a copy still at
  home, unmoved, is carried to where the row says (the home store loaded first). "At home, unmoved"
  (`actors.atContentHome`) is: in its starting cell, within 256 u of its spot, and never moved by this engine (a
  crossing it saw or was told of, or an earlier carry). Any other copy is the holder's to correct (its live crossings
  are relayed). A quest relocation of the character's own (OT3-271) wins.

## Not changed

- A row from stale data: the lazy filing at a grant trusts the cell's snapshot. A snapshot folded before finding 045
  (44e03bfb6) may name an actor that left; such an actor is carried there once, then its next crossing corrects the
  rows. The same staleness already drove the old grant.
- The scenario: s1337 (finding 044-046) relogs with the companion indoors on a live peer, not across a peer restart.
  Pass 19 wrote s1338 (92c3f9285, not run): the harness already restarts the peer mid-scenario (s119: a managed peer is
  killed with `pgrep -x openmw | xargs kill -9`, and the server restarts it and re-anchors the occupied cells), so no new
  hook was needed. A takes the companion indoors, the peer is killed; the fresh peer must log carrying it into the house
  (grant away) and A still has it; B joins after the restart on the street, where its engine must carry its copy into the
  house; B through the same door sees it where A does; A walks back out and it follows.
- The mirror case (the companion walks home while a friend who had its copy away is elsewhere) is finding 049.

## Proof

- `server/test/awayhome.test.ts`: the crossing files both rows; the house's state names its visitor; after a restart
  the house's grant names the companion's home and its death, the street's state names it away; a return home clears
  both rows; a reset keeps them; a snapshot from before the rows is filed at the grant. On the old code the crossing
  and reset tests fail ("the house names its visitor: undefined").
- Lua runner, block "OT3-1063 finding 048" (3993 passed): the grant loads the home store and carries the companion
  into the house at the snapshot pose with its stats, the dead one without stats; a carried copy or one this engine
  moved is not carried again; a copy 800 u off its spot is not at home; `away` and `visitors` carry a copy at home once,
  load its home store, leave one already in the cell alone, ignore malformed rows.
- snapshotleft, actorrowhome, actor, authority, followerreach, celllifecycle, membervarshome, enabledhome,
  regionhandoff, netdeathhome, relocate, worldstartup pass; tsc clean.

## Release 7's proof run: the fix filed nothing in the real game (c5bd1c0c3, branch ot3-fan-r7fix)

Moved here from a fix agent's comment on OT3-1063 (2026-12-01 16:31 UTC, release 7 proof triage, head 3374003f,
images morrowind:h3374003f / openmw-mp:h3374003f).

- **s1337 and s1338 failed with one root cause.** The 048 fix looked up an actor's home through `contentRefCell`,
  which reads `ref-positions.json`. That table leaves NPCs and creatures out on purpose (scan-quests.mjs
  INTERACTABLE: an actor's content pose would refuse an honest barter), so the lookup returned nothing for every
  actor: no `away`/`visitors` rows and no `home` in any grant. The unit tests passed only because they stubbed
  `contentRefCell` with an NPC's home.
  - s1337: after the relog, A's fresh client never carried the companion into the house.
  - s1338: the restarted peer left the companion on its spot in the street.
  - Finding 049's `homeUnlessFiled`, with no rows to read, would also send home any copy a friend saw cross.
- **Fix (c5bd1c0c3, peer: server TS + tables):** the scanner writes a new table, `actor-homes.json` (cellKey ->
  refKey -> 1 for every placed NPC and creature: 4,798 refs in the retail data). `ContentTable.actorHome` reads it,
  the world's new `contentActorCell` feeds `noteActorAway` and the grant's `snapshotWithHomes`. `build-tables.sh`
  and `verify-images.sh` require the file. awayhome.test.ts loads the tables through the real loader (fails on the
  old code).
- **Classification:** not a regression. Before release 7 a client that did not see the companion cross never got it
  in the other cell either; this is the older bug 048 was meant to fix.
- No Lua or C++ change: the harness builds the server and the tables from the checkout, so a worktree pinned at the
  commit proves it on the release 7 images. Production needs a new peer image.
