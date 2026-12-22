# 007: The last scroll's bolt does no damage: its hit is dropped as "spell not known to the caster"

| | |
|---|---|
| Category | gameplay and mechanics (magic: scrolls); anti-cheat side effect |
| Severity | medium: the scroll is used up and the enemy takes nothing, every time a player reads the last scroll of a kind at a target |
| Who | anyone, solo or with friends, who casts a target or touch scroll whose copy is the last one (or which was looted and read before the next inventory declaration) |
| Status | fixed (unbaked, peer) |
| Ticket | OT3-1063 |

## Where

`server/src/server.ts` `knowsSource`, used by `core/combat.ts` for every `CombatSpellHit`. The
caster must hold the spell in their book or the item (a scroll, a cast-when-used ring) in the
server's copy of their pack.

## What

Reading a scroll consumes it. The client declares a use at once (`identity.lua` `usedNow`: the
inventory goes out the next tick), so within about 100 ms the server's pack no longer holds the
scroll. The bolt then flies for half a second to two seconds, and its `CombatSpellHit` names the
scroll's record id. If that was the last copy, `knowsSource` found neither a spell nor an item, and
the hit was dropped (`combat.dropped` 'spell not known to the caster'): no damage, no effect.

The same happened for a scroll looted and read within one declaration interval: it was never in the
doc, only in `pendingAcquired`.

`handleActiveSpells` already treated recently used and pending items as sources (#359,
`recentlyUsed`, `pendingAcquired`); `knowsSource` did not.

## How to reproduce

1. Carry exactly one target-range offensive scroll.
2. Read it at a hostile NPC in a cell the peer holds.
3. Before the fix: the bolt hits visually, the NPC's health does not move, and the server logs
   `combat.dropped ... spell not known to the caster`.

## Fix

`knowsSource` also answers `item` for an id that left the pack within `RECENT_USE_SOURCE_MS`
(10 s, the same window as `recentlyUsed`), and for one credited and not yet declared
(`pendingAcquired`). A scroll the character never held is still refused.

## Proof

- `server/test/trust-audit.test.ts` "OT3-1063: the hit of the last scroll...": the scroll is
  declared, then declared gone, then its hit reaches the peer. A scroll never held is dropped.
  The test fails with the window off (checked by setting it to -1). `combat`, `combatlimits`
  and `trust-claims` pass.
- **To prove in a run:** a bot carrying one damage scroll reads it at a mudcrab. The mudcrab's
  health falls on the peer.

Needs a **peer (tier2) rebuild**.
