# 044: A follower's inventory stayed filed in the cell where it was first shared: back there it carried that old list again

| | |
|---|---|
| Category | followers, persistence, economy (dupe and loss) |
| Severity | medium: items given to a companion are lost, or items taken back can be taken a second time |
| Who | anyone with a companion who uses the companion share in more than one cell; anyone trading with an outdoor trader who wanders over a cell border |
| Status | fixed, unbaked (7c7af08b4). Peer (server TS) |
| Ticket | OT3-1063 (pass 16, queue item 1: followers' inventory across a relog) |

## Where

- `server/src/core/worldstate.ts` `containerOpen` / `containerOp`: a live actor's inventory (the companion share, a
  merchant's stock and purse) is a container row, `doc.containers[refKey]`, in the doc of the cell **named by the
  window's open**, which is the cell the actor stood in at the time.
- The non-variant `ActorCellChange` handler moved a **runtime** actor's row with it (`rehomeNet`, OT3-1163). A content
  actor's row (every vanilla companion and merchant is a content ref) stayed where it was.
- `openmw/files/data/scripts/mp/objects.lua` `WorldCellState.containers` and `MP_ContainerState`: a row is resolved by
  its ref key (`resolveRefKey`, `world.getObjectByFormId`), **wherever the actor stands now**, and
  `setContainerContents` rewrites that actor's inventory to the row.

## How to reproduce (read from the code)

1. Recruit a companion on the street (cell A). Open the companion share and hand it 5 potions. The server seeds a row
   for it in A's doc and the 5 potions land there.
2. Walk indoors (cell B); the companion follows (the peer's `ActorCellChange` A to B). Open the share again. B's doc
   has no row for it, so the server asks the holder (the peer) for a seed and files a second row in B. Take 2 potions
   back. B's row has 3, A's still has 5.
3. Walk back out into A, or relog and come back to A. A's `WorldCellState` carries the companion's row with 5
   potions; the client rewrites the follower to 5. Open the share: A's row says 5, and the 2 potions already in the
   player's pack can be taken a second time.
4. The other way round: give the companion something in B, walk back to A, and A's row rewrites it away.

A relog makes it likelier but is not needed: the companion survives the relog (worldstate.ts "THE COMPANION SURVIVES
THE PLAYER'S RELOG"), and the first time the player's client receives A's cell state the old row comes back.

The same holds for an outdoor trader whose wander crosses a cell border: a customer on the other side seeds a second
stock and a full purse.

## Root cause

A live actor's row was filed by cell and never moved with a content actor, while the client applies a row by ref,
whatever cell the actor is in. Two cells could each hold a row for one actor, and the one applied last won.

## Fix

The non-variant `ActorCellChange` now calls `rehomeActorRow` for a content actor, as `rehomeNet` already did for a
runtime one: the row moves to the destination cell's doc. A row the destination already holds for that actor is an
older copy left by a crossing before this fix, and the moving row replaces it. Logged at debug as
`world.actor_row_rehomed` (with `replaced`).

## Not changed (noted)

- Rows already split across cells in the live world before this fix stay as they are until the actor next crosses
  out of a cell holding one. The first crossing after the fix replaces the destination's older copy.
- A fork's copy (`vphase`) takes the variant path and is not affected.

## Proof

`server/test/actorrowhome.test.ts`: the peer seeds an older row for the follower in 1,0 and its current row (5
potions) in 0,0; the follower walks from 0,0 into 1,0. A viewer entering 0,0 gets no row for the follower in 0,0 and
the 5-potion row in 1,0. On the old code it fails at the first check: 0,0 still holds the 5-potion row. followerreach,
actor, netdeathhome and regionhandoff pass, and tsc is clean.

## Also checked in pass 16 (no defect found)

- **Alchemy with a friend's ingredients** (queue item 2), read from the code. Ingredients arrive by trade, by a drop
  and pick-up, or from a harvest, and each path credits them as an item source. The brew is a generated record,
  explained as `crafted` (itemsource.ts). An identical brew dedupes to the existing record, whoever minted it
  (m7.ts), and eviction keeps any record still referenced. Nothing refuses or doubles here.
- **Quest rewards given twice** (queue item 3). Paths read: party credit (quests.ts creditParty: a member gets the
  stage and no item; a member already past it gets helper gold), a peer journal with no causer (killer or fighters
  only), a bystander's kill stage (killEffects.allowJournal, corrected back), escort follow/done masking (OT3-530) and
  a shared row's quest item. A quest item is bound, so it can never be put into a companion's or a merchant's shared
  row. The one open edge: a follower whose content record itself carries a quest item keeps it in a shared row, and
  a companion-share take is not a pickpocket, so a repeat take is only counted. No retail companion found that
  carries one, so it is not a finding.
- **The invited account with three provisional characters in 30 s** (queue item 4, release 4 log, 13:52). Not a
  bug. `POST /auth/characters` hands back an id without writing a slot (frontdoor.ts). The id lives in memory,
  bounded per account (accounts.ts provisionalCharacterId, OT3-586), and becomes a character only at
  ChargenComplete. Each of the three tries was followed by the page's `[preflight] refused: touch-only` (Android,
  Opera). The player pressed New character, was refused, and tried again, so nothing was left behind.
