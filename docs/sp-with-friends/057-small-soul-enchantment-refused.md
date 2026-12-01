# 057: Every honest enchantment made with a small soul was refused since 2026-11-16 (the item's capacity was read as the gem's charge)

| | |
|---|---|
| Category | anti-cheat false positive, crafting (enchanting), persistence |
| Severity | medium: an item a player enchants with a soul whose charge x 0.1 is below the enchantment's points never registers with the server. It is dropped at the record check on every retry, the peer cannot resolve it on the avatar, and it is gone at relog |
| Who | every player who enchants (at an enchanter or self-enchanting) with a soul gem holding a small soul relative to the enchantment's cost; since OT3-581 (8d922ab20, 2026-11-16) |
| Status | fixed, unbaked (1e78b23c1 on branch ot3-fan-r7fix: peer, server TS + content table) |
| Ticket | OT3-1063 (release 7 proof triage, s1335; found by a fix agent, moved here from its comment on OT3-1063) |

## Where

- `server/src/core/recordschema.ts`: the OT3-581 capacity check refused a player-made item whose enchantment's
  points exceeded the record's own `enchantCapacity` x 10 x fEnchantmentMult.
- The engine overwrites an enchanted item's capacity with the soul gem's charge: `mwclass` `applyEnchantment` sets
  `newItem.mData.mEnchant = enchCharge`. So the record the server judges carries the gem's charge, not the base
  item's capacity.

## What

In release 7's s1335, B's expensive ring (mEnchant 150: 15 points) with one point of Fire Damage for 10 s (2 points)
and a mudcrab's soul (5) came back as capacity 0.5. The server logged `records.dropped ... enchantment beyond the
item's capacity` on every retry, the ring never registered ("B's new ring registered with the server" timed out),
and the peer logged AVATAR ITEM UNRESOLVABLE.

## How to reproduce

s1335 leg 7 (rewritten by 574a6ea65, the first run to reach the purchase): enchant a ring with a mudcrab soul and a
2-point effect. Old code: the record is dropped. Fixed: it registers.

## Root cause and fix (1e78b23c1)

The check read the wrong number. `gen-content-table.mjs` now writes `magic.enchantCaps` (`"<kind>|<mesh>"` -> the
largest mEnchant the content gives that kind and mesh: 689 looks in the retail data) and `magic.enchantCapMax` (per
kind). `recordschema.ts` `baseEnchantCapacity` reads the base's capacity by the record's model (normModel: case,
slashes, `meshes/` prefix), else the kind's largest. No table section means the item is not judged (never by the gem
charge). `verify-images.sh` requires the section.

Release 7 did not cause it: it is an older product bug from OT3-581.

## Proof

recordschema.test.ts: a release-7 block (the mudcrab ring fits; 16 points on a 15-point ring is refused; any
spelling of the path; an unknown mesh; no table) fails on the old code; the god-item check names the mesh and also
refuses a forged 2,000 capacity. configcheck-images and the 50 record/content-table test files pass (544 pass, 0
fail); tsc clean. Harness: s1335 on the release 7 images from a worktree pinned at the commit (the server and tables
are built from the checkout). Production needs a new peer image.
